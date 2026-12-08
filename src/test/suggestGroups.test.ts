import { describe, it, expect } from 'vitest'
import { searchSuggestions, SUGGEST_GROUP_LIMIT } from '../suggestBooks'

// サジェストを「タイトル」「著者名」「出版社」のどれに当てはまったかで分けて出す
describe('searchSuggestions — 当てはまった項目ごとに分ける', () => {
  it('タイトルに当てはまった本は、タイトルの組に入る', () => {
    const results = searchSuggestions('人間失格')
    const hit = results.find(r => r.title === '人間失格')
    expect(hit?.matchedBy).toBe('title')
  })

  it('著者名だけに当てはまった本は、著者名の組に入る', () => {
    const results = searchSuggestions('太宰')
    expect(results.length).toBeGreaterThan(0)
    expect(results.every(r => r.matchedBy === 'author')).toBe(true)
  })

  it('出版社でも探せて、出版社の組に入る', () => {
    const results = searchSuggestions('新潮社')
    expect(results.length).toBeGreaterThan(0)
    expect(results.every(r => r.matchedBy === 'publisher')).toBe(true)
  })

  it('組は タイトル → 著者名 → 出版社 の順に並ぶ', () => {
    const order = { title: 0, author: 1, publisher: 2 }
    for (const q of ['の', 'な', 'し']) {
      const ranks = searchSuggestions(q).map(r => order[r.matchedBy])
      expect(ranks).toEqual([...ranks].sort((a, b) => a - b))
    }
  })

  it('タイトルと著者名の両方に当てはまる本は、タイトルの組に 1 回だけ出る', () => {
    const results = searchSuggestions('こころ')
    expect(results.filter(r => r.title === 'こころ')).toHaveLength(1)
  })

  it('組ごとに件数の上限がある', () => {
    const results = searchSuggestions('の')
    for (const field of ['title', 'author', 'publisher'] as const) {
      expect(results.filter(r => r.matchedBy === field).length).toBeLessThanOrEqual(SUGGEST_GROUP_LIMIT)
    }
  })
})
