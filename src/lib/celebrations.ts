import type { Book, Session } from '../types'
import { parseLocalDate, toLocalDate } from './format'
import { calcStreak } from './streak'

export type Celebration =
  | { kind: 'book'; bookId: string; title: string; totalMin: number; sessionCount: number }
  | { kind: 'streak'; days: 7 | 30 | 100 | 365; startDate: string }

const ENABLED_KEY = 'pr_celebrate'
const DONE_KEY = 'pr_celebrated'
const MILESTONES = [7, 30, 100, 365] as const

// 保存が使えない（プライベートブラウズなど）ときも、アプリは止めない
function read(key: string): string | null {
  try { return localStorage.getItem(key) } catch { return null }
}
function write(key: string, value: string): void {
  try { localStorage.setItem(key, value) } catch { /* 保存できなくても続ける */ }
}

export function isCelebrateEnabled(): boolean {
  return read(ENABLED_KEY) !== 'off'
}
export function setCelebrateEnabled(on: boolean): void {
  write(ENABLED_KEY, on ? 'on' : 'off')
}

function celebratedKeys(): string[] {
  try {
    const v: unknown = JSON.parse(read(DONE_KEY) ?? '[]')
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}
function keyOf(c: Celebration): string {
  return c.kind === 'book' ? `book:${c.bookId}` : `streak:${c.startDate}:${c.days}`
}
function alreadyShown(c: Celebration): boolean {
  return celebratedKeys().includes(keyOf(c))
}

export function markCelebrated(c: Celebration): void {
  const keys = celebratedKeys()
  const k = keyOf(c)
  if (!keys.includes(k)) write(DONE_KEY, JSON.stringify([...keys, k]))
}

/** 本が「読了」になったとき（変更前が読了でない）のお祝い */
export function bookDoneCelebration(prev: Book, next: Book, sessions: Session[]): Celebration | null {
  if (!isCelebrateEnabled()) return null
  if (prev.status === 'done' || next.status !== 'done') return null
  const own = sessions.filter(s => s.bookId === next.id)
  const c: Celebration = {
    kind: 'book', bookId: next.id, title: next.title,
    totalMin: own.reduce((sum, s) => sum + s.duration, 0), sessionCount: own.length,
  }
  return alreadyShown(c) ? null : c
}

/** その日の最初の集中で、連続日数が節目（7・30・100・365 日）に届いたときのお祝い */
export function streakCelebration(sessionsBefore: Session[], newSession: Session): Celebration | null {
  if (!isCelebrateEnabled()) return null
  if (sessionsBefore.some(s => s.date === newSession.date)) return null
  const day = parseLocalDate(newSession.date)
  const { current } = calcStreak([...sessionsBefore, newSession], day)
  const days = MILESTONES.find(m => m === current)
  if (!days) return null
  const start = new Date(day)
  start.setDate(day.getDate() - (days - 1))
  const c: Celebration = { kind: 'streak', days, startDate: toLocalDate(start) }
  return alreadyShown(c) ? null : c
}

export function celebrationText(c: Celebration): string {
  const head = c.kind === 'book' ? `『${c.title}』を読み終えました` : `${c.days}日連続で読書しました`
  return `${head} #PomoRead https://pomoread.com`
}
