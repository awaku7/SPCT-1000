/**
 * テープシミュレータの数値モデル（純粋関数）。グラフの組み立ては engine.ts。
 */
import { eqCornerHz, type TapePreset } from "./presets";

/**
 * 録音レベル 0 dB のとき、テープの 0 dB（ドルビーレベル）に当たるデジタルの正弦波のピーク（dBFS）。
 * メーターの ZERO_DB_IN_DBFS と同じ値から始めているが、独立に調整してよい。
 */
export const TAPE_REF_DBFS = -10;
export const TAPE_REF_PEAK = 10 ** (TAPE_REF_DBFS / 20);

/** tanh に正弦波を入れたとき、全高調波歪みが 3% になる振幅（数値計算で求めた値） */
export const TANH_AMPLITUDE_AT_3PCT = 0.62856;
/** WaveShaper の入力 ±1 を tanh の ±この値に対応させる */
export const SHAPER_RANGE = 4;

/** SOL10k を合わせる周波数 */
const SOL_FREQ = 10000;

/** Web Audio の lowpass / highpass の Q は dB で指定する。Butterworth（-3 dB で 1/√2）はこの値 */
export const BUTTERWORTH_Q_DB = 20 * Math.log10(Math.SQRT1_2);

/** 計算に使う既定のサンプルレート */
export const NOMINAL_SAMPLE_RATE = 48000;

/** 飽和の段の係数 */
export interface SaturationCoeffs {
  /** 入力 → WaveShaper の入力（±1 の範囲）への倍率 */
  drive: number;
  /** WaveShaper の出力 → 元の大きさに戻す倍率（小信号で利得1） */
  makeup: number;
  /** 飽和の前に高域を持ち上げる量（dB）。後で同じ量を下げる */
  hfEmphasisDb: number;
  /** その転換周波数（Hz） */
  hfEmphasisHz: number;
}

/**
 * Web Audio の highshelf（Audio EQ Cookbook、S = 1）の振幅特性。
 * 利得の符号を反転したものは逆特性になるので、持ち上げて戻すと小信号では元に戻る。
 */
export function highShelfMagnitude(f: number, f0: number, gainDb: number, sampleRate = NOMINAL_SAMPLE_RATE): number {
  const A = 10 ** (gainDb / 40);
  const w0 = (2 * Math.PI * f0) / sampleRate;
  const cos = Math.cos(w0);
  const alpha = (Math.sin(w0) / 2) * Math.SQRT2;
  const sA = 2 * Math.sqrt(A) * alpha;
  const b0 = A * (A + 1 + (A - 1) * cos + sA);
  const b1 = -2 * A * (A - 1 + (A + 1) * cos);
  const b2 = A * (A + 1 + (A - 1) * cos - sA);
  const a0 = A + 1 - (A - 1) * cos + sA;
  const a1 = 2 * (A - 1 - (A + 1) * cos);
  const a2 = A + 1 - (A - 1) * cos - sA;
  const w = (2 * Math.PI * f) / sampleRate;
  const mag = (c0: number, c1: number, c2: number) =>
    Math.hypot(c0 + c1 * Math.cos(w) + c2 * Math.cos(2 * w), -(c1 * Math.sin(w) + c2 * Math.sin(2 * w)));
  return mag(b0, b1, b2) / mag(a0, a1, a2);
}

const MOL_FREQ = 400;
const HARMONICS = [3, 5, 7, 9] as const;

/** tanh に振幅 a の正弦波を入れたときの各次高調波の振幅（1次と HARMONICS） */
function tanhHarmonics(a: number, n = 256): number[] {
  const ys = Array.from({ length: n }, (_, i) => Math.tanh(a * Math.sin((2 * Math.PI * i) / n)));
  return [1, ...HARMONICS].map((k) => {
    let re = 0;
    let im = 0;
    for (let i = 0; i < n; i++) {
      re += ys[i]! * Math.cos((2 * Math.PI * k * i) / n);
      im += ys[i]! * Math.sin((2 * Math.PI * k * i) / n);
    }
    return Math.hypot(re, im);
  });
}

