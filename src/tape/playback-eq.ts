/**
 * 再生イコライザーの食い違い（純粋関数）。
 *
 * カセットの再生イコライザーの時定数は、NORMAL（Type I）が 120 µs、CrO2（Type II）と METAL（Type IV）が 70 µs
 * （IEC の規格値）。テープは録音のポジションの時定数で録られ、再生のポジションの時定数で戻される。
 * 両者が違うと、周波数特性が次の 1 次のシェルフの分だけずれる（低域では 0 dB、高域では τ再生/τ録音）。
 *
 *   H(s) = (1 + s·τ再生) / (1 + s·τ録音)
 *
 *   70 µs で録ったテープを 120 µs で再生: 高域が上がる（明るい、ヒスも増える）。最大 +4.7 dB
 *   120 µs で録ったテープを 70 µs で再生: 高域が下がる（こもる）。最大 −4.7 dB
 *   CrO2 と METAL は同じ 70 µs なので、入れ替えても再生の特性は変わらない
 *
 * ヒスやドロップアウトもテープの上にあるので、同じように特性が変わる。
 */
import type { TapeType } from "./presets";

/** 再生のポジション。same は録音と同じ（食い違いなし） */
export type PlayPosition = "same" | TapeType;
export const PLAY_POSITIONS: readonly PlayPosition[] = ["same", "I", "II", "IV"];

/** ポジションごとの再生イコライザーの時定数（秒） */
export const EQ_TAU_SEC: Record<TapeType, number> = { I: 120e-6, II: 70e-6, IV: 70e-6 };

/** 再生に使われるポジション */
export function playPositionOf(recPosition: TapeType, play: PlayPosition): TapeType {
  return play === "same" ? recPosition : play;
}

/** 食い違いの時定数の組。同じなら null */
export function eqMismatch(recPosition: TapeType, play: PlayPosition): { tauRec: number; tauPlay: number } | null {
  const tauRec = EQ_TAU_SEC[recPosition];
  const tauPlay = EQ_TAU_SEC[playPositionOf(recPosition, play)];
  return tauRec === tauPlay ? null : { tauRec, tauPlay };
}

/** 周波数 f（Hz）での特性のずれ（dB） */
export function eqMismatchDb(f: number, tauRec: number, tauPlay: number): number {
  const w = 2 * Math.PI * f;
  return 10 * Math.log10((1 + (w * tauPlay) ** 2) / (1 + (w * tauRec) ** 2));
}

/**
 * IIRFilterNode 用の係数（双一次変換）。直流で 1、ナイキスト周波数で τ再生/τ録音 になる
 */
export function eqMismatchIir(tauRec: number, tauPlay: number, sampleRate: number): { feedforward: number[]; feedback: number[] } {
  const k = 2 * sampleRate;
  return {
    feedforward: [1 + k * tauPlay, 1 - k * tauPlay],
    feedback: [1 + k * tauRec, 1 - k * tauRec],
  };
}
