/**
 * meter.html（独立ウィンドウ）: タブの音声を取得し、そのまま鳴らしながらピークを計測して、
 * FL管風のメーターに表示する。
 */
import { DeckControls } from "./controls";
import { FONT_FAMILY, FONT_FILE } from "./meter-config";
import { dbfsToMeterDb, initialChannel, stepChannel, toDbfs, type ChannelState } from "./meter-logic";
import { MeterRenderer } from "./meter-render";
import type { PeakMessage } from "./peak-worklet";
import { CHASSIS_HEIGHT, CHASSIS_WIDTH, parseMeterHash, type MeterStateRequest, type MeterStateResponse } from "./shared";
import { NowPlayingView } from "./nowplaying-view";
import { TapeEngine } from "./tape/engine";
import { loadSettings, loadUiState, saveSettings, saveUiState } from "./tape/settings";
import { resolveLocale, setLocale, t } from "./i18n";

/** 完全な無音がこの秒数続いたら「曲を再生すると…」を出す */
const SILENT_NOTICE_SEC = 3;
/** 描画が長く止まった後の1フレームで進める時間の上限（秒） */
const MAX_FRAME_DT = 0.1;

// 画面の言語（設定がなければブラウザに合わせる）。ほかの画面の部品を作る前に決める
setLocale(resolveLocale(loadUiState().lang, navigator.languages));

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const ui = {
  canvas: $<HTMLCanvasElement>("meter"),
  notice: $("notice"),
  start: $<HTMLButtonElement>("start"),
};

// ---- 状態 ----
type Fatal = "restart" | "tabClosed" | null;
let fatal: Fatal = null;
let needsClick = false;

let ctx: AudioContext | null = null;
let stream: MediaStream | null = null;
let track: MediaStreamTrack | null = null;
let tape: TapeEngine | null = null;

/** 未描画のまま受信したピークの最大（描画が間引かれても捨てない） */
const pending: [number, number] = [0, 0];
let channels: [ChannelState, ChannelState] = [initialChannel(), initialChannel()];

/** 受信の記録（performance.now() のミリ秒） */
let firstMsgAt = -1;
let lastMsgAt = -1;
let lastNonZeroAt = -1;

function onPeak(m: PeakMessage): void {
  const now = performance.now();
  if (firstMsgAt < 0) firstMsgAt = now;
  lastMsgAt = now;
  // 無音の判定は取得したままの音で行う（再生音にはテープのヒスが乗るため）
  if (m.raw > 0) lastNonZeroAt = now;
  if (m.l > pending[0]) pending[0] = m.l;
  if (m.r > pending[1]) pending[1] = m.r;
  if (__DEV__) debug.onPeak(m, now);
}

/** 直近 sec 秒間がすべて完全なゼロか。データが来ていなければ null */
function allZeroFor(sec: number, now: number): boolean | null {
  if (firstMsgAt < 0 || now - lastMsgAt > 500) return null;
  if (lastNonZeroAt >= 0 && now - lastNonZeroAt < sec * 1000) return false;
  return now - firstMsgAt >= sec * 1000 ? true : null;
}

// ---- 描画 ----
const renderer = new MeterRenderer(ui.canvas);
let lastFrame = performance.now();
let lastSlow = 0;

function frame(now: number): void {
  const dt = Math.min(MAX_FRAME_DT, Math.max(0, (now - lastFrame) / 1000));
  lastFrame = now;
  const peaks: [number, number] = [pending[0], pending[1]];
  pending[0] = pending[1] = 0;
  channels = [
    stepChannel(channels[0], dbfsToMeterDb(toDbfs(peaks[0])), dt),
    stepChannel(channels[1], dbfsToMeterDb(toDbfs(peaks[1])), dt),
  ];
  renderer.draw([channels[0].glow, channels[1].glow]);
  if (__DEV__) debug.onFrame(peaks, now);

  if (now - lastSlow >= 100) {
    lastSlow = now;
    updateNotice(now);
    if (__DEV__) debug.update(now);
  }
  requestAnimationFrame(frame);
}

