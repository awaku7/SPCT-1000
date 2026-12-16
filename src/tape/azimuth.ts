/**
 * ヘッドアジマス（再生ヘッドの傾き）のずれのモデル（純粋関数）。AudioWorklet からも使う。
 *
 * ヘッドのギャップがトラックに対して角度 θ だけ傾くと、
 *   - トラックの幅 w の両端を、時間 T = w·tanθ / v だけずれて読む。ギャップに沿って平均するので、
 *     周波数特性は |sin(πfT) / (πfT)|（高域が落ち、ある周波数で谷になる）
 *   - 左右のトラックの中心は d 離れているので、左右の間に Δ = d·tanθ / v の時間差ができる
 * どちらも幅 T の矩形の平均と、Δ/2 ずつの逆向きの遅延で表せる。
 * 帯域制限したまま小数サンプルで扱うため、矩形と sinc を畳み込んだ FIR（窓付き）で実装する。
 *
 * カセットの寸法: 各チャンネルのトラック幅 0.6 mm、左右の間隔 0.3 mm（中心間 0.9 mm）、
 * テープ速度 47.625 mm/s（出典: Wikipedia「Cassette tape」）。
 */

export const TRACK_WIDTH_MM = 0.6;
export const TRACK_PITCH_MM = 0.9;
export const TAPE_SPEED_MM_PER_SEC = 47.625;

/**
 * FIR のタップ数（奇数）。時間にして約 1.5 ms の長さを保つよう、サンプルレートに比例させる
 * （48 kHz で 73、192 kHz で 289）。揺れを大きくしたとき（最大 ±80′）でも、
 * 左右のずれと高域の落ち方が窓に収まる長さ。中央のタップまでの遅延が、この段の固定の遅れになる。
 */
export function azimuthTaps(sampleRate: number): number {
  const n = Math.ceil((72 * sampleRate) / 48000);
  return n % 2 === 1 ? n : n + 1;
}

/** この段の固定の遅れ（サンプル） */
export function azimuthLatency(sampleRate: number): number {
  return (azimuthTaps(sampleRate) - 1) / 2;
}

const ARCMIN_TO_RAD = Math.PI / (180 * 60);

export interface AzimuthGeometry {
  /** 矩形の平均の幅（秒、0 以上） */
  widthSec: number;
  /** 左右の時間差（秒、符号付き。正なら L が遅れる） */
  interchannelSec: number;
}

export function azimuthGeometry(arcmin: number): AzimuthGeometry {
  const t = Math.tan(arcmin * ARCMIN_TO_RAD);
  return {
    widthSec: Math.abs((TRACK_WIDTH_MM * t) / TAPE_SPEED_MM_PER_SEC),
    interchannelSec: (TRACK_PITCH_MM * t) / TAPE_SPEED_MM_PER_SEC,
  };
}

/** 理論上の高域の減衰（dB、0 以下）。表示とテスト用 */
export function azimuthLossDb(arcmin: number, hz: number): number {
  const x = Math.PI * hz * azimuthGeometry(arcmin).widthSec;
  if (x < 1e-9) return 0;
  return 20 * Math.log10(Math.max(1e-6, Math.abs(Math.sin(x) / x)));
}

/** 正弦積分 Si(x) = ∫₀ˣ sin(t)/t dt の表（シンプソン則で作る）。奇関数なので x ≥ 0 だけ持つ */
export class SiTable {
  private readonly table: Float64Array;
  private readonly step: number;

  constructor(maxX: number, step = 0.004) {
    this.step = step;
    const n = Math.ceil(maxX / step) + 2;
    this.table = new Float64Array(n);
    const f = (t: number) => (t === 0 ? 1 : Math.sin(t) / t);
    let acc = 0;
    for (let i = 1; i < n; i++) {
      const a = (i - 1) * step;
      const b = i * step;
      acc += ((b - a) / 6) * (f(a) + 4 * f((a + b) / 2) + f(b));
      this.table[i] = acc;
    }
  }

  si(x: number): number {
    const ax = Math.abs(x);
    const p = ax / this.step;
    const i = Math.floor(p);
    let v: number;
    if (i + 1 >= this.table.length) {
      // 表の外は漸近形 π/2 - cos(x)/x
      v = Math.PI / 2 - Math.cos(ax) / ax;
    } else {
      const fr = p - i;
      v = this.table[i]! * (1 - fr) + this.table[i + 1]! * fr;
    }
    return x < 0 ? -v : v;
  }
}

