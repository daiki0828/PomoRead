import type { Book, ReadingNote } from '../types'
import { noteBookLinks } from './noteMarkdown'

// 読書メモで本と本をつなぐ（Issue #232）。メモの [[本の名前]] を、本棚の本に結びつける。
// 本は名前で指すので、本の名前を直すと古い名前のつながりは切れる。端末にある本とメモだけで作る

/** 名前（前後の空白を除いてそのまま比べる）に合う本。同じ名前が 2 冊以上なら、本棚の並びで先の本 */
export function resolveBook(books: Book[], title: string): Book | undefined {
  const t = title.trim()
  return books.find(b => b.title.trim() === t)
}

export interface Backlink { note: ReadingNote; book: Book }

/** target を指している、ほかの本のメモ（新しい順）。メモの本が本棚にないものは除く */
export function backlinks(books: Book[], notes: ReadingNote[], target: Book): Backlink[] {
  const title = target.title.trim()
  if (!title) return []
  // 同じ名前の本が 2 冊以上なら、つながりが開くのは本棚で先の本だけ。ほかの本には出さない（#317）
  if (resolveBook(books, title)?.id !== target.id) return []
  const byId = new Map(books.map(b => [b.id, b]))
  const out: Backlink[] = []
  for (const note of notes) {
    if (note.bookId === target.id) continue
    const book = byId.get(note.bookId)
    if (!book) continue
    // [[ のないメモは読まずに飛ばす（メモが多いときに軽くするため）
    if (!note.body.includes('[[')) continue
    if (noteBookLinks(note.body).includes(title)) out.push({ note, book })
  }
  return out.sort((a, b) => (a.note.createdAt < b.note.createdAt ? 1 : a.note.createdAt > b.note.createdAt ? -1 : 0))
}

/** 入力欄の「本」の一覧に出す名前（除く本を外し、同じ名前は 1 つにする） */
export function linkTitles(books: Book[], exceptId?: string): string[] {
  return [...new Set(linkableBooks(books).filter(b => b.id !== exceptId).map(b => b.title.trim()))]
}

/**
 * [[名前]] として書き込める本。空の名前と、名前に [[ ・ ]] ・改行があるもの（あると読めない）、
 * ] で終わるもの（[[名前]]] になり、つながる名前がずれる）、** ・ == を含むもの（太字やマーカーの中で崩れる）を除く（#317）
 */
export function linkableBooks(books: Book[]): Book[] {
  return books.filter(b => {
    const t = b.title.trim()
    return t !== '' && !t.endsWith(']') && !['[[', ']]', '\n', '**', '=='].some(s => b.title.includes(s))
  })
}
