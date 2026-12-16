/**
 * AudioWorklet: ヘッドアジマスのずれ（高域の減衰と左右の時間差）と、その揺れを付ける。
 * 角度が 0 のときは固定の遅延（azimuthLatency）だけになる（加工なし）。
 * 128 サンプルごとに角度を求めて FIR を作り直す。process() の中ではメモリ確保とログ出力をしない。
 */
import {
  SiTable,
  azimuthTaps,
  siMaxX,
  WANDER_COMPONENTS,
  azimuthGeometry,
  azimuthKernel,
  wander,
  AZIMUTH_LIMIT_ARCMIN,
} from "./azimuth";

declare const sampleRate: number;
declare const currentTime: number;
declare abstract class AudioWorkletProcessor {
  readonly port: MessagePort;
  constructor();
  abstract process(inputs: Float32Array[][], outputs: Float32Array[][], parameters: Record<string, Float32Array>): boolean;
}
declare function registerProcessor(name: string, ctor: new () => AudioWorkletProcessor): void;

/** メイン側から送る設定 */
export interface AzimuthMessage {
  /** 静的なずれ（分）。0 で調整済み */
  arcmin: number;
  /** 揺れの実効値（分） */
  wanderArcmin: number;
}

/** 設定の変化をなめらかにする時定数（秒） */
const SMOOTH_SEC = 0.05;

class AzimuthProcessor extends AudioWorkletProcessor {
  private readonly taps = azimuthTaps(sampleRate);
  private readonly si = new SiTable(siMaxX(this.taps));
  private readonly hL = new Float64Array(this.taps);
  private readonly hR = new Float64Array(this.taps);
  /** 直前のブロックの末尾（タップ数 - 1）と今のブロックをつなげた入力 */
  private readonly bufL = new Float32Array(this.taps - 1 + 128);
  private readonly bufR = new Float32Array(this.taps - 1 + 128);
  private readonly phases = new Float64Array(WANDER_COMPONENTS.length);

  private target: AzimuthMessage = { arcmin: 0, wanderArcmin: 0 };
  private arcmin = 0;
  private wanderArcmin = 0;

  constructor() {
    super();
    for (let i = 0; i < this.phases.length; i++) this.phases[i] = Math.random() * 2 * Math.PI;
    this.port.onmessage = (ev: MessageEvent<AzimuthMessage>) => {
      this.target = ev.data;
    };
  }

  process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    const out = outputs[0];
    if (out === undefined || out.length === 0) return true;
    const oL = out[0]!;
    const oR = out.length > 1 ? out[1]! : oL;
    const len = oL.length;
    const input = inputs[0];
    const iL = input !== undefined && input.length > 0 ? input[0]! : null;
    const iR = input !== undefined && input.length > 1 ? input[1]! : iL;

    // 設定をなめらかに追う
    const k = 1 - Math.exp(-len / (sampleRate * SMOOTH_SEC));
    this.arcmin += (this.target.arcmin - this.arcmin) * k;
    this.wanderArcmin += (this.target.wanderArcmin - this.wanderArcmin) * k;

    const raw = this.arcmin + this.wanderArcmin * wander(currentTime, this.phases);
    const angle = Math.max(-AZIMUTH_LIMIT_ARCMIN, Math.min(AZIMUTH_LIMIT_ARCMIN, raw));
    const g = azimuthGeometry(angle);
    const width = g.widthSec * sampleRate;
    const half = (g.interchannelSec * sampleRate) / 2;
    azimuthKernel(this.hL, width, half, this.si);
    azimuthKernel(this.hR, width, -half, this.si);

    this.filter(this.bufL, iL, oL, this.hL, len);
    if (oR !== oL) this.filter(this.bufR, iR, oR, this.hR, len);
    return true;
  }

  private filter(buf: Float32Array, input: Float32Array | null, output: Float32Array, h: Float64Array, len: number): void {
    const taps = this.taps;
    const hist = taps - 1;
    buf.copyWithin(0, len, len + hist);
    if (input) buf.set(input.subarray(0, len), hist);
    else buf.fill(0, hist, hist + len);
    for (let i = 0; i < len; i++) {
      let acc = 0;
      const base = hist + i;
      for (let t = 0; t < taps; t++) acc += h[t]! * buf[base - t]!;
      output[i] = acc;
    }
  }
}

registerProcessor("spct-azimuth", AzimuthProcessor);
