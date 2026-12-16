/**
 * Service Worker: アイコンの有効化、streamId の取得、曲の情報を読むスクリプトの注入、メーター窓の管理。
 * Service Worker は停止しうるので、状態はグローバル変数に持たず、
 * 既存の窓は毎回 chrome.runtime.getContexts() で探す。
 */
import {
  METER_PAGE,
  VIEW_HEIGHT,
  VIEW_WIDTH,
  buildMeterHash,
  parseMeterHash,
  type MeterStateRequest,
  type MeterStateResponse,
} from "./shared";

const METER_URL = chrome.runtime.getURL(METER_PAGE);

/** 窓の枠とタイトルバーの仮の大きさ。正確な補正は meter.html 側で行う */
const FRAME_GUESS_W = 0;
const FRAME_GUESS_H = 28;

/** アイコンは普通のウェブページ（http / https）で押せる。ブラウザの内部のページなどでは取り込めないので押せない */
function pageRules(): chrome.events.Rule[] {
  const conditions = [new chrome.declarativeContent.PageStateMatcher({ pageUrl: { schemes: ["https", "http"] } })];
  return [{ conditions, actions: [new chrome.declarativeContent.ShowAction()] }];
}

/**
 * 曲の情報を読むスクリプトと、操作の処理を受け取るページ側のスクリプトを、アイコンを押したタブにだけ入れる
 * （activeTab で、そのタブへの一時的な許可が出ている間だけできる）。open.spotify.com には最初から入っているが、
 * 拡張を入れる前から開いていたタブのために、そこでも入れる（2 回目は何もしない）
 */
async function injectNowPlaying(tabId: number): Promise<void> {
  try {
    await chrome.scripting.executeScript({ target: { tabId }, files: ["mediactl-main.js"], world: "MAIN" });
    await chrome.scripting.executeScript({ target: { tabId }, files: ["nowplaying-content.js"] });
  } catch (e) {
    // スクリプトを入れられないページ（ウェブストアなど）でも、メーターは動かす
    console.info("[SPCT] このタブには曲の情報を読むスクリプトを入れられませんでした", e);
  }
}

chrome.runtime.onInstalled.addListener(() => {
  void chrome.action.disable();
  chrome.declarativeContent.onPageChanged.removeRules(undefined, () => {
    chrome.declarativeContent.onPageChanged.addRules(pageRules());
  });
});

chrome.runtime.onStartup.addListener(() => {
  void chrome.action.disable();
});

interface MeterContext {
  tabId: number;
  targetTabId: number | null;
  windowId: number;
}

async function findMeters(): Promise<MeterContext[]> {
  const contexts = await chrome.runtime.getContexts({
    contextTypes: [chrome.runtime.ContextType.TAB],
  });
  const result: MeterContext[] = [];
  for (const c of contexts) {
    if (!c.documentUrl?.startsWith(METER_URL)) continue;
    const hashAt = c.documentUrl.indexOf("#");
    const targetTabId = hashAt >= 0 ? parseMeterHash(c.documentUrl.slice(hashAt)).tabId : null;
    result.push({ tabId: c.tabId, targetTabId, windowId: c.windowId });
  }
  return result;
}

/** メーターの窓がエラーで止まっているか。答えがなければ、動いているものとして扱う */
async function isStopped(targetTabId: number): Promise<boolean> {
  try {
    const req: MeterStateRequest = { type: "spct-meter-state", tabId: targetTabId };
    const res = (await chrome.runtime.sendMessage(req)) as MeterStateResponse | undefined;
    return res?.stopped === true;
  } catch {
    return false;
  }
}

/** 連打で窓が二重に開かないようにするための一時的な印（SW停止で消えても問題ない） */
let busy = false;

chrome.action.onClicked.addListener((tab) => {
  if (busy) return;
  busy = true;
  void openMeter(tab)
    .catch((e: unknown) => console.error("[SPCT] メーターを開けませんでした", e))
    .finally(() => {
      busy = false;
    });
});

async function openMeter(tab: chrome.tabs.Tab): Promise<void> {
  const targetTabId = tab.id;
  if (targetTabId === undefined || targetTabId === chrome.tabs.TAB_ID_NONE) return;

  const meters = await findMeters();

  // 同じタブ: 既存の窓を前面に出すだけ（二重取得しない）。エラーで止まっていたら、下に進んで開き直す
  const same = meters.find((m) => m.targetTabId === targetTabId);
  if (same && !(await isStopped(targetTabId))) {
    // ページを読み込み直してスクリプトが消えていたら、入れ直す
    await injectNowPlaying(targetTabId);
    await chrome.windows.update(same.windowId, { focused: true });
    return;
  }

  // 別のタブ、または止まった窓: 新しい streamId を取ってから既存の窓を閉じ、開き直す
  const streamId = await chrome.tabCapture.getMediaStreamId({ targetTabId });
  await injectNowPlaying(targetTabId);

  await Promise.all(meters.map((m) => chrome.tabs.remove(m.tabId).catch(() => undefined)));

  await chrome.windows.create({
    url: `${METER_URL}${buildMeterHash(streamId, targetTabId)}`,
    type: "popup",
    width: VIEW_WIDTH + FRAME_GUESS_W,
    height: VIEW_HEIGHT + FRAME_GUESS_H,
    focused: true,
  });
}
