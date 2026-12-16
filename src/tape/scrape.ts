/**
 * スクレープフラッター（純粋関数）。
 *
 * テープがヘッドやガイドの上で細かく引っかかりながら走る（スティックスリップ）と、
 * テープが長さ方向に振動し、数 kHz の速い速度むらが起きる。音の高さ（位相）が細かく揺れ、
 * 揺れの影響は周波数に比例するので、高い音ほど強くザラつく（10 kHz は 1 kHz より 20 dB 多い）。
 * 左右のトラックは同じテープなので、揺れは左右共通。
 *
 * 揺れの帯域（1〜4 kHz）は数値の出典がないため推定。
 */

/** 揺れの帯域（Hz）。推定 */
export const SCRAPE_BAND_HZ = { low: 1000, high: 4000 } as const;
/** 揺れの波形の長さ（秒）。繰り返して使う */
export const SCRAPE_LOOP_SEC = 4;

/** 再現できる乱数 */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Audio EQ Cookbook の 2 次フィルター（Q = 1/√2）をその場でかける */
export function biquadInPlace(x: Float64Array, type: "lowpass" | "highpass", hz: number, sampleRate: number): void {
  const w0 = (2 * Math.PI * hz) / sampleRate;
  const cos = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * Math.SQRT1_2);
  const b1 = type === "lowpass" ? 1 - cos : -(1 + cos);
  const b0 = type === "lowpass" ? b1 / 2 : -b1 / 2;
  const b2 = b0;
  const a0 = 1 + alpha;
  const a1 = -2 * cos;
  const a2 = 1 - alpha;
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const x0 = x[i]!;
    const y0 = (b0 * x0 + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0;
    x2 = x1;
    x1 = x0;
    y2 = y1;
    y1 = y0;
    x[i] = y0;
  }
}

function rms(x: ArrayLike<number>, from = 0): number {
  let s = 0;
  for (let i = from; i < x.length; i++) s += x[i]! * x[i]!;
  return Math.sqrt(s / (x.length - from));
}

/**
 * 遅延時間の揺れの波形（秒、速度のゆらぎの実効値 1 = 100% あたり）。
 * 帯域を絞ったノイズを速度のゆらぎとし、積分して遅延時間にする。
 */
export function scrapeDelayCurve(sampleRate: number, seconds = SCRAPE_LOOP_SEC, seed = 1): Float32Array<ArrayBuffer> {
  const warm = Math.round(0.05 * sampleRate);
  const n = Math.round(seconds * sampleRate) + warm;
  const rnd = mulberry32(seed);
  const s = new Float64Array(n);
  for (let i = 0; i < n; i++) s[i] = rnd() * 2 - 1;
  // 2 次のフィルターを 2 回ずつ（4 次）かけて帯域を絞る
  for (let pass = 0; pass < 2; pass++) {
    biquadInPlace(s, "highpass", SCRAPE_BAND_HZ.low, sampleRate);
    biquadInPlace(s, "lowpass", SCRAPE_BAND_HZ.high, sampleRate);
  }
  // 積分して遅延時間に（速度のゆらぎ = 遅延時間の傾きの符号反転）
  const d = new Float64Array(n);
  let acc = 0;
  for (let i = 0; i < n; i++) {
    acc -= s[i]! / sampleRate;
    d[i] = acc;
  }
  // 積分で残るゆっくりした漂いを取り除く
  biquadInPlace(d, "highpass", SCRAPE_BAND_HZ.low / 4, sampleRate);
  biquadInPlace(d, "highpass", SCRAPE_BAND_HZ.low / 4, sampleRate);
  // 速度のゆらぎ（遅延の傾き）の実効値を 1 に合わせる
  const out = new Float32Array(n - warm);
  let ds = 0;
  for (let i = warm + 1; i < n; i++) ds += ((d[i]! - d[i - 1]!) * sampleRate) ** 2;
  const k = 1 / Math.sqrt(ds / (n - warm - 1));
  for (let i = 0; i < out.length; i++) out[i] = d[i + warm]! * k;
  return out;
}

/** 速度のゆらぎ 100% あたりの遅延時間の実効値（秒）。scrapeDelayCurve の値をテストで確かめている */
export const SCRAPE_DELAY_RMS_PER_UNIT = 8.0e-5;

/**
 * 周波数 hz の音に対する、スクレープフラッターのノイズの量（信号比 dB）。
 * 位相の揺れ φ = 2π·hz·遅延 が小さいとき、ノイズと信号の比は φ の実効値になる。
 */
export function scrapeNoiseToSignalDb(pct: number, hz: number): number {
  const phi = 2 * Math.PI * hz * SCRAPE_DELAY_RMS_PER_UNIT * (pct / 100);
  return phi > 0 ? 20 * Math.log10(phi) : Number.NEGATIVE_INFINITY;
}

export { rms as curveRms };
