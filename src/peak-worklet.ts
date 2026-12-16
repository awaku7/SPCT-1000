/**
 * AudioWorklet: 全サンプルの絶対値の最大を L/R 別に求め、約16msごとにメイン側へ送る。
 * 入力0: 表示する音（再生音）。入力1: 無音の判定に使う音（取得したままの音。テープのヒスを含まない）。
 * process() の中ではメモリ確保（送信用の小さなオブジェクトを除く）とログ出力をしない。
 */

// AudioWorkletGlobalScope の型（TypeScript の標準ライブラリに含まれないため最小限を宣言する）
declare const sampleRate: number;
declare const currentFrame: number;
declare abstract class AudioWorkletProcessor {
  readonly port: MessagePort;
  constructor();
  abstract process(inputs: Float32Array[][], outputs: Float32Array[][], parameters: Record<string, Float32Array>): boolean;
}
declare function registerProcessor(name: string, ctor: new () => AudioWorkletProcessor): void;

/** メイン側へ送る内容 */
export interface PeakMessage {
  /** 区間内の |サンプル| の最大（L） */
  l: number;
  /** 区間内の |サンプル| の最大（R） */
  r: number;
  /** 区間内の、入力1の |サンプル| の最大（左右合わせて） */
  raw: number;
  /** 区間の終わりの時刻（秒、AudioContext の時間） */
  t: number;
  /** 区間のフレーム数 */
  n: number;
}

const INTERVAL_SEC = 0.016;

class PeakProcessor extends AudioWorkletProcessor {
  private peakL = 0;
  private peakR = 0;
  private peakRaw = 0;
  private frames = 0;
  private readonly period = Math.max(1, Math.round(sampleRate * INTERVAL_SEC));

  process(inputs: Float32Array[][]): boolean {
    const input = inputs[0];
    let len = 128;
    if (input !== undefined && input.length > 0) {
      const a = input[0]!;
      const b = input.length > 1 ? input[1]! : a;
      len = a.length;
      let l = this.peakL;
      let r = this.peakR;
      for (let i = 0; i < len; i++) {
        const x = Math.abs(a[i]!);
        const y = Math.abs(b[i]!);
        if (x > l) l = x;
        if (y > r) r = y;
      }
      this.peakL = l;
      this.peakR = r;
    }
    // 入力が無い（接続が切れた等）ブロックは無音として数える

    const raw = inputs[1];
    if (raw !== undefined) {
      let m = this.peakRaw;
      for (let c = 0; c < raw.length; c++) {
        const ch = raw[c]!;
        for (let i = 0; i < ch.length; i++) {
          const x = Math.abs(ch[i]!);
          if (x > m) m = x;
        }
      }
      this.peakRaw = m;
    }

    this.frames += len;
    if (this.frames >= this.period) {
      const msg: PeakMessage = { l: this.peakL, r: this.peakR, raw: this.peakRaw, t: (currentFrame + len) / sampleRate, n: this.frames };
      this.port.postMessage(msg);
      this.peakL = 0;
      this.peakR = 0;
      this.peakRaw = 0;
      this.frames = 0;
    }
    return true;
  }
}

registerProcessor("spct-peak", PeakProcessor);
