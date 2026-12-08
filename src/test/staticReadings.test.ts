import { describe, it, expect, vi } from 'vitest'

// iPhone のアプリでは、読み方の辞書（kuromoji）が使えないことがある（Issue #164）。
// 辞書がまったく使えない状態でも、ひらがなで本を探せることを確かめる。
vi.mock('../lib/japanese', () => ({
  buildReadingIndex: vi.fn().mockResolvedValue(undefined),
  getReading: vi.fn().mockReturnValue(undefined),
}))

import { searchSuggestions, setAdminBooksCache } from '../suggestBooks'

describe('searchSuggestions — 辞書が使えないときも、前もって作った読みで探せる', () => {
  it('組み込みの本を、確定前のひらがなのタイトルで探せる（にんげんしっかく → 人間失格）', () => {
    const results = searchSuggestions('にんげんしっかく')
    expect(results.some(r => r.title === '人間失格')).toBe(true)
  })

  it('組み込みの本を、ひらがなの著者名で探せる（なつめ → 夏目漱石の本）', () => {
    const results = searchSuggestions('なつめ')
    expect(results.some(r => r.author === '夏目漱石')).toBe(true)
  })

  it('データベースの本は、保存されている読みで探せる', () => {
    setAdminBooksCache([{
      id: 'x1', title: '架空の漢字本', author: '山田花子', genre: 'その他', publisher: '架空社', totalPages: 100,
      titleReading: 'かくうのかんじぼん', authorReading: 'やまだはなこ', status: 'approved',
    }])
    expect(searchSuggestions('かくうの').some(r => r.title === '架空の漢字本')).toBe(true)
    expect(searchSuggestions('やまだ').some(r => r.title === '架空の漢字本')).toBe(true)
  })
})
