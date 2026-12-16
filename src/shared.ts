/** Service Worker と meter.html で共有する値 */

export const METER_PAGE = "meter.html";

/** 本体（筐体）の大きさ（CSSピクセル）。デザインの座標の基準。メーターはこの中で 560 px 幅 */
export const CHASSIS_WIDTH = 824;
export const CHASSIS_HEIGHT = 252;
/** 開発ビルドで出す検証用情報（閉じた状態）のおおよその高さ */
const DEBUG_PANEL_HEIGHT = __DEV__ ? 25 : 0;

/** 窓の表示領域の初期値（CSSピクセル）。開いた後に実寸で合わせる */
export const VIEW_WIDTH = CHASSIS_WIDTH;
export const VIEW_HEIGHT = CHASSIS_HEIGHT + DEBUG_PANEL_HEIGHT;

export interface MeterParams {
  streamId: string | null;
  tabId: number | null;
}

/** Service Worker からメーターの窓への問い合わせ。対象のタブが tabId の窓だけが答える */
export interface MeterStateRequest {
  type: "spct-meter-state";
  tabId: number;
}

export interface MeterStateResponse {
  /** エラーで止まっていて、開き直さないと動かない */
  stopped: boolean;
}

export function buildMeterHash(streamId: string, tabId: number): string {
  return `#streamId=${encodeURIComponent(streamId)}&tabId=${tabId}`;
}

export function parseMeterHash(hash: string): MeterParams {
  const p = new URLSearchParams(hash.replace(/^#/, ""));
  const tab = Number(p.get("tabId"));
  return {
    streamId: p.get("streamId"),
    tabId: Number.isInteger(tab) && p.has("tabId") ? tab : null,
  };
}
