import { describe, expect, it } from "vitest";
import { DolbyChannel, dolbyBoostDb, type DolbyMode } from "./dolby";

const SR = 48000;
const REF = 0.3;

/** 正弦波を通して、後半の振幅の比（dB）を返す */
function gainDb(mode: DolbyMode, hz: number, levelDb: number): number {
  const ch = new DolbyChannel(SR, REF);
  const n = SR;
  const x = new Float64Array(n);
  const amp = REF * 10 ** (levelDb / 20);
  for (let i = 0; i < n; i++) x[i] = amp * Math.sin((2 * Math.PI * hz * i) / SR);
  const y = new Float64Array(n);
  ch.process(x, y, mode);
  let px = 0;
  let py = 0;
  for (let i = n / 2; i < n; i++) {
    px += x[i]! ** 2;
    py += y[i]! ** 2;
  }
  return 10 * Math.log10(py / px);
}

describe("間違えたドルビー", () => {
  it("持ち上げ量: ドルビーレベルで 0、−40 dB 以下で 10 dB", () => {
    expect(dolbyBoostDb(0)).toBe(0);
    expect(dolbyBoostDb(-20)).toBe(5);
    expect(dolbyBoostDb(-60)).toBe(10);
  });

  it("オフは素通し", () => {
    expect(gainDb("off", 8000, -30)).toBeCloseTo(0, 6);
  });

  it("エンコードだけ: 小さい高域ほど持ち上がり、大きい音や低域はあまり変わらない", () => {
    const quiet = gainDb("encodeOnly", 8000, -40);
    const loud = gainDb("encodeOnly", 8000, 0);
    expect(quiet).toBeGreaterThan(6);
    expect(loud).toBeLessThan(2);
    expect(Math.abs(gainDb("encodeOnly", 200, -40))).toBeLessThan(1);
  });

  it("デコードだけ: 小さい高域ほど沈む", () => {
    expect(gainDb("decodeOnly", 8000, -40)).toBeLessThan(-6);
    expect(gainDb("decodeOnly", 8000, 0)).toBeGreaterThan(-2);
  });
});
