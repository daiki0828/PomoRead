import { describe, it, expect, beforeEach, vi } from 'vitest'
import { loadTimerDurations, setTimerDurations, onTimerDurationsChange, clampFocus, clampBreak, isValidFocus, isValidBreak } from '../lib/timerSettings'

beforeEach(() => { localStorage.clear(); vi.restoreAllMocks() })

describe('タイマーの長さを端末に覚える', () => {
  it('何も保存していなければ 25 分・5 分', () => {
    expect(loadTimerDurations()).toEqual({ focusMin: 25, breakMin: 5 })
  })

  it('保存した長さを、次に読み込める', () => {
    setTimerDurations({ focusMin: 40, breakMin: 10 })
    expect(loadTimerDurations()).toEqual({ focusMin: 40, breakMin: 10 })
  })

  it('壊れた項目だけ既定に戻し、もう片方は残す', () => {
    localStorage.setItem('pr_timer_durations', '{"focusMin":"abc","breakMin":10}')
    expect(loadTimerDurations()).toEqual({ focusMin: 25, breakMin: 10 })
  })

  it('範囲の外や JSON でない値は既定にする', () => {
    localStorage.setItem('pr_timer_durations', '{"focusMin":120,"breakMin":0}')
    expect(loadTimerDurations()).toEqual({ focusMin: 25, breakMin: 5 })
    localStorage.setItem('pr_timer_durations', 'not json')
    expect(loadTimerDurations()).toEqual({ focusMin: 25, breakMin: 5 })
  })

  it('端末の保存が使えなくても既定で動く', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('denied') })
    expect(loadTimerDurations()).toEqual({ focusMin: 25, breakMin: 5 })
  })

  it('変えたことを、登録した関数に知らせる。外したあとは知らせない', () => {
    const cb = vi.fn()
    const off = onTimerDurationsChange(cb)
    setTimerDurations({ focusMin: 30, breakMin: 5 })
    expect(cb).toHaveBeenCalledWith({ focusMin: 30, breakMin: 5 })
    off()
    setTimerDurations({ focusMin: 31, breakMin: 5 })
    expect(cb).toHaveBeenCalledTimes(1)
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
