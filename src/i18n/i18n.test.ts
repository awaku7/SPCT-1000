import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { en } from "./en";
import { ja } from "./ja";
import { LOCALES, browserLocale, format, getLocale, resolveLocale, setLocale, t } from ".";

const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe("言語の選び方", () => {
  it("日本語のブラウザは日本語、それ以外は英語", () => {
    expect(browserLocale(["ja-JP", "en-US"])).toBe("ja");
    expect(browserLocale(["ja"])).toBe("ja");
    expect(browserLocale(["en-US"])).toBe("en");
    expect(browserLocale(["fr-FR", "de"])).toBe("en");
    expect(browserLocale([])).toBe("en");
  });

  it("一覧の先頭から、対応している言語を探す", () => {
    expect(browserLocale(["fr-FR", "ja-JP"])).toBe("ja");
  });

  it("設定で選んだ言語は、ブラウザの言語より優先する", () => {
    expect(resolveLocale("en", ["ja-JP"])).toBe("en");
    expect(resolveLocale("ja", ["en-US"])).toBe("ja");
    expect(resolveLocale("auto", ["ja-JP"])).toBe("ja");
  });
});

describe("文言", () => {
  it("どの言語も、英語と同じ置き換えの部分を持つ", () => {
    for (const [id, def] of Object.entries(LOCALES)) {
      for (const [k, v] of Object.entries(def.messages)) {
        expect(placeholders(v as string), `${id}: ${k}`).toEqual(placeholders(en[k as keyof typeof en]));
      }
    }
  });

  it("日本語は英語のキーをすべて持つ", () => {
    expect(Object.keys(ja).sort()).toEqual(Object.keys(en).sort());
  });

  it("置き換えと、言語の切り替え", () => {
    expect(format("{a} と {b}", { a: 1, b: "x" })).toBe("1 と x");
    expect(format("{a} {missing}", { a: 1 })).toBe("1 {missing}");
    const before = getLocale();
    setLocale("ja");
    expect(t("tp.play")).toBe("再生");
    setLocale("en");
    expect(t("tp.play")).toBe("Play");
    expect(t("dropRate.out", { n: 4 })).toBe("4 /min");
    setLocale(before);
  });

  it("画面の HTML に書いたキーは、すべて文言にある", () => {
    const html = readFileSync(new URL("../meter.html", import.meta.url), "utf8");
    const keys = [...html.matchAll(/data-i18n(?:-title|-aria)?="([^"]+)"/g)].map((m) => m[1]!);
    expect(keys.length).toBeGreaterThan(50);
    for (const k of keys) expect(Object.hasOwn(en, k), k).toBe(true);
  });

  it("拡張の説明（manifest）の文言は、英語と日本語で同じキーを持つ", () => {
    const load = (l: string) =>
      Object.keys(JSON.parse(readFileSync(new URL(`../../public/_locales/${l}/messages.json`, import.meta.url), "utf8"))).sort();
    expect(load("ja")).toEqual(load("en"));
  });
});
