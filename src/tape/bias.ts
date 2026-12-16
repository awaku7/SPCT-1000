/**
 * バイアスのずれ（純粋関数）。
 *
 * バイアスはテープごとに最適な強さがあり、プリセットの実測値（Audiochrome）は最適に合わせたときの値。
 * そこからずれたときの変化を、実測値の上に乗せる。0 dB = 最適、負 = 浅い（アンダー）、正 = 深い（オーバー）。
 *
 *   浅い: 高域が持ち上がる、歪みやすい（MOL400 が下がる）、高域の余裕（SOL10k）は上がる、変調ノイズが増える
 *   深い: 高域が落ちる、歪みは少し減る（MOL400 は最適の少し上で頭打ち、深すぎると下がる）、SOL10k は下がる
 *
 * 向きは一般的な傾向に従うが、1 dB あたりの量はテープとヘッドで大きく違うので、ここの数値は推定と演出。
 *
 * ポジション（NORMAL / CrO2 / METAL）の選び間違いは、ポジションごとのバイアスの差として表す。
 * 録音と再生を同じポジションで行う想定なので、再生イコライザー（120 µs / 70 µs）の食い違いは起きない。
 */
import type { TapePreset, TapeType } from "./presets";

/** 詳細のバイアスのつまみの範囲（dB、最適からのずれ） */
export const BIAS_RANGE = { min: -3, max: 3, step: 0.1 } as const;

/** ポジション。auto はテープの種類に合わせる（ずれなし） */
export type TapePosition = "auto" | TapeType;
export const TAPE_POSITIONS: readonly TapePosition[] = ["auto", "I", "II", "IV"];

/** ポジションごとのバイアスの強さ（Type I に対する dB）。推定 */
export const POSITION_BIAS_DB: Record<TapeType, number> = { I: 0, II: 3.5, IV: 7 };

/** ずれの合計の上限（dB）。メタルを NORMAL で録るような極端な場合も、ここで止める */
export const MAX_BIAS_OFFSET_DB = 6;

/** 実際に使われるポジション（FL 管の NORMAL / CrO2 / METAL に出すもの） */
export function positionOf(tapeType: TapeType, position: TapePosition): TapeType {
  return position === "auto" ? tapeType : position;
}

/** 最適からのずれの合計（dB）。ポジションの選び間違いと、つまみの分を足す */
export function biasOffsetDb(tapeType: TapeType, position: TapePosition, trimDb: number): number {
  const pos = positionOf(tapeType, position);
  const b = POSITION_BIAS_DB[pos] - POSITION_BIAS_DB[tapeType] + trimDb;
  return Math.max(-MAX_BIAS_OFFSET_DB, Math.min(MAX_BIAS_OFFSET_DB, b));
}

export interface BiasEffect {
  /** 高域の感度の変化（dB、10 kHz 付近の高域シェルフ） */
  hfShelfDb: number;
  /** MOL400 の変化（dB） */
  mol400Db: number;
  /** SOL10k の変化（dB） */
  sol10kDb: number;
  /** 変調ノイズの変化（dB） */
  modNoiseDb: number;
}

/** 高域シェルフの周波数（Hz） */
export const BIAS_SHELF_HZ = 5000;

/** ずれ b（dB）に対する変化。推定と演出 */
export function biasEffect(b: number): BiasEffect {
  const mol = b < 0 ? 1.5 * b : b <= 1.5 ? 0.3 * b : 0.45 - 0.6 * (b - 1.5);
  return {
    hfShelfDb: Math.max(-12, Math.min(12, -2 * b)),
    mol400Db: mol,
    sol10kDb: -1.5 * b,
    modNoiseDb: -0.8 * b,
  };
}

/** バイアスのずれを乗せた特性（飽和と変調ノイズの計算に使う。高域シェルフは別に掛ける） */
export function withBias(t: TapePreset, b: number): TapePreset {
  if (b === 0) return t;
  const e = biasEffect(b);
  return {
    ...t,
    mol400Db: t.mol400Db + e.mol400Db,
    sol10kDb: t.sol10kDb + e.sol10kDb,
    modNoiseOffsetDb: t.modNoiseOffsetDb + e.modNoiseDb,
  };
}

/** ずれの向き（表示のことばは文言の bias.optimal / under / over：最適 / 浅い / 深い） */
export type BiasDirection = "optimal" | "under" | "over";
export function biasDirection(b: number): BiasDirection {
  if (Math.abs(b) < 0.05) return "optimal";
  return b < 0 ? "under" : "over";
}
