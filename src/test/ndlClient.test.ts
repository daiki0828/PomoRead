import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { fetchNdlBooks, resetNdlClientForTest, NDL_COOLDOWN_MS, NDL_TIMEOUT_MS, NDL_RETRY_MS, NDL_CACHE_LIMIT, peekNdlCache } from '../lib/ndlClient'
import { NDL_RSS_HAKASE, NDL_ERROR_429, xmlResponse } from './fixtures/ndlRss'

const fetchMock = vi.fn()
const ok = () => Promise.resolve(xmlResponse(NDL_RSS_HAKASE))
const busy = () => Promise.resolve(xmlResponse(NDL_ERROR_429, 429))

beforeEach(() => {
  resetNdlClientForTest()
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('fetchNdlBooks', () => {
  it('本の一覧を返し、同じ条件は覚えてたずね直さない', async () => {
    fetchMock.mockImplementation(ok)
    const a = await fetchNdlBooks({ title: '博士の', author: '' })
    const b = await fetchNdlBooks({ title: ' 博士の ', author: '' })
    expect(a.status).toBe('ok')
    expect(a.status === 'ok' && a.books[0].title).toBe('博士の愛した数式')
    expect(b).toEqual(a)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(String(fetchMock.mock.calls[0][0])).toContain('title=%E5%8D%9A%E5%A3%AB%E3%81%AE')
  })

  it('混んでいる（429）と言われたら、少し待って 1 回だけたずね直す', async () => {
    vi.useFakeTimers()
    fetchMock.mockImplementationOnce(busy).mockImplementation(ok)
    const p = fetchNdlBooks({ title: '博士の', author: '' })
    await vi.advanceTimersByTimeAsync(NDL_RETRY_MS - 1)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    expect((await p).status).toBe('ok')
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('たずね直しても混んでいたら「混んでいる」を返し、30 秒は別の条件でもたずねない', async () => {
    vi.useFakeTimers()
    fetchMock.mockImplementation(busy)
    const p = fetchNdlBooks({ title: '博士の', author: '' })
    await vi.advanceTimersByTimeAsync(NDL_RETRY_MS)
    expect(await p).toEqual({ status: 'busy' })
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(await fetchNdlBooks({ title: 'こころ', author: '' })).toEqual({ status: 'busy' })
    expect(fetchMock).toHaveBeenCalledTimes(2)
    vi.advanceTimersByTime(NDL_COOLDOWN_MS + 1)
    fetchMock.mockImplementation(ok)
    expect((await fetchNdlBooks({ title: 'こころ', author: '' })).status).toBe('ok')
  })

  it('つながらない・500 は「つながらない」を返し、例外にならない。壊れた返事は 0 冊', async () => {
    fetchMock.mockImplementationOnce(() => Promise.reject(new TypeError('Failed to fetch')))
    expect(await fetchNdlBooks({ title: 'あ', author: '' })).toEqual({ status: 'failed' })
    fetchMock.mockImplementationOnce(() => Promise.resolve(xmlResponse('oops', 500)))
    expect(await fetchNdlBooks({ title: 'い', author: '' })).toEqual({ status: 'failed' })
    fetchMock.mockImplementationOnce(() => Promise.resolve(xmlResponse('<html>broken')))
    expect(await fetchNdlBooks({ title: 'う', author: '' })).toEqual({ status: 'ok', books: [] })
  })

  it('取り消されたら覚えない。待っている間に取り消されたら、たずね直さない', async () => {
    vi.useFakeTimers()
    const ac = new AbortController()
    fetchMock.mockImplementation(busy)
    const p = fetchNdlBooks({ title: '博士の', author: '' }, ac.signal)
    await vi.advanceTimersByTimeAsync(10)
    ac.abort()
    await vi.advanceTimersByTimeAsync(NDL_RETRY_MS)
    expect((await p).status).toBe('failed')
    expect(fetchMock).toHaveBeenCalledTimes(1)
    vi.useRealTimers()
    resetNdlClientForTest()
    fetchMock.mockImplementation(ok)
    expect((await fetchNdlBooks({ title: '博士の', author: '' })).status).toBe('ok')
  })

  it('RSS でない返事（止まっているときの案内の画面など）は覚えない', async () => {
    fetchMock.mockImplementationOnce(() => Promise.resolve(xmlResponse('<html>メンテナンス中</html>')))
    expect(await fetchNdlBooks({ title: '博士の', author: '' })).toEqual({ status: 'ok', books: [] })
    fetchMock.mockImplementation(ok)
    const r = await fetchNdlBooks({ title: '博士の', author: '' })
    expect(r.status === 'ok' && r.books).toHaveLength(1)
  })

  it('返事がないときは、時間を区切ってあきらめる', async () => {
    vi.useFakeTimers()
    fetchMock.mockImplementation((_url: string, init?: RequestInit) => new Promise((_, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new DOMException('timeout', 'TimeoutError')))
    }))
    const p = fetchNdlBooks({ title: '博士の', author: '' })
    await vi.advanceTimersByTimeAsync(NDL_TIMEOUT_MS)
    expect(await p).toEqual({ status: 'failed' })
  })
})

describe('fetchNdlBooks — サーバーで貯めた答えを使う（Issue #256）', () => {
  const q = { title: '三四郎', author: '' }
  const serverBooks = [{ title: '三四郎', author: '夏目漱石', publisher: '新潮社' }]

  it('サーバーが答えたら、直接はたずねずに返し、覚える', async () => {
    const server = vi.fn(async () => ({ status: 'ok' as const, books: serverBooks }))
    const a = await fetchNdlBooks(q, undefined, server)
    const b = await fetchNdlBooks(q, undefined, server)
    expect(a).toEqual({ status: 'ok', books: serverBooks })
    expect(b).toEqual(a)
    expect(server).toHaveBeenCalledTimes(1)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('サーバーが「混んでいる」と返したら、直接はたずねない。30 秒はサーバーにも貯めた答えだけを聞く', async () => {
    const server = vi.fn(async () => ({ status: 'busy' as const }))
    expect(await fetchNdlBooks(q, undefined, server)).toEqual({ status: 'busy' })
    expect(fetchMock).not.toHaveBeenCalled()
    expect(server).toHaveBeenLastCalledWith(q, undefined, { cacheOnly: false })
    await fetchNdlBooks({ title: 'こころ', author: '' }, undefined, server)
    expect(server).toHaveBeenLastCalledWith({ title: 'こころ', author: '' }, undefined, { cacheOnly: true })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('サーバーを使えない（null）・つながらない（failed）ときは、直接たずねる', async () => {
    fetchMock.mockImplementation(ok)
    const r1 = await fetchNdlBooks({ title: '博士の', author: '' }, undefined, vi.fn(async () => null))
    expect(r1.status).toBe('ok')
    resetNdlClientForTest()
    const r2 = await fetchNdlBooks({ title: '博士の', author: '' }, undefined, vi.fn(async () => ({ status: 'failed' as const })))
    expect(r2.status).toBe('ok')
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('直接たずねる休み中でも、サーバーにはたずねる（貯めた答えがあるかもしれないため）', async () => {
    vi.useFakeTimers()
    fetchMock.mockImplementation(busy)
    const p = fetchNdlBooks({ title: '博士の', author: '' })
    await vi.advanceTimersByTimeAsync(NDL_RETRY_MS)
    expect(await p).toEqual({ status: 'busy' })
    const server = vi.fn(async () => ({ status: 'ok' as const, books: serverBooks }))
    expect((await fetchNdlBooks(q, undefined, server)).status).toBe('ok')
    expect(server).toHaveBeenCalledTimes(1)
  })

  it('取り消されたら、直接たずねる形には進まない', async () => {
    const ac = new AbortController()
    const server = vi.fn(async () => { ac.abort(); return null })
    expect(await fetchNdlBooks(q, ac.signal, server)).toEqual({ status: 'failed' })
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('fetchNdlBooks — 覚える数の上限（Issue #250）', () => {
  it('覚えた結果が上限を超えたら、いちばん長く使っていないものから忘れる', async () => {
    fetchMock.mockImplementation(ok)
    await fetchNdlBooks({ title: '最初の本', author: '' })
    for (let i = 0; i < NDL_CACHE_LIMIT; i++) await fetchNdlBooks({ title: `本${i}`, author: '' })
    fetchMock.mockClear()
    await fetchNdlBooks({ title: '最初の本', author: '' })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
  it('使った結果は新しく覚え直し、忘れにくくする', async () => {
    fetchMock.mockImplementation(ok)
    await fetchNdlBooks({ title: '最初の本', author: '' })
    for (let i = 0; i < NDL_CACHE_LIMIT - 1; i++) await fetchNdlBooks({ title: `本${i}`, author: '' })
    await fetchNdlBooks({ title: '最初の本', author: '' })
    await fetchNdlBooks({ title: 'あとの本', author: '' })
    fetchMock.mockClear()
    await fetchNdlBooks({ title: '最初の本', author: '' })
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('peekNdlCache（Issue #250）', () => {
  it('画面に出すために見た結果も、忘れにくくする', async () => {
    fetchMock.mockImplementation(ok)
    await fetchNdlBooks({ title: '最初の本', author: '' })
    for (let i = 0; i < NDL_CACHE_LIMIT - 1; i++) await fetchNdlBooks({ title: `本${i}`, author: '' })
    expect(peekNdlCache({ title: '最初の本', author: '' })).toBeDefined()
    await fetchNdlBooks({ title: 'あとの本', author: '' })
    expect(peekNdlCache({ title: '最初の本', author: '' })).toBeDefined()
  })
})
