/**
 * テープシミュレータの設定。メーターの窓の localStorage にだけ保存する（外部へ送らない）。
 */
import { LANG_SETTINGS, type LangSetting } from "../i18n";
import { BIAS_RANGE, TAPE_POSITIONS, type TapePosition } from "./bias";
import { PLAY_POSITIONS, type PlayPosition } from "./playback-eq";
import type { DolbyMode } from "./dolby";
import { DEFAULT_PRESET_ID, TAPE_PRESETS } from "./presets";

export interface TapeSettings {
  /** 出力（OUTPUT）。true: TAPE（テープを通した音）、false: SOURCE（テープを通さない音）。テープの加工はどちらでも行う */
  enabled: boolean;
  presetId: string;
  /** デッキ（機種）のプリセット。選ぶと、デッキ側の詳細の調整がまとめて変わる */
  deckId: string;
  /** 種類ごとのキャラクター（演出）の強調の度合い（0〜1）。0 で実測値（と推定値）だけ */
  typeCharacter: number;
  /** 録音レベル（dB）。上げるほど飽和しやすく、ヒスは相対的に小さくなる。出力の大きさは自動で戻す */
  recLevelDb: number;
  saturation: boolean;
  hfLoss: boolean;
  headBump: boolean;
  hiss: boolean;
  /** ヒスノイズの量の補正（dB）。0 で銘柄の実測値どおり */
  hissTrimDb: number;
  wowFlutter: boolean;
  /** ワウ・フラッターの実効値（%） */
  wowFlutterPct: number;
  /** ヘッドアジマスのずれ */
  azimuth: boolean;
  /** 静的なずれ（分、符号でどちらのチャンネルが遅れるかが変わる）。0 で調整済み */
  azimuthArcmin: number;
  /** ずれの揺れの実効値（分）。ハーフの中でテープが傾きながら走る分 */
  azimuthWanderArcmin: number;
  /** 変調ノイズ（音にまとわりつくザラつき） */
  modNoise: boolean;
  /** 変調ノイズの量（信号に対する dB、ハイポジ基準。銘柄ごとの補正が加わる） */
  modNoiseDb: number;
  /** スクレープフラッター（数 kHz の速い速度むら。高い音ほどザラつく） */
  scrapeFlutter: boolean;
  /** スクレープフラッターの実効値（%） */
  scrapeFlutterPct: number;
  /** ドロップアウト（一瞬だけ高域が抜ける） */
  dropout: boolean;
  /** 1分あたりの平均回数 */
  dropoutPerMinute: number;
  /** 最大の浮き量（µm） */
  dropoutMaxUm: number;
  /** ピンチローラーの劣化（ローラー 1 回転ごとの規則正しい揺れ） */
  pinchRoller: boolean;
  /** 速度のずれの実効値（%） */
  pinchRollerPct: number;
  /** 速度の漂い（数秒〜数十秒かけてゆっくり上下） */
  speedDrift: boolean;
  speedDriftPct: number;
  /** リールに連動したワウ（周期がテープの位置で変わる） */
  reelWow: boolean;
  reelWowPct: number;
  /** 再生アンプのノイズ */
  ampNoise: boolean;
  /** 量（ドルビーレベル比 dB、無補正） */
  ampNoiseDb: number;
  /** モーターのノイズ（ブラシの「ジー」と回転のうなり） */
  motorNoise: boolean;
  motorNoiseDb: number;
  /** 偽NR（偽ノイズリダクション）。録音と再生でノイズリダクションの設定を間違えたときの音 */
  dolbyMode: DolbyMode;
  /** バイアスの最適からのずれ（dB）。負: 浅い、正: 深い。デッキの調整 */
  biasDb: number;
  /** 録音のポジション（NORMAL / CrO2 / METAL）。auto はテープに合わせる。違うものを選ぶとバイアスがずれる */
  tapePosition: TapePosition;
  /** 再生のポジション。same は録音と同じ。違うものを選ぶと再生イコライザー（120 µs / 70 µs）が食い違う */
  playPosition: PlayPosition;
  /**
   * メーター（METER）に出すもの。出力（OUTPUT）とは別に選ぶ。どちらもテープの上のレベル（0 dB = ドルビーレベル）。
   *   source: テープに入る前（録音レベルをかけた後）
   *   tape:   テープから戻ってきた音（録音レベルの分を戻す前）。飽和や高域の落ち方の分だけ source と違う
   */
  meterSource: MeterSource;
}

