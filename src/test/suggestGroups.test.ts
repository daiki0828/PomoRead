import { describe, it, expect } from 'vitest'
import { searchSuggestions, searchAuthors, searchPublishers, searchBooksBy, SUGGEST_LIMIT, SUGGEST_BOOK_LIMIT } from '../suggestBooks'

// サジェストは入力欄ごとに分ける: タイトルの欄はタイトル、著者名の欄は著者名、出版社の欄は出版社で探す
describe('タイトルの欄 — searchSuggestions はタイトルだけで探す', () => {
  it('タイトルで当たる', () => {
    expect(searchSuggestions('人間失格').some(r => r.title === '人間失格')).toBe(true)
  })

  it('著者名だけでは当たらない', () => {
    expect(searchSuggestions('太宰')).toHaveLength(0)
  })

  it('出版社だけでは当たらない', () => {
    expect(searchSuggestions('新潮社')).toHaveLength(0)
  })
})

describe('著者名の欄 — searchAuthors は著者名を重ねずに返す', () => {
  it('漢字で当たる', () => {
    expect(searchAuthors('太宰')).toEqual(['太宰治'])
  })

  it('ひらがなの読みでも当たる（なつめ → 夏目漱石）', () => {
    expect(searchAuthors('なつめ')).toContain('夏目漱石')
  })

  it('同じ著者は 1 回だけ出る', () => {
    const results = searchAuthors('東野')
    expect(results).toEqual([...new Set(results)])
    expect(results).toContain('東野圭吾')
  })

  it('タイトルだけでは当たらない', () => {
    expect(searchAuthors('人間失格')).toHaveLength(0)
  })

  it('空のときは出さない', () => {
    expect(searchAuthors('  ')).toHaveLength(0)
  })
})

describe('出版社の欄 — searchPublishers は出版社を重ねずに返す', () => {
  it('当たる出版社を 1 回だけ返す', () => {
    expect(searchPublishers('新潮')).toEqual(['新潮社'])
  })

  it('件数に上限がある', () => {
    expect(searchPublishers('社').length).toBeLessThanOrEqual(SUGGEST_LIMIT)
  })
})

describe('著者名・出版社の欄でも本を探せる — searchBooksBy', () => {
  it('著者名で本を探せる（ひらがなの読みでも）', () => {
    const titles = searchBooksBy('author', 'だざい').map(b => b.title)
    expect(titles).toContain('人間失格')
    expect(titles.length).toBeLessThanOrEqual(SUGGEST_BOOK_LIMIT)
  })

  it('出版社で本を探せる', () => {
    const books = searchBooksBy('publisher', '新潮社')
    expect(books.length).toBeGreaterThan(0)
    expect(books.every(b => b.publisher === '新潮社')).toBe(true)
  })

  it('著者名の欄では、タイトルだけに当たる本は出さない', () => {
    expect(searchBooksBy('author', '人間失格')).toHaveLength(0)
  })
})
