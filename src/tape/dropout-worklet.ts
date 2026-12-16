/**
 * AudioWorklet: ドロップアウト（一瞬だけ高域が抜ける）をランダムに起こす。
 * ドロップアウトがない間は入力をそのまま出す（遅延なし）。
 * process() の中ではメモリ確保とログ出力をしない。
 */
import {
  DROPOUT_DURATION_SEC,
  DROPOUT_SINGLE_CHANNEL_RATIO,
  dropoutCutoffHz,
  dropoutShape,
  onePoleCoeff,
} from "./dropout";

declare const sampleRate: number;
declare abstract class AudioWorkletProcessor {
  readonly port: MessagePort;
  constructor();
  abstract process(inputs: Float32Array[][], outputs: Float32Array[][], parameters: Record<string, Float32Array>): boolean;
}
declare function registerProcessor(name: string, ctor: new () => AudioWorkletProcessor): void;

/** メイン側から送る設定 */
export interface DropoutMessage {
  /** 1分あたりの平均回数。0 で起こさない */
  perMinute: number;
  /** 最大の浮き量（µm）。1回ごとに 0.15 倍〜この値の間で選ぶ */
  maxSpacingUm: number;
}

/** 同時に扱うドロップアウトの数 */
const SLOTS = 4;
/** 浮き量の係数をサンプルごとではなく、この間隔で更新する */
const COEFF_STEP = 8;

class DropoutProcessor extends AudioWorkletProcessor {
  private cfg: DropoutMessage = { perMinute: 0, maxSpacingUm: 0 };
  // 進行中のドロップアウト（固定長の配列で持つ）
  private readonly pos = new Float64Array(SLOTS);
  private readonly len = new Float64Array(SLOTS);
  private readonly depth = new Float64Array(SLOTS);
  /** 1: L だけ、2: R だけ、3: 両方、0: 空き */
  private readonly mask = new Uint8Array(SLOTS);
  // 1次ローパス2段の状態 [L1, L2, R1, R2]
  private readonly z = new Float64Array(4);

  constructor() {
    super();
    this.port.onmessage = (ev: MessageEvent<DropoutMessage>) => {
      this.cfg = ev.data;
    };
  }

  private spawn(): void {
    for (let i = 0; i < SLOTS; i++) {
      if (this.mask[i] !== 0) continue;
      const { min, max } = DROPOUT_DURATION_SEC;
      this.len[i] = Math.round(min * Math.exp(Math.random() * Math.log(max / min)) * sampleRate);
      this.pos[i] = 0;
      // 浅いものほど多い（対数で一様）
      this.depth[i] = this.cfg.maxSpacingUm * Math.exp(Math.random() * Math.log(0.15));
      this.mask[i] = Math.random() < DROPOUT_SINGLE_CHANNEL_RATIO ? (Math.random() < 0.5 ? 1 : 2) : 3;
      return;
    }
  }

  process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    const out = outputs[0];
    if (out === undefined || out.length === 0) return true;
    const oL = out[0]!;
    const oR = out.length > 1 ? out[1]! : oL;
    const n = oL.length;
    const input = inputs[0];
    const iL = input !== undefined && input.length > 0 ? input[0]! : null;
    const iR = input !== undefined && input.length > 1 ? input[1]! : iL;

    // このブロックで新しいドロップアウトが始まるか（ポアソン過程）
    if (this.cfg.perMinute > 0 && this.cfg.maxSpacingUm > 0) {
      if (Math.random() < (this.cfg.perMinute / 60) * (n / sampleRate)) this.spawn();
    }

    let active = false;
    for (let i = 0; i < SLOTS; i++) if (this.mask[i] !== 0) active = true;
    const z = this.z;

    if (!active) {
      // 何も起きていない: そのまま通し、フィルターの状態を入力に合わせておく
      for (let k = 0; k < n; k++) {
        const l = iL ? iL[k]! : 0;
        const r = iR ? iR[k]! : 0;
        oL[k] = l;
        oR[k] = r;
      }
      const lastL = iL ? iL[n - 1]! : 0;
      const lastR = iR ? iR[n - 1]! : 0;
      z[0] = z[1] = lastL;
      z[2] = z[3] = lastR;
      return true;
    }

    let aL = 1;
    let aR = 1;
    for (let k = 0; k < n; k++) {
      if (k % COEFF_STEP === 0) {
        let dL = 0;
        let dR = 0;
        for (let i = 0; i < SLOTS; i++) {
          const m = this.mask[i]!;
          if (m === 0) continue;
          const d = this.depth[i]! * dropoutShape(this.pos[i]! / this.len[i]!);
          if (m & 1 && d > dL) dL = d;
          if (m & 2 && d > dR) dR = d;
        }
        aL = onePoleCoeff(dropoutCutoffHz(dL), sampleRate);
        aR = onePoleCoeff(dropoutCutoffHz(dR), sampleRate);
      }
      const l = iL ? iL[k]! : 0;
      const r = iR ? iR[k]! : 0;
      z[0]! += aL * (l - z[0]!);
      z[1]! += aL * (z[0]! - z[1]!);
      z[2]! += aR * (r - z[2]!);
      z[3]! += aR * (z[2]! - z[3]!);
      oL[k] = z[1]!;
      oR[k] = z[3]!;
      for (let i = 0; i < SLOTS; i++) {
        if (this.mask[i] === 0) continue;
        this.pos[i]! += 1;
        if (this.pos[i]! >= this.len[i]!) this.mask[i] = 0;
      }
    }
    return true;
  }
}

registerProcessor("spct-dropout", DropoutProcessor);
