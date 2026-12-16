import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, act, waitFor } from '@testing-library/react'
import type { Book, Session } from '../types'
import type { TimerSnapshot } from '../lib/widgetState'

// ホーム画面のウィジェットに値を書く（Issue #320）

const m = vi.hoisted(() => ({
  write: vi.fn(async (_s: unknown) => {}),
  listeners: [] as ((s: { isActive: boolean }) => void)[],
}))
vi.mock('../lib/native', () => ({
  isNativeApp: () => true,
  writeWidgetState: (s: unknown) => m.write(s),
}))
vi.mock('@capacitor/app', () => ({
  App: { addListener: async (_: string, cb: (s: { isActive: boolean }) => void) => { m.listeners.push(cb); return { remove: () => {} } } },
}))

import { useWidgetSync } from '../hooks/useWidgetSync'

const book = { id: 'b1', title: '夜と霧', author: 'A', totalPages: 100, currentPage: 0, genre: '小説', status: 'reading', sessions: 0, createdAt: '2026-12-01' } as Book
const ses = (date: string): Session => ({ id: date, bookId: 'b1', bookTitle: '', date, duration: 25 })
const snap: TimerSnapshot = { phase: 'focus', running: false, endAt: null, pausedLeftMs: null, selectedBookId: null, dailyGoal: 0, totalMs: 25 * 60 * 1000, nextBreakMs: null }

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 16, 10, 0, 0))
  m.write.mockClear()
  m.listeners = []
})
afterEach(() => { vi.useRealTimers() })

function setup(init: Partial<Parameters<typeof useWidgetSync>[0]> = {}) {
  return renderHook(p => useWidgetSync(p), {
    initialProps: { loggedIn: true, ready: true, books: [book], sessions: [ses('2026-12-16')], snapshot: snap, ...init },
  })
}

describe('useWidgetSync', () => {
  it('ログインして本棚を読めていれば、今日の値を書く', async () => {
    setup()
    await waitFor(() => expect(m.write).toHaveBeenCalledWith(expect.objectContaining({ date: '2026-12-16', count: 1, goal: 4, book: { id: 'b1', title: '夜と霧' }, phase: 'idle' })))
  })

  it('中身が同じなら、もう一度は書かない', async () => {
    const { rerender } = setup()
    await waitFor(() => expect(m.write).toHaveBeenCalledTimes(1))
    rerender({ loggedIn: true, ready: true, books: [{ ...book }], sessions: [ses('2026-12-16')], snapshot: { ...snap } })
    await act(async () => {})
    expect(m.write).toHaveBeenCalledTimes(1)
  })

  it('ログアウトしたら null を書く', async () => {
    const { rerender } = setup()
    rerender({ loggedIn: false, ready: false, books: [], sessions: [], snapshot: snap })
    await waitFor(() => expect(m.write).toHaveBeenLastCalledWith(null))
  })

  it('本棚を読めていない間は書かない', async () => {
    setup({ ready: false })
    await act(async () => {})
    expect(m.write).not.toHaveBeenCalled()
  })

  it('タイマーの様子がまだ届いていなくても、止まっているものとして書く', async () => {
    setup({ snapshot: null })
    await waitFor(() => expect(m.write).toHaveBeenCalledWith(expect.objectContaining({ phase: 'idle', goal: 4 })))
  })

  it('日付が変わったあとに裏から戻ると、今日の日付で書き直す', async () => {
    setup()
    await waitFor(() => expect(m.listeners.length).toBe(1))
    vi.setSystemTime(new Date(2026, 11, 17, 8, 0, 0))
    await act(async () => { m.listeners[0]({ isActive: true }) })
    await waitFor(() => expect(m.write).toHaveBeenLastCalledWith(expect.objectContaining({ date: '2026-12-17', count: 0 })))
  })

  it('アプリを開いたまま日付をまたいだら、新しい日付で書く', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'], shouldAdvanceTime: true })
    vi.setSystemTime(new Date(2026, 11, 16, 23, 59, 0))
    const { rerender } = setup()
    await waitFor(() => expect(m.write).toHaveBeenLastCalledWith(expect.objectContaining({ date: '2026-12-16', count: 1 })))
    await act(async () => { vi.advanceTimersByTime(2 * 60 * 1000) })
    await waitFor(() => expect(m.write).toHaveBeenLastCalledWith(expect.objectContaining({ date: '2026-12-17', count: 0 })))
    rerender({ loggedIn: true, ready: true, books: [book], sessions: [ses('2026-12-16'), ses('2026-12-17')], snapshot: snap })
    await waitFor(() => expect(m.write).toHaveBeenLastCalledWith(expect.objectContaining({ date: '2026-12-17', count: 1 })))
  })
})
