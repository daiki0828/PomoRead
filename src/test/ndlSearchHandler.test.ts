import { describe, it, expect, vi } from 'vitest'
import { handleNdlSearch, type NdlSearchHandlerDeps } from '../../supabase/functions/_shared/ndlSearchHandler'

// Edge Function ndl-search の、利用者の確認と本文の確かめ（Issue #257）
function makeDeps(over: Partial<NdlSearchHandlerDeps> = {}): NdlSearchHandlerDeps {
  return {
    getUserId: vi.fn(async (token: string) => (token === 'good' ? 'u1' : null)),
    search: vi.fn(async () => ({ status: 'ok' as const, books: [], cached: true })),
    ...over,
  }
}
const post = (body: string, token: string | null = 'good') =>
  new Request('https://example.com/ndl-search', { method: 'POST', body, headers: token ? { Authorization: `Bearer ${token}` } : {} })

describe('handleNdlSearch', () => {
  it('OPTIONS には中身なしで答える', async () => {
    const res = await handleNdlSearch(new Request('https://example.com/', { method: 'OPTIONS' }), makeDeps())
    expect(res.status).toBe(200)
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('*')
  })
  it('POST 以外は 405', async () => {
    expect((await handleNdlSearch(new Request('https://example.com/', { method: 'GET' }), makeDeps())).status).toBe(405)
  })
  it('トークンがなければ 401', async () => {
    const deps = makeDeps()
    expect((await handleNdlSearch(post('{"title":"三四郎"}', null), deps)).status).toBe(401)
    expect(deps.search).not.toHaveBeenCalled()
  })
  it('トークンが使えなければ 401', async () => {
    expect((await handleNdlSearch(post('{"title":"三四郎"}', 'bad'), makeDeps())).status).toBe(401)
  })
  it('本文が JSON でなければ 400', async () => {
    expect((await handleNdlSearch(post('{'), makeDeps())).status).toBe(400)
  })
  it('タイトルがおかしければ 400', async () => {
    const deps = makeDeps()
    expect((await handleNdlSearch(post('{"title":5}'), deps)).status).toBe(400)
    expect(deps.search).not.toHaveBeenCalled()
  })
  it('正しければ、利用者と cacheOnly を渡して探し、結果を返す', async () => {
    const deps = makeDeps()
    const res = await handleNdlSearch(post('{"title":" 三四郎 ","author":"夏目","cacheOnly":true}'), deps)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ status: 'ok', books: [], cached: true })
    expect(deps.search).toHaveBeenCalledWith({ title: '三四郎', author: '夏目' }, 'u1', true)
  })
  it('cacheOnly は true のときだけ有効', async () => {
    const deps = makeDeps()
    await handleNdlSearch(post('{"title":"三四郎","cacheOnly":"yes"}'), deps)
    expect(deps.search).toHaveBeenCalledWith({ title: '三四郎', author: '' }, 'u1', false)
  })
})
