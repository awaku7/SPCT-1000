/**
 * 本体のボタンと、下に開くパネル。テープシミュレータの設定を変え、FL 管の表示に反映する。
 *
 * 本体のボタン: SETTINGS（詳細の開閉）、TAPE（銘柄の選択の開閉）、PLAYER（デッキを順に切り替え）、
 *               METER（メーターの SOURCE / TAPE）、OUTPUT（出力の SOURCE / TAPE）
 * 詳細        : 効果ごとのオン/オフと量、詳細のリセット、銘柄の情報（▶/▼で開閉）
 */
import { azimuthLossDb } from "./tape/azimuth";
import { spacingLossDb } from "./tape/dropout";
import { scrapeNoiseToSignalDb } from "./tape/scrape";
import { totalHissDb, withCharacter } from "./tape/character";
import type { DolbyMode } from "./tape/dolby";
import { PINCH_ROLLER_HZ, reelHz } from "./tape/speed";
import { BIAS_RANGE, TAPE_POSITIONS, biasDirection, biasEffect, biasOffsetDb, positionOf, type TapePosition } from "./tape/bias";
import { PLAY_POSITIONS, eqMismatch, eqMismatchDb, playPositionOf, type PlayPosition } from "./tape/playback-eq";
import { LANG_SETTINGS, LOCALES, browserLocale, onLocaleChange, resolveLocale, setLocale, t as tr, type LangSetting } from "./i18n";

/** 再生のポジションの選択肢（「録音と同じ」以外は言語によらない） */
const playPositionLabel = (p: PlayPosition) =>
  p === "same" ? tr("playPos.opt.same") : { I: "NORMAL (120 µs)", II: "CrO2 (70 µs)", IV: "METAL (70 µs)" }[p];

/** 録音のポジションの選択肢（「自動」以外は言語によらない） */
const positionLabel = (p: TapePosition) =>
  p === "auto" ? tr("tapePos.opt.auto") : { I: "NORMAL (Type I)", II: "CrO2 (Type II)", IV: "METAL (Type IV)" }[p];

/** 偽NR（偽ノイズリダクション）の選択肢。FL 管では、再生側の NR のスイッチ（ON / OFF）として出す */
const DOLBY_MODES: readonly DolbyMode[] = ["off", "encodeOnly", "decodeOnly"];

const typeLabel = (type: TapeType) => tr(`type.${type}`);
/** 値に、かっこ書きの補足を付ける（かっこの形は言語で変わる） */
const withNote = (main: string, note: string) => tr("withNote", { main, note });
const biasWord = (b: number) => tr(`bias.${biasDirection(b)}`);
const tapeFullName = (t: TapePreset) => tr("tape.fullName", { name: t.name, type: typeLabel(t.type), year: t.year });
import { TAPE_PRESETS, findPreset, presetLabel, type TapePreset, type TapeType } from "./tape/presets";
import {
  AZIMUTH_RANGE,
  AZIMUTH_WANDER_RANGE,
  DROPOUT_DEPTH_RANGE,
  DROPOUT_RATE_RANGE,
  MOD_NOISE_RANGE,
  TYPE_CHARACTER_RANGE,
  SCRAPE_FLUTTER_RANGE,
  HISS_TRIM_RANGE,
  REC_LEVEL_RANGE,
  WOW_FLUTTER_MARKS,
  WOW_FLUTTER_RANGE,
  AMP_NOISE_RANGE,
  DECK_PRESETS,
  MOTOR_NOISE_RANGE,
  PINCH_ROLLER_RANGE,
  REEL_WOW_RANGE,
  SPEED_DRIFT_RANGE,
  applyDeck,
  findDeck,
  nextDeckId,
  loadUiState,
  type SettingsPage,
  resetDetails,
  saveUiState,
  type TapeSettings,
} from "./tape/settings";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

/** 数値の表示（マイナスは U+2212） */
const signed = (v: number, digits: number) => {
  const s = Math.abs(v).toFixed(digits);
  return v > 0 ? `+${s}` : v < 0 ? `−${s}` : `±${s}`;
};

