import { describe, it, expect, vi } from 'vitest'

// iPhone のアプリでは、読み方の辞書（kuromoji）が使えないことがある（Issue #164）。
// 辞書がまったく使えない状態でも、ひらがなで本を探せることを確かめる。
vi.mock('../lib/japanese', () => ({
  buildReadingIndex: vi.fn().mockResolvedValue(undefined),
  getReading: vi.fn().mockReturnValue(undefined),
}))

import { searchSuggestions, searchAuthors, addUserSuggestion } from '../suggestBooks'

describe('searchSuggestions — 辞書が使えないときも、前もって作った読みで探せる', () => {
  it('組み込みの本を、確定前のひらがなのタイトルで探せる（にんげんしっかく → 人間失格）', () => {
    const results = searchSuggestions('にんげんしっかく')
    expect(results.some(r => r.title === '人間失格')).toBe(true)
  })

  it('組み込みの本の著者を、ひらがなの著者名で探せる（なつめ → 夏目漱石）', () => {
    expect(searchAuthors('なつめ')).toContain('夏目漱石')
  })

  // データベースの本は、サーバーで保存されている読みと照らす（Issue #253。scripts/check-normalize-sql.sh で確かめる）。
  // 端末では、自分が登録した本の読みで探せることを確かめる
  it('自分が登録した本は、保存されている読みで探せる', () => {
    localStorage.clear()
    addUserSuggestion({
      title: '架空の漢字本', author: '山田花子', genre: 'その他', publisher: '架空社', totalPages: 100,
      titleReading: 'かくうのかんじぼん', authorReading: 'やまだはなこ',
    })
    expect(searchSuggestions('かくうの').some(r => r.title === '架空の漢字本')).toBe(true)
    expect(searchAuthors('やまだ')).toContain('山田花子')
  })
})

describe('searchSuggestions — 特殊な読み方（熟字訓・数字・英字・ヴ）も、ひらがなで探せる', () => {
  const found = (q: string, title: string) => searchSuggestions(q).some(r => r.title === title)

  it('熟字訓（博士 → はかせ、乙女 → おとめ）', () => {
    expect(found('はかせの', '博士の愛した数式')).toBe(true)
    expect(found('あるけよおとめ', '夜は短し歩けよ乙女')).toBe(true)
  })

  it('数字の読み（ななつの → 7つの習慣、かしよんひゃく → 華氏451度、せんきゅうひゃく → 1984年）', () => {
    expect(found('ななつの', '7つの習慣')).toBe(true)
    expect(found('かしよんひゃく', '華氏451度')).toBe(true)
    expect(found('せんきゅうひゃくはちじゅうよねん', '1984年')).toBe(true)
  })

  it('英字の読み（ようぎしゃえっくす → 容疑者Xの献身）', () => {
    expect(found('ようぎしゃえっくす', '容疑者Xの献身')).toBe(true)
  })

  it('ヴ は、ヴ・ゔ・ビ のどれで打っても見つかる（ダ・ヴィンチ・コード）', () => {
    expect(found('ダヴィンチ', 'ダ・ヴィンチ・コード（上巻）')).toBe(true)
    expect(found('だゔぃんち', 'ダ・ヴィンチ・コード（上巻）')).toBe(true)
    expect(found('だびんち', 'ダ・ヴィンチ・コード（上巻）')).toBe(true)
  })
})
