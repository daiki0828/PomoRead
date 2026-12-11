import { describe, it, expect } from 'vitest'
import { rankNdlBooks, mergeWithNdl, ndlToSuggest } from '../lib/ndlSuggest'
import type { NdlBook } from '../../supabase/functions/_shared/ndlBook.ts'
import type { SuggestBook } from '../suggestBooks'

const ndl = (o: Partial<NdlBook> & { title: string }): NdlBook => ({ author: '小川洋子', publisher: '新潮社', isbn: '4-10-401303-X', ...o })
const local = (o: Partial<SuggestBook> & { title: string }): SuggestBook => ({ author: '夏目漱石', genre: '小説', publisher: '岩波書店', totalPages: 0, ...o })

describe('rankNdlBooks', () => {
  it('ぴったり → 始まる → 含む の順で、同じ順位は新しい本が先。ISBN のない本は出さない', () => {
    const out = rankNdlBooks('博士の愛した数式', [
      ndl({ title: '映画 博士の愛した数式 のすべて', publisher: 'A社', year: 2020, isbn: '4-00-000001-X' }),
      ndl({ title: '博士の愛した数式', publisher: 'B社', year: 2003, isbn: '4-00-000002-X' }),
      ndl({ title: '博士の愛した数式', publisher: 'C社', year: 2005, isbn: '4-00-000003-X' }),
      ndl({ title: '博士の愛した数式を読む', publisher: 'D社', year: 2010, isbn: '4-00-000004-X' }),
      ndl({ title: '博士の愛した数式', publisher: 'E社', year: 2024, isbn: undefined }),
    ])
    expect(out.map(b => b.publisher)).toEqual(['C社', 'B社', 'D社', 'A社'])
  })

  it('同じ出版社の版違いは、新しい 1 冊だけ残す', () => {
    const out = rankNdlBooks('博士の愛した数式', [
      ndl({ title: '博士の愛した数式', totalPages: 253, year: 2003, isbn: '4-10-401303-X' }),
      ndl({ title: '博士の愛した数式', totalPages: 291, year: 2005, isbn: '4-10-121523-5' }),
    ])
    expect(out).toHaveLength(1)
    expect(out[0].totalPages).toBe(291)
  })

  it('巻が違えば別の本として残す', () => {
    const out = rankNdlBooks('博士の愛した数式', [
      ndl({ title: '博士の愛した数式 1', publisher: '大活字', year: 2006, isbn: '4-86055-315-2' }),
      ndl({ title: '博士の愛した数式 2', publisher: '大活字', year: 2006, isbn: '4-86055-316-0' }),
    ])
    expect(out.map(b => b.title)).toEqual(['博士の愛した数式 1', '博士の愛した数式 2'])
  })

  it('読みでも当たりを判定する', () => {
    const out = rankNdlBooks('はかせの', [
      ndl({ title: '関係ない本', publisher: 'A社', titleReading: 'かんけいないほん', isbn: '4-00-000001-X' }),
      ndl({ title: '博士の愛した数式', publisher: 'B社', titleReading: 'はかせのあいしたすうしき', isbn: '4-00-000002-X' }),
    ])
    expect(out[0].publisher).toBe('B社')
  })
})

describe('ndlToSuggest', () => {
  it('ネットの本の印を付け、ジャンルは「その他」', () => {
    expect(ndlToSuggest(ndl({ title: '博士の愛した数式', totalPages: 253 }))).toMatchObject({
      title: '博士の愛した数式', author: '小川洋子', publisher: '新潮社', totalPages: 253, isbn: '4-10-401303-X', genre: 'その他', fromNdl: true,
    })
  })
})

