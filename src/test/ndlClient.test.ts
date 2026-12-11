import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { fetchNdlBooks, resetNdlClientForTest, NDL_COOLDOWN_MS, NDL_TIMEOUT_MS, NDL_RETRY_MS } from '../lib/ndlClient'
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
