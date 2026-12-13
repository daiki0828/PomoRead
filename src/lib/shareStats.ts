import type { Book, Session } from '../types'
import { toLocalDate } from './format'
import { calcStreak } from './streak'

export type SharePeriod = 'today' | 'week' | 'month' | 'year'

export const PERIOD_LABEL: Record<SharePeriod, '今日' | '一週間' | '今月' | '今年'> = {
  today: '今日',
  week: '一週間',
  month: '今月',
  year: '今年',
}

export interface ShareBar {
  label: string
  min: number
}

export interface ShareSummary {
  period: SharePeriod
  label: '今日' | '一週間' | '今月' | '今年'
  rangeText: string
  totalMin: number
  sessionCount: number
  streak: number
  /** 読了の本のうち、最後の記録が期間内のものの数 */
  finishedBooks: number
  books: string[]
  /** books と同じ並びで、期間内に読み終えた本なら true */
  booksFinished: boolean[]
  moreBooks: number
  /** 一週間は曜日ごと、今月は日ごと、今年は月ごとの読書の時間。今日は空 */
  bars: ShareBar[]
}

const md = (d: Date) => `${d.getMonth() + 1}/${d.getDate()}`
const WEEKDAY = ['日', '月', '火', '水', '木', '金', '土']

function rangeStart(end: Date, period: SharePeriod): Date {
  const start = new Date(end)
  if (period === 'week') start.setDate(end.getDate() - 6)
  if (period === 'month') start.setDate(1)
  if (period === 'year') start.setMonth(0, 1)
  return start
}

function makeBars(inRange: Session[], period: SharePeriod, start: Date, end: Date): ShareBar[] {
  if (period === 'today') return []
  const byDate = new Map<string, number>()
  for (const s of inRange) byDate.set(s.date, (byDate.get(s.date) ?? 0) + s.duration)
  if (period === 'year') {
    return Array.from({ length: end.getMonth() + 1 }, (_, m) => {
      const prefix = `${end.getFullYear()}-${String(m + 1).padStart(2, '0')}-`
      let min = 0
      for (const [date, v] of byDate) if (date.startsWith(prefix)) min += v
      return { label: `${m + 1}月`, min }
    })
  }
  const bars: ShareBar[] = []
  for (const d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
    bars.push({
      label: period === 'week' ? WEEKDAY[d.getDay()] : `${d.getDate()}`,
      min: byDate.get(toLocalDate(d)) ?? 0,
    })
  }
  return bars
}

/** 今日・直近 7 日間・今月・今年の記録をまとめる */
export function summarize(sessions: Session[], period: SharePeriod, now: Date, books: Book[] = []): ShareSummary {
  const end = new Date(now)
  end.setHours(0, 0, 0, 0)
  const start = rangeStart(end, period)
  const from = toLocalDate(start)
  const to = toLocalDate(end)
  const inRange = sessions.filter(s => s.date >= from && s.date <= to)

  // 読み終えた日は記録していないので、読了の本の「最後の記録の日」を読み終えた日とみなす
  const lastDate = new Map<string, string>()
  for (const s of sessions) {
    const cur = lastDate.get(s.bookId)
    if (!cur || s.date > cur) lastDate.set(s.bookId, s.date)
  }
  const finishedIn = new Map<string, string>()
  for (const b of books) {
    const last = lastDate.get(b.id)
    if (b.status === 'done' && last !== undefined && last >= from && last <= to) finishedIn.set(b.id, last)
  }
  const finishedBooks = finishedIn.size

  const perBook = new Map<string, { id: string; title: string; min: number }>()
  for (const s of inRange) {
    const cur = perBook.get(s.bookId) ?? { id: s.bookId, title: s.bookTitle, min: 0 }
    cur.min += s.duration
    perBook.set(s.bookId, cur)
  }
  // 期間内に読み終えた本を、最近読み終えた順に先に出す。残りは集中した時間の多い順
  const ranked = [...perBook.values()].sort((a, b) => {
    const fa = finishedIn.get(a.id)
    const fb = finishedIn.get(b.id)
    if (fa && fb) return fa === fb ? b.min - a.min : fb.localeCompare(fa)
    if (fa) return -1
    if (fb) return 1
    return b.min - a.min
  })

  return {
    period,
    label: PERIOD_LABEL[period],
    rangeText: period === 'today' ? md(end) : `${md(start)}〜${md(end)}`,
    totalMin: inRange.reduce((sum, s) => sum + s.duration, 0),
    sessionCount: inRange.length,
    streak: calcStreak(sessions, now).current,
    finishedBooks,
    books: ranked.slice(0, 3).map(b => b.title),
    booksFinished: ranked.slice(0, 3).map(b => finishedIn.has(b.id)),
    moreBooks: Math.max(0, ranked.length - 3),
    bars: makeBars(inRange, period, start, end),
  }
}

export function formatMinutes(min: number): string {
  const h = Math.floor(min / 60)
  const m = min % 60
  if (h === 0) return `${m}分`
  return m === 0 ? `${h}時間` : `${h}時間${m}分`
}

const HEAD: Record<SharePeriod, string> = { today: '今日は', week: '一週間で', month: '今月は', year: '今年は' }

/** 棒グラフの下に日付を書くか。今月は日が多いので 1・5 の倍数・最後の日だけ。最後の日のすぐ近く（2 日以内）は重なるので出さない */
export function showBarLabel(period: SharePeriod, i: number, n: number): boolean {
  if (period !== 'month') return true
  if (i === n - 1) return true
  return (i === 0 || (i + 1) % 5 === 0) && n - 1 - i > 2
}

export const TITLE_MAX = 60

export function shareText(s: ShareSummary): string {
  const others = s.books.length - 1 + s.moreBooks
  // X の 280 字に収まるよう、本の名前は 60 字までにする
  const title = s.books.length > 0 ? ellipsize(s.books[0], TITLE_MAX, t => Array.from(t).length) : ''
  const book = s.books.length > 0 ? `『${title}』${others > 0 ? `ほか${others}冊` : ''} ` : ''
  return `${HEAD[s.period]} ${formatMinutes(s.totalMin)} 読書しました。${book}#PomoRead #読書 #読書記録 https://pomoread.com`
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
