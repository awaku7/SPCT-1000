import { describe, expect, it } from "vitest";
import { THRESHOLDS_DB } from "./meter-config";
import {
  dbfsToMeterDb,
  initialChannel,
  isRedSegment,
  litSegments,
  stepChannel,
  stepGlow,
  stepLevel,
  toDbfs,
  topSegment,
  type ChannelState,
} from "./meter-logic";

const label = (i: number) => (i < 0 ? "なし" : THRESHOLDS_DB[i]);
const topFor = (dbfs: number) => label(topSegment(dbfsToMeterDb(dbfs)));
/** 正弦波の振幅 → 測定されるピークの dBFS */
const sine = (dbfs: number) => toDbfs(10 ** (dbfs / 20));

describe("レベルから点灯セグメントを求める", () => {
  it("0 dBFS で +10 まで点灯する", () => expect(topFor(sine(0))).toBe(10));
  it("-6 dBFS で +4 まで点灯する", () => expect(topFor(sine(-6))).toBe(4));
  it("振幅0.5（-6.02 dBFS）でも +4 まで点灯する", () => expect(topFor(toDbfs(0.5))).toBe(4));
  it("-10 dBFS で 0 まで点灯する", () => expect(topFor(sine(-10))).toBe(0));
  it("-13 dBFS で -3 まで点灯し、赤は点灯しない", () => {
    const top = topSegment(dbfsToMeterDb(sine(-13)));
    expect(label(top)).toBe(-3);
    const lit = litSegments(dbfsToMeterDb(sine(-13)), -90);
    expect(lit.some((on, i) => on && isRedSegment(i))).toBe(false);
  });
  it("セグメントの途中までは光らせない（-3 と 0 の間は -3 まで）", () => {
    expect(label(topSegment(-1.5))).toBe(-3);
  });
  it("-40 未満ではホールドも含めてすべて消灯する", () => {
    expect(litSegments(-40.2, -40.2).every((on) => !on)).toBe(true);
  });
  it("無音（振幅0）では何も点灯しない", () => {
    expect(topSegment(dbfsToMeterDb(toDbfs(0)))).toBe(-1);
  });
  it("0 dB 以上が赤", () => {
    expect(THRESHOLDS_DB.map((_, i) => isRedSegment(i))).toEqual(THRESHOLDS_DB.map((t) => t >= 0));
  });
});

function run(s: ChannelState, input: number, seconds: number, dt = 1 / 60): ChannelState {
  for (let t = 0; t < seconds - 1e-9; t += dt) s = stepChannel(s, input, dt);
  return s;
}

describe("戻りとホールド", () => {
  it("立ち上がりは即時", () => {
    const s = stepChannel(initialChannel(), 4, 1 / 60);
    expect(s.level).toBe(4);
    expect(s.hold).toBe(4);
  });

  it("音を止めると約 20 dB/秒で下がる", () => {
    let s = run(initialChannel(), 4, 0.5);
    s = run(s, Number.NEGATIVE_INFINITY, 1);
    expect(s.level).toBeCloseTo(-16, 5);
  });

  it("ピークは約 1.5 秒残り、その後は現在のレベルまで落ちる", () => {
    let s = run(initialChannel(), 4, 0.5);
    s = run(s, Number.NEGATIVE_INFINITY, 1.4);
    expect(s.hold).toBe(4);
    expect(litSegments(s.level, s.hold)[THRESHOLDS_DB.indexOf(4)]).toBe(true);
    s = run(s, Number.NEGATIVE_INFINITY, 0.2);
    expect(s.hold).toBeCloseTo(s.level, 5);
  });

  it("ホールドは最大値の1セグメントだけを残す", () => {
    let s = run(initialChannel(), 4, 0.2);
    s = run(s, Number.NEGATIVE_INFINITY, 1); // level は -16 付近
    const lit = litSegments(s.level, s.hold);
    const on = THRESHOLDS_DB.filter((_, i) => lit[i]);
    expect(on).toEqual([-40, -30, -20, 4]);
  });

  it("より大きいピークが来るとホールドを更新する", () => {
    const s = stepLevel({ level: 0, hold: 2, holdAge: 1 }, 6, 1 / 60);
    expect(s).toEqual({ level: 6, hold: 6, holdAge: 0 });
  });
});

describe("残光", () => {
  it("点灯は即時に1", () => expect(stepGlow([0], [true], 1 / 60, 0.025)).toEqual([1]));
  it("消灯は時定数 25 ms で減衰する", () => {
    expect(stepGlow([1], [false], 0.025, 0.025)[0]).toBeCloseTo(Math.exp(-1), 10);
  });
  it("十分時間が経てばほぼ消える", () => {
    let s = run(initialChannel(), 10, 0.1);
    s = run(s, Number.NEGATIVE_INFINITY, 4);
    expect(Math.max(...s.glow)).toBeLessThan(0.02);
  });
});
