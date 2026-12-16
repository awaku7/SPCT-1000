import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, resetDetails, sanitize } from "./settings";

describe("詳細のリセット", () => {
  it("上の段の設定（オン/オフ、銘柄、録音レベル）は残し、それ以外は既定値に戻す", () => {
    const s = {
      ...DEFAULT_SETTINGS,
      enabled: true,
      presetId: "tdk-ma",
      recLevelDb: 3,
      hissTrimDb: 6,
      azimuth: false,
      typeCharacter: 0.2,
      dropoutPerMinute: 30,
    };
    expect(resetDetails(s)).toEqual({ ...DEFAULT_SETTINGS, enabled: true, presetId: "tdk-ma", recLevelDb: 3 });
  });

  it("リセット後の設定はそのまま保存・読み込みできる", () => {
    const r = resetDetails({ ...DEFAULT_SETTINGS, presetId: "maxell-ur" });
    expect(sanitize(JSON.parse(JSON.stringify(r)))).toEqual(r);
  });
});

import {
  DECK_PRESETS,
  MAX_WOW_FLUTTER_PCT,
  PINCH_ROLLER_RANGE,
  REEL_WOW_RANGE,
  SCRAPE_FLUTTER_RANGE,
  SPEED_DRIFT_RANGE,
  WOW_BASE_DELAY_SEC,
  applyDeck,
  nextDeckId,
} from "./settings";
import { wowDelayCurve } from "./model";
import { scrapeDelayCurve } from "./scrape";
import {
  PINCH_HARMONICS,
  PINCH_ROLLER_HZ,
  REEL_HARMONICS,
  driftDelayCurve,
  harmonicsPeak,
  peakAbs,
  periodicDelayAmplitude,
  reelDelayAmplitudes,
} from "./speed";

describe("デッキのプリセット", () => {
  it("既定値は高級デッキの値と同じ", () => {
    const hifi = DECK_PRESETS.find((d) => d.id === "hifi")!;
    for (const [k, v] of Object.entries(hifi.values)) expect(DEFAULT_SETTINGS[k as keyof typeof DEFAULT_SETTINGS]).toBe(v);
  });

  it("どのデッキの値も設定の範囲に収まる（保存・読み込みで変わらない）", () => {
    for (const d of DECK_PRESETS) {
      const s = applyDeck(DEFAULT_SETTINGS, d.id);
      expect(sanitize(JSON.parse(JSON.stringify(s)))).toEqual(s);
    }
  });

  it("PLAYER ボタンは 4 つのデッキを順に切り替え、最後の次は最初に戻る", () => {
    const ids = DECK_PRESETS.map((d) => d.id);
    expect(ids).toEqual(["hifi", "radicasse", "portable", "cheap"]);
    expect(ids.map(nextDeckId)).toEqual(["radicasse", "portable", "cheap", "hifi"]);
    expect(DECK_PRESETS.map((d) => d.label)).toEqual(["HI-FI", "BOOMBOX", "PORTABLE", "CHEAPO"]);
  });

  it("詳細のリセットは、選んでいるデッキの値に戻す", () => {
    const s = { ...applyDeck(DEFAULT_SETTINGS, "cheap"), wowFlutterPct: 0.01, hissTrimDb: 5 };
    const r = resetDetails(s);
    expect(r.wowFlutterPct).toBe(0.6);
    expect(r.hissTrimDb).toBe(0);
    expect(r.deckId).toBe("cheap");
  });
});

describe("速度むらの遅延の余裕", () => {
  it("すべての速度むらを最大にしても、遅延の揺れが基準の遅延に収まる", () => {
    const wow = peakAbs(wowDelayCurve()) * (MAX_WOW_FLUTTER_PCT / 100);
    const scrape = peakAbs(scrapeDelayCurve(48000)) * (SCRAPE_FLUTTER_RANGE.max / 100);
    const pinch = periodicDelayAmplitude(PINCH_ROLLER_RANGE.max, PINCH_ROLLER_HZ, PINCH_HARMONICS) * harmonicsPeak(PINCH_HARMONICS);
    let reel = 0;
    for (let p = 0; p <= 1; p += 0.01) {
      const r = reelDelayAmplitudes(REEL_WOW_RANGE.max, p);
      reel = Math.max(reel, (r.supply + r.takeUp) * harmonicsPeak(REEL_HARMONICS));
    }
    const drift = peakAbs(driftDelayCurve()) * (SPEED_DRIFT_RANGE.max / 100);
    const total = wow + scrape + pinch + reel + drift;
    expect(total).toBeLessThan(WOW_BASE_DELAY_SEC * 0.95);
  });
});
