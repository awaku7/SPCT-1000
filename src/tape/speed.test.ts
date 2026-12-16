import { describe, expect, it } from "vitest";
import {
  DRIFT_SAMPLE_RATE,
  PINCH_HARMONICS,
  PINCH_ROLLER_HZ,
  driftDelayCurve,
  periodicDelayAmplitude,
  reelDelayAmplitudes,
  reelHz,
} from "./speed";

/** 遅延の波形から、速度のずれ（傾き）の実効値を求める */
function speedRms(d: ArrayLike<number>, sr: number): number {
  let s = 0;
  for (let i = 1; i < d.length; i++) s += ((d[i]! - d[i - 1]!) * sr) ** 2;
  return Math.sqrt(s / (d.length - 1));
}

describe("ピンチローラー", () => {
  it("ローラー 1 回転は約 1.26 Hz", () => {
    expect(PINCH_ROLLER_HZ).toBeCloseTo(1.263, 2);
  });

  it("遅延の振幅から作った揺れの速度のずれの実効値が指定どおり", () => {
    const sr = 2000;
    const a = periodicDelayAmplitude(0.3, PINCH_ROLLER_HZ, PINCH_HARMONICS);
    const n = Math.round(sr / PINCH_ROLLER_HZ) * 20;
    const d = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      PINCH_HARMONICS.forEach((h, k) => (d[i]! += a * h * Math.sin(2 * Math.PI * (k + 1) * PINCH_ROLLER_HZ * t)));
    }
    expect(speedRms(d, sr) * 100).toBeCloseTo(0.3, 2);
  });
});

describe("リール", () => {
  it("片面の始めは供給側が大きく巻かれていて遅く回り、終わりで入れ替わる", () => {
    const a = reelHz(0);
    const b = reelHz(1);
    expect(a.supply).toBeLessThan(a.takeUp);
    expect(b.supply).toBeCloseTo(a.takeUp, 6);
    expect(b.takeUp).toBeCloseTo(a.supply, 6);
  });

  it("回転は 0.3〜0.7 Hz の範囲（C60）", () => {
    const a = reelHz(0);
    expect(a.supply).toBeGreaterThan(0.28);
    expect(a.supply).toBeLessThan(0.34);
    expect(a.takeUp).toBeGreaterThan(0.65);
    expect(a.takeUp).toBeLessThan(0.72);
  });

  it("2 本のリールを合わせた速度のずれの実効値が指定どおり", () => {
    const r = reelDelayAmplitudes(0.2, 0.3);
    const v = (amp: number, hz: number) => (2 * Math.PI * hz * amp) ** 2 * (1 + (2 * 0.25) ** 2) / 2;
    expect(Math.sqrt(v(r.supply, r.supplyHz) + v(r.takeUp, r.takeUpHz)) * 100).toBeCloseTo(0.2, 4);
  });
});

describe("速度の漂い", () => {
  const curve = driftDelayCurve();

  it("速度のずれの実効値が 1", () => {
    expect(speedRms(curve, DRIFT_SAMPLE_RATE)).toBeCloseTo(1, 2);
  });

  it("つなぎ目で切れない（最後と最初の差が隣どうしの差と同じくらい）", () => {
    const jump = Math.abs(curve[0]! - curve[curve.length - 1]!);
    let maxStep = 0;
    for (let i = 1; i < curve.length; i++) maxStep = Math.max(maxStep, Math.abs(curve[i]! - curve[i - 1]!));
    expect(jump).toBeLessThanOrEqual(maxStep * 1.01);
  });

  it("同じ種なら同じ波形", () => {
    expect(driftDelayCurve(3, 50, 40)).toEqual(driftDelayCurve(3, 50, 40));
  });
});
