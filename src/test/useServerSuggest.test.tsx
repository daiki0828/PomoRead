import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import type { SuggestBookDB } from '../types'

// 答えを返す時期をテストが決められる偽物
const calls = vi.hoisted(() => [] as { q: string; field: string; resolve: (b: SuggestBookDB[]) => void; reject: (e: unknown) => void; signal?: AbortSignal }[])
vi.mock('../lib/suggestServerClient', () => ({
  SERVER_DEBOUNCE_MS: 300,
  SERVER_MIN_CHARS: 1,
  fetchServerSuggestions: (q: string, field: string, _f: unknown, signal?: AbortSignal) =>
    new Promise<SuggestBookDB[]>((resolve, reject) => { calls.push({ q, field, resolve, reject, signal }) }),
}))

import { useServerSuggest } from '../hooks/useServerSuggest'

const book = (title: string): SuggestBookDB => ({ id: title, title, author: 'a', genre: '小説', publisher: 'p', totalPages: 100 })
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve() })

beforeEach(() => { vi.useFakeTimers(); calls.length = 0 })
afterEach(() => { vi.useRealTimers() })

describe('useServerSuggest（Issue #253）', () => {
  it('0.3 秒たつまでたずねず、たったら結果を返す', async () => {
    const { result } = renderHook(() => useServerSuggest('はかせ', 'title', {}, true))
    act(() => { vi.advanceTimersByTime(299) })
    expect(calls).toHaveLength(0)
    expect(result.current.loading).toBe(true)
    act(() => { vi.advanceTimersByTime(1) })
    expect(calls).toHaveLength(1)
    expect(calls[0].q).toBe('はかせ')
    calls[0].resolve([book('博士の愛した数式')])
    await flush()
    expect(result.current).toEqual({ books: [book('博士の愛した数式')], loading: false })
  })

  it('古い答えは捨てる（答えの前に入力が変わったとき）', async () => {
    const { result, rerender } = renderHook(({ q }) => useServerSuggest(q, 'title', {}, true), { initialProps: { q: 'は' } })
    act(() => { vi.advanceTimersByTime(300) })
    rerender({ q: 'はかせ' })
    expect(calls[0].signal?.aborted).toBe(true)
    act(() => { vi.advanceTimersByTime(300) })
    calls[1].resolve([book('新しい')])
    calls[0].resolve([book('古い')])
    await flush()
    expect(result.current.books.map(b => b.title)).toEqual(['新しい'])
  })

  it('止めているとき・空の言葉ではたずねず、探していない', async () => {
    const { result, rerender } = renderHook(({ q, on }) => useServerSuggest(q, 'title', {}, on), { initialProps: { q: 'はかせ', on: false } })
    act(() => { vi.advanceTimersByTime(1000) })
    expect(result.current).toEqual({ books: [], loading: false })
    rerender({ q: '  ', on: true })
    act(() => { vi.advanceTimersByTime(1000) })
    expect(result.current).toEqual({ books: [], loading: false })
    expect(calls).toHaveLength(0)
  })

  it('言葉が空でも、しぼり込みがあればたずねる（#253 の直し）', async () => {
    renderHook(() => useServerSuggest('', 'title', { author: '小川洋子' }, true))
    act(() => { vi.advanceTimersByTime(300) })
    await flush()
    expect(calls).toHaveLength(1)
  })

  it('失敗（[]）なら何も出さず、探していない', async () => {
    const { result } = renderHook(() => useServerSuggest('はかせ', 'title', {}, true))
    act(() => { vi.advanceTimersByTime(300) })
    calls[0].resolve([])
    await flush()
    expect(result.current).toEqual({ books: [], loading: false })
  })

  it('しぼり込みの値が同じなら、毎回の新しいオブジェクトでもたずね直さない', async () => {
    const { rerender } = renderHook(({ a }) => useServerSuggest('はかせ', 'title', { author: a }, true), { initialProps: { a: '小川' } })
    act(() => { vi.advanceTimersByTime(300) })
    rerender({ a: '小川' })
    act(() => { vi.advanceTimersByTime(300) })
    expect(calls).toHaveLength(1)
    expect(calls[0].signal?.aborted).toBe(false)
  })
})

describe('useServerSuggest — 止めたら前の答えを消す（Issue #254）', () => {
  it('止めてから同じ言葉でまた探すと、前の答えを一瞬出さずに、探している状態から始める', async () => {
    const { result, rerender } = renderHook(({ on }) => useServerSuggest('はかせ', 'title', {}, on), { initialProps: { on: true } })
    act(() => { vi.advanceTimersByTime(300) })
    calls[0].resolve([book('古い答え')])
    await flush()
    expect(result.current.books[0].title).toBe('古い答え')
    rerender({ on: false })
    rerender({ on: true })
    expect(result.current.books).toHaveLength(0)
    expect(result.current.loading).toBe(true)
  })
  it('問い合わせが失敗（例外）しても、探している状態のまま残らない', async () => {
    const { result } = renderHook(() => useServerSuggest('はかせ', 'title', {}, true))
    act(() => { vi.advanceTimersByTime(300) })
    calls[0].reject(new Error('network'))
    await flush()
    expect(result.current.loading).toBe(false)
    expect(result.current.books).toHaveLength(0)
  })
})
