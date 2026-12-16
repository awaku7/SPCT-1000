import { describe, expect, it } from "vitest";
import {
  emphasizedThd,
  highShelfMagnitude,
  hissRms,
  modelSol10kDb,
  saturateSample,
  saturationCoeffs,
  shaperCurve,
  SHAPER_RANGE,
  TANH_AMPLITUDE_AT_3PCT,
  TAPE_REF_PEAK,
  WOW_LOOP_SEC,
  WOW_SAMPLE_RATE,
  wowComponents,
  wowDelayCurve,
} from "./model";
import { TAPE_PRESETS, eqCornerHz, findPreset } from "./presets";
import { MAX_WOW_FLUTTER_PCT, WOW_BASE_DELAY_SEC } from "./settings";

describe("飽和", () => {
  it.each(TAPE_PRESETS.map((t) => [t.name, t] as const))("%s: MOL400 のレベルで歪みが3%（高域の持ち上げ込み）", (_, t) => {
    const c = saturationCoeffs(t);
    const amp = TAPE_REF_PEAK * 10 ** (t.mol400Db / 20);
    const a = amp * highShelfMagnitude(400, c.hfEmphasisHz, c.hfEmphasisDb) * c.drive * SHAPER_RANGE;
    expect(emphasizedThd(a, c.hfEmphasisDb, c.hfEmphasisHz)).toBeCloseTo(0.03, 4);
  });

  it("持ち上げなしなら tanh だけの歪みと一致する", () => {
    expect(emphasizedThd(TANH_AMPLITUDE_AT_3PCT, 0, 2000)).toBeCloseTo(0.03, 3);
  });

  it("highshelf: 利得を反転すると逆特性、十分高い周波数では指定の利得", () => {
    for (const f of [100, 1000, 5000, 15000]) {
      expect(highShelfMagnitude(f, 2000, 9) * highShelfMagnitude(f, 2000, -9)).toBeCloseTo(1, 10);
    }
    expect(20 * Math.log10(highShelfMagnitude(20000, 1000, 9))).toBeCloseTo(9, 0);
    expect(highShelfMagnitude(20, 2000, 9)).toBeCloseTo(1, 2);
  });

  it("小さい信号はほぼそのまま（利得1、持ち上げを除いた段で）", () => {
    const c = saturationCoeffs(findPreset("tdk-sa"));
    expect(saturateSample(0.001, c) / 0.001).toBeCloseTo(1, 4);
  });

  /** 400 Hz の正弦波を、テープの dB（ドルビーレベル比）で入れたときの歪み */
  const thdAt = (id: string, tapeDb: number) => {
    const c = saturationCoeffs(findPreset(id));
    const amp = TAPE_REF_PEAK * 10 ** (tapeDb / 20);
    const a = amp * highShelfMagnitude(400, c.hfEmphasisHz, c.hfEmphasisDb) * c.drive * SHAPER_RANGE;
    return emphasizedThd(a, c.hfEmphasisDb, c.hfEmphasisHz);
  };

  it("MOL400 が +5 dB 以上のテープは、ドルビーレベルで歪みが 1% 未満", () => {
    for (const t of TAPE_PRESETS.filter((x) => x.mol400Db >= 5)) expect(thdAt(t.id, 0)).toBeLessThan(0.01);
  });

  // ドルビーレベルでの歪みの実測値（Audiochrome）。MOL400 だけから合わせたモデルでも、おおむね合う（実測の 0.7〜1.6 倍。歪みの増え方はテープごとに違い、tanh 1 本では合わせきれない）
  it.each([
    ["maxell-cr", 0.026],
    ["maxell-udxlii", 0.017],
    ["tdk-sa-1974", 0.0095],
    ["hitachi-ex", 0.0085],
    ["tdk-sa", 0.0058],
    ["maxell-xlii", 0.0062],
    ["sony-metal-es", 0.005],
  ] as const)("%s: ドルビーレベルでの歪みが実測値（%s）に近い", (id, measured) => {
    const r = thdAt(id, 0) / measured;
    expect(r).toBeGreaterThan(0.7);
    expect(r).toBeLessThan(1.6);
  });

  it("メタルはノーマルより飽和しにくい", () => {
    expect(thdAt("sony-metal-es", 8)).toBeLessThan(thdAt("maxell-ur", 8));
  });

  it.each(TAPE_PRESETS.map((t) => [t.name, t] as const))("%s: 10 kHz の飽和出力レベルが SOL10k と一致する", (_, t) => {
    expect(modelSol10kDb(saturationCoeffs(t))).toBeCloseTo(t.sol10kDb, 2);
  });

  it("高域の余裕はクロム < ノーマル < メタルの順（SOL10k の実測どおり）", () => {
    const sol = (id: string) => modelSol10kDb(saturationCoeffs(findPreset(id)));
    expect(sol("tdk-sa")).toBeLessThan(sol("maxell-ur"));
    expect(sol("maxell-ur")).toBeLessThan(sol("sony-metal-es"));
  });

  it("高域の持ち上げは SOL10k が低いテープほど大きい", () => {
    const sa = saturationCoeffs(findPreset("tdk-sa")).hfEmphasisDb;
    const ad = saturationCoeffs(findPreset("tdk-ad")).hfEmphasisDb;
    expect(sa).toBeGreaterThan(ad);
  });

  it("曲線は ±1 で単調増加、0 を通る", () => {
    const c = shaperCurve(1001);
    expect(c[500]).toBeCloseTo(0, 10);
    for (let i = 1; i < c.length; i++) expect(c[i]!).toBeGreaterThan(c[i - 1]!);
  });

  it("イコライザーの転換周波数: 120 µs → 1326 Hz、70 µs → 2274 Hz", () => {
    expect(eqCornerHz("I")).toBeCloseTo(1326, 0);
    expect(eqCornerHz("II")).toBeCloseTo(2274, 0);
  });
});