function updateNotice(now: number): void {
  let text = "";
  if (fatal) text = t(fatal === "restart" ? "notice.restart" : "notice.tabClosed");
  else if (!needsClick && allZeroFor(SILENT_NOTICE_SEC, now) === true) text = t("notice.silent");
  if (ui.notice.textContent !== text) ui.notice.textContent = text;
  ui.notice.hidden = text === "";
}

/** 筐体を窓の幅に合わせて拡大縮小する（CSS の zoom）。倍率が変わったら、メーターの事前描画もやり直す */
let zoom = 1;
function applyZoom(): void {
  const z = Math.max(0.5, window.innerWidth / CHASSIS_WIDTH);
  if (Math.abs(z - zoom) < 1e-4 && document.documentElement.style.getPropertyValue("--z")) return;
  zoom = z;
  document.documentElement.style.setProperty("--z", String(z));
  renderer.build();
}

/** 表示の大きさや画面の倍率が変わったら、事前描画をやり直す */
function watchSize(): void {
  window.addEventListener("resize", () => {
    applyZoom();
    void fitWindow(window.innerWidth);
  });
  new ResizeObserver(() => renderer.build()).observe(ui.canvas);
  const watchDpr = () => {
    matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`).addEventListener(
      "change",
      () => {
        renderer.build();
        watchDpr();
      },
      { once: true },
    );
  };
  watchDpr();
}

/** 書体は拡張に同梱したものを使う（外部から読み込まない） */
async function loadFont(): Promise<void> {
  try {
    const face = new FontFace(FONT_FAMILY, `url(${chrome.runtime.getURL(FONT_FILE)})`, { weight: "600" });
    document.fonts.add(await face.load());
  } catch (e) {
    console.warn("[SPCT] 書体を読み込めませんでした", e);
  }
  renderer.build();
}

// ---- 再生中の曲 ----
/** 直近この秒数に音があれば「音が出ている」とみなす（Spotify が再生状態を報告しないときの判断） */
const AUDIBLE_SEC = 1;
let nowPlaying: NowPlayingView | null = null;

// ---- 音声 ----
async function start(): Promise<void> {
  const { streamId, tabId } = parseMeterHash(location.hash);
  nowPlaying = new NowPlayingView(tabId, () => allZeroFor(AUDIBLE_SEC, performance.now()) === false);

  if (tabId !== null) {
    chrome.tabs.onRemoved.addListener((id) => {
      if (id === tabId) setFatal("tabClosed");
    });
  }
  if (!streamId) {
    console.error("[SPCT] streamId がありません", location.hash);
    setFatal("restart");
    return;
  }

  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        mandatory: {
          chromeMediaSource: "tab",
          chromeMediaSourceId: streamId,
        },
      },
    } as unknown as MediaStreamConstraints);
  } catch (e) {
    // streamId の失効・再利用（窓の再読み込みなど）
    console.error("[SPCT] getUserMedia に失敗しました", e);
    setFatal("restart");
    return;
  }

  track = stream.getAudioTracks()[0] ?? null;
  track?.addEventListener("ended", () => {
    console.warn("[SPCT] 音声トラックが終了しました");
    if (fatal === null) setFatal("restart");
  });

  ctx = new AudioContext();
  const loadWorklet = async (file: string) => {
    try {
      await ctx!.audioWorklet.addModule(chrome.runtime.getURL(file));
      return true;
    } catch (e) {
      console.error(`[SPCT] AudioWorklet（${file}）を読み込めませんでした`, e);
      return false;
    }
  };
  const [peak, azimuth, dropout, dolby] = await Promise.all([
    loadWorklet("peak-worklet.js"),
    loadWorklet("azimuth-worklet.js"),
    loadWorklet("dropout-worklet.js"),
    loadWorklet("dolby-worklet.js"),
  ]);
  // 読み込んでいる間にタブが閉じられたなど、すでに止まっていれば続けない（案内も上書きしない）
  if (fatal !== null) return;
  if (!peak) {
    // メーターと無音の判定がどちらも計測ノード頼みなので、読み込めなければ
    // 他の開始失敗と同じく、再起動の案内（notice.restart）で止める
    setFatal("restart");
    return;
  }

  const source = ctx.createMediaStreamSource(stream);
  // 取得中はタブの音が止まるため、出力へ戻す（必須）。テープシミュレータがオフなら加工しない
  tape = new TapeEngine(ctx, source, { azimuth, dropout, dolby });
  tape.apply(controls.settings);
  tape.output.connect(ctx.destination);

  try {
    // 入力0: メーターに出す音（モニターの SOURCE / TAPE、テープがオフなら出力）、入力1: 取得したままの音（無音の判定）
    const node = new AudioWorkletNode(ctx, "spct-peak", {
      numberOfInputs: 2,
      numberOfOutputs: 0,
      channelCount: 2,
      channelCountMode: "explicit",
      channelInterpretation: "speakers",
    });
    node.port.onmessage = (ev: MessageEvent<PeakMessage>) => onPeak(ev.data);
    tape.meter.connect(node, 0, 0);
    source.connect(node, 0, 1);
  } catch (e) {
    console.error("[SPCT] 計測ノードを作れませんでした", e);
  }

  ctx.addEventListener("statechange", () => {
    console.info("[SPCT] AudioContext:", ctx?.state);
    if (ctx?.state === "running") setNeedsClick(false);
  });
  ensureRunning();
}

function ensureRunning(): void {
  if (!ctx || ctx.state === "running" || ctx.state === "closed") return;
  void ctx.resume().catch((e: unknown) => console.warn("[SPCT] resume() に失敗しました", e));
  // resume() は自動再生の制限で保留されることがあるので、少し待って判断する
  setTimeout(() => {
    if (ctx && ctx.state !== "running" && ctx.state !== "closed") {
      console.warn("[SPCT] AudioContext が開始しません:", ctx.state);
      setNeedsClick(true);
    }
  }, 500);
}

function setNeedsClick(v: boolean): void {
  needsClick = v && fatal === null;
  ui.start.hidden = !needsClick;
  if (needsClick) ui.start.focus();
}

function setFatal(f: Exclude<Fatal, null>): void {
  fatal = f;
  setNeedsClick(false);
  stop();
  updateNotice(performance.now());
}

function stop(): void {
  stream?.getTracks().forEach((t) => t.stop());
  tape?.dispose();
  if (ctx && ctx.state !== "closed") void ctx.close();
}

ui.start.addEventListener("click", () => {
  void ctx?.resume().then(() => setNeedsClick(false));
});

window.addEventListener("pagehide", stop);

// アイコンが押されたとき、Service Worker がこの窓を開き直すかどうかを決めるために問い合わせてくる
chrome.runtime.onMessage.addListener((msg: MeterStateRequest, _sender, sendResponse: (r: MeterStateResponse) => void) => {
  if (msg?.type !== "spct-meter-state" || msg.tabId !== parseMeterHash(location.hash).tabId) return;
  sendResponse({ stopped: fatal !== null });
});

// ---- 窓の大きさ ----
/**
 * 筐体が幅いっぱいに収まり、下に開いたパネル（と検証用の情報）が全部見える高さに窓を合わせる。
 * chrome.windows.update の幅と高さには枠が含まれるので、実際の差を測って補正する。
 */
async function fitWindow(width: number): Promise<void> {
  const panels = [$("tapePanel"), $("deck"), $("debugPanel")].reduce((h, el) => h + el.offsetHeight, 0);
  const height = Math.round((width * CHASSIS_HEIGHT) / CHASSIS_WIDTH) + panels;
  if (window.innerWidth === width && window.innerHeight === height) return;
  const dw = window.outerWidth - window.innerWidth;
  const dh = window.outerHeight - window.innerHeight;
  try {
    const w = await chrome.windows.getCurrent();
    if (w.id === undefined || w.type !== "popup") return;
    await chrome.windows.update(w.id, { width: width + dw, height: height + dh });
  } catch (e) {
    console.warn("[SPCT] 窓の大きさを合わせられませんでした", e);
  }
}

// ---- テープシミュレータの操作 ----
const controls = new DeckControls(
  loadSettings(),
  (s) => {
    saveSettings(s);
    tape?.apply(s);
  },
  () => void fitWindow(window.innerWidth),
);

// ---- 検証用の情報（開発ビルドのみ。配布用ビルドでは __DEV__ が false になり取り除かれる） ----
const debug = (() => {
  if (!__DEV__) return { onPeak() {}, onFrame() {}, update() {} } as const;
  const HOLD_MS = 1500;
  const out = (id: string) => $<HTMLOutputElement>(id);
  const el = {
    L: out("dbgL"),
    R: out("dbgR"),
    ctx: out("dbgCtx"),
    track: out("dbgTrack"),
    zero: out("dbgZero"),
    rate: out("dbgRate"),
    latency: out("dbgLatency"),
    ms: out("dbgMediaSession"),
  };
  const history: [Array<[number, number]>, Array<[number, number]>] = [[], []];
  const latest: [number, number] = [0, 0];
  let count = 0;
  let rate = 0;
  let rateFrom = performance.now();

  const fmt = (db: number) => (db === Number.NEGATIVE_INFINITY ? "−∞" : (db >= 0.05 ? "+" : "") + db.toFixed(1).replace("-", "−"));
  return {
    onPeak(_m: PeakMessage, _now: number) {
      count++;
    },
    onFrame(peaks: [number, number], now: number) {
      for (let i = 0; i < 2; i++) {
        const h = history[i as 0 | 1];
        if (peaks[i]! > 0) {
          h.push([now, peaks[i]!]);
          latest[i] = peaks[i]!;
        }
        while (h.length > 0 && now - h[0]![0] > HOLD_MS) h.shift();
        if (h.length === 0) latest[i] = 0;
      }
    },
    update(now: number) {
      if (now - rateFrom >= 1000) {
        rate = (count * 1000) / (now - rateFrom);
        count = 0;
        rateFrom = now;
      }
      (["L", "R"] as const).forEach((k, i) => {
        const max = history[i]!.reduce((m, [, p]) => Math.max(m, p), 0);
        const s = channels[i]!;
        el[k].value = `現在 ${fmt(toDbfs(latest[i]!))} / 最大1.5秒 ${fmt(toDbfs(max))}（目盛り ${fmt(s.level)}）`;
      });
      el.ctx.value = ctx ? `${ctx.state} / ${ctx.sampleRate} Hz` : "未作成";
      if (track) {
        const st = track.getSettings();
        el.track.value = `${track.readyState} / muted=${track.muted}${st.sampleRate ? ` / ${st.sampleRate} Hz` : ""}`;
      } else el.track.value = "なし";
      const z = allZeroFor(1, now);
      el.zero.value = z === null ? "判定できません" : z ? "はい" : "いいえ";
      el.rate.value = `${rate.toFixed(1)} 回/秒`;
      el.ms.value = nowPlaying?.debugText() ?? "-";
      el.latency.value = ctx
        ? `base ${(ctx.baseLatency * 1000).toFixed(1)} ms / output ${(ctx.outputLatency * 1000).toFixed(1)} ms`
        : "-";
    },
  };
})();

// ---- 起動 ----
if (__DEV__) {
  const toggle = $<HTMLButtonElement>("debugToggle");
  const set = (open: boolean) => {
    $("debug").hidden = !open;
    toggle.setAttribute("aria-expanded", String(open));
  };
  set(loadUiState().debugOpen);
  toggle.addEventListener("click", () => {
    const open = $("debug").hidden !== false;
    set(open);
    saveUiState({ debugOpen: open });
    void fitWindow(window.innerWidth);
  });
  $("debugPanel").hidden = false;
}
applyZoom();
watchSize();
void loadFont();
requestAnimationFrame(frame);
requestAnimationFrame(() => void fitWindow(CHASSIS_WIDTH));
void start();
