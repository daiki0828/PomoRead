import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import { useNdlSearch } from '../hooks/useNdlSearch'
import { resetNdlClientForTest, NDL_DEBOUNCE_MS, NDL_RETRY_MS, fetchNdlBooks } from '../lib/ndlClient'
import { NDL_RSS_HAKASE, NDL_ERROR_429, xmlResponse } from './fixtures/ndlRss'

const fetchMock = vi.fn()
const serverMock = vi.fn()
vi.mock('../lib/db', () => ({ searchNdlViaServer: (...args: unknown[]) => serverMock(...args) }))

beforeEach(() => {
  vi.useFakeTimers()
  resetNdlClientForTest()
  fetchMock.mockReset()
  fetchMock.mockImplementation(() => Promise.resolve(xmlResponse(NDL_RSS_HAKASE)))
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve() })

describe('useNdlSearch', () => {
  it('打ち終わってから 0.8 秒後に 1 回だけたずね、結果を返す', async () => {
    const { result, rerender } = renderHook(({ t }) => useNdlSearch(t, '', true), { initialProps: { t: 'は' } })
    for (const t of ['はか', 'はかせ']) {
      act(() => { vi.advanceTimersByTime(100) })
      rerender({ t })
    }
    act(() => { vi.advanceTimersByTime(NDL_DEBOUNCE_MS - 1) })
    expect(fetchMock).not.toHaveBeenCalled()
    expect(result.current.loading).toBe(true)
    act(() => { vi.advanceTimersByTime(1) })
    await flush()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(decodeURIComponent(String(fetchMock.mock.calls[0][0]))).toContain('title=はかせ')
    expect(result.current.loading).toBe(false)
    expect(result.current.books[0].title).toBe('博士の愛した数式')
  })

  it('1 文字・空白だけ・止めているときはたずねない', async () => {
    const { rerender } = renderHook(({ t, on }) => useNdlSearch(t, '', on), { initialProps: { t: 'は', on: true } })
    act(() => { vi.advanceTimersByTime(NDL_DEBOUNCE_MS * 2) })
    rerender({ t: '   ', on: true })
    act(() => { vi.advanceTimersByTime(NDL_DEBOUNCE_MS * 2) })
    rerender({ t: '博士の', on: false })
    act(() => { vi.advanceTimersByTime(NDL_DEBOUNCE_MS * 2) })
    await flush()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('たずねている間に入力が変わると、前の問い合わせを取り消す', async () => {
    const signals: AbortSignal[] = []
    fetchMock.mockImplementation((_url: string, init?: RequestInit) => {
      if (init?.signal) signals.push(init.signal)
      return new Promise(() => {})
    })
    const { rerender } = renderHook(({ t }) => useNdlSearch(t, '', true), { initialProps: { t: '博士の' } })
    act(() => { vi.advanceTimersByTime(NDL_DEBOUNCE_MS) })
    await flush()
    expect(signals).toHaveLength(1)
    rerender({ t: '博士の愛' })
    expect(signals[0].aborted).toBe(true)
  })

  it('条件が変わったら、前の結果を消す', async () => {
    const { result, rerender } = renderHook(({ t }) => useNdlSearch(t, '', true), { initialProps: { t: '博士の' } })
    act(() => { vi.advanceTimersByTime(NDL_DEBOUNCE_MS) })
    await flush()
    expect(result.current.books).toHaveLength(1)
    rerender({ t: '博士の愛' })
    expect(result.current.books).toHaveLength(0)
  })
})

describe('useNdlSearch — 断られたとき（Issue #234）', () => {
  it('つながらなかったら status が failed になる', async () => {
    fetchMock.mockImplementation(() => Promise.reject(new TypeError('Failed to fetch')))
    const { result } = renderHook(() => useNdlSearch('博士の', '', true))
    act(() => { vi.advanceTimersByTime(NDL_DEBOUNCE_MS) })
    await flush()
    expect(result.current).toEqual({ books: [], loading: false, status: 'failed' })
  })

  it('見つかったら status が ok になる', async () => {
    const { result } = renderHook(() => useNdlSearch('博士の', '', true))
    expect(result.current.status).toBe('loading')
    act(() => { vi.advanceTimersByTime(NDL_DEBOUNCE_MS) })
    await flush()
    expect(result.current.status).toBe('ok')
  })
})

describe('useNdlSearch — ログインしているときはサーバーにたずねる（Issue #256）', () => {
  it('viaServer のときは searchNdlViaServer を使い、そうでなければ使わない', async () => {
    serverMock.mockResolvedValue({ status: 'ok', books: [{ title: 'サーバーの本', author: '', publisher: '' }] })
    const { result } = renderHook(() => useNdlSearch('三四郎', '', true, true))
    act(() => { vi.advanceTimersByTime(NDL_DEBOUNCE_MS) })
    await flush()
    expect(serverMock).toHaveBeenCalledTimes(1)
    expect(result.current.books[0].title).toBe('サーバーの本')
    expect(fetchMock).not.toHaveBeenCalled()

    serverMock.mockClear()
    const r2 = renderHook(() => useNdlSearch('こころ', '', true, false))
    act(() => { vi.advanceTimersByTime(NDL_DEBOUNCE_MS) })
    await flush()
    expect(serverMock).not.toHaveBeenCalled()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    r2.unmount()
  })
})

describe('useNdlSearch — 覚えた結果はすぐ出す（Issue #250）', () => {
  it('前に探した言葉は、0.8 秒待たずに、すぐ結果を返す（「探しています…」を出さない）', async () => {
    await fetchNdlBooks({ title: 'はかせ', author: '' })
    fetchMock.mockClear()
    const { result } = renderHook(() => useNdlSearch('はかせ', '', true))
    expect(result.current.status).toBe('ok')
    expect(result.current.books[0].title).toBe('博士の愛した数式')
    act(() => { vi.advanceTimersByTime(NDL_DEBOUNCE_MS * 2) })
    await flush()
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('useNdlSearch — 混んでいて休んでいる間（Issue #250）', () => {
  // 直接たずねて 2 回とも断られると、30 秒休む
  const rest = async () => {
    fetchMock.mockImplementation(() => Promise.resolve(xmlResponse(NDL_ERROR_429, 429)))
    const p = fetchNdlBooks({ title: 'やすみ', author: '' })
    await act(async () => { await vi.advanceTimersByTimeAsync(NDL_RETRY_MS) })
    expect((await p).status).toBe('busy')
    fetchMock.mockClear()
  }

  it('ログインしていないときは、0.8 秒待たずに、すぐ「混んでいる」を返し、たずねない', async () => {
    await rest()
    const { result } = renderHook(() => useNdlSearch('はかせ', '', true))
    expect(result.current.status).toBe('busy')
    expect(result.current.loading).toBe(false)
    act(() => { vi.advanceTimersByTime(NDL_DEBOUNCE_MS * 2) })
    await flush()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('ログインしているときは、貯めた答えだけを 0.3 秒でサーバーに聞く', async () => {
    await rest()
    serverMock.mockReset().mockResolvedValue({ status: 'ok', books: [{ title: '貯めた本', author: '', publisher: '' }] })
    const { result } = renderHook(() => useNdlSearch('はかせ', '', true, true))
    act(() => { vi.advanceTimersByTime(300) })
    await flush()
    expect(serverMock).toHaveBeenCalledWith({ title: 'はかせ', author: '' }, expect.anything(), { cacheOnly: true })
    expect(result.current.books[0].title).toBe('貯めた本')
  })
})