describe("ヒスノイズ", () => {
  it("ドルビーレベルの正弦波の実効値に対する比になる", () => {
    const ratio = hissRms(-50) / (TAPE_REF_PEAK / Math.SQRT2);
    expect(20 * Math.log10(ratio)).toBeCloseTo(-50, 6);
  });
});

describe("ワウ・フラッター", () => {
  const curve = wowDelayCurve();
  const sr = WOW_SAMPLE_RATE;

  it("速度のゆらぎ（遅延の傾き）の実効値が 1", () => {
    let sum = 0;
    for (let i = 1; i < curve.length; i++) sum += ((curve[i]! - curve[i - 1]!) * sr) ** 2;
    expect(Math.sqrt(sum / (curve.length - 1))).toBeCloseTo(1, 1);
  });

  it("継ぎ目なく繰り返せる（すべての成分が一周期に整数回）", () => {
    for (const c of wowComponents()) expect((c.hz * WOW_LOOP_SEC) % 1).toBeCloseTo(0, 9);
  });

  it("最大の揺れでも遅延が負にならない", () => {
    const maxAbs = curve.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
    expect(maxAbs * (MAX_WOW_FLUTTER_PCT / 100)).toBeLessThan(WOW_BASE_DELAY_SEC);
  });

  it("同じ種なら同じ揺れ", () => {
    expect(wowDelayCurve(7, 3000, 1)).toEqual(wowDelayCurve(7, 3000, 1));
  });
});

describe("設定", async () => {
  const { sanitize, DEFAULT_SETTINGS } = await import("./settings");
  it("壊れた値は既定値になる", () => {
    expect(sanitize(null)).toEqual(DEFAULT_SETTINGS);
    expect(sanitize({ recLevelDb: "x", presetId: "unknown", hiss: 1 })).toEqual(DEFAULT_SETTINGS);
  });
  it("範囲外の値は範囲内に収める", () => {
    expect(sanitize({ recLevelDb: 99, wowFlutterPct: -1 })).toMatchObject({ recLevelDb: 6, wowFlutterPct: 0 });
  });
});