function wowLabel(pct: number): string {
  if (pct <= 0) return "0%";
  let best = WOW_FLUTTER_MARKS[0]!;
  for (const m of WOW_FLUTTER_MARKS) if (Math.abs(m[0] - pct) < Math.abs(best[0] - pct)) best = m;
  return tr("wow.out", { pct: pct.toFixed(2), ref: tr(`wowRef.${best[1]}`) });
}

/** リセットを「元に戻す」に切り替えておく時間 */
const UNDO_SEC = 6;

export class DeckControls {
  private s: TapeSettings;
  private readonly el = {
    settings: $<HTMLButtonElement>("btnSettings"),
    tape: $<HTMLButtonElement>("btnTape"),
    player: $<HTMLButtonElement>("btnPlayer"),
    meter: $<HTMLButtonElement>("btnMeter"),
    output: $<HTMLButtonElement>("btnOutput"),
    tapePanel: $("tapePanel"),
    specBox: $("specBox"),
    flTape: $("flTape"),
    flType: document.querySelector<HTMLElement>(".fl-type")!,
    flNr: document.querySelector<HTMLElement>(".fl-nr")!,
    flDeck: $("flDeck"),
    flMeter: $("flMeter"),
    flOutput: $("flOutput"),
    deckNote: $("deckNote"),
    pinch: $<HTMLInputElement>("fxPinch"),
    pinchPct: $<HTMLInputElement>("pinchPct"),
    pinchOut: $<HTMLOutputElement>("pinchOut"),
    drift: $<HTMLInputElement>("fxDrift"),
    driftPct: $<HTMLInputElement>("driftPct"),
    driftOut: $<HTMLOutputElement>("driftOut"),
    reel: $<HTMLInputElement>("fxReel"),
    reelPct: $<HTMLInputElement>("reelPct"),
    reelOut: $<HTMLOutputElement>("reelOut"),
    amp: $<HTMLInputElement>("fxAmp"),
    ampDb: $<HTMLInputElement>("ampDb"),
    ampOut: $<HTMLOutputElement>("ampOut"),
    motor: $<HTMLInputElement>("fxMotor"),
    motorDb: $<HTMLInputElement>("motorDb"),
    motorOut: $<HTMLOutputElement>("motorOut"),
    dolby: $<HTMLSelectElement>("dolby"),
    bias: $<HTMLInputElement>("biasDb"),
    biasOut: $<HTMLOutputElement>("biasOut"),
    tapePos: $<HTMLSelectElement>("tapePos"),
    tapePosOut: $<HTMLOutputElement>("tapePosOut"),
    playPos: $<HTMLSelectElement>("playPos"),
    playPosOut: $<HTMLOutputElement>("playPosOut"),
    rec: $<HTMLInputElement>("rec"),
    recOut: $<HTMLOutputElement>("recOut"),
    details: $("details"),
    sat: $<HTMLInputElement>("fxSat"),
    hf: $<HTMLInputElement>("fxHf"),
    bump: $<HTMLInputElement>("fxBump"),
    hiss: $<HTMLInputElement>("fxHiss"),
    typeChar: $<HTMLInputElement>("typeChar"),
    typeCharOut: $<HTMLOutputElement>("typeCharOut"),
    hissTrim: $<HTMLInputElement>("hissTrim"),
    hissOut: $<HTMLOutputElement>("hissOut"),
    wow: $<HTMLInputElement>("fxWow"),
    wowPct: $<HTMLInputElement>("wowPct"),
    wowOut: $<HTMLOutputElement>("wowOut"),
    az: $<HTMLInputElement>("fxAz"),
    azArcmin: $<HTMLInputElement>("azArcmin"),
    azOut: $<HTMLOutputElement>("azOut"),
    azWander: $<HTMLInputElement>("azWander"),
    azWanderOut: $<HTMLOutputElement>("azWanderOut"),
    mod: $<HTMLInputElement>("fxMod"),
    modDb: $<HTMLInputElement>("modDb"),
    modOut: $<HTMLOutputElement>("modOut"),
    scrape: $<HTMLInputElement>("fxScrape"),
    scrapePct: $<HTMLInputElement>("scrapePct"),
    scrapeOut: $<HTMLOutputElement>("scrapeOut"),
    drop: $<HTMLInputElement>("fxDrop"),
    dropRate: $<HTMLInputElement>("dropRate"),
    dropRateOut: $<HTMLOutputElement>("dropRateOut"),
    dropDepth: $<HTMLInputElement>("dropDepth"),
    dropDepthOut: $<HTMLOutputElement>("dropDepthOut"),
    infoToggle: $<HTMLButtonElement>("infoToggle"),
    tabs: {
      tape: [$<HTMLButtonElement>("tabTape"), $("pageTape")],
      deck: [$<HTMLButtonElement>("tabDeck"), $("pageDeck")],
      about: [$<HTMLButtonElement>("tabAbout"), $("pageAbout")],
    } satisfies Record<SettingsPage, [HTMLButtonElement, HTMLElement]>,
    foot: $("foot"),
    aboutVersion: $("aboutVersion"),
    lang: $<HTMLSelectElement>("lang"),
    reset: $<HTMLButtonElement>("reset"),
    spec: $("spec"),
  };
  /** リセット直前の設定（「元に戻す」用） */
  private beforeReset: TapeSettings | null = null;
  private undoTimer = 0;
  /** 銘柄の選択のボタン（id → ボタン） */
  private readonly presetButtons = new Map<string, HTMLButtonElement>();
  /** 銘柄の列の見出し（種類 → 見出し） */
  private readonly typeHeadings = new Map<TapeType, HTMLElement>();

