// タイマーの設定（集中・休憩の長さ、長い休憩、今日の目標）を、この端末に覚える。
// ログインしているときのサーバーとのそろえ方は settingsSync.ts が行う
export interface TimerDurations {
  focusMin: number
  breakMin: number
  /** 何回の集中ごとに長い休憩を入れるか。0 はなし（#224） */
  longBreakEvery: number
  /** 長い休憩の長さ（分） */
  longBreakMin: number
  /** 今日の目標（集中の回数）。0 はなし */
  dailyGoal: number
}

export const DEFAULT_DURATIONS: TimerDurations = { focusMin: 25, breakMin: 5, longBreakEvery: 4, longBreakMin: 15, dailyGoal: 0 }

const KEY = 'pr_timer_durations'
const FOCUS_RANGE = [1, 90] as const
const BREAK_RANGE = [1, 30] as const
const LONG_BREAK_EVERY_RANGE = [2, 8] as const
const LONG_BREAK_MIN_RANGE = [5, 60] as const
const DAILY_GOAL_RANGE = [0, 20] as const

const clamp = (n: number, [min, max]: readonly [number, number]): number => Math.max(min, Math.min(max, Math.round(n)))
const inRange = (n: unknown, [min, max]: readonly [number, number]): n is number =>
  typeof n === 'number' && Number.isInteger(n) && n >= min && n <= max

export const clampFocus = (n: number): number => clamp(n, FOCUS_RANGE)
export const clampBreak = (n: number): number => clamp(n, BREAK_RANGE)
export const isValidFocus = (n: unknown): n is number => inRange(n, FOCUS_RANGE)
export const isValidBreak = (n: unknown): n is number => inRange(n, BREAK_RANGE)
export const clampLongBreakMin = (n: number): number => clamp(n, LONG_BREAK_MIN_RANGE)
/** 長い休憩まで: なし（0）か 2〜8 回 */
export const isValidLongBreakEvery = (n: unknown): n is number => n === 0 || inRange(n, LONG_BREAK_EVERY_RANGE)
export const isValidLongBreakMin = (n: unknown): n is number => inRange(n, LONG_BREAK_MIN_RANGE)
/** 今日の目標: なし（0）か 1〜20 回 */
export const isValidDailyGoal = (n: unknown): n is number => inRange(n, DAILY_GOAL_RANGE)

/** 覚えている長さ。読めない・壊れている項目は、その項目だけ既定に戻す */
export function loadTimerDurations(): TimerDurations {
  let saved: unknown = null
  try {
    const raw = localStorage.getItem(KEY)
    saved = raw ? JSON.parse(raw) : null
  } catch {
    saved = null
  }
  const obj = (saved && typeof saved === 'object' ? saved : {}) as Record<string, unknown>
  return {
    focusMin: isValidFocus(obj.focusMin) ? obj.focusMin : DEFAULT_DURATIONS.focusMin,
    breakMin: isValidBreak(obj.breakMin) ? obj.breakMin : DEFAULT_DURATIONS.breakMin,
    longBreakEvery: isValidLongBreakEvery(obj.longBreakEvery) ? obj.longBreakEvery : DEFAULT_DURATIONS.longBreakEvery,
    longBreakMin: isValidLongBreakMin(obj.longBreakMin) ? obj.longBreakMin : DEFAULT_DURATIONS.longBreakMin,
    dailyGoal: isValidDailyGoal(obj.dailyGoal) ? obj.dailyGoal : DEFAULT_DURATIONS.dailyGoal,
  }
}

const listeners = new Set<(d: TimerDurations) => void>()

/** 長さを覚えて、タイマーの画面などに知らせる */
export function setTimerDurations(d: TimerDurations): void {
  try { localStorage.setItem(KEY, JSON.stringify(d)) } catch { /* 保存できなくても続ける */ }
  for (const cb of listeners) cb(d)
}

/** 長さが変わったときに呼ぶ関数を登録する。戻り値で登録を外す */
export function onTimerDurationsChange(cb: (d: TimerDurations) => void): () => void {
  listeners.add(cb)
  return () => { listeners.delete(cb) }
}
