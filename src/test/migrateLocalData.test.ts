import { describe, it, expect, vi, beforeEach } from 'vitest'

const upsert = vi.fn()
// update(...).eq(...).is(...)/.lt(...) の呼び出しを、テーブルごとに残す偽物（await されたら結果を返す）
const updates: { table: string; values: unknown; filters: unknown[][] }[] = []
let updateError: { message: string } | null = null
function updateBuilder(table: string, values: unknown) {
  const u = { table, values, filters: [] as unknown[][] }
  updates.push(u)
  const b: Record<string, unknown> = {}
  for (const name of ['eq', 'is', 'lt']) b[name] = (...args: unknown[]) => { u.filters.push([name, ...args]); return b }
  // oxlint-disable-next-line unicorn/no-thenable
  b.then = (resolve: (r: { error: unknown }) => unknown) => resolve({ error: updateError })
  return b
}
vi.mock('../lib/supabase', () => ({
  supabase: {
    from: vi.fn((table: string) => ({ upsert, update: (v: unknown) => updateBuilder(table, v) })),
  },
}))

import { supabase } from '../lib/supabase'
import { migrateLocalDataToSupabase } from '../lib/db'
import { getBooks, saveBooks, getSessions, saveSessions, getReadingNotes, saveReadingNotes } from '../storage'
import type { Book, Session } from '../types'

const book = (id: string): Book => ({
  id,
  title: `本${id}`,
  author: '著者',
  genre: '小説',
  totalPages: 100,
  currentPage: 0,
  sessions: 0,
  status: 'reading',
  createdAt: '2026-11-25T00:00:00.000Z',
} as Book)

const session = (id: string): Session => ({
  id,
  bookId: 'b1',
  bookTitle: '本b1',
  date: '2026-11-25',
  duration: 1500,
} as Session)

describe('migrateLocalDataToSupabase', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.clearAllMocks()
    upsert.mockResolvedValue({ error: null })
    updates.length = 0
    updateError = null
  })

  it('端末の本と記録をアカウントへ送り、送れた分を端末から消す', async () => {
    saveBooks([book('b1')])
    saveSessions([session('s1')])

    await migrateLocalDataToSupabase('user-1')

    expect(supabase.from).toHaveBeenCalledWith('books')
    expect(supabase.from).toHaveBeenCalledWith('sessions')
    expect(upsert).toHaveBeenCalledTimes(2)
    expect(upsert.mock.calls[0][0][0]).toMatchObject({ id: 'b1', user_id: 'user-1' })
    expect(getBooks()).toEqual([])
    expect(getSessions()).toEqual([])
  })

  it('既存の行は上書きしない（ON CONFLICT DO NOTHING）', async () => {
    saveBooks([book('b1')])

    await migrateLocalDataToSupabase('user-1')

    expect(upsert.mock.calls[0][1]).toEqual({ onConflict: 'id', ignoreDuplicates: true })
  })

  it('送信に失敗したら端末に残し、次回また送る', async () => {
    saveBooks([book('b1')])
    saveSessions([session('s1')])
    upsert.mockResolvedValueOnce({ error: { message: 'network error' } })

    await migrateLocalDataToSupabase('user-1')

    expect(getBooks()).toHaveLength(1)
    expect(getSessions()).toHaveLength(1)

    await migrateLocalDataToSupabase('user-1')

    expect(getBooks()).toEqual([])
    expect(getSessions()).toEqual([])
  })

  it('一度移行した端末でも、その後に記録した分は次のログインで送る', async () => {
    // 旧版で「移行済み」の印が付いた端末
    localStorage.setItem('pr_migrated', '1')
    saveBooks([book('b2')])

    await migrateLocalDataToSupabase('user-1')

    expect(upsert).toHaveBeenCalledTimes(1)
    expect(upsert.mock.calls[0][0][0]).toMatchObject({ id: 'b2' })
    expect(localStorage.getItem('pr_migrated')).toBeNull()
    expect(getBooks()).toEqual([])
  })

  it('送信中に追加された記録は消さない', async () => {
    saveBooks([book('b1')])
    upsert.mockImplementationOnce(async () => {
      saveBooks([...getBooks(), book('b3')])
      return { error: null }
    })

    await migrateLocalDataToSupabase('user-1')

    expect(getBooks().map(b => b.id)).toEqual(['b3'])
  })

  it('端末に何もなければ送らない', async () => {
    await migrateLocalDataToSupabase('user-1')
    expect(upsert).not.toHaveBeenCalled()
  })
})

