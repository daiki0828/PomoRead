import { describe, it, expect } from 'vitest'
import { shareBookList, parseInbox, quoteBody, importShared, type SharedNote } from '../lib/shareInbox'
import { formatAuthor } from '../lib/format'
import type { Book, BookStatus } from '../types'

// iPhone の共有から送られたメモ（Issue #319）

const book = (id: string, title: string, status: BookStatus = 'reading', author = '著者'): Book =>
  ({ id, title, author, totalPages: 100, currentPage: 0, genre: '小説', status, sessions: 0, createdAt: '2026-12-01' } as Book)

const sent = (over: Partial<SharedNote>): SharedNote =>
  ({ id: 'n1', text: '言葉', page: null, bookId: 'b1', newBook: null, createdAt: '2026-12-16T01:00:00.000Z', ...over })

describe('shareBookList', () => {
  it('読書中 → 読みたい → 読了の順で、同じ中は本棚の並び。名前は前後の空白を除く', () => {
    const list = shareBookList([book('d', '済', 'done'), book('r1', ' 一 '), book('w', '欲', 'want'), book('r2', '二')])
    expect(list).toEqual([
      { id: 'r1', title: '一', status: 'reading' },
      { id: 'r2', title: '二', status: 'reading' },
      { id: 'w', title: '欲', status: 'want' },
      { id: 'd', title: '済', status: 'done' },
    ])
  })
})

describe('parseInbox', () => {
  it('null は空で、消すものもない', () => {
    expect(parseInbox(null)).toEqual({ notes: [], dropIds: [], dirty: false })
  })
  it.each(['壊れた', '{}', '"文字"'])('%j は空で、読めないものがある印を付ける', s => {
    expect(parseInbox(s)).toEqual({ notes: [], dropIds: [], dirty: true })
  })
  it('形の合わない行は除き、正しい行だけ返す', () => {
    const ok = sent({ id: 'ok', page: 12 })
    const okNew = sent({ id: 'ok2', bookId: null, newBook: { id: 'nb', title: 'T', author: 'A' } })
    const rows = [
      ok,
      { ...ok, id: 'x1', text: 3 },
      { ...ok, id: 'x2', bookId: null, newBook: null },
      { ...ok, id: 'x3', page: 0 },
      { ...ok, id: 'x4', page: 1.5 },
      { ...ok, id: 'x5', newBook: { id: 'nb', title: 'T', author: 'A' } },
      okNew,
      'ゴミ',
    ]
    const r = parseInbox(JSON.stringify(rows))
    expect(r.notes.map(n => n.id)).toEqual(['ok', 'ok2'])
    // 読めない行は、id があれば消す id に入れ、読めないものがある印を付ける
    expect(r.dropIds).toEqual(['x1', 'x2', 'x3', 'x4', 'x5'])
    expect(r.dirty).toBe(true)
  })
})

describe('quoteBody', () => {
  it('各行の頭に > を付け、最後にページ', () => {
    expect(quoteBody('一行目\n二行目', 42)).toBe('> 一行目\n> 二行目（p.42）')
  })
  it('ページがなければ付けない。前後の空白は除く', () => {
    expect(quoteBody(' 言葉 ', null)).toBe('> 言葉')
  })
})

describe('importShared', () => {
  it('本棚にある本のメモにする', () => {
    const r = importShared([sent({ id: 'n1', text: '言葉', page: 7 })], [book('b1', '夜と霧')])
    expect(r.newBooks).toEqual([])
    expect(r.notes).toEqual([{ id: 'n1', bookId: 'b1', page: 7, body: '> 言葉（p.7）', createdAt: '2026-12-16T01:00:00.000Z', updatedAt: '2026-12-16T01:00:00.000Z' }])
  })
  it('本棚にない本のメモは捨てる', () => {
    expect(importShared([sent({ bookId: 'gone' })], [book('b1', '夜と霧')])).toEqual({ newBooks: [], notes: [] })
  })
  it('新しい本は読書中・ページ数 0・ジャンル「その他」で足し、メモはその本に付く', () => {
    const r = importShared([sent({ bookId: null, newBook: { id: 'nb', title: ' 自省録 ', author: 'マルクス アウレリウス' } })], [])
    expect(r.newBooks).toHaveLength(1)
    expect(r.newBooks[0]).toMatchObject({ id: 'nb', title: '自省録', author: formatAuthor('マルクス アウレリウス'), status: 'reading', totalPages: 0, currentPage: 0, genre: 'その他', sessions: 0 })
    expect(r.notes[0].bookId).toBe('nb')
  })
  it('同じ新しい本のメモが 2 件でも、本は 1 冊', () => {
    const nb = { id: 'nb', title: 'T', author: 'A' }
    const r = importShared([sent({ id: 'a', bookId: null, newBook: nb }), sent({ id: 'b', bookId: null, newBook: nb })], [])
    expect(r.newBooks).toHaveLength(1)
    expect(r.notes.map(n => n.bookId)).toEqual(['nb', 'nb'])
  })
  it('取り込み待ちの新しい本を、あとのメモが bookId で指しても、その本に付ける', () => {
    const nb = { id: 'nb', title: '自省録', author: 'A' }
    const r = importShared([sent({ id: 'a', bookId: null, newBook: nb }), sent({ id: 'b', bookId: 'nb' })], [])
    expect(r.newBooks.map(b => b.id)).toEqual(['nb'])
    expect(r.notes.map(n => [n.id, n.bookId])).toEqual([['a', 'nb'], ['b', 'nb']])
  })
  it('取り込み待ちの新しい本が本棚の本に置きかわっても、bookId で指したメモはその本に付く', () => {
    const nb = { id: 'nb', title: '夜と霧', author: 'フランクル' }
    const r = importShared([sent({ id: 'b', bookId: 'nb' }), sent({ id: 'a', bookId: null, newBook: nb })], [book('b1', '夜と霧', 'want', 'フランクル')])
    expect(r.newBooks).toEqual([])
    expect(r.notes.map(n => [n.id, n.bookId])).toEqual([['b', 'b1'], ['a', 'b1']])
  })
  it('文が空の行では、新しい本も足さない', () => {
    expect(importShared([sent({ text: '  ', bookId: null, newBook: { id: 'nb', title: 'T', author: 'A' } })], [])).toEqual({ newBooks: [], notes: [] })
  })
  it('同じタイトルと著者名の本が本棚にあれば、足さずにその本に付ける', () => {
    const r = importShared([sent({ bookId: null, newBook: { id: 'nb', title: ' 夜と霧 ', author: 'フランクル' } })], [book('b1', '夜と霧', 'want', 'フランクル')])
    expect(r.newBooks).toEqual([])
    expect(r.notes[0].bookId).toBe('b1')
  })
})
