import { describe, it, expect } from 'vitest'
import { notePlainText, parseQuery, createSearchIndex, searchNotes, groupByDay, allTags } from '../lib/noteSearch'
import { normalize } from '../../supabase/functions/_shared/ndlBook'
import type { Book, ReadingNote } from '../types'

const book = (id: string, title = `本${id}`, author = '著者'): Book =>
  ({ id, title, author, totalPages: 100, currentPage: 0, genre: '小説', status: 'reading' } as Book)

const T = (d: number, h = 12) => new Date(2026, 11, d, h).toISOString()

const note = (id: string, body: string, extra: Partial<ReadingNote> = {}): ReadingNote =>
  ({ id, bookId: 'b1', body, createdAt: T(10), updatedAt: T(10), ...extra })

const run = (notes: ReadingNote[], q: string, books: Book[] = [book('b1')], starredOnly = false, tag: string | null = null) =>
  searchNotes(createSearchIndex()(notes, books), parseQuery(q), starredOnly, tag).map(i => i.note.id)

describe('notePlainText', () => {
  it('書式の記号を除いた、見えている文字にする', () => {
    const t = notePlainText('# 見出し\n**太字**と=={"red"}赤==\n\n> 言葉（p.42）')
    for (const s of ['見出し', '太字と赤', '言葉', 'p.42']) expect(t).toContain(s)
    for (const s of ['**', '==', '# ', '>']) expect(t).not.toContain(s)
  })
})

describe('notePlainText の本へのつながり（Issue #232）', () => {
  it('[[名前]] は『名前』にする', () => {
    expect(notePlainText('→[[夜と霧]]')).toBe('→『夜と霧』')
  })
})

describe('parseQuery', () => {
  it('空白で区切った言葉と、#のタグに分ける', () => {
    expect(parseQuery('漱石　友情 #名言 # ')).toEqual({ words: [normalize('漱石'), normalize('友情')], tags: [normalize('名言')] })
  })
})

describe('searchNotes', () => {
  it('全部の言葉を含むメモだけを出す', () => {
    expect(run([note('a', '漱石の友情'), note('b', '友情だけ')], '漱石 友情')).toEqual(['a'])
  })

  it('本の名前・著者名・章でも見つかる', () => {
    const books = [book('b1', '三四郎', '夏目漱石')]
    const notes = [note('a', 'なにか'), note('c', 'ほか', { chapter: '第三章' })]
    expect(run(notes, '三四郎', books)).toEqual(['a', 'c'])
    expect(run(notes, '漱石', books)).toEqual(['a', 'c'])
    expect(run(notes, '第三章', books)).toEqual(['c'])
  })

  it('本文と本の名前、段落と段落をまたいでは合わない', () => {
    expect(run([note('a', 'あ')], 'あい', [book('b1', 'いぬ')])).toEqual([])
    expect(run([note('a', '# 見出しあ\n\nい本文')], 'あい')).toEqual([])
  })

  it('ひらがなとカタカナ、全角と半角、大文字と小文字の違いを気にしない', () => {
    expect(run([note('a', 'ｶﾀｶﾅとＡＢＣ')], 'かたかな abc')).toEqual(['a'])
  })

  it('書式の記号では見つからない', () => {
    expect(run([note('a', '**太字**')], '**')).toEqual([])
  })

  it('#から始めるとタグで絞る', () => {
    expect(run([note('a', '大事 #名言'), note('b', '名言という言葉')], '#名言')).toEqual(['a'])
  })

  it('★だけと、帯のタグで絞る', () => {
    const notes = [note('a', 'x #名言', { starred: true }), note('b', 'y #名言'), note('c', 'z', { starred: true })]
    expect(run(notes, '', undefined, true)).toEqual(['a', 'c'])
    expect(run(notes, '', undefined, false, '名言')).toEqual(['a', 'b'])
    expect(run(notes, '', undefined, true, '名言')).toEqual(['a'])
  })

  it('空白だけ・#だけのときは、すべて出す', () => {
    const notes = [note('a', 'x'), note('b', 'y')]
    expect(run(notes, '　 ')).toEqual(['a', 'b'])
    expect(run(notes, '#')).toEqual(['a', 'b'])
  })

  it('本棚にない本のメモは出さない', () => {
    expect(run([note('a', 'x'), note('b', 'y', { bookId: 'gone' })], '')).toEqual(['a'])
  })
})

describe('createSearchIndex', () => {
  it('新しい順に並べ、日付ごとにまとめる', () => {
    const items = createSearchIndex()([
      note('old', 'x', { createdAt: T(9, 8) }),
      note('new', 'y', { createdAt: T(11, 9) }),
      note('mid1', 'z', { createdAt: T(10, 20) }),
      note('mid2', 'w', { createdAt: T(10, 8) }),
    ], [book('b1')])
    expect(items.map(i => i.note.id)).toEqual(['new', 'mid1', 'mid2', 'old'])
    expect(groupByDay(items).map(g => [g.day, g.items.map(i => i.note.id)])).toEqual([
      ['2026-12-11', ['new']], ['2026-12-10', ['mid1', 'mid2']], ['2026-12-09', ['old']],
    ])
  })

  it('同じメモは下ごしらえを使い回し、直したメモだけ作り直す', () => {
    const index = createSearchIndex()
    const books = [book('b1')]
    const a = note('a', '前の本文'), b = note('b', '変わらない')
    const first = index([a, b], books)
    const second = index([{ ...a, body: '新しい本文', updatedAt: T(11) }, b], books)
    expect(second.find(i => i.note.id === 'b')).toBe(first.find(i => i.note.id === 'b'))
    expect(searchNotes(second, parseQuery('新しい'), false, null).map(i => i.note.id)).toEqual(['a'])
    expect(searchNotes(second, parseQuery('前の'), false, null)).toEqual([])
  })

  it('本の名前が変わったら作り直す', () => {
    const index = createSearchIndex()
    const n = note('a', 'x')
    index([n], [book('b1', '前の名前')])
    const r = index([n], [book('b1', '新しい名前')])
    expect(searchNotes(r, parseQuery('新しい'), false, null)).toHaveLength(1)
  })
})

describe('allTags', () => {
  it('タグは使われている回数の多い順', () => {
    const items = createSearchIndex()([note('a', '#少ない #多い'), note('b', '#多い'), note('c', '#多い #中'), note('d', '#中')], [book('b1')])
    expect(allTags(items)).toEqual(['多い', '中', '少ない'])
  })

  it('大きさや半角・全角だけが違うタグはまとめ、最初に出た書き方で出す（#272）', () => {
    const items = createSearchIndex()([note('a', '#AI', { createdAt: T(12) }), note('b', '#ａｉ', { createdAt: T(11) }), note('c', '#ai #本', { createdAt: T(10) })], [book('b1')])
    expect(allTags(items)).toEqual(['AI', '本'])
  })
})
