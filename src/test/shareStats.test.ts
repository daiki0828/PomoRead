import { describe, it, expect } from 'vitest'
import { summarize, formatMinutes, shareText, ellipsize } from '../lib/shareStats'
import { calcStreak } from '../lib/streak'
import type { Session } from '../types'

// 2026-12-09（水）21:00 の端末時刻
const NOW = new Date(2026, 11, 9, 21, 0, 0)

let n = 0
function s(date: string, duration = 25, bookId = 'b1', bookTitle = 'リーダブルコード'): Session {
  n += 1
  return { id: `s${n}`, bookId, bookTitle, date, duration }
}

describe('summarize', () => {
  it('today は今日の記録だけ数え、rangeText は 12/9', () => {
    const r = summarize([s('2026-12-09', 25), s('2026-12-09', 50), s('2026-12-08', 25)], 'today', NOW)
    expect(r.label).toBe('今日')
    expect(r.rangeText).toBe('12/9')
    expect(r.totalMin).toBe(75)
    expect(r.sessionCount).toBe(2)
  })

  it('week は 12/3〜12/9 の 7 日分を数え、rangeText は 12/3〜12/9。12/2 の記録は入らない', () => {
    const r = summarize([s('2026-12-03', 30), s('2026-12-09', 25), s('2026-12-02', 100)], 'week', NOW)
    expect(r.label).toBe('一週間')
    expect(r.rangeText).toBe('12/3〜12/9')
    expect(r.totalMin).toBe(55)
    expect(r.sessionCount).toBe(2)
  })

  it('books は時間の多い順に 3 冊、moreBooks は残り（5 冊なら 2）', () => {
    const list = [
      s('2026-12-09', 10, 'a', 'A'), s('2026-12-09', 50, 'b', 'B'), s('2026-12-09', 30, 'c', 'C'),
      s('2026-12-09', 40, 'd', 'D'), s('2026-12-09', 20, 'e', 'E'), s('2026-12-09', 15, 'a', 'A'),
    ]
    const r = summarize(list, 'today', NOW)
    expect(r.books).toEqual(['B', 'D', 'C'])
    expect(r.moreBooks).toBe(2)
  })

  it('streak は calcStreak と同じ値', () => {
    const list = [s('2026-12-07'), s('2026-12-08'), s('2026-12-09')]
    expect(summarize(list, 'week', NOW).streak).toBe(calcStreak(list, NOW).current)
    expect(summarize(list, 'week', NOW).streak).toBe(3)
  })
})

describe('formatMinutes', () => {
  it('320→5時間20分、25→25分、60→1時間、0→0分', () => {
    expect(formatMinutes(320)).toBe('5時間20分')
    expect(formatMinutes(25)).toBe('25分')
    expect(formatMinutes(60)).toBe('1時間')
    expect(formatMinutes(0)).toBe('0分')
  })
})

describe('shareText', () => {
  it('今日と一週間の文の形', () => {
    const base = summarize([s('2026-12-09', 75)], 'today', NOW)
    expect(shareText(base)).toBe('今日は 1時間15分 読書しました #PomoRead https://pomoread.com')
    const week = summarize([s('2026-12-09', 320)], 'week', NOW)
    expect(shareText(week)).toBe('一週間で 5時間20分 読書しました #PomoRead https://pomoread.com')
  })
})

describe('ellipsize', () => {
  const measure = (t: string) => Array.from(t).length * 10
  it('収まる文字列はそのまま、長いものは末尾が…で幅に収まる', () => {
    expect(ellipsize('みじかい', 100, measure)).toBe('みじかい')
    const out = ellipsize('とても長い本のタイトルです', 60, measure)
    expect(out.endsWith('…')).toBe(true)
    expect(measure(out)).toBeLessThanOrEqual(60)
  })
  it('絵文字（サロゲートペア）を途中で切らない', () => {
    const out = ellipsize('📚📚📚📚📚📚📚📚', 50, measure)
    expect(out).toBe('📚📚📚📚…')
    expect(out).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/)
  })
})

describe('calcStreak（移す前と同じ答え）', () => {
  it('今日まで 3 日連続なら current 3、今日の記録がなければ 0', () => {
    expect(calcStreak([s('2026-12-07'), s('2026-12-08'), s('2026-12-09')], NOW).current).toBe(3)
    expect(calcStreak([s('2026-12-07'), s('2026-12-08')], NOW).current).toBe(0)
    expect(calcStreak([s('2026-12-01'), s('2026-12-02'), s('2026-12-03'), s('2026-12-09')], NOW).best).toBe(3)
    expect(calcStreak([], NOW)).toEqual({ current: 0, best: 0 })
  })
})
