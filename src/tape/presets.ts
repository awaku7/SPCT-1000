/**
 * テープの銘柄ごとの特性（プリセット）。
 *
 * 出典: Audiochrome「Cassette tape comparative measurements」の実測値
 *   - Type I : http://audiochrome.blogspot.com/2018/12/cassette-tape-comparative-measurements.html
 *   - Type II: http://audiochrome.blogspot.com/2019/04/cassette-tape-comparative-measurements.html（TDK SA、SF、CDing II）
 *              https://audiochrome.blogspot.com/2018/03/cassette-tape-comparative-measurements.html（Maxell CR、UDXLII、XLII、Hitachi EX）
 *   - Type IV: http://audiochrome.blogspot.com/2018/03/cassette-tape-comparative-measurements_9.html
 * 各銘柄の値は、上のページの実測値をそのまま使う（同じ銘柄でも製造年で値が違うので、年も記す）。
 * 値はいずれもドルビーレベル（200 nWb/m）を 0 dB とする相対値。測定者の基準テープとデッキ
 * （Nakamichi BX-300 ほか）での値なので、絶対値ではなく銘柄どうしの差として使う。
 *
 * 周波数特性（高域の落ち始め、低域のふくらみ）と変調ノイズの差は数値の出典がないため、
 * テープの種類ごとの一般的な値からの推定。
 */

export type TapeType = "I" | "II" | "IV";

export interface TapePreset {
  id: string;
  /** 表示名（銘柄） */
  name: string;
  type: TapeType;
  /** 測定したサンプルの製造年 */
  year: string;
  /** MOL400: 400 Hz で第3次高調波歪みが 3% になる出力レベル（dB） */
  mol400Db: number;
  /** SOL10k: 10 kHz の飽和出力レベル（dB） */
  sol10kDb: number;
  /** バイアスノイズ（無補正、dB） */
  noiseDb: number;
  /** バイアスノイズ（A補正、dB）。表示用 */
  noiseADb: number;
  /** 高域の落ち始め（-3 dB、小信号時、Hz）。推定 */
  hfCutoffHz: number;
  /** 低域のふくらみの中心（Hz）。推定 */
  bumpHz: number;
  /** 低域のふくらみの量（dB）。推定 */
  bumpDb: number;
  /** 変調ノイズの量の補正（dB）。粒子の粗いノーマルほど多い。推定 */
  modNoiseOffsetDb: number;
}

/** テープの種類ごとの推定値 */
type ByType = "hfCutoffHz" | "bumpHz" | "bumpDb" | "modNoiseOffsetDb";
const BY_TYPE: Record<TapeType, Pick<TapePreset, ByType>> = {
  I: { hfCutoffHz: 14500, bumpHz: 60, bumpDb: 2.0, modNoiseOffsetDb: 3 },
  II: { hfCutoffHz: 16000, bumpHz: 60, bumpDb: 2.0, modNoiseOffsetDb: 0 },
  IV: { hfCutoffHz: 17500, bumpHz: 60, bumpDb: 1.5, modNoiseOffsetDb: -2 },
};

const p = (v: Omit<TapePreset, ByType>): TapePreset => ({ ...BY_TYPE[v.type], ...v });

