import { describe, expect, it } from "vitest";
import { MOTOR_COMMUTATION_HZ, motorNoise } from "./motor";

const SR = 48000;
const x = motorNoise(SR);

/** 周波数 hz の成分の振幅 */
function amplitudeAt(d: ArrayLike<number>, hz: number): number {
  let re = 0;
  let im = 0;
  for (let i = 0; i < d.length; i++) {
    const w = (2 * Math.PI * hz * i) / SR;
    re += d[i]! * Math.cos(w);
    im += d[i]! * Math.sin(w);
  }
  return (2 * Math.hypot(re, im)) / d.length;
}

describe("モーターのノイズ", () => {
  it("実効値が 1", () => {
    const r = Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length);
    expect(r).toBeCloseTo(1, 3);
  });

  it("回転のうなり（切り替わりの周波数）の成分を持つ", () => {
    const at = amplitudeAt(x, MOTOR_COMMUTATION_HZ);
    const off = amplitudeAt(x, MOTOR_COMMUTATION_HZ * 1.37);
    expect(at).toBeGreaterThan(off * 5);
  });

  it("同じ種なら同じ音", () => {
    expect(motorNoise(8000, 3)).toEqual(motorNoise(8000, 3));
  });
});
