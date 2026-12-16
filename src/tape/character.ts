/**
 * テープの種類（ノーマル・クロム・メタル）ごとのキャラクター（演出）。
 *
 * 実測値（presets.ts）だけでは種類ごとの差が控えめなので、記憶の中のカセットの印象
 * （メタルがもっともハイファイ、クロムはメタルより高域が落ちる、ノーマルはノイズが多い）に
 * 近づけるための上乗せ。ここの数値は聞こえ方を決めるための演出で、実測ではない。
 * 強調の度合い（0〜1）を掛けて使い、0 なら実測値（と推定値）だけになる。
 */
import type { TapePreset, TapeType } from "./presets";

export interface TypeCharacter {
  /** 強調 100% のときの、小さい音での高域の落ち始め（Hz） */
  hfCutoffHz: number;
  /** 強調 100% のときの、SOL10k への上乗せ（dB） */
  sol10kOffsetDb: number;
  /** 種類ごとに足すヒスの量（強調 100% のとき、無補正、ドルビーレベル比 dB） */
  baseHissDb: number;
  /** そのヒスの高域の持ち上げ（dB）と転換周波数（Hz）、低域を切る周波数（Hz） */
  baseHissTiltDb: number;
  baseHissTiltHz: number;
  baseHissLowCutHz: number;
}

export const TYPE_CHARACTER: Record<TapeType, TypeCharacter> = {
  // 明るく大きい「シャー」
  I: { hfCutoffHz: 12000, sol10kOffsetDb: -3, baseHissDb: -46, baseHissTiltDb: 8, baseHissTiltHz: 2000, baseHissLowCutHz: 200 },
  // やや控えめな「サー」
  II: { hfCutoffHz: 15000, sol10kOffsetDb: -1, baseHissDb: -58, baseHissTiltDb: 4, baseHissTiltHz: 3000, baseHissLowCutHz: 150 },
  // 細かく低い
  IV: { hfCutoffHz: 19500, sol10kOffsetDb: 1.5, baseHissDb: -62, baseHissTiltDb: 2, baseHissTiltHz: 4000, baseHissLowCutHz: 100 },
};

/** 変調ノイズの種類ごとの補正を、強調 100% のときに何倍にするか */
export const MOD_NOISE_OFFSET_SCALE = 2;

/** 対数で補間（周波数用） */
const logLerp = (a: number, b: number, t: number) => Math.exp(Math.log(a) + (Math.log(b) - Math.log(a)) * t);

/**
 * 強調の度合い e（0〜1）を反映した銘柄の特性。e = 0 なら元の値のまま。
 */
export function withCharacter(t: TapePreset, e: number): TapePreset {
  const c = TYPE_CHARACTER[t.type];
  const k = Math.min(1, Math.max(0, e));
  return {
    ...t,
    hfCutoffHz: logLerp(t.hfCutoffHz, c.hfCutoffHz, k),
    sol10kDb: t.sol10kDb + c.sol10kOffsetDb * k,
    modNoiseOffsetDb: t.modNoiseOffsetDb * (1 + (MOD_NOISE_OFFSET_SCALE - 1) * k),
  };
}

/** 種類ごとのヒスの量（dB）。強調の度合いに比例して振幅を変える（0 で無し） */
export function baseHissDb(type: TapeType, e: number): number {
  const k = Math.min(1, Math.max(0, e));
  return k > 0 ? TYPE_CHARACTER[type].baseHissDb + 20 * Math.log10(k) : Number.NEGATIVE_INFINITY;
}

/** 銘柄のヒスと種類ごとのヒスを合わせた量（dB、無相関なので電力で足す）。表示とテスト用 */
export function totalHissDb(t: TapePreset, e: number): number {
  const p = 10 ** (t.noiseDb / 10) + 10 ** (baseHissDb(t.type, e) / 10);
  return 10 * Math.log10(p);
}
