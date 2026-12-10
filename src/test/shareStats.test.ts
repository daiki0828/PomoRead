import { describe, it, expect } from 'vitest'
import { summarize, formatMinutes, shareText, ellipsize, showBarLabel } from '../lib/shareStats'
import { calcStreak } from '../lib/streak'
import type { Book, Session } from '../types'

// 2026-12-09（水）21:00 の端末時刻
const NOW = new Date(2026, 11, 9, 21, 0, 0)

let n = 0
function s(date: string, duration = 25, bookId = 'b1', bookTitle = 'リーダブルコード'): Session {
  n += 1
  return { id: `s${n}`, bookId, bookTitle, date, duration }
}

function book(id: string, status: Book['status']): Book {
  return { id, title: id, author: '', totalPages: 100, currentPage: 0, genre: 'その他', status, sessions: 0, createdAt: '2026-01-01' }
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

  it('month は今月 1 日から今日まで（12/1〜12/9）。11/30 の記録は入らない', () => {
    const r = summarize([s('2026-12-01', 30), s('2026-12-09', 25), s('2026-11-30', 100)], 'month', NOW)
    expect(r.label).toBe('今月')
    expect(r.rangeText).toBe('12/1〜12/9')
    expect(r.totalMin).toBe(55)
  })

  it('year は 1/1 から今日まで（1/1〜12/9）。前の年の 12/31 は入らない', () => {
    const r = summarize([s('2026-01-01', 30), s('2026-12-09', 25), s('2025-12-31', 100)], 'year', NOW)
    expect(r.label).toBe('今年')
    expect(r.rangeText).toBe('1/1〜12/9')
    expect(r.totalMin).toBe(55)
  })

  it('bars: 今日は無し、一週間は曜日ごとに 7 本、今月は日ごとに今日まで、今年は月ごとに今月まで', () => {
    const list = [s('2026-12-03', 30), s('2026-12-09', 25), s('2026-12-09', 20), s('2026-06-15', 40)]
    expect(summarize(list, 'today', NOW).bars).toEqual([])
    const week = summarize(list, 'week', NOW).bars
    expect(week.map(b => b.label)).toEqual(['木', '金', '土', '日', '月', '火', '水'])
    expect(week.map(b => b.min)).toEqual([30, 0, 0, 0, 0, 0, 45])
    const month = summarize(list, 'month', NOW).bars
    expect(month).toHaveLength(9)
    expect(month[0]).toEqual({ label: '1', min: 0 })
    expect(month[8]).toEqual({ label: '9', min: 45 })
    const year = summarize(list, 'year', NOW).bars
    expect(year).toHaveLength(12)
    expect(year[5]).toEqual({ label: '6月', min: 40 })
    expect(year[11]).toEqual({ label: '12月', min: 75 })
  })

  it('finishedBooks は、読了の本のうち最後の記録が期間内のものの数', () => {
    const list = [
      s('2026-12-09', 25, 'a', 'A'),
      s('2026-12-01', 25, 'b', 'B'),
      s('2026-12-09', 25, 'c', 'C'),
      s('2026-11-20', 25, 'd', 'D'),
    ]
    const books = [book('a', 'done'), book('b', 'done'), book('c', 'reading'), book('d', 'done')]
    expect(summarize(list, 'today', NOW, books).finishedBooks).toBe(1)
    expect(summarize(list, 'week', NOW, books).finishedBooks).toBe(1)
    expect(summarize(list, 'month', NOW, books).finishedBooks).toBe(2)
    expect(summarize(list, 'year', NOW, books).finishedBooks).toBe(3)
    expect(summarize(list, 'year', NOW).finishedBooks).toBe(0)
  })

  it('books は、期間内に読み終えた本を最近読み終えた順に先に出し、残りを時間の多い順に続ける', () => {
    const list = [
      s('2026-12-03', 10, 'a', 'A'),
      s('2026-12-04', 90, 'b', 'B'),
      s('2026-12-05', 10, 'c', 'C'),
      s('2026-12-06', 40, 'd', 'D'),
      s('2026-12-07', 60, 'e', 'E'),
    ]
    const books = [book('a', 'done'), book('b', 'reading'), book('c', 'done'), book('d', 'reading'), book('e', 'want')]
    const r = summarize(list, 'week', NOW, books)
    expect(r.books).toEqual(['C', 'A', 'B'])
    expect(r.moreBooks).toBe(2)
    expect(r.booksFinished).toEqual([true, true, false])
    expect(shareText(r)).toMatch(/^一週間で 3時間30分 読書しました。『C』ほか4冊 /)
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
  it('期間ごとの文の形。いちばん長く読んだ本の名前と、ハッシュタグが付く', () => {
    const tags = '#PomoRead #読書 #読書記録 https://pomoread.com'
    const base = summarize([s('2026-12-09', 75)], 'today', NOW)
    expect(shareText(base)).toBe(`今日は 1時間15分 読書しました。『リーダブルコード』 ${tags}`)
    const week = summarize([s('2026-12-09', 300, 'a', 'A'), s('2026-12-08', 10, 'b', 'B'), s('2026-12-08', 10, 'c', 'C')], 'week', NOW)
    expect(shareText(week)).toBe(`一週間で 5時間20分 読書しました。『A』ほか2冊 ${tags}`)
    expect(shareText(summarize([s('2026-12-09', 60)], 'month', NOW))).toBe(`今月は 1時間 読書しました。『リーダブルコード』 ${tags}`)
    expect(shareText(summarize([s('2026-12-09', 60)], 'year', NOW))).toBe(`今年は 1時間 読書しました。『リーダブルコード』 ${tags}`)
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

describe('shareText の長さ', () => {
  it('とても長い本の名前は 60 字で…にして、X の 280 字に収める', () => {
    const long = 'あ'.repeat(300)
    const t = shareText(summarize([s('2026-12-09', 25, 'z', long)], 'today', NOW))
    expect(t).toContain(`『${'あ'.repeat(59)}…』`)
    expect(Array.from(t).length).toBeLessThanOrEqual(280)
  })
})

describe('showBarLabel', () => {
  it('今月は 1・5 の倍数・最後の日。最後の日と近い 5 の倍数（2 日以内）は出さない', () => {
    const shown = (n: number) => Array.from({ length: n }, (_, i) => i).filter(i => showBarLabel('month', i, n)).map(i => i + 1)
    expect(shown(10)).toEqual([1, 5, 10])
    expect(shown(26)).toEqual([1, 5, 10, 15, 20, 26])
    expect(shown(31)).toEqual([1, 5, 10, 15, 20, 25, 31])
    expect(shown(2)).toEqual([2])
    expect(shown(1)).toEqual([1])
  })
  it('一週間と今年は全部出す', () => {
    expect(Array.from({ length: 7 }, (_, i) => showBarLabel('week', i, 7)).every(Boolean)).toBe(true)
    expect(Array.from({ length: 12 }, (_, i) => showBarLabel('year', i, 12)).every(Boolean)).toBe(true)
  })
})
