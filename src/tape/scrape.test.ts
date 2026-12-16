import { describe, expect, it } from "vitest";
import { SCRAPE_DELAY_RMS_PER_UNIT, curveRms, scrapeDelayCurve, scrapeNoiseToSignalDb } from "./scrape";

const SR = 48000;
const curve = scrapeDelayCurve(SR);

describe("スクレープフラッター", () => {
  it("速度のゆらぎ（遅延の傾き）の実効値が 1", () => {
    let s = 0;
    for (let i = 1; i < curve.length; i++) s += ((curve[i]! - curve[i - 1]!) * SR) ** 2;
    expect(Math.sqrt(s / (curve.length - 1))).toBeCloseTo(1, 2);
  });

  it("遅延時間の実効値が表示用の定数と合う（±5%）", () => {
    expect(curveRms(curve) / SCRAPE_DELAY_RMS_PER_UNIT).toBeGreaterThan(0.95);
    expect(curveRms(curve) / SCRAPE_DELAY_RMS_PER_UNIT).toBeLessThan(1.05);
  });

  it("サンプルレートが違っても遅延時間の実効値はほぼ同じ", () => {
    const r = curveRms(scrapeDelayCurve(96000, 2)) / curveRms(scrapeDelayCurve(SR, 2));
    expect(r).toBeGreaterThan(0.9);
    expect(r).toBeLessThan(1.1);
  });

  it("ゆっくりした漂いがない（1 秒ごとの平均がほぼ 0）", () => {
    for (let s = 0; s < 4; s++) {
      let m = 0;
      for (let i = s * SR; i < (s + 1) * SR; i++) m += curve[i]!;
      expect(Math.abs(m / SR)).toBeLessThan(SCRAPE_DELAY_RMS_PER_UNIT * 0.1);
    }
  });

  it("ノイズは周波数に比例する（10 kHz は 1 kHz より 20 dB 多い）", () => {
    expect(scrapeNoiseToSignalDb(0.2, 10000) - scrapeNoiseToSignalDb(0.2, 1000)).toBeCloseTo(20, 6);
  });

  it("同じ種なら同じ揺れ", () => {
    expect(scrapeDelayCurve(SR, 0.1, 5)).toEqual(scrapeDelayCurve(SR, 0.1, 5));
  });
});
