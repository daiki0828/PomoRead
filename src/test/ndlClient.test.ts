import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { fetchNdlBooks, resetNdlClientForTest, NDL_COOLDOWN_MS, NDL_TIMEOUT_MS } from '../lib/ndlClient'
import { NDL_RSS_HAKASE, NDL_ERROR_429, xmlResponse } from './fixtures/ndlRss'

const fetchMock = vi.fn()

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
    fetchMock.mockImplementation(() => Promise.resolve(xmlResponse(NDL_RSS_HAKASE)))
    const a = await fetchNdlBooks({ title: '博士の', author: '' })
    const b = await fetchNdlBooks({ title: ' 博士の ', author: '' })
    expect(a?.[0].title).toBe('博士の愛した数式')
    expect(b).toEqual(a)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(String(fetchMock.mock.calls[0][0])).toContain('title=%E5%8D%9A%E5%A3%AB%E3%81%AE')
  })

  it('429 のあとは 30 秒、別の条件でもたずねない', async () => {
    vi.useFakeTimers()
    fetchMock.mockImplementationOnce(() => Promise.resolve(xmlResponse(NDL_ERROR_429, 429)))
    expect(await fetchNdlBooks({ title: '博士の', author: '' })).toBeNull()
    fetchMock.mockImplementation(() => Promise.resolve(xmlResponse(NDL_RSS_HAKASE)))
    expect(await fetchNdlBooks({ title: 'こころ', author: '' })).toBeNull()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(NDL_COOLDOWN_MS + 1)
    expect(await fetchNdlBooks({ title: 'こころ', author: '' })).not.toBeNull()
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('つながらない・500・壊れた返事でも例外にならない', async () => {
    fetchMock.mockImplementationOnce(() => Promise.reject(new TypeError('Failed to fetch')))
    expect(await fetchNdlBooks({ title: 'あ', author: '' })).toBeNull()
    fetchMock.mockImplementationOnce(() => Promise.resolve(xmlResponse('oops', 500)))
    expect(await fetchNdlBooks({ title: 'い', author: '' })).toBeNull()
    fetchMock.mockImplementationOnce(() => Promise.resolve(xmlResponse('<html>broken')))
    expect(await fetchNdlBooks({ title: 'う', author: '' })).toEqual([])
  })

  it('取り消されたら null で、覚えない', async () => {
    const ac = new AbortController()
    fetchMock.mockImplementation((_url: string, init?: RequestInit) => new Promise((_, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
    }))
    const p = fetchNdlBooks({ title: '博士の', author: '' }, ac.signal)
    ac.abort()
    expect(await p).toBeNull()
    fetchMock.mockImplementation(() => Promise.resolve(xmlResponse(NDL_RSS_HAKASE)))
    expect(await fetchNdlBooks({ title: '博士の', author: '' })).toHaveLength(1)
  })
})

describe('fetchNdlBooks — 最終レビューの指摘（Issue #234）', () => {
  it('RSS でない返事（止まっているときの案内の画面など）は覚えない', async () => {
    fetchMock.mockImplementationOnce(() => Promise.resolve(xmlResponse('<html>メンテナンス中</html>')))
    expect(await fetchNdlBooks({ title: '博士の', author: '' })).toEqual([])
    fetchMock.mockImplementation(() => Promise.resolve(xmlResponse(NDL_RSS_HAKASE)))
    expect(await fetchNdlBooks({ title: '博士の', author: '' })).toHaveLength(1)
  })

  it('返事がないときは、時間を区切ってあきらめる', async () => {
    vi.useFakeTimers()
    fetchMock.mockImplementation((_url: string, init?: RequestInit) => new Promise((_, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new DOMException('timeout', 'TimeoutError')))
    }))
    const p = fetchNdlBooks({ title: '博士の', author: '' })
    await vi.advanceTimersByTimeAsync(NDL_TIMEOUT_MS)
    expect(await p).toBeNull()
  })
})