export type MeterSource = "source" | "tape";

export const TYPE_CHARACTER_RANGE = { min: 0, max: 1, step: 0.05 } as const;
export const REC_LEVEL_RANGE = { min: -12, max: 6, step: 0.5 } as const;
export const HISS_TRIM_RANGE = { min: -20, max: 10, step: 1 } as const;
export const MAX_WOW_FLUTTER_PCT = 1;
export const WOW_FLUTTER_RANGE = { min: 0, max: MAX_WOW_FLUTTER_PCT, step: 0.01 } as const;
export const AZIMUTH_RANGE = { min: -30, max: 30, step: 0.5 } as const;
export const AZIMUTH_WANDER_RANGE = { min: 0, max: 15, step: 0.1 } as const;
export const MOD_NOISE_RANGE = { min: -60, max: -20, step: 1 } as const;
export const SCRAPE_FLUTTER_RANGE = { min: 0, max: 1, step: 0.01 } as const;
export const DROPOUT_RATE_RANGE = { min: 0, max: 120, step: 1 } as const;
export const DROPOUT_DEPTH_RANGE = { min: 0.2, max: 12, step: 0.1 } as const;
export const PINCH_ROLLER_RANGE = { min: 0, max: 1, step: 0.01 } as const;
export const SPEED_DRIFT_RANGE = { min: 0, max: 0.5, step: 0.01 } as const;
export const REEL_WOW_RANGE = { min: 0, max: 0.5, step: 0.01 } as const;
export const AMP_NOISE_RANGE = { min: -80, max: -40, step: 1 } as const;
export const MOTOR_NOISE_RANGE = { min: -80, max: -36, step: 1 } as const;
export const DOLBY_MODES: readonly DolbyMode[] = ["off", "encodeOnly", "decodeOnly"];
/**
 * 速度むら用の遅延の基準（秒）。テープを通さない音にも同じ遅延を入れ、切り替えでずれないようにする。
 * 揺れの最大値の合計がこれを超えないように、各量の上限を決めている（テストで確かめる）
 */
export const WOW_BASE_DELAY_SEC = 0.05;

/** ワウ・フラッターの目安（実効値 %）。名前は画面の文言（wowRef.*）で出す */
export type WowRef = "hifi" | "typical" | "boombox" | "stretched";
export const WOW_FLUTTER_MARKS: ReadonlyArray<[number, WowRef]> = [
  [0.03, "hifi"], // 高級デッキ
  [0.08, "typical"], // 一般的なデッキ
  [0.2, "boombox"], // ラジカセ
  [0.4, "stretched"], // 伸びたテープ
];

export const DEFAULT_SETTINGS: TapeSettings = {
  enabled: false,
  presetId: DEFAULT_PRESET_ID,
  deckId: "hifi",
  typeCharacter: 1,
  recLevelDb: -4,
  saturation: true,
  hfLoss: true,
  headBump: true,
  hiss: true,
  hissTrimDb: 0,
  wowFlutter: true,
  wowFlutterPct: 0.08,
  azimuth: true,
  azimuthArcmin: 6,
  azimuthWanderArcmin: 2,
  modNoise: true,
  modNoiseDb: -40,
  scrapeFlutter: true,
  scrapeFlutterPct: 0.15,
  dropout: true,
  dropoutPerMinute: 4,
  dropoutMaxUm: 1.5,
  pinchRoller: false,
  pinchRollerPct: 0.02,
  speedDrift: false,
  speedDriftPct: 0.02,
  reelWow: false,
  reelWowPct: 0.02,
  ampNoise: true,
  ampNoiseDb: -72,
  motorNoise: false,
  motorNoiseDb: -70,
  dolbyMode: "off",
  biasDb: 0,
  tapePosition: "auto",
  playPosition: "same",
  meterSource: "tape",
};

const STORAGE_KEY = "spct.tape.v1";

