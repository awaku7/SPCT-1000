/**
 * Spotify の操作（再生/一時停止、次の曲、前の曲）の取り決め。ページ側と content script 側で共用する（型と定数のみ）。
 *
 * Spotify はメディアキーや OS の再生表示のために、Media Session に操作の処理を登録している。
 * ページと同じ実行環境で動くスクリプト（mediactl-main.ts）がその登録を受け取っておき、
 * 拡張からの指示で同じ処理を呼ぶ。Spotify の DOM は読み書きしない。
 */

/** 拡張から呼べる操作（Media Session の操作名） */
export const CONTROL_ACTIONS = ["play", "pause", "previoustrack", "nexttrack"] as const;
export type ControlAction = (typeof CONTROL_ACTIONS)[number];

/** content script → ページ: 操作を呼ぶ（detail は操作名の文字列） */
export const EVENT_INVOKE = "spct:mediactl-invoke";
/** ページ → content script: 登録されている操作の一覧（detail は JSON 文字列の配列） */
export const EVENT_ACTIONS = "spct:mediactl-actions";
/** content script → ページ: 一覧を送り直してほしい */
export const EVENT_QUERY = "spct:mediactl-query";

/** メーターの窓 → content script。stop は Spotify の一時停止を呼ぶ */
export interface ControlRequest {
  type: "spct-control";
  command: ControlCommand;
}
export type ControlCommand = "play" | "stop" | "next" | "prev";

/** ボタンの指示を、Media Session の操作名にする */
export const COMMAND_ACTION: Record<ControlCommand, ControlAction> = {
  play: "play",
  stop: "pause",
  next: "nexttrack",
  prev: "previoustrack",
};

/** content script → メーターの窓（操作の結果） */
export interface ControlResponse {
  ok: boolean;
  /** 呼んだ操作。呼べなかったときは null */
  action: ControlAction | null;
}

export function isControlAction(v: unknown): v is ControlAction {
  return typeof v === "string" && (CONTROL_ACTIONS as readonly string[]).includes(v);
}

/** 登録済みの操作から、ボタンごとに使えるかを決める */
export function availableControls(actions: readonly string[]): Record<ControlCommand, boolean> {
  return {
    play: actions.includes(COMMAND_ACTION.play),
    stop: actions.includes(COMMAND_ACTION.stop),
    next: actions.includes(COMMAND_ACTION.next),
    prev: actions.includes(COMMAND_ACTION.prev),
  };
}

/**
 * 「再読み込みして操作ボタンを使う」を出すか。操作が1つも届いていないときだけ出す。
 * 一度読み込み直した後は、サイトが操作を登録しないだけなので、繰り返し勧めない
 */
export function offersEnable(actions: readonly string[], state: { settled: boolean; enabled: boolean; busy: boolean }): boolean {
  return state.settled && !state.enabled && !state.busy && actions.length === 0;
}

/**
 * 再生中かどうか。Spotify が Media Session に再生状態を報告していればそれを使い、
 * 報告していなければ（"none"）、実際に音が出ているか（メーターが計測しているタブの音）で決める
 */
export function resolvePlaying(state: string, audible: boolean): boolean {
  if (state === "playing") return true;
  if (state === "paused") return false;
  return audible;
}
