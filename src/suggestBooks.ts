import type { SuggestBookDB } from './types'
import { getReading, buildReadingIndex } from './lib/japanese'
import { SUGGEST_READINGS } from './data/suggestReadings'
import { normalize, sameBook, type BookLike } from '../supabase/functions/_shared/ndlBook.ts'
import { getRecentPicks } from './lib/recentPicks'
import bundledBooks from './data/bundledBooks.json'

/** 表記揺れ正規化（サーバーの関数と同じものを使う） */
export { normalize }

export interface SuggestBook {
  title: string
  author: string
  genre: string
  publisher: string
  totalPages: number
  isbn?: string
  ccode?: string
  catalogNumber?: string
  ndc?: string
  /** 読み（ひらがな）。データベースに保存されているもの */
  titleReading?: string
  authorReading?: string
  /** 国立国会図書館サーチから来た本、またはその情報で欄を埋めた本（ページ数も出す） */
  fromNdl?: boolean
}

/**
 * タイトルや著者の読み（ひらがな）を返す。
 * 1. データベースに保存された読み → 2. アプリに同梱した読み（scripts/build-suggest-readings.mjs で作る）
 * → 3. 辞書（kuromoji）で作った読み の順に使う。iPhone では 3 が使えないことがあるため、1・2 を先に見る（Issue #164）
 */
export function readingOf(text: string, stored?: string): string | undefined {
  return stored || SUGGEST_READINGS[text] || getReading(text)
}

/**
 * アプリに入っている本（通信なしですぐ候補に出す）。src/data/bundledBooks.json から作る（Issue #253）。
 * その一覧は、候補の表でよく選ばれる本から毎月作り直す（scripts/build-bundled-books.ts・.github/workflows/bundled-books.yml）
 */
export const SUGGEST_BOOKS: SuggestBook[] = bundledBooks

const USER_SUGGEST_KEY = 'pr_user_suggestions'

let _adminBooks: SuggestBookDB[] = []

/**
 * 入力候補に使うサジェストだけを残す。
 * 公開中のものと、自分が登録した承認待ちのものを使う（非表示・他人の承認待ちは使わない）。
 * 管理者は全件を読めるので、ここで候補を絞る必要がある。
 */
export function candidateSuggestBooks(books: SuggestBookDB[], userId: string | null | undefined): SuggestBookDB[] {
  return books.filter(b =>
    (b.status ?? 'approved') === 'approved' ||
    (b.status === 'pending' && !!userId && b.createdBy === userId),
  )
}

export function setAdminBooksCache(books: SuggestBookDB[], userId?: string | null): void {
  _adminBooks = candidateSuggestBooks(books, userId)
  buildReadingIndex(_adminBooks.flatMap(b => [b.title, b.author]))
}



export function getUserSuggestions(): SuggestBook[] {
  try {
    return JSON.parse(localStorage.getItem(USER_SUGGEST_KEY) ?? '[]')
  } catch {
    return []
  }
}

/** タイトル＋著者＋出版社が同じ（正規化後）なら同一本と判定 */
export function isDuplicate(title: string, author: string, publisher?: string): boolean {
  const nt = normalize(title)
  const na = normalize(author)
  const np = normalize(publisher ?? '')
  const allBooks = [...SUGGEST_BOOKS, ...getUserSuggestions(), ..._adminBooks]
  return allBooks.some(b =>
    normalize(b.title) === nt &&
    normalize(b.author) === na &&
    normalize(b.publisher ?? '') === np
  )
}

export function addUserSuggestion(book: SuggestBook): void {
  if (isDuplicate(book.title, book.author, book.publisher)) return
  const current = getUserSuggestions()
  localStorage.setItem(USER_SUGGEST_KEY, JSON.stringify([...current, book]))
  buildReadingIndex([book.title, book.author])
}

/** 1 つの入力欄に出すサジェストの件数の上限 */
/** アプリに入っている本（SUGGEST_BOOKS）と同じ本か。同じならサーバーの候補に送らない（Issue #234） */
export function isBuiltinBook(b: BookLike): boolean {
  return SUGGEST_BOOKS.some(s => sameBook(s, b))
}

export const SUGGEST_LIMIT = 6

/** タイトルの欄で、いまの候補と国立国会図書館サーチの本を合わせた件数の上限 */
export const SUGGEST_TOTAL_LIMIT = 15

/**
 * 端末で探す候補の並び: 端末で前に選んだ本 → アプリに入っている本 → 自分が登録した本（Issue #253）。
 * データベースの本はサーバーで探す（useServerSuggest）ので、ここには入れない
 */
