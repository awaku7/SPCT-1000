/**
 * 再生中の曲の情報（純粋関数と型）。content script とメーターの窓で共用する。
 *
 * Spotify がブラウザ標準の Media Session（OS の再生表示やメディアキーのための仕組み）に渡している
 * 曲名・アーティスト・アルバム・アートワークの URL を読む。Spotify の画面の要素（DOM）は読まない。
 */

export interface NowPlaying {
  title: string;
  artist: string;
  album: string;
  /** アートワークの URL（https のみ。開発ビルドではテストページの URL も可）。なければ null */
  artworkUrl: string | null;
  /** Media Session の再生状態。Spotify が報告していなければ "none" */
  state: PlaybackState;
}

export type PlaybackState = "playing" | "paused" | "none";

/** content script → 拡張の窓 */
export interface NowPlayingMessage {
  type: "spct-nowplaying";
  info: NowPlaying | null;
  /** Spotify が登録している操作（再生、一時停止、次の曲、前の曲のうち） */
  actions: string[];
}

/** 拡張の窓 → content script（今の情報を問い合わせる） */
export interface NowPlayingRequest {
  type: "spct-nowplaying-get";
}

interface ArtworkLike {
  src: string;
  sizes?: string;
}

/** 文字列を整える（長すぎるものは切る） */
function clean(v: unknown): string {
  return typeof v === "string" ? v.trim().slice(0, 300) : "";
}

/** https 以外に許す URL の判定（開発ビルドのテストページ用。配布用ビルドでは渡さない） */
export type ExtraAllow = ((u: URL) => boolean) | undefined;

/** アートワークの URL として使ってよいか */
export function isAllowedArtworkUrl(src: string, extra: ExtraAllow): boolean {
  try {
    const u = new URL(src);
    return u.protocol === "https:" || (extra?.(u) ?? false);
  } catch {
    return false;
  }
}

/** sizes（"640x640" など）の大きいほうの辺。読めなければ 0 */
function sizeOf(a: ArtworkLike): number {
  let best = 0;
  for (const s of (a.sizes ?? "").split(/\s+/)) {
    const m = /^(\d+)x(\d+)$/i.exec(s);
    if (m) best = Math.max(best, Number(m[1]), Number(m[2]));
  }
  return best;
}

/** 使ってよいアートワークのうち、いちばん大きいものの URL */
export function pickArtwork(list: readonly ArtworkLike[], extra: ExtraAllow): string | null {
  let best: ArtworkLike | null = null;
  for (const a of list) {
    if (!isAllowedArtworkUrl(a.src, extra)) continue;
    if (!best || sizeOf(a) > sizeOf(best)) best = a;
  }
  return best?.src ?? null;
}

/** Media Session の値から、表示用の情報を作る。曲名がなければ null */
export function toNowPlaying(
  metadata: { title?: unknown; artist?: unknown; album?: unknown; artwork?: readonly ArtworkLike[] } | null,
  playbackState: string,
  extra: ExtraAllow,
): NowPlaying | null {
  if (!metadata) return null;
  const title = clean(metadata.title);
  if (!title) return null;
  return {
    title,
    artist: clean(metadata.artist),
    album: clean(metadata.album),
    artworkUrl: pickArtwork(metadata.artwork ?? [], extra),
    state: playbackState === "playing" || playbackState === "paused" ? playbackState : "none",
  };
}

export function sameNowPlaying(a: NowPlaying | null, b: NowPlaying | null): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}
