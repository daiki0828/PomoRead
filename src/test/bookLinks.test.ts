import { describe, it, expect } from 'vitest'
import { resolveBook, backlinks, linkableBooks } from '../lib/bookLinks'
import type { Book, ReadingNote } from '../types'

// 本と本をつなぐ（Issue #232）

const book = (id: string, title: string): Book =>
  ({ id, title, author: '著者', totalPages: 100, currentPage: 0, genre: '小説', status: 'reading' } as Book)

const note = (id: string, bookId: string, body: string, day: number): ReadingNote => {
  const t = new Date(2026, 11, day, 12).toISOString()
  return { id, bookId, body, createdAt: t, updatedAt: t }
}

describe('resolveBook', () => {
  const books = [book('a', '夜と霧'), book('b', '夜と霧'), book('c', 'abc')]
  it('前後の空白を除いて同じ名前の本を、本棚の並びで先のものから返す', () => {
    expect(resolveBook(books, ' 夜と霧 ')?.id).toBe('a')
  })
  it('ない名前は undefined', () => {
    expect(resolveBook(books, '自省録')).toBeUndefined()
  })
  it('大文字・小文字は区別する', () => {
    expect(resolveBook(books, 'ABC')).toBeUndefined()
    expect(resolveBook(books, 'abc')?.id).toBe('c')
  })
})

describe('backlinks', () => {
  const A = book('A', '本A'), B = book('B', '本B'), C = book('C', '本C')
  const notes = [
    note('n1', 'A', '→[[本B]]と似ている', 1),
    note('n2', 'C', '[[本B]] を思い出す', 5),
    note('n3', 'B', '[[本B]] 自分', 6),
    note('n4', 'A', '[[本D]]', 7),
    note('n5', 'X', '[[本B]]（本棚にない本のメモ）', 8),
  ]
  it('ほかの本のメモで、その本を指すものを新しい順に返す', () => {
    expect(backlinks([A, B, C], notes, B).map(l => [l.note.id, l.book.id])).toEqual([['n2', 'C'], ['n1', 'A']])
  })
  it('名前を直した本には、古い名前のつながりを数えない', () => {
    const B2 = { ...B, title: '本B2' }
    expect(backlinks([A, B2, C], notes, B2)).toEqual([])
  })
})

describe('linkableBooks', () => {
  it('名前に ]] や改行がある本、空の名前の本を除く', () => {
    const ok = book('1', '夜と霧')
    expect(linkableBooks([ok, book('2', 'a]]b'), book('3', 'a\nb'), book('4', '  '), book('5', 'a[[b')])).toEqual([ok])
  })
})

describe('linkableBooks（#317）', () => {
  it('] で終わる名前（[[名前]]] になり、つながる名前がずれる）と、** や == を含む名前（太字やマーカーの中で崩れる）を除く', () => {
    const ok = book('1', '夜と霧')
    expect(linkableBooks([ok, book('2', '本[上]'), book('3', 'a**b'), book('4', 'a==b')])).toEqual([ok])
  })
})

describe('backlinks（#317）', () => {
  it('同じ名前の本が 2 冊のときは、つながりが開く 1 冊目にだけ出す', () => {
    const A = book('A', '夜と霧'), A2 = book('A2', '夜と霧'), C = book('C', '自省録')
    const ns = [note('n1', 'C', '[[夜と霧]]', 1)]
    expect(backlinks([A, A2, C], ns, A).map(l => l.note.id)).toEqual(['n1'])
    expect(backlinks([A, A2, C], ns, A2)).toEqual([])
  })
})

describe('linkTitles', () => {
  it('除く本を外し、同じ名前は 1 つにする', async () => {
    const { linkTitles } = await import('../lib/bookLinks')
    expect(linkTitles([book('1', '夜と霧'), book('2', '夜と霧'), book('3', '自省録'), book('4', 'a]]b')], '3')).toEqual(['夜と霧'])
  })
})
