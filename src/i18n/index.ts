/**
 * 画面の文言の言語の切り替え。
 *
 * - 言語は LOCALES に並べる。言語を足すときは、文言のファイル（en.ts と同じキー）を作ってここに加えるだけでよい。
 *   足りないキーは英語で出す（Partial を許す）
 * - 「自動」のときは、ブラウザの言語の一覧（navigator.languages）の先頭から、対応している言語を探す。
 *   見つからなければ英語（日本語以外のブラウザでは英語になる）
 * - HTML の文言は data-i18n（文字）、data-i18n-title（title）、data-i18n-aria（aria-label）にキーを書き、
 *   applyI18n() で入れ替える。スクリプトで作る文言は t() を使い、言語が変わったら onLocaleChange で作り直す
 */
import { en, type MessageKey, type Messages } from "./en";
import { ja } from "./ja";

export type { MessageKey };

interface LocaleDef {
  /** 選択肢に出す、その言語自身での名前 */
  name: string;
  messages: Partial<Messages>;
}

export const LOCALES = {
  en: { name: "English", messages: en },
  ja: { name: "日本語", messages: ja },
} satisfies Record<string, LocaleDef>;

export type Locale = keyof typeof LOCALES;
/** 利用者の設定。auto はブラウザに合わせる */
export type LangSetting = "auto" | Locale;

export const LOCALE_IDS = Object.keys(LOCALES) as Locale[];
export const LANG_SETTINGS: readonly LangSetting[] = ["auto", ...LOCALE_IDS];
/** 対応していない言語のときに使う言語 */
export const FALLBACK_LOCALE: Locale = "en";

export function isLocale(v: unknown): v is Locale {
  return typeof v === "string" && Object.hasOwn(LOCALES, v);
}

/** ブラウザの言語の一覧から、対応している言語を選ぶ（"ja-JP" は "ja" として扱う） */
export function browserLocale(languages: readonly string[]): Locale {
  for (const l of languages) {
    const lower = l.toLowerCase();
    if (isLocale(lower)) return lower;
    const base = lower.split("-")[0];
    if (isLocale(base)) return base;
  }
  return FALLBACK_LOCALE;
}

export function resolveLocale(setting: LangSetting, languages: readonly string[]): Locale {
  return setting !== "auto" && isLocale(setting) ? setting : browserLocale(languages);
}

/** {name} の形の部分を値で置き換える。値のない部分はそのまま残す */
export function format(template: string, params?: Record<string, string | number>): string {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (m, k: string) => (Object.hasOwn(params, k) ? String(params[k]) : m));
}

let current: Locale = FALLBACK_LOCALE;
const listeners = new Set<() => void>();

export function getLocale(): Locale {
  return current;
}

/** 文言を取り出す。今の言語にないキーは英語で出す */
export function t(key: MessageKey, params?: Record<string, string | number>): string {
  const messages: Partial<Messages> = LOCALES[current].messages;
  return format(messages[key] ?? en[key], params);
}

export function setLocale(locale: Locale): void {
  current = locale;
  if (typeof document !== "undefined") {
    document.documentElement.lang = locale;
    applyI18n(document);
  }
  for (const f of listeners) f();
}

/** 言語が変わったときに呼ぶ（スクリプトで作った文言を作り直す） */
export function onLocaleChange(f: () => void): void {
  listeners.add(f);
}

/** HTML の data-i18n、data-i18n-title、data-i18n-aria の文言を入れ替える */
export function applyI18n(root: ParentNode): void {
  for (const el of root.querySelectorAll<HTMLElement>("[data-i18n]")) el.textContent = t(el.dataset.i18n as MessageKey);
  for (const el of root.querySelectorAll<HTMLElement>("[data-i18n-title]")) el.title = t(el.dataset.i18nTitle as MessageKey);
  for (const el of root.querySelectorAll<HTMLElement>("[data-i18n-aria]")) el.setAttribute("aria-label", t(el.dataset.i18nAria as MessageKey));
}
