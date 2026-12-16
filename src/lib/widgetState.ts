import type { Book, Session } from '../types'
import { APP_URL_SCHEME } from './constants'

// ホーム画面のウィジェット（Issue #320）に渡す値と、ウィジェットから開くリンク。
// 置き場所（App Group の pr_widget_state）の形を変えるときは、Swift の側（ios/App/Widget）も変える

/** タイマーの様子。止まっていて一時停止でもないときは running: false, pausedLeftMs: null */
export interface TimerSnapshot {
  phase: 'focus' | 'break'
  running: boolean
  endAt: number | null
  pausedLeftMs: number | null
  selectedBookId: string | null
  dailyGoal: number
  /** いまのフェーズの全体の長さ（ミリ秒。集中は延長を含む）。ウィジェットの円に使う */
  totalMs: number
  /** 集中のとき、そのあとの休憩の長さ（ミリ秒。長い休憩なら長い休憩の長さ）。休憩のときは null */
  nextBreakMs: number | null
}

export interface WidgetState {
  date: string
  count: number
  goal: number
  book: { id: string; title: string } | null
  phase: 'idle' | 'focus' | 'break'
  paused: boolean
  endAt: number | null
  pausedLeftMs: number | null
  /** いまのフェーズの全体の長さ（ミリ秒）。止まっているとき（idle）は null */
  totalMs: number | null
  /** 動いている集中のとき、そのあとの休憩の長さ（ミリ秒）。アプリが裏で止まっていても、ウィジェットが休憩を出せるように（Issue #323） */
  nextBreakMs: number | null
}

/** 目標を決めていないときに、ウィジェットで使う目標 */
const DEFAULT_GOAL = 4

/** 前の本: 選んでいる本、なければいちばん新しい記録の本（読了と本棚にない本は除く） */
function lastBook(selectedId: string | null, books: Book[], sessions: Session[]): Book | null {
  const usable = (id: string | null) => books.find(b => b.id === id && b.status !== 'done') ?? null
  if (selectedId) return usable(selectedId)
  const newest = sessions
    .map((s, i) => ({ s, i }))
    .sort((a, b) => a.s.date.localeCompare(b.s.date) || (a.s.endedAt ?? '').localeCompare(b.s.endedAt ?? '') || a.i - b.i)
    .reverse()
  for (const { s } of newest) {
    const b = usable(s.bookId)
    if (b) return b
  }
  return null
}

export function buildWidgetState(snap: TimerSnapshot, books: Book[], sessions: Session[], today: string): WidgetState {
  const b = lastBook(snap.selectedBookId, books, sessions)
  const base = {
    date: today,
    count: sessions.filter(s => s.date === today).length,
    goal: snap.dailyGoal > 0 ? snap.dailyGoal : DEFAULT_GOAL,
    book: b ? { id: b.id, title: b.title.trim() } : null,
  }
  if (snap.running) return { ...base, phase: snap.phase, paused: false, endAt: snap.endAt, pausedLeftMs: null, totalMs: snap.totalMs, nextBreakMs: snap.phase === 'focus' ? snap.nextBreakMs : null }
  if (snap.pausedLeftMs !== null) return { ...base, phase: snap.phase, paused: true, endAt: null, pausedLeftMs: snap.pausedLeftMs, totalMs: snap.totalMs, nextBreakMs: null }
  return { ...base, phase: 'idle', paused: false, endAt: null, pausedLeftMs: null, totalMs: null, nextBreakMs: null }
}

export type WidgetLink = { kind: 'timer' } | { kind: 'start'; bookId: string }

/** ウィジェットから開いたリンクを読む。ウィジェットのリンクでなければ null */
export function parseWidgetLink(url: string): WidgetLink | null {
  const prefix = `${APP_URL_SCHEME}widget/`
  if (!url.startsWith(prefix)) return null
  const [path, query = ''] = url.slice(prefix.length).split('?')
  if (path === 'timer') return { kind: 'timer' }
  if (path === 'start') {
    const bookId = new URLSearchParams(query).get('book')
    return bookId ? { kind: 'start', bookId } : null
  }
  return null
}
