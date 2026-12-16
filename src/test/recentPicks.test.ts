import { describe, it, expect, beforeEach } from 'vitest'
import { getRecentPicks, rememberPick, RECENT_PICKS_MAX, holdRecentPicks, releaseRecentPicks } from '../lib/recentPicks'
import { searchSuggestions, searchBooksBy, type SuggestBook } from '../suggestBooks'

const book = (title: string, o: Partial<SuggestBook> = {}): SuggestBook =>
  ({ title, author: '著者', genre: '小説', publisher: '出版社', totalPages: 100, ...o })

beforeEach(() => { localStorage.clear(); releaseRecentPicks() })

describe('rememberPick・getRecentPicks（Issue #253）', () => {
  it('最大 30 冊', () => expect(RECENT_PICKS_MAX).toBe(30))

  it('新しく選んだ本を先頭に入れる', () => {
    rememberPick(book('A'))
    rememberPick(book('B'))
    expect(getRecentPicks().map(b => b.title)).toEqual(['B', 'A'])
  })

  it('同じ本を選び直すと、前のものを消して先頭に移す（ISBN で同じ本と分かるときも）', () => {
    rememberPick(book('A', { isbn: '9784101215235' }))
    rememberPick(book('B'))
    rememberPick(book('A 新版', { isbn: '9784101215235' }))
    expect(getRecentPicks().map(b => b.title)).toEqual(['A 新版', 'B'])
  })

  it('31 冊目を入れると、いちばん古い本を忘れる', () => {
    for (let i = 0; i < 31; i++) rememberPick(book(`本${i}`))
    const picks = getRecentPicks()
    expect(picks).toHaveLength(30)
    expect(picks[0].title).toBe('本30')
    expect(picks.some(b => b.title === '本0')).toBe(false)
  })

  it('保存の中身が壊れていたら、空として扱う', () => {
    localStorage.setItem('pr_recent_picks', '{壊れた')
    expect(getRecentPicks()).toEqual([])
    localStorage.setItem('pr_recent_picks', '{"a":1}')
    expect(getRecentPicks()).toEqual([])
    rememberPick(book('A'))
    expect(getRecentPicks().map(b => b.title)).toEqual(['A'])
  })

  it('国立国会図書館から来た印は覚えない（覚えた本は端末の本として出すため）', () => {
    rememberPick(book('A', { fromNdl: true }))
    expect(getRecentPicks()[0].fromNdl).toBeUndefined()
  })
})

describe('端末の候補の並び（Issue #253）', () => {
  it('端末に覚えた本が、アプリに入っている本より先に出る', () => {
    rememberPick(book('こころの旅', { author: '旅人' }))
    const out = searchSuggestions('こころ')
    expect(out[0].title).toBe('こころの旅')
    expect(out.some(b => b.title === 'こころ')).toBe(true)
  })

  it('覚えた本がアプリの本と同じ本なら、1 度だけ出る', () => {
    const before = searchSuggestions('こころ')
    rememberPick(before[0])
    const after = searchSuggestions('こころ')
    expect(after.filter(b => b.title === before[0].title && b.author === before[0].author)).toHaveLength(1)
    expect(after[0].title).toBe(before[0].title)
  })

  it('著者名の欄でも、覚えた本が先に出る', () => {
    rememberPick(book('猫の話', { author: '夏目漱石', publisher: 'どこか' }))
    expect(searchBooksBy('author', '夏目')[0].title).toBe('猫の話')
  })
})

describe('一覧を出している間の「前に選んだ本」（#254）', () => {
  it('holdRecentPicks のあとは、ほかのタブが増やしても、覚えたときの本を返す', () => {
    rememberPick(book('A'))
    holdRecentPicks()
    localStorage.setItem('pr_recent_picks', JSON.stringify([book('ほかのタブ'), book('A')]))
    expect(getRecentPicks().map(b => b.title)).toEqual(['A'])
  })
  it('この画面で選んだ本は、覚えている間も先頭に入る', () => {
    rememberPick(book('A'))
    holdRecentPicks()
    rememberPick(book('B'))
    expect(getRecentPicks().map(b => b.title)).toEqual(['B', 'A'])
  })
  it('もう一度 hold すると覚え直し、release すると端末の中身をそのまま読む', () => {
    holdRecentPicks()
    localStorage.setItem('pr_recent_picks', JSON.stringify([book('C')]))
    expect(getRecentPicks()).toEqual([])
    holdRecentPicks()
    expect(getRecentPicks().map(b => b.title)).toEqual(['C'])
    releaseRecentPicks()
    localStorage.setItem('pr_recent_picks', JSON.stringify([book('D')]))
    expect(getRecentPicks().map(b => b.title)).toEqual(['D'])
  })
})