/**
 * 高域の持ち上げ → tanh → 戻し、の段に 400 Hz を入れたときの全高調波歪み。
 * a は tanh に入る 400 Hz の振幅。高調波は戻しのフィルターで下がる分を考える。
 */
export function emphasizedThd(a: number, emphasisDb: number, emphasisHz: number, sampleRate = NOMINAL_SAMPLE_RATE): number {
  const h = tanhHarmonics(a);
  const post = (f: number) => 1 / highShelfMagnitude(f, emphasisHz, emphasisDb, sampleRate);
  const fund = h[0]! * post(MOL_FREQ);
  const sum = HARMONICS.reduce((s, k, i) => s + (h[i + 1]! * post(MOL_FREQ * k)) ** 2, 0);
  return Math.sqrt(sum) / fund;
}

/** 高域の持ち上げ量 G のときの、MOL400 に合わせた tanh の入力振幅 */
function amplitudeAt3pct(emphasisDb: number, emphasisHz: number, sampleRate: number): number {
  let lo = 0.05;
  let hi = 3;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (emphasizedThd(mid, emphasisDb, emphasisHz, sampleRate) < 0.03) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/** 係数を組み立てる（MOL400 で 3% 歪むように drive を合わせる） */
function coeffsFor(t: TapePreset, hfEmphasisDb: number, sampleRate: number): SaturationCoeffs {
  const hfEmphasisHz = eqCornerHz(t.type);
  const a = amplitudeAt3pct(hfEmphasisDb, hfEmphasisHz, sampleRate);
  const molPeak = TAPE_REF_PEAK * 10 ** (t.mol400Db / 20);
  const pre400 = highShelfMagnitude(MOL_FREQ, hfEmphasisHz, hfEmphasisDb, sampleRate);
  const drive = a / (molPeak * pre400 * SHAPER_RANGE);
  return { drive, makeup: 1 / (drive * SHAPER_RANGE), hfEmphasisDb, hfEmphasisHz };
}

/**
 * モデルの 10 kHz の飽和出力レベル（dB、ドルビーレベル比）。
 * 十分大きな正弦波を入れると tanh の出力の基本波は 4/π に近づくので、それを戻しのフィルターで下げた値。
 */
export function modelSol10kDb(c: SaturationCoeffs, sampleRate = NOMINAL_SAMPLE_RATE): number {
  const tanhMax = Math.tanh(SHAPER_RANGE) * (4 / Math.PI);
  const out = (c.makeup * tanhMax) / highShelfMagnitude(SOL_FREQ, c.hfEmphasisHz, c.hfEmphasisDb, sampleRate);
  return 20 * Math.log10(out / TAPE_REF_PEAK);
}

/**
 * 飽和の係数を求める。
 *   - 400 Hz の正弦波が MOL400 のレベルのとき、歪みがちょうど 3% になる
 *   - 10 kHz の飽和出力レベルが SOL10k になる（高域を持ち上げてから飽和させて戻す量で合わせる。
 *     録音イコライザーで高域を持ち上げて記録するため、高域ほど早く飽和するのを表す）
 */
export function saturationCoeffs(t: TapePreset, sampleRate = NOMINAL_SAMPLE_RATE): SaturationCoeffs {
  let lo = 0;
  let hi = 30;
  for (let i = 0; i < 30; i++) {
    const mid = (lo + hi) / 2;
    // 持ち上げるほど高域の飽和出力は下がる
    if (modelSol10kDb(coeffsFor(t, mid, sampleRate), sampleRate) > t.sol10kDb) lo = mid;
    else hi = mid;
  }
  return coeffsFor(t, (lo + hi) / 2, sampleRate);
}

/** WaveShaper の曲線（±1 → tanh(±SHAPER_RANGE)） */
export function shaperCurve(points = 4097): Float32Array<ArrayBuffer> {
  const c = new Float32Array(points);
  for (let i = 0; i < points; i++) {
    const u = (i / (points - 1)) * 2 - 1;
    c[i] = Math.tanh(u * SHAPER_RANGE);
  }
  return c;
}

/** 飽和の段の計算から高域の持ち上げを除いたもの。テスト用 */
export function saturateSample(x: number, s: SaturationCoeffs): number {
  const u = Math.max(-1, Math.min(1, x * s.drive));
  return Math.tanh(u * SHAPER_RANGE) * s.makeup;
}

/** ヒスノイズの目標の実効値（振幅）。ノイズの dB はドルビーレベルの正弦波の実効値に対する比 */
export function hissRms(noiseDb: number, trimDb = 0): number {
  return (TAPE_REF_PEAK / Math.SQRT2) * 10 ** ((noiseDb + trimDb) / 20);
}

/** ヒスノイズの高域の持ち上げ（再生イコライザーの時定数が大きい Type I ほど高域のノイズが多い） */
export function hissTiltDb(t: TapePreset): number {
  return t.type === "I" ? 6 : 4;
}

// ---- ワウ・フラッター ----

/** 再生速度のゆらぎの成分 [周波数 Hz, 振幅の比] */
interface Component {
  hz: number;
  amp: number;
  phase: number;
}

/** 再現できる乱数（同じ種なら同じ揺れ） */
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

/** 揺れの一周期（秒）。すべての成分がこの間に整数回まわり、継ぎ目なく繰り返せる */
export const WOW_LOOP_SEC = 32;
/** 揺れの波形のサンプルレート（低い周波数しか含まないので低くてよい） */
export const WOW_SAMPLE_RATE = 3000;

/**
 * 速度のゆらぎの成分を作る。ワウ（0.3〜3 Hz、リールやキャプスタンの回転むら）が大半で、
 * フラッター（4〜16 Hz）が少し。ゆらぎ全体の実効値が 1 になるよう正規化する。
 */
export function wowComponents(seed = 1): Component[] {
  const rnd = mulberry32(seed);
  const comps: Component[] = [];
  const add = (hz: number, amp: number) => {
    const k = Math.max(1, Math.round(hz * WOW_LOOP_SEC)); // 一周期に整数回
    comps.push({ hz: k / WOW_LOOP_SEC, amp, phase: rnd() * 2 * Math.PI });
  };
  add(0.55, 1.0); // キャプスタンとリールの主な回転むら
  for (let i = 0; i < 10; i++) add(0.3 + rnd() * 2.7, 0.25 + rnd() * 0.3); // 不規則なワウ
  add(8.5, 0.35); // ピンチローラーなどのフラッター
  for (let i = 0; i < 8; i++) add(4 + rnd() * 12, 0.08 + rnd() * 0.12); // 不規則なフラッター
  const rms = Math.sqrt(comps.reduce((s, c) => s + (c.amp * c.amp) / 2, 0));
  return comps.map((c) => ({ ...c, amp: c.amp / rms }));
}

/**
 * 遅延時間の揺れの波形（秒、ゆらぎの実効値 1 = 100% あたり）。
 * 遅延時間 d(t) の傾きが速度のゆらぎになるので、成分ごとに積分した形で作る。
 * ゆらぎの実効値を w（例: 0.001 = 0.1%）にするには、この波形に w を掛ける。
 */
export function wowDelayCurve(seed = 1, sampleRate = WOW_SAMPLE_RATE, seconds = WOW_LOOP_SEC): Float32Array<ArrayBuffer> {
  const comps = wowComponents(seed);
  const n = Math.round(sampleRate * seconds);
  const out = new Float32Array(n);
  for (const c of comps) {
    const w = 2 * Math.PI * c.hz;
    const k = c.amp / w;
    for (let i = 0; i < n; i++) out[i]! -= k * Math.cos(w * (i / sampleRate) + c.phase);
  }
  return out;
}