export const TAPE_PRESETS: readonly TapePreset[] = [
  // Type I（ノーマル）
  p({ id: "tdk-od", name: "TDK OD", type: "I", year: "1979", mol400Db: 5.8, sol10kDb: -1.4, noiseDb: -48.0, noiseADb: -51.2 }),
  p({ id: "tdk-ad", name: "TDK AD", type: "I", year: "1986", mol400Db: 6.7, sol10kDb: -0.1, noiseDb: -51.0, noiseADb: -54.6 }),
  p({ id: "tdk-ar", name: "TDK AR", type: "I", year: "1988", mol400Db: 8.8, sol10kDb: -0.3, noiseDb: -49.1, noiseADb: -52.9 }),
  p({ id: "tdk-ar-x", name: "TDK AR-X", type: "I", year: "1988", mol400Db: 8.4, sol10kDb: 1.3, noiseDb: -50.8, noiseADb: -54.6 }),
  p({ id: "maxell-ur", name: "Maxell UR", type: "I", year: "1994", mol400Db: 5.3, sol10kDb: -1.3, noiseDb: -49.5, noiseADb: -52.5 }),
  // Type II（ハイポジ）
  p({ id: "maxell-cr", name: "Maxell CR", type: "II", year: "1972", mol400Db: 1.0, sol10kDb: -7.2, noiseDb: -53.9, noiseADb: -57.7 }),
  p({ id: "tdk-sa-1974", name: "TDK SA", type: "II", year: "1974", mol400Db: 4.1, sol10kDb: -4.9, noiseDb: -51.9, noiseADb: -55.1 }),
  p({ id: "maxell-udxlii", name: "Maxell UDXLII", type: "II", year: "1977", mol400Db: 2.6, sol10kDb: -3.6, noiseDb: -52.7, noiseADb: -56.0 }),
  p({ id: "hitachi-ex", name: "Hitachi EX", type: "II", year: "1985", mol400Db: 4.9, sol10kDb: -4.1, noiseDb: -52.9, noiseADb: -56.3 }),
  p({ id: "tdk-sf", name: "TDK SF", type: "II", year: "1987–1989", mol400Db: 4.3, sol10kDb: -4.3, noiseDb: -54.0, noiseADb: -57.9 }),
  p({ id: "tdk-sa", name: "TDK SA", type: "II", year: "1988–1990", mol400Db: 6.0, sol10kDb: -3.4, noiseDb: -54.3, noiseADb: -58.4 }),
  p({ id: "maxell-xlii", name: "Maxell XLII", type: "II", year: "1994", mol400Db: 5.3, sol10kDb: -3.4, noiseDb: -54.8, noiseADb: -59.2 }),
  p({ id: "tdk-cding-ii", name: "TDK CDing II", type: "II", year: "1996–2002", mol400Db: 4.9, sol10kDb: -3.4, noiseDb: -54.4, noiseADb: -58.9 }),
  // Type IV（メタル）
  p({ id: "scotch-metafine", name: "Scotch Metafine", type: "IV", year: "1979", mol400Db: 5.5, sol10kDb: -1.1, noiseDb: -53.1, noiseADb: -56.7 }),
  p({ id: "fuji-fr-metal", name: "Fuji FR Metal", type: "IV", year: "1982", mol400Db: 8.2, sol10kDb: 0.1, noiseDb: -51.3, noiseADb: -55.0 }),
  p({ id: "maxell-mx", name: "Maxell MX", type: "IV", year: "1985", mol400Db: 8.4, sol10kDb: 1.1, noiseDb: -50.5, noiseADb: -54.1 }),
  p({ id: "sony-metal-es", name: "Sony Metal-ES", type: "IV", year: "1988", mol400Db: 8.9, sol10kDb: 0.1, noiseDb: -53.9, noiseADb: -57.9 }),
  p({ id: "tdk-ma", name: "TDK MA", type: "IV", year: "1992", mol400Db: 8.5, sol10kDb: 0.4, noiseDb: -52.8, noiseADb: -57.0 }),
  p({ id: "sony-metal-xr", name: "Sony Metal XR", type: "IV", year: "1995", mol400Db: 7.4, sol10kDb: 0.5, noiseDb: -53.4, noiseADb: -57.4 }),
  p({ id: "basf-metal-maxima", name: "BASF Metal Maxima", type: "IV", year: "1995", mol400Db: 9.0, sol10kDb: 0.8, noiseDb: -53.0, noiseADb: -56.9 }),
];

/** 選択肢の表示名（銘柄 ’年）。同じ銘柄の年違いを見分けられるようにする */
export function presetLabel(t: TapePreset): string {
  return `${t.name} ’${t.year.slice(2, 4)}`;
}

export const DEFAULT_PRESET_ID = "tdk-sa";

export function findPreset(id: string): TapePreset {
  return TAPE_PRESETS.find((t) => t.id === id) ?? TAPE_PRESETS.find((t) => t.id === DEFAULT_PRESET_ID)!;
}

/** デッキのイコライザーの位置（FL管の表示名） */
/** FL管に出すテープの種類の表示名 */
export const FL_TYPE_LABEL: Record<TapeType, "NORMAL" | "CrO2" | "METAL"> = { I: "NORMAL", II: "CrO2", IV: "METAL" };

/** 再生イコライザーの時定数（Type I は 120 µs、Type II / IV は 70 µs） */
export function eqTimeConstantSec(type: TapeType): number {
  return type === "I" ? 120e-6 : 70e-6;
}

/** 時定数の転換周波数（Hz） */
export function eqCornerHz(type: TapeType): number {
  return 1 / (2 * Math.PI * eqTimeConstantSec(type));
}
