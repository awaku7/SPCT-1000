/**
 * FL 管の領域の「再生中の曲」の表示と、下のパネルの再生・停止・前・次のボタン。
 * content script から届く曲の情報を、ドットマトリクス風の書体で出す。
 * 曲の情報は表示に使うだけで、保存も送信もしない。アートワークは Spotify の画像の URL をそのまま読み込む
 * （画像を受け取る通信だけが起きる）。
 */
import type { NowPlaying, NowPlayingMessage, NowPlayingRequest } from "./nowplaying";
import { availableControls, offersEnable, resolvePlaying, type ControlCommand, type ControlRequest, type ControlResponse } from "./mediactl";
import { reloadWithScripts } from "./enable-controls";
import { onLocaleChange, t, type MessageKey } from "./i18n";

const DOT_FONT_FAMILY = "SPCT Dot";
const DOT_FONT_FILE = "fonts/dotgothic16-regular.ttf";
/** 長い文字が流れる速さ（px/秒） */
const SCROLL_PX_PER_SEC = 40;
/** 窓を開いてから、操作が届かないと判断するまで（ミリ秒） */
const SETTLE_MS = 2000;

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

export class NowPlayingView {
  private readonly el = {
    root: $("nowPlaying"),
    art: $<HTMLImageElement>("npArt"),
    title: $("npTitle"),
    artist: $("npArtist"),
    album: $("npAlbum"),
    buttons: {
      stop: $<HTMLButtonElement>("tpStop"),
      play: $<HTMLButtonElement>("tpPlay"),
      prev: $<HTMLButtonElement>("tpPrev"),
      next: $<HTMLButtonElement>("tpNext"),
    } satisfies Record<ControlCommand, HTMLButtonElement>,
    enable: $<HTMLButtonElement>("tpEnable"),
  };
  private actions: string[] = [];
  /** 最後に操作した結果（検証用の情報に出す） */
  private lastControl = "-";
  private info: NowPlaying | null = null;
  private answered = false;
  /** settled: 窓を開いて少し待った。enabled: 今のページは、操作を受け取れるように読み込み直した。busy: 読み込み直している */
  private readonly enableState = { settled: false, enabled: false, busy: false };
  /** 曲の情報がないときに出している案内 */
  private hint: MessageKey = "np.hint";

  /**
   * @param audible 計測しているタブの音が、今出ているか。Spotify が再生状態を報告しないときに使う
   */
  constructor(
    private readonly tabId: number | null,
    private readonly audible: () => boolean = () => false,
  ) {
    void this.loadFont();
    // 読み込めなかったアートワークは出さない（枠ごと隠す）
    this.el.art.addEventListener("error", () => this.el.art.removeAttribute("src"));
    chrome.runtime.onMessage.addListener((msg: NowPlayingMessage, sender) => {
      if (msg?.type !== "spct-nowplaying" || sender.tab?.id !== this.tabId) return;
      this.answered = true;
      this.actions = msg.actions ?? [];
      this.show(msg.info);
    });
    for (const [command, b] of Object.entries(this.el.buttons) as [ControlCommand, HTMLButtonElement][]) {
      b.addEventListener("click", () => void this.control(command));
    }
    this.el.enable.addEventListener("click", () => void this.enableControls());
    window.setTimeout(() => {
      this.enableState.settled = true;
      this.updateEnable();
    }, SETTLE_MS);
    new ResizeObserver(() => this.layoutScroll()).observe(this.el.root);
    // タブのページが読み込み直されると、アイコンで入れたスクリプトは消える。問い合わせ直して、なければ案内を出す
    chrome.tabs.onUpdated.addListener((id, change) => {
      if (id !== this.tabId || change.status !== "complete") return;
      window.setTimeout(() => void this.ask(true), 800);
    });
    // 再生状態の報告がないときは音で判断するので、音の有無に合わせて表示を更新する
    window.setInterval(() => this.updatePlaying(), 500);
    this.show(null);
    // 言語が変わったら、案内などを出し直す
    onLocaleChange(() => this.show(this.info, this.hint));
    void this.ask();
  }

  /** content script に今の情報を問い合わせる。reloaded: ページが読み込み直された後 */
  private async ask(reloaded = false): Promise<void> {
    if (this.tabId === null) return;
    try {
      const req: NowPlayingRequest = { type: "spct-nowplaying-get" };
      const res = (await chrome.tabs.sendMessage(this.tabId, req)) as NowPlayingMessage | undefined;
      this.answered = true;
      this.actions = res?.actions ?? [];
      this.show(res?.info ?? null);
    } catch (e) {
      // ページが読み込み直されたなどで、スクリプトが入っていない（アイコンを押すと入れ直す）
      console.info("[SPCT] 曲の情報を問い合わせられませんでした", e);
      if (!this.answered || reloaded) {
        this.answered = false;
        this.actions = [];
        this.enableState.enabled = false;
        this.show(null, "np.reinject");
      }
    }
  }

