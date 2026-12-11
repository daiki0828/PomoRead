import type { Book, ReadingNote, Session } from '../types'
import { sessionTime } from './readingNotebook'

// 読み進めた記録（Issue #223）。本棚でページを変えたときと、集中のあとのカードで記録したときの決まり

/** 本棚でページを変えたときの状態: 総ページに届けば読了、1 ページ以上なら読書中、0 なら読みたい */
export function autoStatus(page: number, total: number): Book['status'] {
  if (page >= total) return 'done'
  if (page > 0) return 'reading'
  return 'want'
}

/**
 * カードで記録したページを本に入れる。いまのページを置きかえ、総ページ数に届いたら読了にする。
 * それ以外は状態を変えない（読み返しや入れ間違いで小さい数を入れても、読みたいには戻さない）
 */
export function applyProgress(book: Book, endPage: number): Book {
  if (book.totalPages > 0) {
    const page = Math.min(Math.max(0, endPage), book.totalPages)
    return { ...book, currentPage: page, status: page >= book.totalPages ? 'done' : book.status }
  }
  return { ...book, currentPage: Math.max(0, endPage) }
}

export interface RecordResult {
  session: Session
  book: Book
  /** 作った・書きかえたメモ。メモが空なら undefined */
  note?: ReadingNote
  /** この記録で読了になったか */
  finished: boolean
}

/**
 * 回のメモの id。回ごとに決まった値にして、ほかの端末で同じ回にメモを書いても同じ行になるようにする
 * （表の「1 回にメモは 1 つ」の決まりにぶつかって、保存がずっと失敗しないように）
 */
export function sessionNoteId(sessionId: string): string {
  return `note-${sessionId}`
}

/** その回（sessionId）に「何ページまで」とメモを記録した結果を作る。1 回の集中にメモは 1 つ */
export function recordProgress(
  state: { sessions: Session[]; books: Book[]; notes: ReadingNote[] },
  sessionId: string,
  endPage: number,
  body: string,
  now: string,
): RecordResult | null {
  const before = state.sessions.find(s => s.id === sessionId)
  if (!before) return null
  const bookBefore = state.books.find(b => b.id === before.bookId)
  if (!bookBefore) return null

  const book = applyProgress(bookBefore, endPage)
  const session: Session = { ...before, endPage: book.currentPage }
  const finished = bookBefore.status !== 'done' && book.status === 'done'

  let note: ReadingNote | undefined
  if (body.trim()) {
    const existing = state.notes.find(n => n.sessionId === sessionId)
    // 前に書いたメモ（本の画面で足したものなど）があれば、消さずに後ろへ書き足す
    note = existing
      ? { ...existing, page: book.currentPage, body: existing.body.trim() ? `${existing.body}\n\n${body}` : body, updatedAt: now }
      : { id: sessionNoteId(sessionId), bookId: book.id, sessionId, page: book.currentPage, body, createdAt: now, updatedAt: now }
  }
  return { session, book, note, finished }
}

/**
 * 本の画面で、回の「何ページまで」を入れる・直す（Issue #235）。
 * 本のいまのページを動かすかどうかは、下のコメントの決まりによる（本棚で動かしたページを戻さないため）。
 * その回のメモがあれば、メモのページもそろえる
 */
export function setSessionPage(
  state: { sessions: Session[]; books: Book[]; notes: ReadingNote[] },
  sessionId: string,
  endPage: number,
  now: string = new Date().toISOString(),
): RecordResult | null {
  const before = state.sessions.find(s => s.id === sessionId)
  if (!before) return null
  const bookBefore = state.books.find(b => b.id === before.bookId)
  if (!bookBefore) return null

  const page = bookBefore.totalPages > 0
    ? Math.min(Math.max(0, endPage), bookBefore.totalPages)
    : Math.max(0, endPage)
  const session: Session = { ...before, endPage: page }

  // 本のいまのページは、本棚でも動かせる。本棚で動かしたページを、回のページで昔の値に戻さないように、
  // 本を動かすのは次のどちらかのときだけにする
  //   1. 前からページのあった回で、それがいちばん新しい（ページのある回のうち）回で、そのページが本のいまのページと同じ
  //      （本のいまのページを決めた回の入れ間違いを直す。小さくしてもよい）
  //   2. ページのなかった回で、それがその本のいちばん新しい回で、入れたページが本のいまのページより大きい
  const ordered = (list: Session[]) => list
    .map((s, i) => ({ s: s.id === sessionId ? session : s, i }))
    .filter(({ s }) => s.bookId === bookBefore.id)
    .sort((a, b) => sessionTime(a.s) - sessionTime(b.s) || a.i - b.i)
  const all = ordered(state.sessions)
  const withPage = all.filter(({ s }) => s.endPage !== undefined && s.endPage !== null)
  const hadPage = before.endPage !== undefined && before.endPage !== null
  const moves = hadPage
    ? withPage[withPage.length - 1]?.s.id === sessionId && before.endPage === bookBefore.currentPage
    : all[all.length - 1]?.s.id === sessionId && page > bookBefore.currentPage
  const book = moves ? applyProgress(bookBefore, page) : bookBefore
  const finished = bookBefore.status !== 'done' && book.status === 'done'

  const existing = state.notes.find(n => n.sessionId === sessionId)
  const note = existing ? { ...existing, page, updatedAt: now } : undefined
  return { session, book, ...(note ? { note } : {}), finished }
}