const clamp = (v: unknown, r: { min: number; max: number }, d: number) =>
  typeof v === "number" && Number.isFinite(v) ? Math.min(r.max, Math.max(r.min, v)) : d;
const bool = (v: unknown, d: boolean) => (typeof v === "boolean" ? v : d);

/** 保存された値を検証して取り込む（壊れた値や古い値は既定値にする） */
export function sanitize(raw: unknown): TapeSettings {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const d = DEFAULT_SETTINGS;
  return {
    enabled: bool(o.enabled, d.enabled),
    presetId: typeof o.presetId === "string" && TAPE_PRESETS.some((t) => t.id === o.presetId) ? o.presetId : d.presetId,
    typeCharacter: clamp(o.typeCharacter, TYPE_CHARACTER_RANGE, d.typeCharacter),
    recLevelDb: clamp(o.recLevelDb, REC_LEVEL_RANGE, d.recLevelDb),
    saturation: bool(o.saturation, d.saturation),
    hfLoss: bool(o.hfLoss, d.hfLoss),
    headBump: bool(o.headBump, d.headBump),
    hiss: bool(o.hiss, d.hiss),
    hissTrimDb: clamp(o.hissTrimDb, HISS_TRIM_RANGE, d.hissTrimDb),
    wowFlutter: bool(o.wowFlutter, d.wowFlutter),
    wowFlutterPct: clamp(o.wowFlutterPct, WOW_FLUTTER_RANGE, d.wowFlutterPct),
    azimuth: bool(o.azimuth, d.azimuth),
    azimuthArcmin: clamp(o.azimuthArcmin, AZIMUTH_RANGE, d.azimuthArcmin),
    azimuthWanderArcmin: clamp(o.azimuthWanderArcmin, AZIMUTH_WANDER_RANGE, d.azimuthWanderArcmin),
    modNoise: bool(o.modNoise, d.modNoise),
    modNoiseDb: clamp(o.modNoiseDb, MOD_NOISE_RANGE, d.modNoiseDb),
    scrapeFlutter: bool(o.scrapeFlutter, d.scrapeFlutter),
    scrapeFlutterPct: clamp(o.scrapeFlutterPct, SCRAPE_FLUTTER_RANGE, d.scrapeFlutterPct),
    dropout: bool(o.dropout, d.dropout),
    dropoutPerMinute: clamp(o.dropoutPerMinute, DROPOUT_RATE_RANGE, d.dropoutPerMinute),
    dropoutMaxUm: clamp(o.dropoutMaxUm, DROPOUT_DEPTH_RANGE, d.dropoutMaxUm),
    deckId: typeof o.deckId === "string" && DECK_IDS.includes(o.deckId) ? o.deckId : d.deckId,
    pinchRoller: bool(o.pinchRoller, d.pinchRoller),
    pinchRollerPct: clamp(o.pinchRollerPct, PINCH_ROLLER_RANGE, d.pinchRollerPct),
    speedDrift: bool(o.speedDrift, d.speedDrift),
    speedDriftPct: clamp(o.speedDriftPct, SPEED_DRIFT_RANGE, d.speedDriftPct),
    reelWow: bool(o.reelWow, d.reelWow),
    reelWowPct: clamp(o.reelWowPct, REEL_WOW_RANGE, d.reelWowPct),
    ampNoise: bool(o.ampNoise, d.ampNoise),
    ampNoiseDb: clamp(o.ampNoiseDb, AMP_NOISE_RANGE, d.ampNoiseDb),
    motorNoise: bool(o.motorNoise, d.motorNoise),
    motorNoiseDb: clamp(o.motorNoiseDb, MOTOR_NOISE_RANGE, d.motorNoiseDb),
    dolbyMode: DOLBY_MODES.includes(o.dolbyMode as DolbyMode) ? (o.dolbyMode as DolbyMode) : d.dolbyMode,
    biasDb: clamp(o.biasDb, BIAS_RANGE, d.biasDb),
    tapePosition: TAPE_POSITIONS.includes(o.tapePosition as TapePosition) ? (o.tapePosition as TapePosition) : d.tapePosition,
    playPosition: PLAY_POSITIONS.includes(o.playPosition as PlayPosition) ? (o.playPosition as PlayPosition) : d.playPosition,
    meterSource: o.meterSource === "source" ? "source" : "tape",
  };
}

