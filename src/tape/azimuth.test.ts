import { describe, expect, it } from "vitest";
import {
  SiTable,
  azimuthLatency,
  azimuthTaps,
  AZIMUTH_LIMIT_ARCMIN,
  siMaxX,
  azimuthGeometry,
  azimuthKernel,
  azimuthLossDb,
  firPhaseDelay,
  firMagnitude,
  wander,
  WANDER_COMPONENTS,
} from "./azimuth";

const SR = 48000;
const TAPS = azimuthTaps(SR);
const si = new SiTable(siMaxX(azimuthTaps(192000)));
const kernel = (arcmin: number, side: 1 | -1 = 1, sr = SR) => {
  const g = azimuthGeometry(arcmin);
  const h = new Float64Array(azimuthTaps(sr));
  azimuthKernel(h, g.widthSec * sr, (side * g.interchannelSec * sr) / 2, si);
  return h;
};
const db = (x: number) => 20 * Math.log10(x);

describe("正弦積分の表", () => {
  it("既知の値", () => {
    expect(si.si(0)).toBe(0);
    expect(si.si(Math.PI)).toBeCloseTo(1.851937, 5); // Si(π)
    expect(si.si(-1)).toBeCloseTo(-0.946083, 5);
    expect(si.si(1e6)).toBeCloseTo(Math.PI / 2, 5);
  });
});

describe("幾何", () => {
  it("10′ のずれ: 平均の幅 約36.7 µs、左右の時間差 約55 µs", () => {
    const g = azimuthGeometry(10);
    expect(g.widthSec * 1e6).toBeCloseTo(36.65, 1);
    expect(g.interchannelSec * 1e6).toBeCloseTo(54.97, 1);
  });
  it("30′ のずれでは 9 kHz 付近に谷ができる", () => {
    expect(azimuthLossDb(30, 9090)).toBeLessThan(-40);
  });
  it("符号を変えると時間差の向きが逆になり、減衰は同じ", () => {
    expect(azimuthGeometry(-8).interchannelSec).toBeCloseTo(-azimuthGeometry(8).interchannelSec, 12);
    expect(azimuthLossDb(-8, 10000)).toBeCloseTo(azimuthLossDb(8, 10000), 12);
  });
});

describe("FIR", () => {
  it("0′ では中央のタップだけ（遅延のみ、加工なし）", () => {
    const h = kernel(0);
    h.forEach((v, i) => expect(v).toBeCloseTo(i === azimuthLatency(SR) ? 1 : 0, 9));
  });

  it("直流の利得は 1", () => {
    expect(firMagnitude(kernel(20), 0, SR)).toBeCloseTo(1, 9);
  });

  it.each([5, 10, 20, 30])("%s′: 振幅特性が理論値（sinc）に近い（15 kHz まで ±0.5 dB、-12 dB より深い谷の付近を除く）", (arcmin) => {
    const h = kernel(arcmin);
    for (let f = 500; f <= 15000; f += 500) {
      const theory = azimuthLossDb(arcmin, f);
      if (theory < -12) continue;
      expect(Math.abs(db(firMagnitude(h, f, SR)) - theory)).toBeLessThan(0.5);
    }
  });

  it("左右の時間差が理論値どおり", () => {
    const arcmin = 20;
    const diff = firPhaseDelay(kernel(arcmin, 1), 200, SR) - firPhaseDelay(kernel(arcmin, -1), 200, SR);
    // 1 µs（0.05 サンプル）以内
    expect(Math.abs(diff / SR - azimuthGeometry(arcmin).interchannelSec)).toBeLessThan(1e-6);
  });

  it("上限のずれ（80′）でもカーネルが窓に収まる", () => {
    const h = kernel(AZIMUTH_LIMIT_ARCMIN);
    const edge = Math.max(Math.abs(h[0]!), Math.abs(h[TAPS - 1]!));
    expect(edge).toBeLessThan(1e-3);
  });

  it("上限のずれ（80′）でも左右の時間差が理論値どおり", () => {
    const a = AZIMUTH_LIMIT_ARCMIN;
    const diff = firPhaseDelay(kernel(a, 1), 200, SR) - firPhaseDelay(kernel(a, -1), 200, SR);
    expect(Math.abs(diff / SR - azimuthGeometry(a).interchannelSec)).toBeLessThan(2e-6);
  });

  it("タップ数はサンプルレートに比例する（奇数、約 1.5 ms）", () => {
    expect(azimuthTaps(48000)).toBe(73);
    expect(azimuthTaps(44100)).toBe(67);
    expect(azimuthTaps(192000)).toBe(289);
  });

  it.each([44100, 96000, 176400, 192000])("%s Hz でも 10 kHz の減衰が理論値に近い（20′、±0.5 dB）", (sr) => {
    expect(Math.abs(db(firMagnitude(kernel(20, 1, sr), 10000, sr)) - azimuthLossDb(20, 10000))).toBeLessThan(0.5);
  });
});

describe("揺れ", () => {
  it("実効値がおよそ 1", () => {
    const phases = WANDER_COMPONENTS.map((_, i) => i);
    let s = 0;
    const n = 200000;
    for (let i = 0; i < n; i++) s += wander(i * 0.01, phases) ** 2;
    expect(Math.sqrt(s / n)).toBeCloseTo(1, 1);
  });
});
