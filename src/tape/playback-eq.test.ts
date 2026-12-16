import { describe, expect, it } from "vitest";
import { EQ_TAU_SEC, eqMismatch, eqMismatchDb, eqMismatchIir, playPositionOf } from "./playback-eq";
import { DEFAULT_SETTINGS, sanitize } from "./settings";

/** IIR の係数の周波数特性（dB） */
function iirDb(c: { feedforward: number[]; feedback: number[] }, f: number, fs: number): number {
  const w = (2 * Math.PI * f) / fs;
  const mag = (k: number[]) => Math.hypot(k[0]! + k[1]! * Math.cos(w), -k[1]! * Math.sin(w));
  return 20 * Math.log10(mag(c.feedforward) / mag(c.feedback));
}

describe("再生イコライザーの食い違い", () => {
  it("録音と同じポジションなら食い違いはない", () => {
    expect(eqMismatch("II", "same")).toBeNull();
    expect(playPositionOf("II", "same")).toBe("II");
  });

  it("CrO2 と METAL は同じ 70 µs なので、入れ替えても食い違わない", () => {
    expect(eqMismatch("II", "IV")).toBeNull();
    expect(eqMismatch("IV", "II")).toBeNull();
  });

  it("70 µs で録って 120 µs で再生すると高域が上がり、逆は下がる（最大 ±4.7 dB）", () => {
    const bright = eqMismatch("II", "I")!;
    const dull = eqMismatch("I", "IV")!;
    expect(eqMismatchDb(20, bright.tauRec, bright.tauPlay)).toBeCloseTo(0, 1);
    expect(eqMismatchDb(1e6, bright.tauRec, bright.tauPlay)).toBeCloseTo(20 * Math.log10(120 / 70), 1);
    expect(eqMismatchDb(10000, bright.tauRec, bright.tauPlay)).toBeGreaterThan(3.5);
    expect(eqMismatchDb(10000, dull.tauRec, dull.tauPlay)).toBeLessThan(-3.5);
  });

  it("IIR の係数は、アナログの特性に可聴域でほぼ一致する", () => {
    const fs = 48000;
    const c = eqMismatchIir(EQ_TAU_SEC.II, EQ_TAU_SEC.I, fs);
    for (const f of [100, 1000, 3000, 10000]) {
      expect(iirDb(c, f, fs)).toBeCloseTo(eqMismatchDb(f, EQ_TAU_SEC.II, EQ_TAU_SEC.I), 0);
    }
    expect(iirDb(c, 1, fs)).toBeCloseTo(0, 3);
  });

  it("設定は保存・読み込みで保たれ、壊れた値は「録音と同じ」に戻る", () => {
    expect(sanitize({ ...DEFAULT_SETTINGS, playPosition: "I" }).playPosition).toBe("I");
    expect(sanitize({ ...DEFAULT_SETTINGS, playPosition: "x" }).playPosition).toBe("same");
  });
});
