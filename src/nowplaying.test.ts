import { describe, expect, it } from "vitest";
import { isAllowedArtworkUrl, pickArtwork, toNowPlaying } from "./nowplaying";

const local = (u: URL) => u.protocol === "http:" && u.hostname === "localhost";

describe("再生中の曲の情報", () => {
  it("曲名・アーティスト・アルバムと、いちばん大きいアートワークを取り出す", () => {
    const np = toNowPlaying(
      {
        title: " 曲 ",
        artist: "人",
        album: "盤",
        artwork: [
          { src: "https://i.example/64", sizes: "64x64" },
          { src: "https://i.example/640", sizes: "640x640" },
          { src: "https://i.example/300", sizes: "300x300" },
        ],
      },
      "playing",
      undefined,
    );
    expect(np).toEqual({ title: "曲", artist: "人", album: "盤", artworkUrl: "https://i.example/640", state: "playing" });
  });

  it("曲名がなければ null", () => {
    expect(toNowPlaying({ title: "" }, "playing", undefined)).toBeNull();
    expect(toNowPlaying(null, "none", undefined)).toBeNull();
  });

  it("アートワークは https のみ（開発ビルドではテストページも可）", () => {
    expect(isAllowedArtworkUrl("https://i.example/a.jpg", undefined)).toBe(true);
    expect(isAllowedArtworkUrl("http://i.example/a.jpg", undefined)).toBe(false);
    expect(isAllowedArtworkUrl("javascript:alert(1)", undefined)).toBe(false);
    expect(isAllowedArtworkUrl("data:image/png;base64,AAAA", undefined)).toBe(false);
    expect(isAllowedArtworkUrl("http://localhost:5180/art.svg", undefined)).toBe(false);
    expect(isAllowedArtworkUrl("http://localhost:5180/art.svg", local)).toBe(true);
    expect(isAllowedArtworkUrl("http://i.example/a.jpg", local)).toBe(false);
    expect(pickArtwork([{ src: "http://i.example/a.jpg", sizes: "640x640" }], undefined)).toBeNull();
  });

  it("再生状態は playing / paused / none のどれか", () => {
    expect(toNowPlaying({ title: "曲" }, "paused", undefined)?.state).toBe("paused");
    expect(toNowPlaying({ title: "曲" }, "none", undefined)?.state).toBe("none");
    expect(toNowPlaying({ title: "曲" }, "", undefined)?.state).toBe("none");
  });
});
