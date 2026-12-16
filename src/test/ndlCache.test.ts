import { describe, it, expect, vi } from 'vitest'
import { searchWithCache, validateNdlQuery, parseCachedBooks, ndlCacheKey, isFresh, NDL_CACHE_MAX_BOOKS, type NdlCacheDeps } from '../../supabase/functions/_shared/ndlCache'
import type { NdlBook } from '../../supabase/functions/_shared/ndlBook'

const DAY = 24 * 60 * 60 * 1000
const NOW = Date.parse('2026-12-11T00:00:00Z')
const rss = (title: string) => `<?xml version="1.0"?><rss version="2.0"><channel><item><title>${title}</title><dc:publisher xmlns:dc="http://purl.org/dc/elements/1.1/">新潮社</dc:publisher></item></channel></rss>`
const book = (title: string): NdlBook => ({ title, author: '', publisher: '新潮社' })

function makeDeps(over: Partial<NdlCacheDeps> = {}) {
  let clock = NOW
  const deps: NdlCacheDeps = {
    read: vi.fn(async () => null),
    write: vi.fn(async () => {}),
    ask: vi.fn(async () => ({ status: 200, text: rss('三四郎') })),
    sleep: vi.fn(async (ms: number) => { clock += ms }),
    now: () => clock,
    ...over,
  }
  return deps
}

describe('validateNdlQuery', () => {
  it('タイトルは前後の空白を除いて 2〜100 文字、著者名は 100 文字まで', () => {
    expect(validateNdlQuery({ title: ' 三四郎 ', author: ' 夏目 ' })).toEqual({ title: '三四郎', author: '夏目' })
    expect(validateNdlQuery({ title: '門' })).toBeNull()
    expect(validateNdlQuery({ title: 'あ'.repeat(101) })).toBeNull()
    expect(validateNdlQuery({ title: '三四郎', author: 'あ'.repeat(101) })).toBeNull()
    expect(validateNdlQuery({ title: 3 })).toBeNull()
    expect(validateNdlQuery(null)).toBeNull()
    expect(validateNdlQuery({ title: '三四郎', author: 5 })).toBeNull()
  })
})

describe('ndlCacheKey・isFresh', () => {
  it('言葉はアプリと同じそろえ方', () => {
    expect(ndlCacheKey({ title: 'サンシロウ', author: '' })).toBe(ndlCacheKey({ title: 'さんしろう', author: '' }))
  })
  it('30 日より新しければ新しい', () => {
    expect(isFresh(new Date(NOW - 29 * DAY).toISOString(), NOW)).toBe(true)
    expect(isFresh(new Date(NOW - 31 * DAY).toISOString(), NOW)).toBe(false)
  })
})

