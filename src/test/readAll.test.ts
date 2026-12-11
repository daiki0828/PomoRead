import { describe, it, expect, vi, beforeEach } from 'vitest'

// Issue #239: Supabase は 1 回の読み込みで 1000 行までしか返さない。
// 記録・本・メモが 1000 を超えても、全部読むこと
const getUser = vi.fn()
const ranges: Array<[string, number, number]> = []
let rowsFor: (table: string) => Record<string, unknown>[] = () => []
let failAt: { table: string; from: number } | null = null

function builder(table: string) {
  const q = {
    select: () => q,
    eq: () => q,
    is: () => q,
    order: () => q,
    range: (from: number, to: number) => {
      ranges.push([table, from, to])
      if (failAt && failAt.table === table && failAt.from === from) {
        return Promise.resolve({ data: null, error: { message: 'Failed to fetch' } })
      }
      return Promise.resolve({ data: rowsFor(table).slice(from, to + 1), error: null })
    },
  }
  return q
}

vi.mock('../lib/supabase', () => ({
  supabase: {
    auth: { getUser: () => getUser() },
    from: (table: string) => builder(table),
  },
}))

import { getBooks, getSessions, getReadingNotes, usedLocalFallback, resetLocalFallback } from '../lib/db'

const sessionRow = (i: number) => ({ id: `s${i}`, book_id: 'b1', book_title: 't', date: '2026-12-10', duration: 25 })
const bookRow = (i: number) => ({ id: `b${i}`, title: 't', author: 'a', genre: '小説', total_pages: 100, current_page: 0, sessions: 0, status: 'reading', created_at: '2026-12-10T00:00:00Z' })
const noteRow = (i: number) => ({ id: `n${i}`, book_id: 'b1', body: 'x', created_at: '2026-12-10T00:00:00Z', updated_at: '2026-12-10T00:00:00Z' })
const many = <T,>(n: number, f: (i: number) => T) => Array.from({ length: n }, (_, i) => f(i))

describe('1000 行を超えても全部読む（Issue #239）', () => {
  beforeEach(() => {
    localStorage.clear()
    resetLocalFallback()
    ranges.length = 0
    failAt = null
    getUser.mockResolvedValue({ data: { user: { id: 'u1' } }, error: null })
  })

  it('集中の記録が 2500 件なら、1000 件ずつ 3 回に分けて読み、2500 件を返す', async () => {
    const all = many(2500, sessionRow)
    rowsFor = t => (t === 'sessions' ? all : [])
    const sessions = await getSessions()
    expect(sessions).toHaveLength(2500)
    expect(ranges).toEqual([['sessions', 0, 999], ['sessions', 1000, 1999], ['sessions', 2000, 2999]])
  })

  it('ちょうど 1000 件なら、もう 1 回読んで空なことを確かめる', async () => {
    const all = many(1000, sessionRow)
    rowsFor = t => (t === 'sessions' ? all : [])
    expect(await getSessions()).toHaveLength(1000)
    expect(ranges).toEqual([['sessions', 0, 999], ['sessions', 1000, 1999]])
  })

  it('本とメモも、1000 件を超えて読む', async () => {
    const books = many(1200, bookRow)
    const notes = many(1500, noteRow)
    rowsFor = t => (t === 'books' ? books : t === 'reading_notes' ? notes : [])
    expect(await getBooks()).toHaveLength(1200)
    expect(await getReadingNotes()).toHaveLength(1500)
  })

  it('途中の読み込みに失敗したら、半端な一覧は返さず、端末の分を出して届かなかったことにする', async () => {
    rowsFor = t => (t === 'sessions' ? many(2500, sessionRow) : [])
    failAt = { table: 'sessions', from: 1000 }
    const sessions = await getSessions()
    expect(sessions).toHaveLength(0)
    expect(usedLocalFallback()).toBe(true)
  })
})
