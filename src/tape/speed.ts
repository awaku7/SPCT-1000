/**
 * デッキの走行系による速度むら（純粋関数）。どれも遅延時間を揺らして表す（速度のずれ = 遅延時間の傾き）。
 *
 *   - ピンチローラーの劣化: ローラーの偏心や平らになった部分で、ローラー 1 回転ごとに規則正しく揺れる
 *   - 速度の漂い: 電池電圧やテープを送る力の変化で、数秒〜数十秒かけてゆっくり上下する
 *   - リールに連動したワウ: リールの回転（巻き径で変わる）に合わせて揺れる。周期がテープの位置で変わる
 *
 * 量はいずれも速度のずれの実効値（%）。寸法は一般的なカセットの値、揺れの形と量は推定・演出。
 */
import { TAPE_SPEED_MM_PER_SEC } from "./azimuth";

// ---- ピンチローラー ----

/** ピンチローラーの直径（mm）。一般的な値 */
export const PINCH_ROLLER_DIAMETER_MM = 12;
/** ローラー 1 回転の周波数（Hz）。約 1.26 Hz */
export const PINCH_ROLLER_HZ = TAPE_SPEED_MM_PER_SEC / (Math.PI * PINCH_ROLLER_DIAMETER_MM);
/**
 * 遅延時間の揺れの高調波（1 倍、2 倍…の振幅）。偏心（正弦波）に、平らになった部分による
 * 「コトッ」という短い引っかかり（高調波）を加えた形。推定
 */
export const PINCH_HARMONICS: readonly number[] = [1, 0.35, 0.18, 0.1, 0.06];

/** 高調波を持つ周期的な遅延の揺れで、速度のずれの実効値が pct（%）になる、基本波の遅延の振幅（秒） */
export function periodicDelayAmplitude(pct: number, hz: number, harmonics: readonly number[]): number {
  // 遅延 a_k·sin(2πkft) の傾き（速度のずれ）は 2πkf·a_k·cos(...)。実効値は振幅/√2 を電力で足す
  let p = 0;
  harmonics.forEach((a, i) => {
    const k = i + 1;
    p += (2 * Math.PI * k * hz * a) ** 2 / 2;
  });
  return pct / 100 / Math.sqrt(p);
}

// ---- リール ----

/** リールのハブの半径（mm）。一般的な値 */
export const REEL_HUB_RADIUS_MM = 11;
/** テープの厚さ（µm）。C60 の一般的な値 */
export const TAPE_THICKNESS_UM = 18;
/** 片面の長さ（秒）。C60 */
export const SIDE_SEC = 30 * 60;
/** 巻き取り側と供給側の揺れの重み（実効値の比）。巻き取り側のすべりの方が大きい。推定 */
export const REEL_WEIGHTS = { takeUp: 0.8, supply: 0.6 } as const;
export const REEL_HARMONICS: readonly number[] = [1, 0.25];

/** テープの位置 pos（0〜1、片面の始め〜終わり）での、供給側と巻き取り側のリールの回転の周波数（Hz） */
export function reelHz(pos: number): { supply: number; takeUp: number } {
  const p = Math.min(1, Math.max(0, pos));
  const r0 = REEL_HUB_RADIUS_MM;
  // 巻かれたテープの断面積 = 長さ × 厚さ
  const area = (TAPE_SPEED_MM_PER_SEC * SIDE_SEC * TAPE_THICKNESS_UM) / 1000 / Math.PI;
  const supplyR = Math.sqrt(r0 * r0 + area * (1 - p));
  const takeUpR = Math.sqrt(r0 * r0 + area * p);
  const hz = (r: number) => TAPE_SPEED_MM_PER_SEC / (2 * Math.PI * r);
  return { supply: hz(supplyR), takeUp: hz(takeUpR) };
}

/**
 * リールに連動したワウの、それぞれのリールの遅延の振幅（秒、基本波）。
 * 2 本の揺れを合わせた速度のずれの実効値が pct（%）になる。
 */
export function reelDelayAmplitudes(pct: number, pos: number): { supply: number; takeUp: number; supplyHz: number; takeUpHz: number } {
  const { supply, takeUp } = reelHz(pos);
  const w = REEL_WEIGHTS;
  const norm = Math.sqrt(w.takeUp ** 2 + w.supply ** 2);
  return {
    supply: periodicDelayAmplitude((pct * w.supply) / norm, supply, REEL_HARMONICS),
    takeUp: periodicDelayAmplitude((pct * w.takeUp) / norm, takeUp, REEL_HARMONICS),
    supplyHz: supply,
    takeUpHz: takeUp,
  };
}

/** 周期的な揺れの遅延の最大値（基本波の振幅あたり）。高調波の振幅の和で上から抑える */
export function harmonicsPeak(harmonics: readonly number[]): number {
  return harmonics.reduce((s, a) => s + Math.abs(a), 0);
}

// ---- 速度の漂い ----

export const DRIFT_LOOP_SEC = 240;
export const DRIFT_SAMPLE_RATE = 200;
/** 漂いの帯域（Hz）。数秒〜数十秒の周期 */
export const DRIFT_BAND_HZ = { low: 0.03, high: 0.3 } as const;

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

/**
 * 速度の漂いの遅延時間の波形（秒、速度のずれの実効値 1 = 100% あたり）。
 * 一周期に整数回まわる正弦波を重ね（つなぎ目が切れない）、速度のずれは周波数に反比例する大きさにする。
 */
export function driftDelayCurve(seed = 7, sampleRate = DRIFT_SAMPLE_RATE, seconds = DRIFT_LOOP_SEC): Float32Array<ArrayBuffer> {
  const rnd = mulberry32(seed);
  const comps: Array<{ hz: number; speed: number; phase: number }> = [];
  const kLow = Math.max(1, Math.ceil(DRIFT_BAND_HZ.low * seconds));
  const kHigh = Math.floor(DRIFT_BAND_HZ.high * seconds);
  for (let k = kLow; k <= kHigh; k++) {
    const hz = k / seconds;
    comps.push({ hz, speed: (0.5 + rnd()) / Math.sqrt(hz), phase: rnd() * 2 * Math.PI });
  }
  const speedRms = Math.sqrt(comps.reduce((s, c) => s + c.speed ** 2 / 2, 0));
  const n = Math.round(seconds * sampleRate);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / sampleRate;
    let d = 0;
    // 速度 s·cos(ωt) の積分（遅延は速度の符号反転の積分）
    for (const c of comps) d -= (c.speed / (2 * Math.PI * c.hz)) * Math.sin(2 * Math.PI * c.hz * t + c.phase);
    out[i] = d / speedRms;
  }
  return out;
}

/** 波形の絶対値の最大 */
export function peakAbs(x: ArrayLike<number>): number {
  let m = 0;
  for (let i = 0; i < x.length; i++) m = Math.max(m, Math.abs(x[i]!));
  return m;
}