describe('searchWithCache', () => {
  const q = { title: '三四郎', author: '' }

  it('新しい答えが貯めてあれば、たずねずに返す', async () => {
    const deps = makeDeps({ read: vi.fn(async () => ({ books: [book('三四郎')], fetchedAt: new Date(NOW - DAY).toISOString() })) })
    const r = await searchWithCache(q, deps)
    expect(r).toEqual({ status: 'ok', books: [book('三四郎')], cached: true })
    expect(deps.ask).not.toHaveBeenCalled()
  })

  it('なければたずねて、答えを貯めてから返す', async () => {
    const deps = makeDeps()
    const r = await searchWithCache(q, deps)
    expect(r.status).toBe('ok')
    if (r.status === 'ok') { expect(r.cached).toBe(false); expect(r.books[0].title).toBe('三四郎') }
    expect(deps.write).toHaveBeenCalledWith(ndlCacheKey(q), expect.any(Array))
  })

  it('RSS でない返事（止まっているときの案内の画面）は、つながらなかったのと同じ扱いにし、貯めない', async () => {
    const deps = makeDeps({ ask: vi.fn(async () => ({ status: 200, text: '<html>メンテナンス中</html>' })) })
    expect(await searchWithCache(q, deps)).toEqual({ status: 'failed' })
    expect(deps.write).not.toHaveBeenCalled()
  })

  it('RSS でない返事でも、古い答えがあれば古い答えを返す', async () => {
    const deps = makeDeps({
      read: vi.fn(async () => ({ books: [book('三四郎')], fetchedAt: new Date(NOW - 40 * DAY).toISOString() })),
      ask: vi.fn(async () => ({ status: 200, text: '<html>メンテナンス中</html>' })),
    })
    expect(await searchWithCache(q, deps)).toEqual({ status: 'ok', books: [book('三四郎')], cached: true })
  })

  it('cacheOnly のときは国立国会図書館にたずねず、貯めた答え（古くても）か busy を返す', async () => {
    const stale = makeDeps({ read: vi.fn(async () => ({ books: [book('三四郎')], fetchedAt: new Date(NOW - 40 * DAY).toISOString() })) })
    expect(await searchWithCache(q, stale, { cacheOnly: true })).toEqual({ status: 'ok', books: [book('三四郎')], cached: true })
    expect(stale.ask).not.toHaveBeenCalled()
    const none = makeDeps()
    expect(await searchWithCache(q, none, { cacheOnly: true })).toEqual({ status: 'busy' })
    expect(none.ask).not.toHaveBeenCalled()
  })

  it('たずね直しの返事を待つ長さ（6 秒）まで含めて 15 秒を超えるなら、たずね直さない', async () => {
    let clock = NOW
    const deps = makeDeps({
      now: () => clock,
      ask: vi.fn(async () => { clock += 7000; return { status: 429, text: '' } }),
      sleep: vi.fn(async (ms: number) => { clock += ms }),
    })
    await searchWithCache(q, deps)
    // 7 秒 + 2 秒 + 6 秒 = 15 秒なのでもう 1 回はよい。2 回目のあと 16 秒 + 8 秒は超える
    expect(deps.ask).toHaveBeenCalledTimes(2)
    clock = NOW
    const slow = makeDeps({
      now: () => clock,
      ask: vi.fn(async () => { clock += 12900; return { status: 429, text: '' } }),
      sleep: vi.fn(async (ms: number) => { clock += ms }),
    })
    await searchWithCache(q, slow)
    expect(slow.ask).toHaveBeenCalledTimes(1)
  })

  it('429 なら 2 秒あけて 3 回までたずね直す（合計 4 回）', async () => {
    const deps = makeDeps({ ask: vi.fn(async () => ({ status: 429, text: '' })) })
    const r = await searchWithCache(q, deps)
    expect(r).toEqual({ status: 'busy' })
    expect(deps.ask).toHaveBeenCalledTimes(4)
    expect(deps.sleep).toHaveBeenCalledWith(2000)
  })

  it('たずね直して取れたら、それを返す', async () => {
    const ask = vi.fn().mockResolvedValueOnce({ status: 429, text: '' }).mockResolvedValueOnce({ status: 200, text: rss('三四郎') })
    const deps = makeDeps({ ask })
    const r = await searchWithCache(q, deps)
    expect(r.status).toBe('ok')
    expect(ask).toHaveBeenCalledTimes(2)
  })

  it('全体で 15 秒を過ぎるならたずね直さない', async () => {
    let clock = NOW
    const deps = makeDeps({
      now: () => clock,
      ask: vi.fn(async () => { clock += 6000; return { status: 429, text: '' } }),
      sleep: vi.fn(async (ms: number) => { clock += ms }),
    })
    await searchWithCache(q, deps)
    // 0→6s（1 回目）, 8→14s（2 回目）, 16s > 15s なので 3 回目はしない
    expect(deps.ask).toHaveBeenCalledTimes(2)
  })

  it('混んでいて古い答えがあれば、古い答えを返す', async () => {
    const deps = makeDeps({
      read: vi.fn(async () => ({ books: [book('三四郎')], fetchedAt: new Date(NOW - 40 * DAY).toISOString() })),
      ask: vi.fn(async () => ({ status: 429, text: '' })),
    })
    const r = await searchWithCache(q, deps)
    expect(r).toEqual({ status: 'ok', books: [book('三四郎')], cached: true })
  })

  it('つながらず古い答えもなければ failed。たずね直さない', async () => {
    const deps = makeDeps({ ask: vi.fn(async () => null) })
    expect(await searchWithCache(q, deps)).toEqual({ status: 'failed' })
    expect(deps.ask).toHaveBeenCalledTimes(1)
  })

  it('429 以外のエラー（500 など）も failed', async () => {
    const deps = makeDeps({ ask: vi.fn(async () => ({ status: 500, text: '' })) })
    expect(await searchWithCache(q, deps)).toEqual({ status: 'failed' })
  })

  it('表を読めなくても、たずねて返す。貯めるのに失敗しても答えは返す', async () => {
    const deps = makeDeps({
      read: vi.fn(async () => { throw new Error('db') }),
      write: vi.fn(async () => { throw new Error('db') }),
    })
    const r = await searchWithCache(q, deps)
    expect(r.status).toBe('ok')
  })
})

describe('searchWithCache — 貯める本の数の上限（Issue #257）', () => {
  it('返事の本が多くても、貯めて返すのは NDL_CACHE_MAX_BOOKS 冊まで', async () => {
    const items = Array.from({ length: NDL_CACHE_MAX_BOOKS + 10 }, (_, i) => `<item><title>本${i}</title></item>`).join('')
    const deps = makeDeps({ ask: vi.fn(async () => ({ status: 200, text: `<?xml version="1.0"?><rss version="2.0"><channel>${items}</channel></rss>` })) })
    const r = await searchWithCache({ title: '本', author: '' }, deps)
    expect(r.status === 'ok' && r.books.length).toBe(NDL_CACHE_MAX_BOOKS)
    const written = (deps.write as ReturnType<typeof vi.fn>).mock.calls[0][1] as NdlBook[]
    expect(written).toHaveLength(NDL_CACHE_MAX_BOOKS)
  })
})

describe('parseCachedBooks（表から読んだ本の一覧を確かめる。Issue #257）', () => {
  it('配列でなければ null', () => {
    expect(parseCachedBooks(null)).toBeNull()
    expect(parseCachedBooks({ title: 'x' })).toBeNull()
    expect(parseCachedBooks('[]')).toBeNull()
  })
  it('タイトル・著者・出版社が文字でない本は除く', () => {
    expect(parseCachedBooks([book('三四郎'), { title: 1, author: '', publisher: '' }, null, 'x', { title: 'a', author: 'b' }])).toEqual([book('三四郎')])
  })
  it('任意の項目は、型が合うものだけ残す', () => {
    expect(parseCachedBooks([{ ...book('こころ'), totalPages: 300, isbn: '9784101010137', year: '1952', titleReading: 5, authorReading: 'なつめそうせき', extra: 'x' }]))
      .toEqual([{ ...book('こころ'), totalPages: 300, isbn: '9784101010137', authorReading: 'なつめそうせき' }])
  })
  it(`多くても ${NDL_CACHE_MAX_BOOKS} 冊まで`, () => {
    expect(parseCachedBooks(Array.from({ length: NDL_CACHE_MAX_BOOKS + 5 }, (_, i) => book(`本${i}`)))).toHaveLength(NDL_CACHE_MAX_BOOKS)
  })
})
