import { describe, expect, it } from "vitest";
import { MAX_BIAS_OFFSET_DB, biasEffect, biasOffsetDb, positionOf, withBias } from "./bias";
import { findPreset } from "./presets";
import { DECK_PRESETS, DEFAULT_SETTINGS, sanitize } from "./settings";

describe("バイアスのずれ", () => {
  it("自動のポジションでは、つまみの分だけずれる", () => {
    expect(biasOffsetDb("II", "auto", 0)).toBe(0);
    expect(biasOffsetDb("II", "auto", -1.2)).toBeCloseTo(-1.2);
    expect(positionOf("IV", "auto")).toBe("IV");
  });

  it("強いバイアスが要るテープを弱いポジションで録ると浅く、逆は深くなる", () => {
    expect(biasOffsetDb("II", "I", 0)).toBeLessThan(0);
    expect(biasOffsetDb("I", "II", 0)).toBeGreaterThan(0);
    expect(biasOffsetDb("IV", "I", 0)).toBeLessThan(biasOffsetDb("II", "I", 0));
    expect(positionOf("IV", "I")).toBe("I");
  });

  it("ずれの合計は上限で止まる", () => {
    expect(biasOffsetDb("IV", "I", -3)).toBe(-MAX_BIAS_OFFSET_DB);
    expect(biasOffsetDb("I", "IV", 3)).toBe(MAX_BIAS_OFFSET_DB);
  });

  it("浅いと高域が上がって歪みやすく、深いと高域が落ちて高域の余裕が減る", () => {
    const under = biasEffect(-1);
    const over = biasEffect(1);
    expect(under.hfShelfDb).toBeGreaterThan(0);
    expect(under.mol400Db).toBeLessThan(0);
    expect(under.sol10kDb).toBeGreaterThan(0);
    expect(under.modNoiseDb).toBeGreaterThan(0);
    expect(over.hfShelfDb).toBeLessThan(0);
    expect(over.sol10kDb).toBeLessThan(0);
    // MOL400 は最適の少し上で頭打ちになり、深すぎると下がる
    expect(over.mol400Db).toBeGreaterThan(0);
    expect(biasEffect(4).mol400Db).toBeLessThan(0);
  });

  it("ずれが 0 なら特性は変わらない", () => {
    const t = findPreset("tdk-sa");
    expect(withBias(t, 0)).toBe(t);
    expect(biasEffect(0).hfShelfDb === 0 && biasEffect(0).sol10kDb === 0).toBe(true);
  });

  it("設定は保存・読み込みで保たれ、壊れた値は既定値に戻る", () => {
    const s = sanitize({ ...DEFAULT_SETTINGS, biasDb: -1.5, tapePosition: "IV" });
    expect(s.biasDb).toBe(-1.5);
    expect(s.tapePosition).toBe("IV");
    const bad = sanitize({ ...DEFAULT_SETTINGS, biasDb: 99, tapePosition: "VHS" });
    expect(bad.biasDb).toBe(3);
    expect(bad.tapePosition).toBe("auto");
  });

  it("高級デッキは最適、安物ポータブルは浅くずれている", () => {
    expect(DECK_PRESETS.find((d) => d.id === "hifi")!.values.biasDb).toBe(0);
    expect(DECK_PRESETS.find((d) => d.id === "cheap")!.values.biasDb).toBeLessThan(0);
  });
});
