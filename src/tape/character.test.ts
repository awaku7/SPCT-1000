import { describe, expect, it } from "vitest";
import { baseHissDb, totalHissDb, withCharacter } from "./character";
import { modelSol10kDb, saturationCoeffs } from "./model";
import { TAPE_PRESETS, findPreset } from "./presets";

describe("種類ごとのキャラクター", () => {
  it("強調 0 なら実測値（と推定値）のまま", () => {
    for (const t of TAPE_PRESETS) {
      const c = withCharacter(t, 0);
      expect(c.hfCutoffHz).toBeCloseTo(t.hfCutoffHz, 6);
      expect(c.sol10kDb).toBe(t.sol10kDb);
      expect(c.modNoiseOffsetDb).toBe(t.modNoiseOffsetDb);
    }
    expect(baseHissDb("I", 0)).toBe(Number.NEGATIVE_INFINITY);
  });

  const ur = findPreset("maxell-ur");
  const sa = findPreset("tdk-sa");
  const es = findPreset("sony-metal-es");

  it("強調 100%: 高域の落ち始めはノーマル < クロム < メタル", () => {
    expect(withCharacter(ur, 1).hfCutoffHz).toBeLessThan(withCharacter(sa, 1).hfCutoffHz);
    expect(withCharacter(sa, 1).hfCutoffHz).toBeLessThan(withCharacter(es, 1).hfCutoffHz);
  });

  it("強調 100%: 高域の余裕はメタルが最大、クロムとの差が広がる", () => {
    const sol = (t: typeof ur, e: number) => modelSol10kDb(saturationCoeffs(withCharacter(t, e)));
    expect(sol(es, 1)).toBeGreaterThan(sol(sa, 1));
    expect(sol(es, 1)).toBeGreaterThan(sol(ur, 1));
    expect(sol(es, 1) - sol(sa, 1)).toBeGreaterThan(sol(es, 0) - sol(sa, 0));
  });

  it("強調 100%: ノイズはノーマルが一番多く、クロムとの差が広がる", () => {
    const d1 = totalHissDb(ur, 1) - totalHissDb(sa, 1);
    const d0 = totalHissDb(ur, 0) - totalHissDb(sa, 0);
    expect(totalHissDb(ur, 1)).toBeGreaterThan(totalHissDb(sa, 1));
    expect(totalHissDb(ur, 1)).toBeGreaterThan(totalHissDb(es, 1));
    expect(d1).toBeGreaterThan(d0 + 3);
  });

  it("種類ごとのヒスは強調の度合いに比例（50% で -6 dB）", () => {
    expect(baseHissDb("II", 0.5) - baseHissDb("II", 1)).toBeCloseTo(-6.02, 2);
  });
});
