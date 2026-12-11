import { describe, it, expect, vi, beforeEach } from 'vitest'

// 本物の supabase.rpc() と同じく、then() が呼ばれたとき（await など）に初めて送る
const sent = vi.hoisted(() => [] as unknown[][])
const reply = vi.hoisted(() => ({ data: [] as unknown[] | null, error: null as { message: string } | null }))
const rpc = vi.hoisted(() => vi.fn((...args: unknown[]) => {
  let signal: AbortSignal | undefined
  const builder = {
    abortSignal(s: AbortSignal) { signal = s; return builder },
    // oxlint-disable-next-line unicorn/no-thenable
    then(onFulfilled?: (v: unknown) => unknown, onRejected?: (e: unknown) => unknown) {
      sent.push(args)
      const res = signal?.aborted
        ? { data: null, error: { message: 'AbortError' } }
        : { data: reply.data, error: reply.error }
      return Promise.resolve(res).then(onFulfilled, onRejected)
    },
  }
  return builder
}))
vi.mock('../lib/supabase', () => ({ supabase: { rpc } }))

import { searchSuggestBooksServer } from '../lib/db'
import { fetchServerSuggestions, resetServerClientForTest, SERVER_DEBOUNCE_MS, SERVER_MIN_CHARS } from '../lib/suggestServerClient'

const row = {
  id: 'b1', title: '博士の愛した数式', author: '小川洋子', genre: '小説', publisher: '新潮社', total_pages: 291,
  isbn: '9784101215235', ccode: null, catalog_number: null, ndc: null, status: 'approved', created_by: null,
  created_at: '2026-12-11T00:00:00Z', title_reading: 'はかせのあいしたすうしき', author_reading: null,
  title_key: 'x', author_key: 'y', publisher_key: 'z', pick_count: 3, featured: true,
}

describe('searchSuggestBooksServer（Issue #253）', () => {
  beforeEach(() => { sent.length = 0; rpc.mockClear(); reply.data = [row]; reply.error = null })

  it('search_suggest_books に言葉・欄・しぼり込み・上限 15 を送る', async () => {
    await searchSuggestBooksServer('はかせ', 'title', { author: '小川', publisher: '' })
    expect(sent[0]).toEqual(['search_suggest_books', { q: 'はかせ', field: 'title', author_filter: '小川', publisher_filter: '', lim: 15 }])
  })

  it('行をアプリの形に直す', async () => {
    const books = await searchSuggestBooksServer('はかせ', 'title', {})
    expect(books).toEqual([{
      id: 'b1', title: '博士の愛した数式', author: '小川洋子', genre: '小説', publisher: '新潮社', totalPages: 291,
      isbn: '9784101215235', ccode: undefined, catalogNumber: undefined, ndc: undefined,
      titleReading: 'はかせのあいしたすうしき', authorReading: undefined,
      status: 'approved', createdBy: null, createdAt: '2026-12-11T00:00:00Z',
    }])
  })

  it('エラーなら null（失敗を覚えないため）', async () => {
    reply.error = { message: 'boom' }
    expect(await searchSuggestBooksServer('はかせ', 'title', {})).toBeNull()
  })
})

describe('fetchServerSuggestions（Issue #253）', () => {
  beforeEach(() => { sent.length = 0; rpc.mockClear(); reply.data = [row]; reply.error = null; resetServerClientForTest() })

  it('決まった値', () => {
    expect(SERVER_DEBOUNCE_MS).toBe(300)
    expect(SERVER_MIN_CHARS).toBe(1)
  })

  it('同じ条件の 2 回目はたずねない（そろえ方が同じなら同じ条件）', async () => {
    const a = await fetchServerSuggestions('ハカセ', 'title', {})
    const b = await fetchServerSuggestions('はかせ', 'title', {})
    expect(a).toHaveLength(1)
    expect(b).toEqual(a)
    expect(sent).toHaveLength(1)
  })

  it('欄やしぼり込みが違えば、たずね直す', async () => {
    await fetchServerSuggestions('はかせ', 'title', {})
    await fetchServerSuggestions('はかせ', 'author', {})
    await fetchServerSuggestions('はかせ', 'title', { publisher: '新潮' })
    expect(sent).toHaveLength(3)
  })

  it('失敗したら [] を返し、覚えない', async () => {
    reply.error = { message: 'offline' }
    expect(await fetchServerSuggestions('はかせ', 'title', {})).toEqual([])
    reply.error = null
    expect(await fetchServerSuggestions('はかせ', 'title', {})).toHaveLength(1)
    expect(sent).toHaveLength(2)
  })

  it('201 種類たずねると、最初の答えを忘れる', async () => {
    for (let i = 0; i < 201; i++) await fetchServerSuggestions(`本${i}`, 'title', {})
    expect(sent).toHaveLength(201)
    await fetchServerSuggestions('本200', 'title', {})
    expect(sent).toHaveLength(201)
    await fetchServerSuggestions('本0', 'title', {})
    expect(sent).toHaveLength(202)
  })

  it('取り消されたら [] を返し、覚えない', async () => {
    const ac = new AbortController()
    ac.abort()
    expect(await fetchServerSuggestions('はかせ', 'title', {}, ac.signal)).toEqual([])
    expect(await fetchServerSuggestions('はかせ', 'title', {})).toHaveLength(1)
  })

  it('空の言葉はたずねない', async () => {
    expect(await fetchServerSuggestions('  ', 'title', {})).toEqual([])
    expect(sent).toHaveLength(0)
  })

  it('空の言葉でも、しぼり込みがあればたずねる（#253 の直し）', async () => {
    await fetchServerSuggestions('', 'title', { author: '小川洋子' })
    await fetchServerSuggestions('', 'author', { publisher: '新潮社' })
    expect(sent).toHaveLength(2)
  })
})
