/**
 * モーターのノイズ（純粋関数）。ポータブル機の DC モーターが、ヘッドやアンプに入り込む音。
 *   - ブラシのノイズ: 整流子の切り替わりごとに出る短いノイズの粒。「ジー」という音
 *   - 回転のうなり: 切り替わりの周波数とその倍音
 *   - ときどき「チリッ」というブラシの火花
 * 周波数や混ぜ方は一般的な傾向からの推定・演出。繰り返して使えるよう、つなぎ目が切れない形で作る。
 */
import { biquadInPlace } from "./scrape";

/** 繰り返しの長さ（秒） */
export const MOTOR_LOOP_SEC = 4;
/** 整流子の切り替わりの周波数（Hz）。約 2400 rpm × 6 回/回転。ループに整数回入るように選ぶ */
export const MOTOR_COMMUTATION_HZ = 240;
/** 回転のむら（切り替わりの間隔の揺れ、割合） */
const SPEED_WOBBLE = 0.01;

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

/** モーターのノイズ（1 チャンネル、実効値 1） */
export function motorNoise(sampleRate: number, seed = 11): Float32Array<ArrayBuffer> {
  const n = Math.round(MOTOR_LOOP_SEC * sampleRate);
  const rnd = mulberry32(seed);
  const x = new Float64Array(n);

  // 切り替わりの位相（回転のむらはループに整数回入る正弦波なので、1 周でちょうど元に戻る）
  const cycles = MOTOR_COMMUTATION_HZ * MOTOR_LOOP_SEC;
  const wobbleHz = 3 / MOTOR_LOOP_SEC;
  const phaseAt = (i: number) => {
    const t = i / sampleRate;
    return (
      cycles * (t / MOTOR_LOOP_SEC) +
      ((SPEED_WOBBLE * MOTOR_COMMUTATION_HZ) / (2 * Math.PI * wobbleHz)) * Math.sin(2 * Math.PI * wobbleHz * t)
    );
  };

  // ブラシのノイズ: 切り替わりごとの短い粒（約 0.4 ms で減衰）
  const brush = new Float64Array(n);
  const decay = Math.exp(-1 / (0.0004 * sampleRate));
  let env = 0;
  let last = Math.floor(phaseAt(0));
  for (let i = 0; i < n; i++) {
    const ph = Math.floor(phaseAt(i));
    if (ph !== last) {
      env = 0.6 + 0.8 * rnd();
      last = ph;
    }
    brush[i] = env * (rnd() * 2 - 1);
    env *= decay;
  }
  // 「ジー」の帯域に絞る（2〜7 kHz）
  for (let pass = 0; pass < 2; pass++) {
    biquadInPlace(brush, "highpass", 2000, sampleRate);
    biquadInPlace(brush, "lowpass", Math.min(7000, sampleRate * 0.45), sampleRate);
  }

  // 回転のうなり（切り替わりの周波数と倍音）
  const whine = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const p = 2 * Math.PI * phaseAt(i);
    whine[i] = Math.sin(p) + 0.5 * Math.sin(2 * p + 1) + 0.25 * Math.sin(3 * p + 2);
  }

  // ときどきの火花（1 ループに数回、1〜3 ms の「チリッ」）
  const sparks = new Float64Array(n);
  const count = 3 + Math.floor(rnd() * 4);
  for (let k = 0; k < count; k++) {
    const at = Math.floor(rnd() * n);
    const len = Math.round((0.001 + 0.002 * rnd()) * sampleRate);
    for (let j = 0; j < len; j++) sparks[(at + j) % n]! += (rnd() * 2 - 1) * (1 - j / len) * 6;
  }
  biquadInPlace(sparks, "highpass", 1500, sampleRate);

  const rms = (a: Float64Array) => Math.sqrt(a.reduce((s, v) => s + v * v, 0) / a.length);
  const rb = rms(brush);
  const rw = rms(whine);
  const rs = rms(sparks) || 1;
  // 混ぜ方: ブラシの「ジー」が主、うなりは少し、火花はまれ
  for (let i = 0; i < n; i++) x[i] = (0.85 * brush[i]!) / rb + (0.45 * whine[i]!) / rw + (0.25 * sparks[i]!) / rs;

  // フィルターの立ち上がりで先頭が欠けるので、ループのつなぎ目を短くなじませる
  const fade = Math.round(0.005 * sampleRate);
  for (let i = 0; i < fade; i++) {
    const a = i / fade;
    x[i] = x[i]! * a + x[n - fade + i]! * (1 - a);
  }
  const k = 1 / rms(x);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = x[i]! * k;
  return out;
}
