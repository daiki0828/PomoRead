import { describe, it, expect, beforeEach, vi } from 'vitest'
import {
  loadTimerDurations, setTimerDurations, onTimerDurationsChange, clampFocus, clampBreak, isValidFocus, isValidBreak,
  isValidLongBreakEvery, isValidLongBreakMin, isValidDailyGoal, clampLongBreakMin,
} from '../lib/timerSettings'

// 長い休憩まで・長い休憩の分・今日の目標の既定（#224）
const NEW = { longBreakEvery: 4, longBreakMin: 15, dailyGoal: 0 }

beforeEach(() => { localStorage.clear(); vi.restoreAllMocks() })

describe('タイマーの長さを端末に覚える', () => {
  it('何も保存していなければ 25 分・5 分', () => {
    expect(loadTimerDurations()).toEqual({ ...NEW, focusMin: 25, breakMin: 5 })
  })

  it('保存した長さを、次に読み込める', () => {
    setTimerDurations({ ...NEW, focusMin: 40, breakMin: 10 })
    expect(loadTimerDurations()).toEqual({ ...NEW, focusMin: 40, breakMin: 10 })
  })

  it('壊れた項目だけ既定に戻し、もう片方は残す', () => {
    localStorage.setItem('pr_timer_durations', '{"focusMin":"abc","breakMin":10}')
    expect(loadTimerDurations()).toEqual({ ...NEW, focusMin: 25, breakMin: 10 })
  })

  it('範囲の外や JSON でない値は既定にする', () => {
    localStorage.setItem('pr_timer_durations', '{"focusMin":120,"breakMin":0}')
    expect(loadTimerDurations()).toEqual({ ...NEW, focusMin: 25, breakMin: 5 })
    localStorage.setItem('pr_timer_durations', 'not json')
    expect(loadTimerDurations()).toEqual({ ...NEW, focusMin: 25, breakMin: 5 })
  })

  it('端末の保存が使えなくても既定で動く', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('denied') })
    expect(loadTimerDurations()).toEqual({ ...NEW, focusMin: 25, breakMin: 5 })
  })

  it('変えたことを、登録した関数に知らせる。外したあとは知らせない', () => {
    const cb = vi.fn()
    const off = onTimerDurationsChange(cb)
    setTimerDurations({ ...NEW, focusMin: 30, breakMin: 5 })
    expect(cb).toHaveBeenCalledWith({ ...NEW, focusMin: 30, breakMin: 5 })
    off()
    setTimerDurations({ ...NEW, focusMin: 31, breakMin: 5 })
    expect(cb).toHaveBeenCalledTimes(1)
  })
})

describe('長い休憩・今日の目標も端末に覚える（#224）', () => {
  it('何も保存していなければ 4 回・15 分・目標なし', () => {
    expect(loadTimerDurations()).toMatchObject({ longBreakEvery: 4, longBreakMin: 15, dailyGoal: 0 })
  })

  it('古い保存（集中と休憩だけ）でも、新しい 3 項目は既定で読める', () => {
    localStorage.setItem('pr_timer_durations', '{"focusMin":40,"breakMin":10}')
    expect(loadTimerDurations()).toEqual({ focusMin: 40, breakMin: 10, longBreakEvery: 4, longBreakMin: 15, dailyGoal: 0 })
  })

  it('保存した新しい項目を、次に読み込める（なしは 0）', () => {
    setTimerDurations({ focusMin: 25, breakMin: 5, longBreakEvery: 0, longBreakMin: 20, dailyGoal: 6 })
    expect(loadTimerDurations()).toEqual({ focusMin: 25, breakMin: 5, longBreakEvery: 0, longBreakMin: 20, dailyGoal: 6 })
  })

  it('範囲の外は、その項目だけ既定', () => {
    localStorage.setItem('pr_timer_durations', '{"focusMin":40,"breakMin":10,"longBreakEvery":1,"longBreakMin":61,"dailyGoal":21}')
    expect(loadTimerDurations()).toEqual({ focusMin: 40, breakMin: 10, longBreakEvery: 4, longBreakMin: 15, dailyGoal: 0 })
  })

  it('範囲: 長い休憩まではなし（0）か 2〜8、長い休憩は 5〜60 分、目標は 0〜20', () => {
    expect(isValidLongBreakEvery(0)).toBe(true)
    expect(isValidLongBreakEvery(1)).toBe(false)
    expect(isValidLongBreakEvery(2)).toBe(true)
    expect(isValidLongBreakEvery(8)).toBe(true)
    expect(isValidLongBreakEvery(9)).toBe(false)
    expect(isValidLongBreakMin(4)).toBe(false)
    expect(isValidLongBreakMin(5)).toBe(true)
    expect(isValidLongBreakMin(60)).toBe(true)
    expect(isValidLongBreakMin(61)).toBe(false)
    expect(isValidDailyGoal(0)).toBe(true)
    expect(isValidDailyGoal(20)).toBe(true)
    expect(isValidDailyGoal(21)).toBe(false)
    expect(isValidDailyGoal(null)).toBe(false)
    expect(clampLongBreakMin(3)).toBe(5)
    expect(clampLongBreakMin(90)).toBe(60)
  })
})

describe('長さの範囲', () => {
  it('集中は 1〜90 分、休憩は 1〜30 分の整数に収める', () => {
    expect(clampFocus(0)).toBe(1)
    expect(clampFocus(100)).toBe(90)
    expect(clampFocus(25.6)).toBe(26)
    expect(clampBreak(0)).toBe(1)
    expect(clampBreak(31)).toBe(30)
  })

  it('範囲の中の整数だけを正しい値とみなす', () => {
    expect(isValidFocus(90)).toBe(true)
    expect(isValidFocus(91)).toBe(false)
    expect(isValidFocus(2.5)).toBe(false)
    expect(isValidFocus(null)).toBe(false)
    expect(isValidBreak(30)).toBe(true)
    expect(isValidBreak(0)).toBe(false)
  })
})