/** Blackman 窓（0〜1 の位置で評価。範囲外は 0） */
export function blackman(pos: number): number {
  if (pos <= 0 || pos >= 1) return 0;
  const a = 2 * Math.PI * pos;
  return 0.42 - 0.5 * Math.cos(a) + 0.08 * Math.cos(2 * a);
}

/** カーネルの計算に必要な Si の範囲 */
export function siMaxX(taps: number): number {
  return Math.PI * (taps * 1.5 + 16);
}

/**
 * 幅 widthSamples の矩形の平均を、中心から offsetSamples だけ遅らせた位置で行う FIR を out に書く。
 * 窓もカーネルの中心に合わせてずらす（ずらさないと遅延が中央側へ引っ張られる）。
 * 直流の利得は 1 に正規化する。
 */
export function azimuthKernel(out: Float64Array | Float32Array, widthSamples: number, offsetSamples: number, si: SiTable): void {
  const n = out.length;
  const center = (n - 1) / 2 + offsetSamples;
  let sum = 0;
  for (let k = 0; k < n; k++) {
    const u = k - center;
    let h: number;
    if (widthSamples < 1e-4) {
      h = Math.abs(u) < 1e-12 ? 1 : Math.sin(Math.PI * u) / (Math.PI * u);
    } else {
      // (1/W) ∫_{u-W/2}^{u+W/2} sinc(s) ds = (Si(π(u+W/2)) - Si(π(u-W/2))) / (π W)
      const h2 = widthSamples / 2;
      h = (si.si(Math.PI * (u + h2)) - si.si(Math.PI * (u - h2))) / (Math.PI * widthSamples);
    }
    h *= blackman((k - offsetSamples + 1) / (n + 1));
    out[k] = h;
    sum += h;
  }
  for (let k = 0; k < n; k++) out[k] = out[k]! / sum;
}

/** FIR の振幅特性（テスト用） */
export function firMagnitude(h: ArrayLike<number>, hz: number, sampleRate: number): number {
  const w = (2 * Math.PI * hz) / sampleRate;
  let re = 0;
  let im = 0;
  for (let k = 0; k < h.length; k++) {
    re += h[k]! * Math.cos(w * k);
    im -= h[k]! * Math.sin(w * k);
  }
  return Math.hypot(re, im);
}

/** FIR の位相遅延（サンプル、テスト用）。低い周波数で測れば群遅延とほぼ一致する */
export function firPhaseDelay(h: ArrayLike<number>, hz: number, sampleRate: number): number {
  const w = (2 * Math.PI * hz) / sampleRate;
  let re = 0;
  let im = 0;
  for (let k = 0; k < h.length; k++) {
    re += h[k]! * Math.cos(w * k);
    im -= h[k]! * Math.sin(w * k);
  }
  return -Math.atan2(im, re) / w;
}

/** 揺れを含めたずれの上限（分）。これを超えないように抑える */
export const AZIMUTH_LIMIT_ARCMIN = 80;

// ---- アジマスの揺れ（ハーフの中でテープが傾きながら走る） ----

/** 揺れの成分（Hz）。互いに無理数比に近い組み合わせで、周期的に聞こえないようにする */
export const WANDER_COMPONENTS: ReadonlyArray<[number, number]> = [
  [0.13, 1.0],
  [0.37, 0.7],
  [0.71, 0.5],
  [1.31, 0.35],
  [2.9, 0.2],
];
const WANDER_RMS = Math.sqrt(WANDER_COMPONENTS.reduce((s, [, a]) => s + (a * a) / 2, 0));

/** 時刻 t（秒）の揺れ。実効値 1 に正規化 */
export function wander(t: number, phases: ArrayLike<number>): number {
  let v = 0;
  for (let i = 0; i < WANDER_COMPONENTS.length; i++) {
    const [hz, a] = WANDER_COMPONENTS[i]!;
    v += a * Math.sin(2 * Math.PI * hz * t + phases[i]!);
  }
  return v / WANDER_RMS;
}