describe('migrateLocalDataToSupabase（読書メモ）', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.clearAllMocks()
    upsert.mockResolvedValue({ error: null })
  })

  // 端末に残るメモは、送れなかった新しい書きかえだけなので、同じ id はサーバーの分を上書きする
  it('端末のメモを送り、送れた分だけ端末から消す（同じ id は端末の新しい分で上書きする）', async () => {
    saveReadingNotes([{ id: 'n1', bookId: 'b1', body: 'a', createdAt: 'c', updatedAt: 'u' }])
    await migrateLocalDataToSupabase('u1')
    expect(supabase.from).toHaveBeenCalledWith('reading_notes')
    const call = upsert.mock.calls.find(c => Array.isArray(c[0]) && c[0][0]?.body === 'a')
    // 端末で書いた時刻をそのまま送り、ほかの端末で消したメモかどうかはサーバーに比べさせる（Issue #242）
    expect(call?.[0][0]).toMatchObject({ id: 'n1', user_id: 'u1', book_id: 'b1', session_id: null, body: 'a', updated_at: 'u', deleted_at: null })
    expect(call?.[1]).toEqual({ onConflict: 'id' })
    expect(getReadingNotes()).toEqual([])
  })

  it('送れなかったら、端末に残す', async () => {
    saveReadingNotes([{ id: 'n1', bookId: 'b1', body: 'a', createdAt: 'c', updatedAt: 'u' }])
    upsert.mockResolvedValue({ error: { message: 'x' } })
    await migrateLocalDataToSupabase('u1')
    expect(getReadingNotes()).toHaveLength(1)
  })
})

// 通信が切れている間にカードで記録したページは、サーバーにすでにある行を上書きしない送り方だと消えてしまう（Issue #223 のレビュー）
describe('migrateLocalDataToSupabase（オフラインで記録したページ）', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.clearAllMocks()
    upsert.mockResolvedValue({ error: null })
    updates.length = 0
    updateError = null
  })

  it('端末の記録に「何ページまで」があれば、サーバーの行がまだ空のときだけ入れる', async () => {
    saveSessions([{ ...session('s1'), endPage: 120, endedAt: '2026-12-10T12:00:00.000Z' }])
    await migrateLocalDataToSupabase('user-1')
    const u = updates.find(x => x.table === 'sessions')
    expect(u?.values).toEqual({ end_page: 120, ended_at: '2026-12-10T12:00:00.000Z' })
    expect(u?.filters).toEqual([['eq', 'id', 's1'], ['eq', 'user_id', 'user-1'], ['is', 'end_page', null]])
    expect(getSessions()).toEqual([])
  })

  it('端末の本のページがサーバーより進んでいれば、ページと状態を入れる', async () => {
    saveBooks([{ ...book('b1'), currentPage: 100, status: 'done' }])
    await migrateLocalDataToSupabase('user-1')
    const u = updates.find(x => x.table === 'books')
    expect(u?.values).toEqual({ current_page: 100, status: 'done' })
    expect(u?.filters).toEqual([['eq', 'id', 'b1'], ['eq', 'user_id', 'user-1'], ['lt', 'current_page', 100]])
  })

  it('ページを入れられなかったら、端末に残して次回また送る', async () => {
    saveSessions([{ ...session('s1'), endPage: 120 }])
    updateError = { message: 'network error' }
    await migrateLocalDataToSupabase('user-1')
    expect(getSessions().map(s => s.id)).toEqual(['s1'])
  })

  it('ページのない記録や 0 ページの本では、何も足さない', async () => {
    saveBooks([book('b1')])
    saveSessions([session('s1')])
    await migrateLocalDataToSupabase('user-1')
    expect(updates).toEqual([])
  })
})

