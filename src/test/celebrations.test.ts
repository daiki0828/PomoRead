import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import {
  bookDoneCelebration, streakCelebration, markCelebrated, isCelebrateEnabled, setCelebrateEnabled,
} from '../lib/celebrations'
import { useCelebrations } from '../hooks/useCelebrations'
import type { Book, Session } from '../types'

function book(over: Partial<Book> = {}): Book {
  return {
    id: 'b1', title: 'リーダブルコード', author: '', totalPages: 200, currentPage: 0,
    genre: '技術', status: 'reading', sessions: 0, createdAt: '2026-12-01', ...over,
  } as Book
}
let n = 0
function s(date: string, duration = 25, bookId = 'b1'): Session {
  n += 1
  return { id: `s${n}`, bookId, bookTitle: 'リーダブルコード', date, duration }
}
/** start から days 日続けて 1 回ずつ記録した配列 */
function run(start: string, days: number): Session[] {
  const [y, m, d] = start.split('-').map(Number)
  return Array.from({ length: days }, (_, i) => {
    const dt = new Date(y, m - 1, d + i)
    return s(`${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`)
  })
}

beforeEach(() => { localStorage.clear() })
afterEach(() => { vi.restoreAllMocks() })

describe('読了のお祝い', () => {
  it('reading → done で book のお祝い。totalMin と sessionCount はその本の記録の合計', () => {
    const c = bookDoneCelebration(book(), book({ status: 'done' }), [s('2026-12-01', 25), s('2026-12-02', 30), s('2026-12-02', 50, 'other')])
    expect(c).toEqual({ kind: 'book', bookId: 'b1', title: 'リーダブルコード', totalMin: 55, sessionCount: 2 })
  })
  it('done → done（ほかの項目の変更）ではお祝いなし', () => {
    expect(bookDoneCelebration(book({ status: 'done' }), book({ status: 'done', currentPage: 10 }), [])).toBeNull()
  })
  it('markCelebrated したあと、同じ本を reading → done にしてもお祝いなし', () => {
    const c = bookDoneCelebration(book(), book({ status: 'done' }), [])!
    markCelebrated(c)
    expect(bookDoneCelebration(book(), book({ status: 'done' }), [])).toBeNull()
  })
})

describe('連続日数の節目のお祝い', () => {
  it('6 日連続のあと、7 日目の最初の集中で streak 7', () => {
    expect(streakCelebration(run('2026-12-01', 6), s('2026-12-07'))).toEqual({ kind: 'streak', days: 7, startDate: '2026-12-01' })
  })
  it('7 日目の 2 回目の集中ではお祝いなし', () => {
    expect(streakCelebration(run('2026-12-01', 7), s('2026-12-07'))).toBeNull()
  })
  it('8 日目はお祝いなし。30・100・365 日目はお祝い', () => {
    expect(streakCelebration(run('2026-12-01', 7), s('2026-12-08'))).toBeNull()
    expect(streakCelebration(run('2026-01-01', 29), s('2026-01-30'))).toMatchObject({ days: 30 })
    expect(streakCelebration(run('2026-01-01', 99), s('2026-04-10'))).toMatchObject({ days: 100 })
    expect(streakCelebration(run('2025-01-01', 364), s('2025-12-31'))).toMatchObject({ days: 365 })
  })
  it('連続が途切れて、新しい連続の 7 日目にはまたお祝い（startDate が違うため）', () => {
    const first = streakCelebration(run('2026-11-01', 6), s('2026-11-07'))!
    markCelebrated(first)
    const before = [...run('2026-11-01', 7), ...run('2026-11-20', 6)]
    expect(streakCelebration(before, s('2026-11-26'))).toEqual({ kind: 'streak', days: 7, startDate: '2026-11-20' })
  })
  it('同じ連続の 7 日目のお祝いは 1 回だけ', () => {
    markCelebrated(streakCelebration(run('2026-12-01', 6), s('2026-12-07'))!)
    expect(streakCelebration(run('2026-12-01', 6), s('2026-12-07'))).toBeNull()
  })
  it('日付をまたいだ集中（newSession.date が翌日）は、翌日の連続日数で判定する', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 6, 23, 50))
    try {
      expect(streakCelebration(run('2026-12-01', 6), s('2026-12-07'))).toMatchObject({ days: 7 })
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('設定と保存', () => {
  it('設定がオフなら、どちらも null', () => {
    expect(isCelebrateEnabled()).toBe(true)
    setCelebrateEnabled(false)
    expect(isCelebrateEnabled()).toBe(false)
    expect(bookDoneCelebration(book(), book({ status: 'done' }), [])).toBeNull()
    expect(streakCelebration(run('2026-12-01', 6), s('2026-12-07'))).toBeNull()
  })
  it('pr_celebrated が壊れた JSON でも落ちず、お祝いを返す', () => {
    localStorage.setItem('pr_celebrated', '{こわれた')
    expect(bookDoneCelebration(book(), book({ status: 'done' }), [])).not.toBeNull()
  })
  it('localStorage が例外を投げても落ちない', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked') })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked') })
    const c = bookDoneCelebration(book(), book({ status: 'done' }), [])
    expect(c).not.toBeNull()
    expect(() => markCelebrated(c!)).not.toThrow()
    expect(() => setCelebrateEnabled(false)).not.toThrow()
  })
})

describe('useCelebrations（App が使う待ち行列）', () => {
  it('2 つのお祝いが続けて起きたら、1 つ目を閉じたあとに 2 つ目が出る', () => {
    const { result } = renderHook(() => useCelebrations())
    act(() => {
      result.current.bookChanged(book(), book({ status: 'done' }), [])
      result.current.sessionAdded(run('2026-12-01', 6), s('2026-12-07'))
    })
    expect(result.current.current).toMatchObject({ kind: 'book' })
    act(() => result.current.dismiss())
    expect(result.current.current).toMatchObject({ kind: 'streak', days: 7 })
    act(() => result.current.dismiss())
    expect(result.current.current).toBeNull()
  })
  it('最初から読了で本を足しても、お祝いは出ない（変更前の本がない）', () => {
    const { result } = renderHook(() => useCelebrations())
    act(() => result.current.bookChanged(undefined, book({ status: 'done' }), []))
    expect(result.current.current).toBeNull()
  })
})