  constructor(
    initial: TapeSettings,
    private readonly onChange: (s: TapeSettings) => void,
    /** 下に開くパネルを開閉したとき（窓の高さを合わせる） */
    private readonly onPanelToggle: () => void,
  ) {
    this.s = { ...initial };
    const e = this.el;

    // テープの銘柄: 種類ごとに列にまとめる
    for (const type of ["I", "II", "IV"] as const) {
      const col = document.createElement("div");
      col.className = "tape-col";
      col.setAttribute("role", "group");
      const h = document.createElement("h3");
      this.typeHeadings.set(type, h);
      col.append(h);
      for (const t of TAPE_PRESETS.filter((x) => x.type === type)) {
        const b = document.createElement("button");
        b.type = "button";
        b.textContent = presetLabel(t);
        b.addEventListener("click", () => this.update({ presetId: t.id }));
        this.presetButtons.set(t.id, b);
        col.append(b);
      }
      e.tapePanel.append(col);
    }
    // 銘柄の情報は、テープの選択の末尾に置く
    e.tapePanel.append(e.specBox);
    // PLAYER の表示（4 つのデッキを縦に並べる）
    for (const d of DECK_PRESETS) {
      const span = document.createElement("span");
      span.dataset.v = d.id;
      span.textContent = d.label;
      e.flDeck.append(span);
    }
    const range = (input: HTMLInputElement, r: { min: number; max: number; step: number }) => {
      input.min = String(r.min);
      input.max = String(r.max);
      input.step = String(r.step);
    };
    range(e.rec, REC_LEVEL_RANGE);
    range(e.typeChar, TYPE_CHARACTER_RANGE);
    range(e.hissTrim, HISS_TRIM_RANGE);
    range(e.wowPct, WOW_FLUTTER_RANGE);
    range(e.azArcmin, AZIMUTH_RANGE);
    range(e.azWander, AZIMUTH_WANDER_RANGE);
    range(e.modDb, MOD_NOISE_RANGE);
    range(e.scrapePct, SCRAPE_FLUTTER_RANGE);
    range(e.dropRate, DROPOUT_RATE_RANGE);
    range(e.dropDepth, DROPOUT_DEPTH_RANGE);
    range(e.pinchPct, PINCH_ROLLER_RANGE);
    range(e.driftPct, SPEED_DRIFT_RANGE);
    range(e.reelPct, REEL_WOW_RANGE);
    range(e.ampDb, AMP_NOISE_RANGE);
    range(e.motorDb, MOTOR_NOISE_RANGE);
    range(e.bias, BIAS_RANGE);
    for (const p of TAPE_POSITIONS) e.tapePos.append(new Option("", p));
    for (const p of PLAY_POSITIONS) e.playPos.append(new Option("", p));
    for (const mode of DOLBY_MODES) e.dolby.append(new Option("", mode));
    for (const l of LANG_SETTINGS) e.lang.append(new Option(l === "auto" ? "" : LOCALES[l].name, l));

    e.output.addEventListener("click", () => this.update({ enabled: !this.s.enabled }));
    e.meter.addEventListener("click", () => this.update({ meterSource: this.s.meterSource === "tape" ? "source" : "tape" }));
    e.player.addEventListener("click", () => this.update(applyDeck(this.s, nextDeckId(this.s.deckId))));
    const panelToggle = (button: HTMLButtonElement, panel: HTMLElement) => {
      button.addEventListener("click", () => {
        const open = panel.hidden;
        panel.hidden = !open;
        button.setAttribute("aria-expanded", String(open));
        this.onPanelToggle();
      });
    };
    panelToggle(e.tape, e.tapePanel);
    panelToggle(e.settings, e.details);
    e.rec.addEventListener("input", () => this.update({ recLevelDb: Number(e.rec.value) }));
    e.rec.addEventListener("dblclick", () => this.update({ recLevelDb: 0 }));
    e.sat.addEventListener("change", () => this.update({ saturation: e.sat.checked }));
    e.hf.addEventListener("change", () => this.update({ hfLoss: e.hf.checked }));
    e.bump.addEventListener("change", () => this.update({ headBump: e.bump.checked }));
    e.hiss.addEventListener("change", () => this.update({ hiss: e.hiss.checked }));
    e.typeChar.addEventListener("input", () => this.update({ typeCharacter: Number(e.typeChar.value) }));
    e.hissTrim.addEventListener("input", () => this.update({ hissTrimDb: Number(e.hissTrim.value) }));
    e.hissTrim.addEventListener("dblclick", () => this.update({ hissTrimDb: 0 }));
    e.wow.addEventListener("change", () => this.update({ wowFlutter: e.wow.checked }));
    e.wowPct.addEventListener("input", () => this.update({ wowFlutterPct: Number(e.wowPct.value) }));
    e.az.addEventListener("change", () => this.update({ azimuth: e.az.checked }));
    e.azArcmin.addEventListener("input", () => this.update({ azimuthArcmin: Number(e.azArcmin.value) }));
    e.azArcmin.addEventListener("dblclick", () => this.update({ azimuthArcmin: 0 }));
    e.azWander.addEventListener("input", () => this.update({ azimuthWanderArcmin: Number(e.azWander.value) }));
    e.mod.addEventListener("change", () => this.update({ modNoise: e.mod.checked }));
    e.modDb.addEventListener("input", () => this.update({ modNoiseDb: Number(e.modDb.value) }));
    e.scrape.addEventListener("change", () => this.update({ scrapeFlutter: e.scrape.checked }));
    e.scrapePct.addEventListener("input", () => this.update({ scrapeFlutterPct: Number(e.scrapePct.value) }));
    e.pinch.addEventListener("change", () => this.update({ pinchRoller: e.pinch.checked }));
    e.pinchPct.addEventListener("input", () => this.update({ pinchRollerPct: Number(e.pinchPct.value) }));
    e.drift.addEventListener("change", () => this.update({ speedDrift: e.drift.checked }));
    e.driftPct.addEventListener("input", () => this.update({ speedDriftPct: Number(e.driftPct.value) }));
    e.reel.addEventListener("change", () => this.update({ reelWow: e.reel.checked }));
    e.reelPct.addEventListener("input", () => this.update({ reelWowPct: Number(e.reelPct.value) }));
    e.amp.addEventListener("change", () => this.update({ ampNoise: e.amp.checked }));
    e.ampDb.addEventListener("input", () => this.update({ ampNoiseDb: Number(e.ampDb.value) }));
    e.motor.addEventListener("change", () => this.update({ motorNoise: e.motor.checked }));
    e.motorDb.addEventListener("input", () => this.update({ motorNoiseDb: Number(e.motorDb.value) }));
    e.dolby.addEventListener("change", () => this.update({ dolbyMode: e.dolby.value as DolbyMode }));
    e.bias.addEventListener("input", () => this.update({ biasDb: Number(e.bias.value) }));
    e.bias.addEventListener("dblclick", () => this.update({ biasDb: 0 }));
    e.tapePos.addEventListener("change", () => this.update({ tapePosition: e.tapePos.value as TapePosition }));
    e.playPos.addEventListener("change", () => this.update({ playPosition: e.playPos.value as PlayPosition }));
    e.drop.addEventListener("change", () => this.update({ dropout: e.drop.checked }));
    e.dropRate.addEventListener("input", () => this.update({ dropoutPerMinute: Number(e.dropRate.value) }));
    e.dropDepth.addEventListener("input", () => this.update({ dropoutMaxUm: Number(e.dropDepth.value) }));

    // SETTINGS のページ（TAPE / DECK / ABOUT）。開いていたページを覚えておく
    const pages = Object.entries(e.tabs) as [SettingsPage, [HTMLButtonElement, HTMLElement]][];
    const showPage = (page: SettingsPage) => {
      for (const [p, [tab, panel]] of pages) {
        const on = p === page;
        tab.setAttribute("aria-selected", String(on));
        tab.tabIndex = on ? 0 : -1;
        panel.hidden = !on;
      }
      // ABOUT には調整がないので、リセットを出さない
      e.foot.hidden = page === "about";
    };
    showPage(loadUiState().settingsPage);
    for (const [i, [page, [tab]]] of pages.entries()) {
      tab.addEventListener("click", () => {
        showPage(page);
        saveUiState({ settingsPage: page });
        this.onPanelToggle();
      });
      // 左右の矢印キーでページを移る
      tab.addEventListener("keydown", (ev) => {
        const step = ev.key === "ArrowRight" ? 1 : ev.key === "ArrowLeft" ? -1 : 0;
        if (!step) return;
        ev.preventDefault();
        const next = pages[(i + step + pages.length) % pages.length]!;
        next[1][0].focus();
        next[1][0].click();
      });
    }
    e.aboutVersion.textContent = `Version ${chrome.runtime.getManifest().version}`;

    // 画面の言語。自動（ブラウザに合わせる）か、言語を選ぶ。選んだものを覚えておく
    e.lang.value = loadUiState().lang;
    e.lang.addEventListener("change", () => {
      const lang = e.lang.value as LangSetting;
      saveUiState({ lang });
      setLocale(resolveLocale(lang, navigator.languages));
      this.onPanelToggle();
    });
    onLocaleChange(() => this.localize());
    this.localize();

    // 銘柄の情報の開閉（状態は覚えておく）
    const setInfo = (open: boolean) => {
      e.spec.hidden = !open;
      e.infoToggle.setAttribute("aria-expanded", String(open));
    };
    setInfo(loadUiState().infoOpen);
    e.infoToggle.addEventListener("click", () => {
      const open = e.spec.hidden !== false;
      setInfo(open);
      saveUiState({ infoOpen: open });
      this.onPanelToggle();
    });

    // 詳細のリセット。押した直後の数秒は「元に戻す」に変わる
    e.reset.addEventListener("click", () => {
      if (this.beforeReset) {
        const prev = this.beforeReset;
        this.endUndo();
        this.update(prev);
        return;
      }
      const prev = this.settings;
      this.update(resetDetails(prev));
      this.beforeReset = prev;
      e.reset.textContent = tr("reset.undo");
      e.reset.classList.add("undo");
      this.undoTimer = window.setTimeout(() => this.endUndo(), UNDO_SEC * 1000);
    });

  }

