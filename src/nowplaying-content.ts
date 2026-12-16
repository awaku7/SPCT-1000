/**
 * content script: Media Session の曲の情報を、変わったときに拡張へ送る。
 * open.spotify.com には最初から入れ、ほかのサイトには利用者が拡張のアイコンを押したタブにだけ入れる。
 * サイトの画面の要素（DOM）は読み書きしない。曲の情報は拡張の中でだけ使い、外へは送らない。
 *
 * content script は ES モジュールとして読み込まれないので、出力に import が残らないようにする。
 * nowplaying.ts の関数はここからしか使わない（メーターの窓は型だけ使う）ので、ビルドでこのファイルに埋め込まれる。
 */
import { toNowPlaying, type NowPlaying, type NowPlayingMessage, type NowPlayingRequest } from "./nowplaying";
import { COMMAND_ACTION, EVENT_ACTIONS, EVENT_INVOKE, EVENT_QUERY, isControlAction, type ControlRequest, type ControlResponse } from "./mediactl";

// アイコンを押すたびに入れ直すので、2 回目以降は何もしない
const LOADED = "__spctNowPlayingLoaded";
if (!(LOADED in globalThis)) {
  Object.defineProperty(globalThis, LOADED, { value: true });
  const POLL_MS = 1000;
  /** 開発ビルドだけ、テストページ（http://localhost）のアートワークも許す。配布用ビルドでは取り除かれる */
  const EXTRA = __DEV__ ? (u: URL) => u.protocol === "http:" && u.hostname === "localhost" : undefined;
  /**
   * アートワークは、サイトが Media Session に渡している画像の URL（https のみ）を、メーターの窓がそのまま読み込む。
   * 画像を受け取るだけで、こちらからは何も送らない（リファラーも送らない）。2026-12-16 に、Spotify 以外のサイトにも広げることで合意
   */
  function read(): NowPlaying | null {
    const ms = navigator.mediaSession;
    return toNowPlaying(ms.metadata, ms.playbackState, EXTRA);
  }

  let last = "";
  let timer = 0;
  /** ページ側のスクリプト（mediactl-main）から届いた、サイトが登録している操作 */
  let actions: string[] = [];

  document.addEventListener(EVENT_ACTIONS, (ev) => {
    try {
      const list: unknown = JSON.parse(String((ev as CustomEvent<unknown>).detail));
      actions = Array.isArray(list) ? list.filter(isControlAction) : [];
    } catch {
      actions = [];
    }
    poll();
  });
  // こちらが後から読み込まれるので、一覧を送り直してもらう
  document.dispatchEvent(new CustomEvent(EVENT_QUERY));

  function message(): NowPlayingMessage {
    return { type: "spct-nowplaying", info: read(), actions: [...actions] };
  }

  function poll(): void {
    try {
      const msg = message();
      const key = JSON.stringify(msg);
      if (key === last) return;
      last = key;
      // 受け手（メーターの窓）がいないときは失敗するが、それでよい
      chrome.runtime.sendMessage(msg).catch(() => undefined);
    } catch {
      // 拡張が更新・削除されると以降は送れないので、止める
      window.clearInterval(timer);
    }
  }

  chrome.runtime.onMessage.addListener(
    (msg: NowPlayingRequest | ControlRequest, _sender, sendResponse: (r: NowPlayingMessage | ControlResponse) => void) => {
      if (msg?.type === "spct-nowplaying-get") {
        sendResponse(message());
      } else if (msg?.type === "spct-control") {
        const action = COMMAND_ACTION[msg.command] ?? null;
        const ok = action !== null && actions.includes(action);
        if (ok) document.dispatchEvent(new CustomEvent(EVENT_INVOKE, { detail: action }));
        sendResponse({ ok, action: ok ? action : null });
        // 状態の変化をすぐに返す
        window.setTimeout(poll, 150);
      }
    },
  );

  timer = window.setInterval(poll, POLL_MS);
  poll();
}
