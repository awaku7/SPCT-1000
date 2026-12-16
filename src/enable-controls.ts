/**
 * 操作ボタンを使えるようにする。利用者がメーターの窓のボタンを押したときだけ呼ぶ。
 *
 * サイトはページを開いた直後に操作の処理を登録するので、アイコンを押してから入れたスクリプトでは受け取れないことがある。
 * 対象のタブを読み込み直し、サイトが登録するより先にスクリプトを入れる。
 * アイコンを押したときの許可（activeTab）は、同じサイトの中で読み込み直しても続くので、権限は足さない。
 */

/** 新しいページになったかを確かめる間隔と、あきらめるまでの時間（ミリ秒） */
const RETRY_MS = 10;
const TIMEOUT_MS = 15_000;

/** noAccess: 許可が切れている（アイコンを押し直してもらう）。timeout: ページが読み込まれなかった */
export type EnableResult = "ok" | "noAccess" | "timeout";

export async function reloadWithScripts(tabId: number): Promise<EnableResult> {
  const target = { tabId };
  // 読み込み直す前に許可を確かめる。許可がないのに再生を止めてしまわないようにする
  let before: string | undefined;
  try {
    before = (await chrome.scripting.executeScript({ target, func: () => true }))[0]?.documentId;
    await chrome.tabs.reload(tabId);
  } catch (e) {
    console.info("[SPCT] このタブを読み込み直せません", e);
    return "noAccess";
  }
  const until = performance.now() + TIMEOUT_MS;
  while (performance.now() < until) {
    try {
      // 古いページに入っても何も起きない（2 回目以降は何もしないスクリプトなので）
      const [r] = await chrome.scripting.executeScript({
        target,
        files: ["mediactl-main.js"],
        world: "MAIN",
        injectImmediately: true,
      });
      if (r && r.documentId !== before) {
        await chrome.scripting.executeScript({ target, files: ["nowplaying-content.js"], injectImmediately: true });
        return "ok";
      }
    } catch {
      // ページの切り替わりの途中では失敗することがあるので、続ける
    }
    await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
  }
  console.warn("[SPCT] 読み込み直したページにスクリプトを入れられませんでした");
  return "timeout";
}