  /** 言語で変わる、スクリプトで作った文言を作り直す（HTML の文言は applyI18n が入れ替える） */
  private localize(): void {
    const e = this.el;
    for (const [type, h] of this.typeHeadings) h.textContent = tr("tape.column", { type: typeLabel(type), t: type });
    for (const t of TAPE_PRESETS) {
      const b = this.presetButtons.get(t.id);
      if (b) b.title = tr("tape.buttonTitle", { name: t.name, year: t.year });
    }
    for (const o of e.tapePos.options) o.text = positionLabel(o.value as TapePosition);
    for (const o of e.playPos.options) o.text = playPositionLabel(o.value as PlayPosition);
    for (const o of e.dolby.options) o.text = tr(`dolby.opt.${o.value as DolbyMode}`);
    const auto = e.lang.querySelector<HTMLOptionElement>('option[value="auto"]');
    if (auto) auto.text = tr("lang.auto", { name: LOCALES[browserLocale(navigator.languages)].name });
    if (this.beforeReset) e.reset.textContent = tr("reset.undo");
    this.render();
  }

  private endUndo(): void {
    window.clearTimeout(this.undoTimer);
    this.beforeReset = null;
    this.el.reset.textContent = tr("reset.label");
    this.el.reset.classList.remove("undo");
  }

