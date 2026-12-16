/**
 * AudioWorklet: 「間違えたドルビー」（エンコードだけ、またはデコードだけをかける）。
 * オフのときは入力をそのまま出す（遅延なし）。process() の中ではメモリ確保とログ出力をしない。
 */
import { DolbyChannel, type DolbyMode } from "./dolby";

declare const sampleRate: number;
declare abstract class AudioWorkletProcessor {
  readonly port: MessagePort;
  constructor(options?: { processorOptions?: unknown });
  abstract process(inputs: Float32Array[][], outputs: Float32Array[][], parameters: Record<string, Float32Array>): boolean;
}
declare function registerProcessor(name: string, ctor: new (options?: { processorOptions?: unknown }) => AudioWorkletProcessor): void;

/** メイン側から送る設定 */
export interface DolbyMessage {
  /** この段が受け持つ向き（encodeOnly の段か decodeOnly の段か）で動くかどうか */
  mode: DolbyMode;
}

export interface DolbyOptions {
  refPeak: number;
}

class DolbyProcessor extends AudioWorkletProcessor {
  private mode: DolbyMode = "off";
  private readonly ch: [DolbyChannel, DolbyChannel];

  constructor(options?: { processorOptions?: unknown }) {
    super(options);
    const refPeak = (options?.processorOptions as DolbyOptions | undefined)?.refPeak ?? 1;
    this.ch = [new DolbyChannel(sampleRate, refPeak), new DolbyChannel(sampleRate, refPeak)];
    this.port.onmessage = (ev: MessageEvent<DolbyMessage>) => {
      this.mode = ev.data.mode;
    };
  }

  process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    const out = outputs[0];
    if (out === undefined || out.length === 0) return true;
    const input = inputs[0];
    for (let c = 0; c < out.length && c < 2; c++) {
      const i = input !== undefined && input.length > 0 ? (input[c] ?? input[0]!) : null;
      this.ch[c as 0 | 1].process(i, out[c]!, this.mode);
    }
    return true;
  }
}

registerProcessor("spct-dolby", DolbyProcessor);