export function loadSettings(): TapeSettings {
  try {
    const s = localStorage.getItem(STORAGE_KEY);
    return sanitize(s ? JSON.parse(s) : null);
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(s: TapeSettings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
  } catch (e) {
    console.warn("[SPCT] 設定を保存できませんでした", e);
  }
}

// ---- デッキ（機種）のプリセット ----

/** デッキが決める詳細の項目 */
export type DeckFields = Pick<
  TapeSettings,
  | "wowFlutter"
  | "wowFlutterPct"
  | "scrapeFlutter"
  | "scrapeFlutterPct"
  | "azimuth"
  | "azimuthArcmin"
  | "azimuthWanderArcmin"
  | "modNoise"
  | "modNoiseDb"
  | "dropout"
  | "dropoutPerMinute"
  | "dropoutMaxUm"
  | "pinchRoller"
  | "pinchRollerPct"
  | "speedDrift"
  | "speedDriftPct"
  | "reelWow"
  | "reelWowPct"
  | "ampNoise"
  | "ampNoiseDb"
  | "motorNoise"
  | "motorNoiseDb"
  | "biasDb"
>;

export type DeckId = "hifi" | "radicasse" | "portable" | "cheap";

/** デッキのプリセット。画面の名前とひとことは、文言（deck.<id>.name / note）で出す */
export interface DeckPreset {
  id: DeckId;
  /** FL管に出す英語の表示名（言語によらず同じ） */
  label: string;
  values: DeckFields;
}

/**
 * デッキのプリセット。数値は一般的な傾向からの推定と演出（実測ではない）。
 * 安物ポータブルは、わかりやすさのため過剰にしてある。
 */
export const DECK_PRESETS: readonly DeckPreset[] = [
  {
    id: "hifi", // 高級デッキ: 走行が安定し、ノイズも少ない
    label: "HI-FI",
    values: {
      wowFlutter: true, wowFlutterPct: 0.08,
      scrapeFlutter: true, scrapeFlutterPct: 0.15,
      azimuth: true, azimuthArcmin: 6, azimuthWanderArcmin: 2,
      modNoise: true, modNoiseDb: -40,
      dropout: true, dropoutPerMinute: 4, dropoutMaxUm: 1.5,
      pinchRoller: false, pinchRollerPct: 0.02,
      speedDrift: false, speedDriftPct: 0.02,
      reelWow: false, reelWowPct: 0.02,
      ampNoise: true, ampNoiseDb: -72,
      motorNoise: false, motorNoiseDb: -70,
      biasDb: 0,
    },
  },
  {
    id: "radicasse", // ラジカセ: 揺れとノイズが少し増え、モーターの音がかすかに乗る
    label: "BOOMBOX",
    values: {
      wowFlutter: true, wowFlutterPct: 0.15,
      scrapeFlutter: true, scrapeFlutterPct: 0.2,
      azimuth: true, azimuthArcmin: 8, azimuthWanderArcmin: 4,
      modNoise: true, modNoiseDb: -38,
      dropout: true, dropoutPerMinute: 6, dropoutMaxUm: 2.5,
      pinchRoller: true, pinchRollerPct: 0.05,
      speedDrift: true, speedDriftPct: 0.05,
      reelWow: true, reelWowPct: 0.06,
      ampNoise: true, ampNoiseDb: -60,
      motorNoise: true, motorNoiseDb: -62,
      // 工場出荷のまま、安全側（深め）の固定バイアス
      biasDb: 0.6,
    },
  },
  {
    id: "portable", // ポータブル: 持ち歩きの揺れ。モーターが近く、アジマスもふらつく
    label: "PORTABLE",
    values: {
      wowFlutter: true, wowFlutterPct: 0.25,
      scrapeFlutter: true, scrapeFlutterPct: 0.25,
      azimuth: true, azimuthArcmin: 10, azimuthWanderArcmin: 6,
      modNoise: true, modNoiseDb: -38,
      dropout: true, dropoutPerMinute: 10, dropoutMaxUm: 3,
      pinchRoller: true, pinchRollerPct: 0.08,
      speedDrift: true, speedDriftPct: 0.1,
      reelWow: true, reelWowPct: 0.1,
      ampNoise: true, ampNoiseDb: -62,
      motorNoise: true, motorNoiseDb: -54,
      biasDb: -0.5,
    },
  },
  {
    id: "cheap", // 安物ポータブル: 過剰。音程がよれ、高域がふらつき、ジーという音が乗る
    label: "CHEAPO",
    values: {
      wowFlutter: true, wowFlutterPct: 0.6,
      scrapeFlutter: true, scrapeFlutterPct: 0.5,
      azimuth: true, azimuthArcmin: 18, azimuthWanderArcmin: 12,
      modNoise: true, modNoiseDb: -34,
      dropout: true, dropoutPerMinute: 25, dropoutMaxUm: 7,
      pinchRoller: true, pinchRollerPct: 0.3,
      speedDrift: true, speedDriftPct: 0.35,
      reelWow: true, reelWowPct: 0.3,
      ampNoise: true, ampNoiseDb: -50,
      motorNoise: true, motorNoiseDb: -44,
      // 調整がずれて浅い（シャリシャリして歪みやすい）
      biasDb: -1.5,
    },
  },
];

const DECK_IDS: readonly string[] = DECK_PRESETS.map((d) => d.id);

/** PLAYER ボタンで次に切り替わるデッキ（最後の次は最初に戻る） */
export function nextDeckId(id: string): string {
  const i = DECK_PRESETS.findIndex((d) => d.id === id);
  return DECK_PRESETS[(i + 1) % DECK_PRESETS.length]!.id;
}

export function findDeck(id: string): DeckPreset {
  return DECK_PRESETS.find((d) => d.id === id) ?? DECK_PRESETS[0]!;
}

/** デッキを選ぶ。デッキが決める詳細の項目を、そのデッキの値にする */
export function applyDeck(s: TapeSettings, deckId: string): TapeSettings {
  const deck = findDeck(deckId);
  return { ...s, ...deck.values, deckId: deck.id };
}

/**
 * 詳細の調整を既定値に戻す。上の段で選ぶもの（オン/オフ、銘柄、デッキ、メーター、録音レベル）はそのまま残し、
 * デッキが決める項目は選んでいるデッキの値にする。
 */
export function resetDetails(s: TapeSettings): TapeSettings {
  return applyDeck(
    { ...DEFAULT_SETTINGS, enabled: s.enabled, presetId: s.presetId, recLevelDb: s.recLevelDb, meterSource: s.meterSource },
    s.deckId,
  );
}

const UI_STORAGE_KEY = "spct.ui.v1";

/** 画面の開閉の状態（音には関係しない） */
export interface UiState {
  /** 銘柄の情報 */
  infoOpen: boolean;
  /** 検証用の情報（開発ビルドのみ） */
  debugOpen: boolean;
  /** SETTINGS で開いているページ */
  settingsPage: SettingsPage;
  /** 画面の言語。auto はブラウザに合わせる */
  lang: LangSetting;
}

export type SettingsPage = "tape" | "deck" | "about";
const SETTINGS_PAGES: readonly SettingsPage[] = ["tape", "deck", "about"];

export function loadUiState(): UiState {
  try {
    const o = JSON.parse(localStorage.getItem(UI_STORAGE_KEY) ?? "{}") as Partial<UiState>;
    const page = SETTINGS_PAGES.includes(o.settingsPage as SettingsPage) ? (o.settingsPage as SettingsPage) : "tape";
    const lang = LANG_SETTINGS.includes(o.lang as LangSetting) ? (o.lang as LangSetting) : "auto";
    return { infoOpen: o.infoOpen === true, debugOpen: o.debugOpen === true, settingsPage: page, lang };
  } catch {
    return { infoOpen: false, debugOpen: false, settingsPage: "tape", lang: "auto" };
  }
}

/** 一部だけ変えて保存する */
export function saveUiState(u: Partial<UiState>): void {
  try {
    localStorage.setItem(UI_STORAGE_KEY, JSON.stringify({ ...loadUiState(), ...u }));
  } catch {
    // 保存できなくても動作は続ける
  }
}
