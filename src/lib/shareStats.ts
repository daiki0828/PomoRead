import type { Session } from '../types'
import { toLocalDate } from './format'
import { calcStreak } from './streak'

export type SharePeriod = 'today' | 'week'

export interface ShareSummary {
  period: SharePeriod
  label: '今日' | '一週間'
  rangeText: string
  totalMin: number
  sessionCount: number
  streak: number
  books: string[]
  moreBooks: number
}

const md = (d: Date) => `${d.getMonth() + 1}/${d.getDate()}`

/** 今日、または今日を含む直近 7 日間の記録をまとめる */
export function summarize(sessions: Session[], period: SharePeriod, now: Date): ShareSummary {
  const end = new Date(now)
  end.setHours(0, 0, 0, 0)
  const start = new Date(end)
  if (period === 'week') start.setDate(end.getDate() - 6)
  const from = toLocalDate(start)
  const to = toLocalDate(end)
  const inRange = sessions.filter(s => s.date >= from && s.date <= to)

  const perBook = new Map<string, { title: string; min: number }>()
  for (const s of inRange) {
    const cur = perBook.get(s.bookId) ?? { title: s.bookTitle, min: 0 }
    cur.min += s.duration
    perBook.set(s.bookId, cur)
  }
  const ranked = [...perBook.values()].sort((a, b) => b.min - a.min)

  return {
    period,
    label: period === 'today' ? '今日' : '一週間',
    rangeText: period === 'today' ? md(end) : `${md(start)}〜${md(end)}`,
    totalMin: inRange.reduce((sum, s) => sum + s.duration, 0),
    sessionCount: inRange.length,
    streak: calcStreak(sessions, now).current,
    books: ranked.slice(0, 3).map(b => b.title),
    moreBooks: Math.max(0, ranked.length - 3),
  }
}

export function formatMinutes(min: number): string {
  const h = Math.floor(min / 60)
  const m = min % 60
  if (h === 0) return `${m}分`
  return m === 0 ? `${h}時間` : `${h}時間${m}分`
}

export function shareText(s: ShareSummary): string {
  const head = s.period === 'today' ? '今日は' : '一週間で'
  return `${head} ${formatMinutes(s.totalMin)} 読書しました #PomoRead https://pomoread.com`
}

/** 幅に収まらなければ末尾を「…」にする。文字はコードポイント単位で切るので、絵文字を途中で切らない */
export function ellipsize(text: string, maxWidth: number, measure: (s: string) => number): string {
  if (measure(text) <= maxWidth) return text
  const chars = Array.from(text)
  for (let n = chars.length - 1; n > 0; n--) {
    const t = chars.slice(0, n).join('') + '…'
    if (measure(t) <= maxWidth) return t
  }
  return '…'
}
