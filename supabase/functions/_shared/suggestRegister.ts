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
  /** タイトル・著者の読み（ひらがな）。アプリが作って送る。iPhone ではこの読みで探す（Issue #164） */
  titleReading?: string
  authorReading?: string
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
  /** pickedId: 承認済みの同じ本。その行の「選ばれた回数」を 1 増やす（Issue #253） */
  | { action: 'none'; pickedId?: string }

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
  for (const [key, max] of [['isbn', 20], ['ccode', 20], ['catalogNumber', 50], ['ndc', 20], ['titleReading', 200], ['authorReading', 200]] as const) {
    const v = text(o[key], max, false)
    if (v === null) return null
    if (v !== undefined) out[key] = v
  }
  // 13 桁や 10 桁に読めない ISBN は捨てる（Issue #250。本そのものは受け取る）
  if (out.isbn !== undefined && !isbnKey(out.isbn)) delete out.isbn
  return out
}

/** ISBN の一意の決まり（索引 suggest_books_isbn_key_unique）に当たった失敗なら true（Issue #250） */
export function isIsbnConflict(error: { code?: string; message?: string } | null | undefined): boolean {
  return error?.code === '23505' && (error.message ?? '').includes('suggest_books_isbn_key_unique')
}

/**
 * 「同じ本」を探すための、そろえたタイトル（副題を除く）の前方一致の形（Issue #250）。列 title_key に like で使う。
 * % と _ と \ は文字として扱い、PostgREST が何にでも合う印として扱う * より後ろは使わない。何も残らなければ null
 */
export function titleKeyPrefix(title: string): string | null {
  const key = normalize(mainTitle(title)).split('*')[0]
  if (!key) return null
  return key.replace(/[\\%_]/g, c => `\\${c}`)
}

type Checked = Pick<RegisterInput, 'title' | 'author' | 'publisher' | 'totalPages' | 'isbn'>

/** ISBN が同じ記録のうち、タイトル（副題を除く）・著者・出版社・ページ数がすべて同じものがあれば true */
export function matchesNdl(input: Checked, records: NdlBook[]): boolean {
  return matchingRecord(input, records) !== undefined
}

/** matchesNdl で合った国立国会図書館の記録 */
export function matchingRecord(input: Checked, records: NdlBook[]): NdlBook | undefined {
  const key = isbnKey(input.isbn)
  if (!key) return undefined
  return records.find(r =>
    isbnKey(r.isbn) === key &&
    normalize(mainTitle(r.title)) === normalize(mainTitle(input.title)) &&
    normalize(r.author) === normalize(input.author) &&
    normalize(r.publisher) === normalize(input.publisher) &&
    r.totalPages === input.totalPages,
  )
}

/**
 * 同じ本がもう候補にあるかを見て、入れる・承認済みに上げる・何もしない、を決める。
 * 同じ本が 1 つでも承認済み・非表示なら何もしない（管理者が非表示にした本を、承認待ちの重なりから出さないため）。
 * 管理者が登録した本は、これまでどおり確かめなくても承認済みで入れる
 */
export function decideRegistration(input: RegisterInput, verified: boolean, existing: ExistingRow[], records: NdlBook[], isAdmin = false): Decision {
  const same = existing.filter(r => sameBook(input, { title: r.title, author: r.author, publisher: r.publisher ?? '', isbn: r.isbn ?? undefined }))
  if (same.length === 0) return { action: 'insert', status: verified || isAdmin ? 'approved' : 'pending' }
  if (same.some(r => r.status !== 'pending')) {
    const approved = same.find(r => r.status === 'approved')
    return approved ? { action: 'none', pickedId: approved.id } : { action: 'none' }
  }
  const match = same.find(r => matchesNdl({ title: r.title, author: r.author, publisher: r.publisher ?? '', totalPages: r.total_pages ?? 0, isbn: r.isbn ?? undefined }, records))
  return match ? { action: 'promote', id: match.id } : { action: 'none' }
}

/** 国立国会図書館の書き方（副題を除いたタイトル・著者・出版社・ページ数・13 桁の ISBN） */
function canonical(record: NdlBook) {
  return {
    title: mainTitle(record.title),
    author: record.author,
    publisher: record.publisher,
    total_pages: record.totalPages ?? 0,
    isbn: isbnKey(record.isbn) ?? null,
  }
}

/**
 * suggest_books に入れる行。承認済み（record あり）のときは国立国会図書館の書き方で保存し、
 * 確かめていない項目（C コード・整理番号・NDC）は入れない。承認待ちのときは送られた中身のまま
 */
export function buildInsertRow(input: RegisterInput, record: NdlBook | undefined, status: 'approved' | 'pending', userId: string): Record<string, unknown> {
  const base = {
    genre: input.genre,
    author_reading: input.authorReading ?? null,
    status,
    created_by: userId,
  }
  if (record) {
    // 読み: タイトルは国立国会図書館の読み、著者名はアプリの読みを先に使い、なければ国立国会図書館の読み（Issue #261）
    return { ...base, ...canonical(record), ccode: null, catalog_number: null, ndc: null, title_reading: record.titleReading ?? input.titleReading ?? null, author_reading: input.authorReading ?? record.authorReading ?? null }
  }
  return {
    ...base,
    title: input.title,
    author: input.author,
    publisher: input.publisher,
    total_pages: input.totalPages,
    isbn: isbnKey(input.isbn) ?? null,
    ccode: input.ccode ?? null,
    catalog_number: input.catalogNumber ?? null,
    ndc: input.ndc ?? null,
    title_reading: input.titleReading ?? null,
  }
}

/** 承認待ちの行を承認済みに上げるときの変更。中身も国立国会図書館の書き方に直し、確かめていない項目を消す */
export function buildPromoteUpdate(record: NdlBook): Record<string, unknown> {
  // 国立国会図書館の読みがあれば入れる。なければ読みの列は変えない（Issue #261）
  return {
    status: 'approved', ...canonical(record), ccode: null, catalog_number: null, ndc: null,
    ...(record.titleReading ? { title_reading: record.titleReading } : {}),
    ...(record.authorReading ? { author_reading: record.authorReading } : {}),
  }
}