describe('mergeWithNdl', () => {
  it('同じ本が 1 冊だけなら、空いている欄を埋め、ネットの側からは除く', () => {
    const out = mergeWithNdl(
      [local({ title: 'こころ' })],
      [ndl({ title: 'こころ', author: '夏目漱石', publisher: '岩波書店', totalPages: 438, isbn: '4-00-310111-3', titleReading: 'こころ' })],
    )
    expect(out).toHaveLength(1)
    expect(out[0]).toMatchObject({ title: 'こころ', totalPages: 438, isbn: '4-00-310111-3', titleReading: 'こころ', fromNdl: true })
  })

  it('入っている値は書き換えない', () => {
    const out = mergeWithNdl(
      [local({ title: 'こころ', totalPages: 256 })],
      [ndl({ title: 'こころ', author: '夏目漱石', publisher: '岩波書店', totalPages: 438, isbn: '4-00-310111-3' })],
    )
    expect(out[0].totalPages).toBe(256)
    expect(out[0].isbn).toBe('4-00-310111-3')
  })

  it('何も埋めなかったら印を付けない', () => {
    const out = mergeWithNdl(
      [local({ title: 'こころ', totalPages: 256, isbn: '4-00-310111-3', titleReading: 'こころ' })],
      [ndl({ title: 'こころ', author: '夏目漱石', publisher: '岩波書店', totalPages: 438, isbn: '4-00-310111-3' })],
    )
    expect(out).toHaveLength(1)
    expect(out[0].fromNdl).toBeUndefined()
  })

  it('当たる版が 2 冊なら埋めず、2 冊ともあとに足す', () => {
    const out = mergeWithNdl(
      [local({ title: 'こころ' })],
      [
        ndl({ title: 'こころ', author: '夏目漱石', publisher: '岩波書店', totalPages: 438, isbn: '4-00-310111-3' }),
        ndl({ title: 'こころ', author: '夏目漱石', publisher: '岩波書店', totalPages: 300, isbn: '4-00-310112-1' }),
      ],
    )
    expect(out).toHaveLength(3)
    expect(out[0]).toMatchObject({ totalPages: 0 })
    expect(out[0].isbn).toBeUndefined()
    expect(out.slice(1).every(b => b.fromNdl)).toBe(true)
  })

  it('合わせて 15 件まで。いまの候補は先頭のまま', () => {
    const locals = Array.from({ length: 6 }, (_, i) => local({ title: `本${i}` }))
    const nets = Array.from({ length: 20 }, (_, i) => ndl({ title: `ネット${i}`, isbn: undefined, publisher: `社${i}` }))
    const out = mergeWithNdl(locals, nets)
    expect(out).toHaveLength(15)
    expect(out.slice(0, 6).map(b => b.title)).toEqual(locals.map(b => b.title))
  })
})

describe('appendSuggestions（Issue #253）', () => {
  it('上の行は順も中身もそのままで、重ならない本だけ下に足す', async () => {
    const { appendSuggestions } = await import('../lib/ndlSuggest')
    const base = [local({ title: 'こころ', isbn: '9784007610042' }), local({ title: '坊っちゃん' })]
    const more = [
      local({ title: 'こころ', publisher: '別の表記', isbn: '978-4-00-761004-2' }),
      local({ title: '坊っちゃん', totalPages: 300 }),
      local({ title: '三四郎' }),
    ]
    const out = appendSuggestions(base, more)
    expect(out[0]).toBe(base[0])
    expect(out[1]).toBe(base[1])
    expect(out.map(b => b.title)).toEqual(['こころ', '坊っちゃん', '三四郎'])
  })

  it('上限で切る（上の行は切らない）', async () => {
    const { appendSuggestions } = await import('../lib/ndlSuggest')
    const base = [local({ title: 'A' }), local({ title: 'B' })]
    expect(appendSuggestions(base, [local({ title: 'C' }), local({ title: 'D' })], 3).map(b => b.title)).toEqual(['A', 'B', 'C'])
    expect(appendSuggestions(base, [local({ title: 'C' })], 1).map(b => b.title)).toEqual(['A', 'B'])
  })
})
