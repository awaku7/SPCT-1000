/**
 * ページと同じ実行環境で動くスクリプト。open.spotify.com には document_start で入れ、ほかのサイトには
 * 利用者が拡張のアイコンを押したタブにだけ、その時点で入れる（それより前に登録された処理は受け取れないので、
 * サイトが登録し直したときから操作が効く）。
 * サイトが Media Session に登録する操作の処理（メディアキーで呼ばれるもの）を受け取っておき、
 * content script から指示があったときに同じ処理を呼ぶ。登録そのものは今までどおりサイトの処理に渡す。
 * DOM は読み書きしない。呼べる操作は再生、一時停止、次の曲、前の曲だけ。
 *
 * content script として読み込まれるので、出力に import が残らないようにする（型と定数だけを使う）。
 */
import { EVENT_ACTIONS, EVENT_INVOKE, EVENT_QUERY, isControlAction, type ControlAction } from "./mediactl";

(() => {
  // アイコンを押すたびに入れ直すので、2 回目以降は何もしない
  const LOADED = Symbol.for("spct.mediactl.loaded");
  if (LOADED in window) return;
  Object.defineProperty(window, LOADED, { value: true });

  const handlers = new Map<ControlAction, MediaSessionActionHandler>();
  const proto = MediaSession.prototype;
  const original = proto.setActionHandler;

  const announce = () => {
    document.dispatchEvent(new CustomEvent(EVENT_ACTIONS, { detail: JSON.stringify([...handlers.keys()]) }));
  };

  proto.setActionHandler = function (this: MediaSession, action: MediaSessionAction, handler: MediaSessionActionHandler | null) {
    if (isControlAction(action)) {
      if (handler) handlers.set(action, handler);
      else handlers.delete(action);
      announce();
    }
    return original.call(this, action, handler);
  };

  document.addEventListener(EVENT_INVOKE, (ev) => {
    const action = (ev as CustomEvent<unknown>).detail;
    if (!isControlAction(action)) return;
    const h = handlers.get(action);
    if (!h) return;
    try {
      h({ action });
    } catch (e) {
      console.warn("[SPCT] 操作を呼べませんでした", action, e);
    }
  });
  document.addEventListener(EVENT_QUERY, announce);
})();
