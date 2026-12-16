/**
 * レベルから点灯セグメントを求める処理と、戻り・ホールド・残光の処理（純粋関数）。
 */
import {
  AFTERGLOW_SEC,
  EPSILON_DB,
  FALL_DB_PER_SEC,
  MIN_METER_DB,
  PEAK_HOLD_SEC,
  RED_FROM_DB,
  THRESHOLDS_DB,
  ZERO_DB_IN_DBFS,
} from "./meter-config";

export const SEGMENTS = THRESHOLDS_DB.length;

/** 振幅（0〜1） → dBFS。0 は -Infinity（呼び出し側で下限値として扱う） */
export function toDbfs(peak: number): number {
  return peak > 0 ? 20 * Math.log10(peak) : Number.NEGATIVE_INFINITY;
}

/** dBFS → 目盛り上の dB */
export function dbfsToMeterDb(dbfs: number, zeroDbInDbfs: number = ZERO_DB_IN_DBFS): number {
  return dbfs - zeroDbInDbfs;
}

/** 点灯する最上段のセグメントの番号。1つも点かなければ -1 */
export function topSegment(meterDb: number): number {
  let top = -1;
  for (let i = 0; i < SEGMENTS; i++) {
    if (meterDb + EPSILON_DB >= THRESHOLDS_DB[i]!) top = i;
  }
  return top;
}

export function isRedSegment(i: number): boolean {
  return THRESHOLDS_DB[i]! >= RED_FROM_DB;
}

export interface ChannelState {
  /** 現在のレベル（目盛り上の dB）。立ち上がり即時、戻りは一定速度 */
  level: number;
  /** ピークホールドの値（目盛り上の dB） */
  hold: number;
  /** ホールドを更新してからの経過時間（秒） */
  holdAge: number;
  /** 各セグメントの明るさ（0〜1）。消灯時だけ残光で減衰する */
  glow: readonly number[];
}

export interface MeterParams {
  fallDbPerSec: number;
  peakHoldSec: number;
  afterglowSec: number;
}

export const DEFAULT_PARAMS: MeterParams = {
  fallDbPerSec: FALL_DB_PER_SEC,
  peakHoldSec: PEAK_HOLD_SEC,
  afterglowSec: AFTERGLOW_SEC,
};

export function initialChannel(): ChannelState {
  return { level: MIN_METER_DB, hold: MIN_METER_DB, holdAge: 0, glow: new Array<number>(SEGMENTS).fill(0) };
}

/** 戻りとホールドだけを進める（点灯は求めない） */
export function stepLevel(
  s: Pick<ChannelState, "level" | "hold" | "holdAge">,
  inputMeterDb: number,
  dt: number,
  p: MeterParams = DEFAULT_PARAMS,
): { level: number; hold: number; holdAge: number } {
  const input = Number.isFinite(inputMeterDb) ? Math.max(inputMeterDb, MIN_METER_DB) : MIN_METER_DB;
  const level = Math.max(input, s.level - p.fallDbPerSec * dt, MIN_METER_DB);
  let hold = s.hold;
  let holdAge = s.holdAge + dt;
  if (input >= hold) {
    hold = input;
    holdAge = 0;
  } else if (holdAge > p.peakHoldSec) {
    // 時間が過ぎたら現在のレベルまで落とす
    hold = level;
  }
  return { level, hold, holdAge };
}

/** 各セグメントが点灯しているか（レベル以下のすべてと、ホールドの1セグメント） */
export function litSegments(level: number, hold: number, holdEnabled = true): boolean[] {
  const top = topSegment(level);
  const holdTop = holdEnabled ? topSegment(hold) : -1;
  return THRESHOLDS_DB.map((_, i) => i <= top || i === holdTop);
}

/** 点灯は即時に1、消灯は残光で指数的に減衰させる */
export function stepGlow(glow: readonly number[], lit: readonly boolean[], dt: number, afterglowSec: number): number[] {
  const k = Math.exp(-dt / afterglowSec);
  return glow.map((g, i) => (lit[i] ? 1 : g * k));
}

/** 1フレーム進める。inputMeterDb はこのフレームまでに受信したピーク（目盛り上の dB） */
export function stepChannel(s: ChannelState, inputMeterDb: number, dt: number, p: MeterParams = DEFAULT_PARAMS): ChannelState {
  const next = stepLevel(s, inputMeterDb, dt, p);
  const lit = litSegments(next.level, next.hold, p.peakHoldSec > 0);
  return { ...next, glow: stepGlow(s.glow, lit, dt, p.afterglowSec) };
}
