// 本を登録したとき、候補（suggest_books）にどう残すかを決める（Issue #234）。
// Edge Function（Deno）とテスト（Vitest）の両方から読むので、外の部品に頼らない。
import { isbnKey, mainTitle, normalize, sameBook, type NdlBook } from './ndlBook.ts'

export const GENRES = ['小説', 'ビジネス', '自己啓発', '技術', '歴史', 'その他'] as const

export interface RegisterInput {
  title: string
  author: string
  publisher: string
  totalPages: number
  genre: string
  isbn?: string
  ccode?: string
  catalogNumber?: string
  ndc?: string
}

export interface ExistingRow {
  id: string
  title: string
  author: string
  publisher: string | null
  total_pages: number | null
  isbn: string | null
  status: 'approved' | 'pending' | 'hidden'
}

export type Decision =
  | { action: 'insert'; status: 'approved' | 'pending' }
  | { action: 'promote'; id: string }
  | { action: 'none' }

function text(v: unknown, max: number, required: boolean): string | undefined | null {
  if (v === undefined || v === null || v === '') return required ? null : undefined
  if (typeof v !== 'string') return null
  const s = v.trim()
  if (!s) return required ? null : undefined
  return s.length > max ? null : s
}

/** 送られてきた中身を確かめる。だめなら null */
export function validateInput(x: unknown): RegisterInput | null {
  if (!x || typeof x !== 'object') return null
  const o = x as Record<string, unknown>
  const title = text(o.title, 200, true)
  const author = text(o.author, 200, true)
  const publisher = text(o.publisher, 200, true)
  const genre = text(o.genre, 20, true)
  if (!title || !author || !publisher || !genre) return null
  if (!(GENRES as readonly string[]).includes(genre)) return null
  const totalPages = o.totalPages
  if (typeof totalPages !== 'number' || !Number.isInteger(totalPages) || totalPages < 1 || totalPages > 100000) return null
  const out: RegisterInput = { title, author, publisher, totalPages, genre }
  for (const [key, max] of [['isbn', 20], ['ccode', 20], ['catalogNumber', 50], ['ndc', 20]] as const) {
    const v = text(o[key], max, false)
    if (v === null) return null
    if (v !== undefined) out[key] = v
  }
  return out
}

/** ISBN が同じ記録のうち、タイトル（副題を除く）・著者・出版社・ページ数がすべて同じものがあれば true */
export function matchesNdl(input: Pick<RegisterInput, 'title' | 'author' | 'publisher' | 'totalPages' | 'isbn'>, records: NdlBook[]): boolean {
  const key = isbnKey(input.isbn)
  if (!key) return false
  return records.some(r =>
    isbnKey(r.isbn) === key &&
    normalize(mainTitle(r.title)) === normalize(mainTitle(input.title)) &&
    normalize(r.author) === normalize(input.author) &&
    normalize(r.publisher) === normalize(input.publisher) &&
    r.totalPages === input.totalPages,
  )
}

/** 同じ本がもう候補にあるかを見て、入れる・承認済みに上げる・何もしない、を決める */
export function decideRegistration(input: RegisterInput, verified: boolean, existing: ExistingRow[], records: NdlBook[]): Decision {
  const same = existing.find(r => sameBook(input, { title: r.title, author: r.author, publisher: r.publisher ?? '', isbn: r.isbn ?? undefined }))
  if (!same) return { action: 'insert', status: verified ? 'approved' : 'pending' }
  if (same.status !== 'pending') return { action: 'none' }
  const rowMatches = matchesNdl({ title: same.title, author: same.author, publisher: same.publisher ?? '', totalPages: same.total_pages ?? 0, isbn: same.isbn ?? undefined }, records)
  return rowMatches ? { action: 'promote', id: same.id } : { action: 'none' }
}