  get settings(): TapeSettings {
    return { ...this.s };
  }

  private update(patch: Partial<TapeSettings>): void {
    this.s = { ...this.s, ...patch };
    this.render();
    this.onChange(this.settings);
  }

  private render(): void {
    const { s, el: e } = this;
    const t = findPreset(s.presetId);
    const tc = withCharacter(t, s.typeCharacter);

    // FL 管の表示
    const lit = (box: HTMLElement, attr: string, value: string | null) => {
      for (const el of box.querySelectorAll<HTMLElement>(`[data-${attr}]`)) el.classList.toggle("on", el.dataset[attr] === value);
    };
    e.flTape.textContent = presetLabel(t);
    e.flTape.title = tapeFullName(t);
    // 今のデッキのポジション（再生のポジション）を出す。テープと違うものを選んだときは、そちらが点灯する
    const recPos = positionOf(t.type, s.tapePosition);
    lit(e.flType, "type", playPositionOf(recPos, s.playPosition));
    // 偽NR: 使わないときは全部消灯。派手（NRで録って NR OFF で再生）は NR OFF、こもる（NRなしを NR ON で再生）は NR ON
    for (const el of e.flNr.querySelectorAll<HTMLElement>("[data-nr]")) {
      const k = el.dataset.nr;
      el.classList.toggle(
        "on",
        (s.dolbyMode !== "off" && k === "label") ||
          (s.dolbyMode === "encodeOnly" && k === "off") ||
          (s.dolbyMode === "decodeOnly" && k === "on"),
      );
    }
    const deck = findDeck(s.deckId);
    lit(e.flDeck, "v", deck.id);
    lit(e.flMeter, "v", s.meterSource);
    lit(e.flOutput, "v", s.enabled ? "tape" : "source");
    for (const [id, b] of this.presetButtons) b.setAttribute("aria-pressed", String(id === t.id));

    const tuned = Object.entries(deck.values).some(([k, v]) => s[k as keyof TapeSettings] !== v);
    const deckName = tr(`deck.${deck.id}.name`);
    e.deckNote.textContent = tr("deck.noteLine", { name: deckName, note: tr(`deck.${deck.id}.note`), tuned: tuned ? tr("deck.tuned") : "" });
    e.player.title = tr("player.title", { deck: deckName, tuned: tuned ? tr("player.tuned") : "" });
    e.meter.title = tr(s.meterSource === "tape" ? "meter.title.tape" : "meter.title.source");
    e.output.title = tr(s.enabled ? "output.title.tape" : "output.title.source");
    const pct = (v: number) => `${v.toFixed(2)}%`;
    e.pinch.checked = s.pinchRoller;
    e.pinchPct.value = String(s.pinchRollerPct);
    e.pinchPct.disabled = !s.pinchRoller;
    e.pinchOut.value = tr("pinch.out", { pct: pct(s.pinchRollerPct), hz: PINCH_ROLLER_HZ.toFixed(2) });
    e.drift.checked = s.speedDrift;
    e.driftPct.value = String(s.speedDriftPct);
    e.driftPct.disabled = !s.speedDrift;
    e.driftOut.value = tr("drift.out", { pct: pct(s.speedDriftPct) });
    e.reel.checked = s.reelWow;
    e.reelPct.value = String(s.reelWowPct);
    e.reelPct.disabled = !s.reelWow;
    const r0 = reelHz(0);
    e.reelOut.value = withNote(pct(s.reelWowPct), `${tr("range", { a: r0.supply.toFixed(1), b: r0.takeUp.toFixed(1) })} Hz`);
    e.amp.checked = s.ampNoise;
    e.ampDb.value = String(s.ampNoiseDb);
    e.ampDb.disabled = !s.ampNoise;
    e.ampOut.value = `${signed(s.ampNoiseDb, 0)} dB`;
    e.motor.checked = s.motorNoise;
    e.motorDb.value = String(s.motorNoiseDb);
    e.motorDb.disabled = !s.motorNoise;
    e.motorOut.value = `${signed(s.motorNoiseDb, 0)} dB`;
    e.dolby.value = s.dolbyMode;
    e.bias.value = String(s.biasDb);
    e.biasOut.value = tr("bias.out", { v: signed(s.biasDb, 1), word: biasWord(s.biasDb) });
    e.tapePos.value = s.tapePosition;
    const bias = biasOffsetDb(t.type, s.tapePosition, s.biasDb);
    const mismatch = positionOf(t.type, s.tapePosition) !== t.type;
    e.tapePosOut.value = mismatch ? tr("tapePos.out", { v: signed(bias, 1), word: biasWord(bias) }) : "";
    const be = biasEffect(bias);
    e.playPos.value = s.playPosition;
    const mm = eqMismatch(recPos, s.playPosition);
    if (mm) {
      const hf = eqMismatchDb(10000, mm.tauRec, mm.tauPlay);
      e.playPosOut.value = tr("playPos.out", { v: signed(hf, 1), word: tr(hf > 0 ? "playPos.bright" : "playPos.dull") });
      e.playPosOut.title = tr("playPos.outTitle", {
        rec: Math.round(mm.tauRec * 1e6),
        play: Math.round(mm.tauPlay * 1e6),
        a: signed(eqMismatchDb(1000, mm.tauRec, mm.tauPlay), 1),
        b: signed(hf, 1),
      });
    } else {
      e.playPosOut.value = playPositionOf(recPos, s.playPosition) !== recPos ? tr("playPos.same70") : "";
      e.playPosOut.title = "";
    }
    e.tapePosOut.title = e.biasOut.title = tr("bias.effectTitle", {
      v: signed(bias, 1),
      hf: signed(be.hfShelfDb, 1),
      mol: signed(be.mol400Db, 1),
      sol: signed(be.sol10kDb, 1),
      mod: signed(be.modNoiseDb, 1),
    });
    e.rec.value = String(s.recLevelDb);
    e.recOut.value = `${signed(s.recLevelDb, 1)} dB`;

    e.typeChar.value = String(s.typeCharacter);
    e.typeCharOut.value = s.typeCharacter > 0 ? tr("typeChar.out", { pct: Math.round(s.typeCharacter * 100) }) : tr("typeChar.zero");
    e.typeCharOut.title = tr("typeChar.outTitle", {
      hiss: signed(totalHissDb(t, s.typeCharacter), 1),
      meas: signed(t.noiseDb, 1),
      hf: (tc.hfCutoffHz / 1000).toFixed(1),
      sol: signed(tc.sol10kDb, 1),
    });
    e.sat.checked = s.saturation;
    e.hf.checked = s.hfLoss;
    e.bump.checked = s.headBump;
    e.hiss.checked = s.hiss;
    e.hissTrim.value = String(s.hissTrimDb);
    e.hissTrim.disabled = !s.hiss;
    e.hissOut.value = `${signed(s.hissTrimDb, 0)} dB`;
    e.wow.checked = s.wowFlutter;
    e.wowPct.value = String(s.wowFlutterPct);
    e.wowPct.disabled = !s.wowFlutter;
    e.wowOut.value = wowLabel(s.wowFlutterPct);
    e.az.checked = s.azimuth;
    e.azArcmin.value = String(s.azimuthArcmin);
    e.azArcmin.disabled = !s.azimuth;
    e.azWander.value = String(s.azimuthWanderArcmin);
    e.azWander.disabled = !s.azimuth;
    e.azOut.value = withNote(`${signed(s.azimuthArcmin, 1)}′`, `10 kHz ${signed(azimuthLossDb(s.azimuthArcmin, 10000), 1)} dB`);
    e.azWanderOut.value = `${s.azimuthWanderArcmin.toFixed(1)}′`;
    e.mod.checked = s.modNoise;
    e.modDb.value = String(s.modNoiseDb);
    e.modDb.disabled = !s.modNoise;
    const modTotal = s.modNoiseDb + tc.modNoiseOffsetDb;
    e.modOut.value = tr("mod.out", { v: signed(modTotal, 0) });
    e.scrape.checked = s.scrapeFlutter;
    e.scrapePct.value = String(s.scrapeFlutterPct);
    e.scrapePct.disabled = !s.scrapeFlutter;
    e.scrapeOut.value =
      s.scrapeFlutterPct > 0
        ? withNote(`${s.scrapeFlutterPct.toFixed(2)}%`, `10 kHz ${signed(scrapeNoiseToSignalDb(s.scrapeFlutterPct, 10000), 0)} dB`)
        : "0%";
    e.drop.checked = s.dropout;
    e.dropRate.value = String(s.dropoutPerMinute);
    e.dropDepth.value = String(s.dropoutMaxUm);
    e.dropRate.disabled = e.dropDepth.disabled = !s.dropout;
    e.dropRateOut.value = tr("dropRate.out", { n: s.dropoutPerMinute });
    e.dropDepthOut.value = withNote(`${s.dropoutMaxUm.toFixed(1)} µm`, `10 kHz ${signed(-spacingLossDb(s.dropoutMaxUm, 10000), 0)} dB`);

    const line = (text: string) => Object.assign(document.createElement("p"), { textContent: text });
    e.spec.title = tr("spec.title");
    e.spec.replaceChildren(
      line(tapeFullName(t)),
      line(
        tr("spec.measured", {
          mol: signed(t.mol400Db, 1),
          sol: signed(t.sol10kDb, 1),
          noise: signed(t.noiseDb, 1),
          noiseA: signed(t.noiseADb, 1),
        }),
      ),
      line(tr("spec.estimated", { hf: (t.hfCutoffHz / 1000).toFixed(1), bumpHz: t.bumpHz, bumpDb: signed(t.bumpDb, 1) })),
      line(
        tr("spec.character", {
          pct: Math.round(s.typeCharacter * 100),
          hf: (tc.hfCutoffHz / 1000).toFixed(1),
          sol: signed(tc.sol10kDb, 1),
          hiss: signed(totalHissDb(t, s.typeCharacter), 1),
        }),
      ),
    );
    if (bias !== 0) {
      e.spec.append(
        line(
          tr("spec.bias", {
            v: signed(bias, 1),
            word: biasWord(bias),
            hf: signed(be.hfShelfDb, 1),
            mol: signed(t.mol400Db + be.mol400Db, 1),
            sol: signed(tc.sol10kDb + be.sol10kDb, 1),
          }),
        ),
      );
    }
  }
}
