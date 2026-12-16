/**
 * ドロップアウトのモデル（純粋関数）。AudioWorklet からも使う。
 *
 * テープの傷や汚れ、磁性体の抜けで、テープがヘッドから d だけ離れると、
 * スペーシングロス 54.6 · d / λ [dB]（λ は記録波長 = テープ速度 / 周波数）で高域が落ちる。
 * これを、カットオフが時間とともに動く1次のローパス2段で近似する（10 kHz での減衰を一致させる）。
 */
import { TAPE_SPEED_MM_PER_SEC } from "./azimuth";

const SPEED_UM_PER_SEC = TAPE_SPEED_MM_PER_SEC * 1000;
/** 近似を合わせる周波数 */
export const DROPOUT_MATCH_HZ = 10000;

/** スペーシングロス（dB、正の値） */
export function spacingLossDb(spacingUm: number, hz: number): number {
  return (54.6 * spacingUm * hz) / SPEED_UM_PER_SEC;
}

/** 浮き量 d のとき、1次ローパス2段で 10 kHz の減衰を合わせるためのカットオフ（Hz）。浮きがなければ Infinity */
export function dropoutCutoffHz(spacingUm: number): number {
  const perStageDb = spacingLossDb(spacingUm, DROPOUT_MATCH_HZ) / 2;
  if (perStageDb < 1e-4) return Number.POSITIVE_INFINITY;
  return DROPOUT_MATCH_HZ / Math.sqrt(10 ** (perStageDb / 10) - 1);
}

/** 1次ローパス2段の振幅特性（テスト用） */
export function twoPoleMagnitude(cutoffHz: number, hz: number): number {
  if (!Number.isFinite(cutoffHz)) return 1;
  return 1 / (1 + (hz / cutoffHz) ** 2);
}

/** 1次ローパス y += a (x - y) の係数 */
export function onePoleCoeff(cutoffHz: number, sampleRate: number): number {
  if (!Number.isFinite(cutoffHz) || cutoffHz >= sampleRate * 0.45) return 1;
  return 1 - Math.exp((-2 * Math.PI * cutoffHz) / sampleRate);
}

/** 1回のドロップアウトの浮き方（0〜1、始まりと終わりがなめらかな山形） */
export function dropoutShape(phase: number): number {
  if (phase <= 0 || phase >= 1) return 0;
  const s = Math.sin(Math.PI * phase);
  return s * s;
}

/** 持続時間の範囲（秒）。対数で一様に選ぶ */
export const DROPOUT_DURATION_SEC = { min: 0.005, max: 0.06 } as const;
/** 片方のチャンネルだけに出る割合（残りは両方） */
export const DROPOUT_SINGLE_CHANNEL_RATIO = 0.4;