  /** Spotify を操作する（メディアキーと同じ処理を呼ぶ。停止は一時停止） */
  private async control(command: ControlCommand): Promise<void> {
    if (this.tabId === null) return;
    try {
      const req: ControlRequest = { type: "spct-control", command };
      const res = (await chrome.tabs.sendMessage(this.tabId, req)) as ControlResponse | undefined;
      this.lastControl = `${command} → ${res?.action ?? "呼べず"}（再生中と判断=${this.playing()}）`;
      if (!res?.ok) console.info("[SPCT] このサイトはこの操作を受け付けていません", command);
    } catch (e) {
      this.lastControl = `${command} → 送れず`;
      console.info("[SPCT] 操作できませんでした", e);
    }
  }

  /** 利用者が押したときだけ、タブを読み込み直して操作ボタンを使えるようにする */
  private async enableControls(): Promise<void> {
    if (this.tabId === null || this.enableState.busy) return;
    this.enableState.busy = true;
    this.updateEnable();
    const result = await reloadWithScripts(this.tabId);
    this.enableState.busy = false;
    this.enableState.enabled = result === "ok";
    if (result === "noAccess") this.show(null, "np.reinject");
    this.updateEnable();
  }

  private updateEnable(): void {
    this.el.enable.hidden = this.tabId === null || !offersEnable(this.actions, this.enableState);
  }

  /** 今、再生中か（Spotify の報告、なければ音の有無） */
  private playing(): boolean {
    return this.info ? resolvePlaying(this.info.state, this.audible()) : false;
  }

  /** 再生中は、再生ボタンのまわりを光らせる */
  private updatePlaying(): void {
    const play = this.el.buttons.play;
    const playing = this.playing();
    play.classList.toggle("playing", playing);
    play.title = t(playing ? "np.playing" : "tp.play");
  }

  /** 検証用の情報（開発ビルドのみ表示） */
  debugText(): string {
    const state = this.info?.state ?? "（曲の情報なし）";
    return `再生状態=${state} / 登録された操作=${this.actions.join(",") || "なし"} / 最後の操作: ${this.lastControl}`;
  }

  private async loadFont(): Promise<void> {
    try {
      const face = new FontFace(DOT_FONT_FAMILY, `url(${chrome.runtime.getURL(DOT_FONT_FILE)})`);
      document.fonts.add(await face.load());
      this.layoutScroll();
    } catch (e) {
      console.warn("[SPCT] ドットの書体を読み込めませんでした", e);
    }
  }

  private show(info: NowPlaying | null, hint: MessageKey = "np.hint"): void {
    const e = this.el;
    this.hint = hint;
    const prevArt = this.info?.artworkUrl ?? null;
    this.info = info;
    e.root.classList.toggle("empty", !info);
    setText(e.title, info?.title ?? t(hint));
    setText(e.artist, info?.artist ?? "");
    setText(e.album, info?.album ?? "");
    const art = info?.artworkUrl ?? null;
    if (art !== prevArt || !art) {
      if (art) e.art.src = art;
      else e.art.removeAttribute("src");
    }
    e.art.alt = info ? t("np.artAlt", { name: info.album || info.title }) : "";
    const c = availableControls(this.actions);
    for (const [command, b] of Object.entries(e.buttons) as [ControlCommand, HTMLButtonElement][]) b.disabled = !c[command];
    this.updateEnable();
    this.updatePlaying();
    this.layoutScroll();
  }

  /** 枠に収まらない行だけ、横に流す */
  private layoutScroll(): void {
    for (const line of [this.el.title, this.el.artist, this.el.album]) {
      const inner = line.firstElementChild as HTMLElement | null;
      if (!inner) continue;
      const over = inner.scrollWidth - line.clientWidth;
      const scroll = over > 2;
      line.classList.toggle("scroll", scroll);
      if (scroll) {
        // 端で少し止まりながら往復する
        line.style.setProperty("--shift", `${-over}px`);
        line.style.setProperty("--dur", `${Math.max(4, (over * 2) / SCROLL_PX_PER_SEC + 3)}s`);
      }
    }
  }
}

function setText(line: HTMLElement, text: string): void {
  let inner = line.firstElementChild as HTMLElement | null;
  if (!inner) {
    inner = document.createElement("span");
    line.append(inner);
  }
  if (inner.textContent !== text) inner.textContent = text;
  line.title = text;
}