const allSuggestBooks = (): SuggestBook[] => [...getRecentPicks(), ...SUGGEST_BOOKS, ...getUserSuggestions()]

const hits = (text: string, reading: string | undefined, q: string) =>
  normalize(text).includes(q) || (reading !== undefined && normalize(reading).includes(q))

/** ほかの欄に入力済みの著者名・出版社。本の候補をこれでしぼる（空の項目ではしぼらない） */
export interface BookFilter { author?: string; publisher?: string }

const matchesFilter = (b: SuggestBook, f: BookFilter): boolean => {
  const author = normalize(f.author ?? '')
  if (author && !hits(b.author, readingOf(b.author, b.authorReading), author)) return false
  const publisher = normalize(f.publisher ?? '')
  if (publisher && !(b.publisher && hits(b.publisher, undefined, publisher))) return false
  return true
}

/** しぼり込みの条件が 1 つでも入っているか */
const hasFilter = (f: BookFilter) => !!normalize(f.author ?? '') || !!normalize(f.publisher ?? '')

/** タイトルの欄: タイトル（とその読み）で本を探す。文字が空でも、しぼり込みの条件があればその本を出す */
export function searchSuggestions(query: string, filter: BookFilter = {}): SuggestBook[] {
  if (!query.trim() && !hasFilter(filter)) return []
  const q = normalize(query)
  const results: SuggestBook[] = []
  for (const b of allSuggestBooks()) {
    if (results.some(r => sameBook(r, b))) continue
    if (hits(b.title, readingOf(b.title, b.titleReading), q) && matchesFilter(b, filter)) results.push(b)
    if (results.length === SUGGEST_LIMIT) break
  }
  return results
}

/** 著者名・出版社の欄に、名前の候補と一緒に出す本の件数の上限 */
export const SUGGEST_BOOK_LIMIT = 5

/** 著者名・出版社の欄: その項目で本を探す（著者名は読みでも当たる）。文字が空でも、しぼり込みの条件があればその本を出す */
export function searchBooksBy(field: 'author' | 'publisher', query: string, filter: BookFilter = {}): SuggestBook[] {
  if (!query.trim() && !hasFilter(filter)) return []
  const q = normalize(query)
  const results: SuggestBook[] = []
  for (const b of allSuggestBooks()) {
    if (results.some(r => sameBook(r, b))) continue
    const hit = field === 'author'
      ? hits(b.author, readingOf(b.author, b.authorReading), q)
      : !!b.publisher && hits(b.publisher, undefined, q)
    if (hit && matchesFilter(b, filter)) results.push(b)
    if (results.length === SUGGEST_BOOK_LIMIT) break
  }
  return results
}

/** 名前の一覧から、重ねずに当たるものを返す */
function searchNames(query: string, pick: (b: SuggestBook) => { name: string; reading?: string } | null): string[] {
  if (!query.trim()) return []
  const q = normalize(query)
  const seen = new Set<string>()
  const results: string[] = []
  for (const b of allSuggestBooks()) {
    const p = pick(b)
    if (!p || !p.name.trim()) continue
    const key = normalize(p.name)
    if (seen.has(key)) continue
    seen.add(key)
    if (hits(p.name, p.reading, q)) results.push(p.name)
    if (results.length === SUGGEST_LIMIT) break
  }
  return results
}

/**
 * 端末で見つけた名前のあとに、サーバーから届いた本の著者名・出版社名を足す（同じ名前は 1 つにする）。
 * サーバーの本は、打った文字に合うものだけが届く。前は候補の表を全部読み込んで端末で名前を作っていたので、
 * データベースにだけある著者・出版社の名前の行も出ていた（Issue #253 の直し）
 */
export function mergeNames(local: string[], books: { author: string; publisher?: string }[], field: 'author' | 'publisher'): string[] {
  const seen = new Set(local.map(n => normalize(n)))
  const result = [...local]
  for (const b of books) {
    const name = (field === 'author' ? b.author : b.publisher ?? '').trim()
    if (!name || seen.has(normalize(name))) continue
    seen.add(normalize(name))
    result.push(name)
  }
  return result
}

/** 著者名の欄: 著者名（とその読み）で著者を探す */
export function searchAuthors(query: string): string[] {
  return searchNames(query, b => ({ name: b.author, reading: readingOf(b.author, b.authorReading) }))
}

/** 出版社の欄: 出版社名で出版社を探す（出版社には読みのデータがない） */
export function searchPublishers(query: string): string[] {
  return searchNames(query, b => (b.publisher ? { name: b.publisher } : null))
}
