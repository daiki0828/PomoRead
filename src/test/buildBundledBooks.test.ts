import { describe, it, expect } from 'vitest'
import { buildBundledBooks, formatBundledBooks, BUNDLED_LIMIT, type BundledRow } from '../../scripts/bundledBooks.ts'
import bundled from '../data/bundledBooks.json'
import { SUGGEST_BOOKS } from '../suggestBooks'

const row = (title: string, o: Partial<BundledRow> = {}): BundledRow => ({
  title, author: '著者', genre: '小説', publisher: '出版社', total_pages: 100, isbn: null,
  title_reading: null, author_reading: null, status: 'approved', pick_count: 0, featured: false,
  created_at: '2026-01-01T00:00:00Z', ...o,
})

describe('buildBundledBooks（Issue #253）', () => {
  it('アプリに入れるのは 300 冊まで', () => {
    expect(BUNDLED_LIMIT).toBe(300)
    const rows = Array.from({ length: 310 }, (_, i) => row(`本${i}`))
    expect(buildBundledBooks(rows)).toHaveLength(300)
  })

  it('選ばれた回数が多い順 → 回数が同じなら有名な本の印が先 → 古い順', () => {
    const out = buildBundledBooks([
      row('新しい', { created_at: '2026-06-01T00:00:00Z' }),
      row('古い', { created_at: '2026-01-01T00:00:00Z' }),
      row('有名', { featured: true, created_at: '2026-12-01T00:00:00Z' }),
      row('よく選ばれる', { pick_count: 5 }),
      row('少し選ばれる', { pick_count: 1, featured: true }),
    ])
    expect(out.map(b => b.title)).toEqual(['よく選ばれる', '少し選ばれる', '有名', '古い', '新しい'])
  })

  it('承認済みだけを入れる', () => {
    const out = buildBundledBooks([row('承認済み'), row('承認待ち', { status: 'pending' }), row('非表示', { status: 'hidden' })])
    expect(out.map(b => b.title)).toEqual(['承認済み'])
  })

  it('アプリの形に直し、ISBN・読みを残す（空の項目は入れない）', () => {
    const out = buildBundledBooks([
      row('こころ', { isbn: '9784007610042', title_reading: 'こころ', author_reading: 'なつめそうせき', total_pages: 300 }),
      row('空', { publisher: null }),
    ])
    expect(out[0]).toEqual({ title: 'こころ', author: '著者', genre: '小説', publisher: '出版社', totalPages: 300, isbn: '9784007610042', titleReading: 'こころ', authorReading: 'なつめそうせき' })
    expect(out[1]).toEqual({ title: '空', author: '著者', genre: '小説', publisher: '', totalPages: 100 })
  })

  it('ファイルは 1 冊 1 行で書く（差分を読みやすくするため）', () => {
    const text = formatBundledBooks([{ title: 'A', author: 'a', genre: '小説', publisher: 'p', totalPages: 1 }, { title: 'B', author: 'b', genre: '小説', publisher: 'p', totalPages: 2 }])
    expect(text).toBe('[\n  {"title":"A","author":"a","genre":"小説","publisher":"p","totalPages":1},\n  {"title":"B","author":"b","genre":"小説","publisher":"p","totalPages":2}\n]\n')
  })
})

describe('アプリに入っている本（Issue #253）', () => {
  it('src/data/bundledBooks.json から作る', () => {
    expect(SUGGEST_BOOKS).toEqual(bundled)
    expect(SUGGEST_BOOKS.length).toBeGreaterThanOrEqual(86)
  })
})
