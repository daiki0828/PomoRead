import { describe, it, expect } from 'vitest'
import { searchSuggestions, searchBooksBy, SUGGEST_BOOK_LIMIT } from '../suggestBooks'

// サジェストは入力欄ごとに分ける: タイトルの欄はタイトル、著者名の欄は著者名、出版社の欄は出版社で本を探す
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

describe('著者名・出版社の欄 — searchBooksBy はその項目で本を探す', () => {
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
