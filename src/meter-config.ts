/**
 * メーターの設定値。後から調整できるよう、ここに1か所にまとめる。
 */

/** セグメントの閾値（目盛り上の dB）。意図的に不等間隔。値を等間隔に直さないこと */
export const THRESHOLDS_DB = [-40, -30, -20, -15, -10, -7, -5, -3, 0, 2, 4, 6, 8, 10] as const;
/** この値以上の閾値のセグメントは赤、未満は青緑 */
export const RED_FROM_DB = 0;
/** 目盛りの 0 dB に当たるデジタルレベル（dBFS）。実際の曲で再調整する可能性が高い */
export const ZERO_DB_IN_DBFS = -10;
/** 戻りの速さ（dB/秒） */
export const FALL_DB_PER_SEC = 20;
/** ピークホールドの時間（秒） */
export const PEAK_HOLD_SEC = 1.5;
/** 0 dBFS ちょうどの信号で +10 を確実に点けるための余裕 */
export const EPSILON_DB = 0.1;
/** 消灯時の残光の時定数（秒） */
export const AFTERGLOW_SEC = 0.025;
/** 内部のレベルの下限（目盛り上の dB）。無音はこの値として扱う */
export const MIN_METER_DB = -90;

/** 論理座標の寸法 */
export const LAYOUT = {
  width: 560,
  /** 上段の小さな表示は FL 管の領域（HTML）へ移したので、その分を詰めた高さ */
  height: 116,
  segX0: 36,
  segPitch: 36.6,
  segW: 33.2,
  segH: 24,
  /** 「PEAK LEVEL」と「dB」の高さ（中心） */
  labelY: 13,
  rowYL: 26,
  rowYR: 82,
  scaleY: 67,
  scaleSize: 14.5,
  scaleZeroSize: 18,
  /** 点灯セグメントの画像の、にじみ用の余白 */
  glowPad: 9,
} as const;

export const COLORS = {
  background: "#050706",
  blue: "#86ffe9",
  red: "#ff5233",
  /** 消灯中のセグメントの不透明度 */
  unlitAlpha: 0.11,
} as const;

export const FONT_FAMILY = "Barlow Condensed";
export const FONT_STACK = `"${FONT_FAMILY}", "Arial Narrow", sans-serif`;
export const FONT_FILE = "fonts/barlow-condensed-latin-600-normal.woff2";
/** 高解像度画面の倍率の上限 */
export const MAX_DPR = 2;
