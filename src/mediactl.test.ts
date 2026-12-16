import { describe, expect, it } from "vitest";
import { COMMAND_ACTION, availableControls, isControlAction, resolvePlaying } from "./mediactl";

describe("Spotify の操作", () => {
  it("呼べるのは再生、一時停止、次の曲、前の曲だけ", () => {
    for (const a of ["play", "pause", "nexttrack", "previoustrack"]) expect(isControlAction(a)).toBe(true);
    for (const a of ["seekto", "stop", "skipad", "", null, 1]) expect(isControlAction(a)).toBe(false);
  });

  it("停止ボタンは一時停止を呼ぶ。再生ボタンは再生だけを呼ぶ（切り替えない）", () => {
    expect(COMMAND_ACTION).toEqual({ play: "play", stop: "pause", next: "nexttrack", prev: "previoustrack" });
  });

  it("再生状態が報告されていれば従い、報告がなければ音が出ているかで決める", () => {
    expect(resolvePlaying("playing", false)).toBe(true);
    expect(resolvePlaying("paused", true)).toBe(false);
    expect(resolvePlaying("none", true)).toBe(true);
    expect(resolvePlaying("none", false)).toBe(false);
  });

  it("ボタンごとに使えるか", () => {
    expect(availableControls(["play", "nexttrack"])).toEqual({ play: true, stop: false, next: true, prev: false });
  });
});
