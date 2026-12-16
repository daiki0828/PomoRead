import { describe, it, expect } from 'vitest'
import type { Book, Session } from '../types'
import { buildWidgetState, parseWidgetLink, type TimerSnapshot } from '../lib/widgetState'

// ホーム画面のウィジェットに渡す値（Issue #320）

const book = (id: string, title: string, status: Book['status'] = 'reading'): Book =>
  ({ id, title, author: 'A', totalPages: 100, currentPage: 0, genre: '小説', status, sessions: 0, createdAt: '2026-12-01' } as Book)
const ses = (id: string, bookId: string, date: string, endedAt?: string): Session =>
  ({ id, bookId, bookTitle: '', date, duration: 25, ...(endedAt ? { endedAt } : {}) })
const idle: TimerSnapshot = { phase: 'focus', running: false, endAt: null, pausedLeftMs: null, selectedBookId: null, dailyGoal: 0, totalMs: 25 * 60 * 1000, nextBreakMs: null }
const TODAY = '2026-12-16'

describe('buildWidgetState', () => {
  it('今日の回数を数え、目標が 0 なら 4 にする', () => {
    const s = buildWidgetState(idle, [book('b1', '夜と霧')], [ses('1', 'b1', TODAY), ses('2', 'b1', TODAY), ses('3', 'b1', '2026-12-15')], TODAY)
    expect(s).toMatchObject({ date: TODAY, count: 2, goal: 4, phase: 'idle', paused: false, endAt: null, pausedLeftMs: null })
  })
  it('目標が決まっていれば、その数', () => {
    expect(buildWidgetState({ ...idle, dailyGoal: 3 }, [], [], TODAY).goal).toBe(3)
  })
  it('選んでいる本があれば、その本（名前の前後の空白は除く）', () => {
    const s = buildWidgetState({ ...idle, selectedBookId: 'b2' }, [book('b1', '夜と霧'), book('b2', ' 自省録 ')], [ses('1', 'b1', TODAY)], TODAY)
    expect(s.book).toEqual({ id: 'b2', title: '自省録' })
  })
  it('選んでいなければ、いちばん新しい記録の本', () => {
    const s = buildWidgetState(idle, [book('b1', '夜と霧'), book('b2', '自省録')],
      [ses('1', 'b2', '2026-12-14'), ses('2', 'b1', '2026-12-15', '2026-12-15T10:00:00Z'), ses('3', 'b2', '2026-12-15', '2026-12-15T09:00:00Z')], TODAY)
    expect(s.book).toEqual({ id: 'b1', title: '夜と霧' })
  })
  it('読了の本と、本棚にない本は除く。なければ null', () => {
    const books = [book('b1', '夜と霧', 'done')]
    expect(buildWidgetState(idle, books, [ses('1', 'b1', TODAY), ses('2', 'gone', TODAY)], TODAY).book).toBeNull()
    expect(buildWidgetState({ ...idle, selectedBookId: 'b1' }, books, [], TODAY).book).toBeNull()
  })
  it('動いていれば、フェーズと終わる時刻', () => {
    const s = buildWidgetState({ ...idle, phase: 'break', running: true, endAt: 1000 }, [], [], TODAY)
    expect(s).toMatchObject({ phase: 'break', paused: false, endAt: 1000, pausedLeftMs: null })
  })
  it('動いている・一時停止中は全体の長さを渡し、止まっているときは null', () => {
    const run = buildWidgetState({ ...idle, running: true, endAt: 1000, totalMs: 30 * 60 * 1000 }, [], [], TODAY)
    expect(run.totalMs).toBe(30 * 60 * 1000)
    const paused = buildWidgetState({ ...idle, pausedLeftMs: 5000, totalMs: 5 * 60 * 1000 }, [], [], TODAY)
    expect(paused.totalMs).toBe(5 * 60 * 1000)
    expect(buildWidgetState(idle, [], [], TODAY).totalMs).toBeNull()
  })
  it('一時停止中は、フェーズと残りを出し、終わる時刻は空', () => {
    const s = buildWidgetState({ ...idle, phase: 'focus', running: false, pausedLeftMs: 60000 }, [], [], TODAY)
    expect(s).toMatchObject({ phase: 'focus', paused: true, endAt: null, pausedLeftMs: 60000 })
  })
})

describe('parseWidgetLink', () => {
  it.each([
    ['com.readingpomodoro.app://widget/timer', { kind: 'timer' }],
    ['com.readingpomodoro.app://widget/start?book=b1', { kind: 'start', bookId: 'b1' }],
    ['com.readingpomodoro.app://widget/start', null],
    ['com.readingpomodoro.app://?code=x', null],
    ['https://example.com/widget/timer', null],
  ])('%s', (url, want) => {
    expect(parseWidgetLink(url)).toEqual(want)
  })

  it('動いている集中のときだけ、そのあとの休憩の長さを渡す（アプリが裏で止まっていても、ウィジェットが休憩を出せるように）', () => {
    const run = buildWidgetState({ ...idle, running: true, endAt: 1000, nextBreakMs: 5 * 60 * 1000 }, [], [], TODAY)
    expect(run.nextBreakMs).toBe(5 * 60 * 1000)
    expect(buildWidgetState({ ...idle, pausedLeftMs: 5000, nextBreakMs: 5 * 60 * 1000 }, [], [], TODAY).nextBreakMs).toBeNull()
    expect(buildWidgetState({ ...idle, phase: 'break', running: true, endAt: 1000, nextBreakMs: null }, [], [], TODAY).nextBreakMs).toBeNull()
    expect(buildWidgetState({ ...idle, nextBreakMs: 5 * 60 * 1000 }, [], [], TODAY).nextBreakMs).toBeNull()
  })
})
