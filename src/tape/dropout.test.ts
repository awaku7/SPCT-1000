import { describe, expect, it } from "vitest";
import { dropoutCutoffHz, dropoutShape, onePoleCoeff, spacingLossDb, twoPoleMagnitude } from "./dropout";

const db = (x: number) => 20 * Math.log10(x);

describe("スペーシングロス", () => {
  it("1 µm 浮くと 10 kHz で約 11.5 dB 落ちる（54.6·d/λ、λ = 4.76 µm）", () => {
    expect(spacingLossDb(1, 10000)).toBeCloseTo(11.46, 2);
  });
  it("周波数と浮き量に比例する", () => {
    expect(spacingLossDb(2, 5000)).toBeCloseTo(spacingLossDb(1, 10000), 10);
  });
});

describe("1次ローパス2段の近似", () => {
  it.each([0.3, 1, 2, 5])("%s µm: 10 kHz での減衰がスペーシングロスと一致する", (d) => {
    expect(-db(twoPoleMagnitude(dropoutCutoffHz(d), 10000))).toBeCloseTo(spacingLossDb(d, 10000), 6);
  });
  it("低域はあまり落ちない（2 µm で 300 Hz の減衰 0.5 dB 未満）", () => {
    expect(-db(twoPoleMagnitude(dropoutCutoffHz(2), 300))).toBeLessThan(0.5);
  });
  it("浮きがなければ素通し", () => {
    expect(dropoutCutoffHz(0)).toBe(Number.POSITIVE_INFINITY);
    expect(onePoleCoeff(dropoutCutoffHz(0), 48000)).toBe(1);
  });
});

describe("浮き方", () => {
  it("始まりと終わりは 0、真ん中で 1", () => {
    expect(dropoutShape(0)).toBe(0);
    expect(dropoutShape(1)).toBe(0);
    expect(dropoutShape(0.5)).toBeCloseTo(1, 12);
  });
});
