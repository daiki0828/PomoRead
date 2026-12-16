import type { Book, BookStatus, ReadingNote } from '../types'
import { formatAuthor } from './format'

// iPhone の共有から送られたメモ（Issue #319）。共有の拡張（ios/App/ShareExtension）が App Group に置き、
// PomoRead を開いたときにここで本とメモに直す。置き場所の JSON の形を変えるときは、Swift の側も変える

/** 共有の画面に出す本棚の本（PomoRead が書き出す。キー pr_share_books） */
export interface ShareBookEntry { id: string; title: string; status: BookStatus }

/** 共有の画面で保存されたメモ（共有の拡張が足す。キー pr_share_inbox）。bookId と newBook はどちらか一方 */
export interface SharedNote {
  id: string
  text: string
  page: number | null
  bookId: string | null
  newBook: { id: string; title: string; author: string } | null
  createdAt: string
}

const STATUS_ORDER: BookStatus[] = ['reading', 'want', 'done']

/** 読書中 → 読みたい → 読了の順（同じ中は本棚の並び） */
export function shareBookList(books: Book[]): ShareBookEntry[] {
  return STATUS_ORDER.flatMap(status =>
    books.filter(b => b.status === status).map(b => ({ id: b.id, title: b.title.trim(), status })))
}

const isStr = (v: unknown): v is string => typeof v === 'string'

function toNote(v: unknown): SharedNote | null {
  if (!v || typeof v !== 'object') return null
  const r = v as Record<string, unknown>
  if (!isStr(r.id) || !r.id || !isStr(r.text) || !isStr(r.createdAt)) return null
  const page = r.page ?? null
  if (page !== null && !(typeof page === 'number' && Number.isInteger(page) && page >= 1 && page <= 999999)) return null
  const bookId = r.bookId ?? null
  if (bookId !== null && !isStr(bookId)) return null
  let newBook: SharedNote['newBook'] = null
  if (r.newBook != null) {
    const nb = r.newBook as Record<string, unknown>
    if (typeof nb !== 'object' || !isStr(nb.id) || !nb.id || !isStr(nb.title) || !isStr(nb.author)) return null
    newBook = { id: nb.id, title: nb.title, author: nb.author }
  }
  // 本はどちらか一方だけ
  if ((bookId === null) === (newBook === null)) return null
  return { id: r.id, text: r.text, page, bookId, newBook, createdAt: r.createdAt }
}

/** 置き場所を読んだ結果。dropIds は読めなかった行のうち id のあるもの、dirty は読めないものがあった印 */
export interface InboxRead { notes: SharedNote[]; dropIds: string[]; dirty: boolean }

/** 置き場所の JSON を読む。壊れた JSON や形の合わない行は除き、あとで消せるように印を付ける */
export function parseInbox(json: string | null): InboxRead {
  if (!json) return { notes: [], dropIds: [], dirty: false }
  let data: unknown
  try { data = JSON.parse(json) } catch { return { notes: [], dropIds: [], dirty: true } }
  if (!Array.isArray(data)) return { notes: [], dropIds: [], dirty: true }
  const notes: SharedNote[] = []
  const dropIds: string[] = []
  let dirty = false
  for (const row of data) {
    const n = toNote(row)
    if (n) { notes.push(n); continue }
    dirty = true
    const id = row && typeof row === 'object' ? (row as Record<string, unknown>).id : undefined
    if (isStr(id) && id) dropIds.push(id)
  }
  return { notes, dropIds, dirty }
}

/** 引用の形にする: 各行の頭に `> `、最後にページ */
export function quoteBody(text: string, page: number | null): string {
  const body = text.trim().split('\n').map(l => `> ${l}`).join('\n')
  return page === null ? body : `${body}（p.${page}）`
}

/** 送られたメモを、足す本とメモに直す。本棚にない本のメモは捨てる */
export function importShared(items: SharedNote[], books: Book[]): { newBooks: Book[]; notes: ReadingNote[] } {
  // 文が空の行は、本も足さずに捨てる
  const usable = items.filter(it => it.text.trim())
  // 新しい本の id → 実際に付ける本の id（同じ本が本棚にあればそちら）。
  // 先に全部決めておく（共有の画面は取り込み待ちの本も選べるので、あとのメモが bookId でその本を指すことがある）
  const resolved = new Map<string, string>()
  const newBooks: Book[] = []
  for (const it of usable) {
    const nb = it.newBook
    if (!nb || resolved.has(nb.id)) continue
    const title = nb.title.trim()
    const author = formatAuthor(nb.author.trim())
    if (!title || !author) continue
    const same = [...books, ...newBooks].find(b => b.title.trim() === title && b.author.trim() === author)
    if (same) resolved.set(nb.id, same.id)
    else {
      newBooks.push({ id: nb.id, title, author, totalPages: 0, currentPage: 0, genre: 'その他', status: 'reading', sessions: 0, createdAt: it.createdAt })
      resolved.set(nb.id, nb.id)
    }
  }
  const known = new Set([...books, ...newBooks].map(b => b.id))
  const notes: ReadingNote[] = []
  for (const it of usable) {
    const target = it.newBook ? resolved.get(it.newBook.id) : it.bookId && (resolved.get(it.bookId) ?? it.bookId)
    if (!target || !known.has(target)) continue
    const bookId = target
    notes.push({ id: it.id, bookId, ...(it.page !== null ? { page: it.page } : {}), body: quoteBody(it.text, it.page), createdAt: it.createdAt, updatedAt: it.createdAt })
  }
  return { newBooks, notes }
}
