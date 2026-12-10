import { describe, it, expect, beforeEach } from 'vitest'
import { autoStatus, applyProgress, recordProgress, sessionNoteId, setSessionPage } from '../lib/progress'
import { getDraft, setDraft, clearDraft } from '../lib/noteDrafts'
import type { Book, ReadingNote, Session } from '../types'

const book = (over: Partial<Book> = {}): Book => ({
  id: 'b1', title: '本', author: '著者', totalPages: 300, currentPage: 80, genre: 'その他',
  status: 'reading', sessions: 2, createdAt: '2026-12-01', ...over,
} as Book)
const session = (over: Partial<Session> = {}): Session => ({ id: 's1', bookId: 'b1', bookTitle: '本', date: '2026-12-10', duration: 25, ...over })

describe('autoStatus（本棚と同じ決まり）', () => {
  it('総ページに届けば読了、1 ページ以上なら読書中、0 なら読みたい', () => {
    expect(autoStatus(300, 300)).toBe('done')
    expect(autoStatus(120, 300)).toBe('reading')
    expect(autoStatus(0, 300)).toBe('want')
  })
})

describe('applyProgress（カードで記録したページを本に入れる）', () => {
  it('いまのページを置きかえ、状態は変えない', () => {
    expect(applyProgress(book(), 120)).toMatchObject({ currentPage: 120, status: 'reading' })
  })

  it('総ページ数に届いたら読了にする', () => {
    expect(applyProgress(book(), 300)).toMatchObject({ currentPage: 300, status: 'done' })
  })

  it('いまより小さい数や 0 でも、読みたいには戻さない', () => {
    expect(applyProgress(book(), 0)).toMatchObject({ currentPage: 0, status: 'reading' })
    expect(applyProgress(book(), 40)).toMatchObject({ currentPage: 40, status: 'reading' })
  })

  it('総ページ数より大きい数は、総ページ数にそろえる', () => {
    expect(applyProgress(book(), 999)).toMatchObject({ currentPage: 300, status: 'done' })
  })

  it('総ページ数が 0 の本は、ページだけ変える', () => {
    expect(applyProgress(book({ totalPages: 0 }), 50)).toMatchObject({ currentPage: 50, status: 'reading' })
  })
})

describe('recordProgress（その回にページとメモを記録する）', () => {
  const now = '2026-12-10T12:30:00.000Z'
  const base = { sessions: [session(), session({ id: 's0' })], books: [book()], notes: [] as ReadingNote[] }

  it('その回の何ページまでを入れ、本のいまのページを変え、メモを 1 つ作る', () => {
    const r = recordProgress(base, 's1', 120, '**よかった**', now)
    expect(r?.session).toMatchObject({ id: 's1', endPage: 120 })
    expect(r?.book).toMatchObject({ id: 'b1', currentPage: 120, status: 'reading' })
    expect(r?.note).toEqual({ id: 'note-s1', bookId: 'b1', sessionId: 's1', page: 120, body: '**よかった**', createdAt: now, updatedAt: now })
    expect(r?.finished).toBe(false)
  })

  it('同じ回にもう一度記録すると、メモは 2 つにならず、前のメモの後ろに書き足す（前に書いた分を消さない）', () => {
    const existing: ReadingNote = { id: 'n1', bookId: 'b1', sessionId: 's1', page: 100, body: '前', createdAt: 'c', updatedAt: 'u' }
    const r = recordProgress({ ...base, notes: [existing] }, 's1', 130, '後', now)
    expect(r?.note).toEqual({ ...existing, page: 130, body: '前\n\n後', updatedAt: now })
  })

  it('回のメモの id は、回ごとに決まった値（ほかの端末で書いても同じ id になる）', () => {
    expect(sessionNoteId('s1')).toBe('note-s1')
  })

  it('メモが空なら、メモは作らない（あるメモも消さない）', () => {
    expect(recordProgress(base, 's1', 120, '   ', now)?.note).toBeUndefined()
  })

  it('総ページに届くと、本は読了になり finished が true', () => {
    const r = recordProgress(base, 's1', 300, '', now)
    expect(r?.book.status).toBe('done')
    expect(r?.finished).toBe(true)
  })

  it('知らない回や、本がないときは何もしない', () => {
    expect(recordProgress(base, 'nope', 120, 'a', now)).toBeNull()
    expect(recordProgress({ ...base, books: [] }, 's1', 120, 'a', now)).toBeNull()
  })
})

describe('書きかけ（本ごとに端末へ）', () => {
  beforeEach(() => localStorage.clear())

  it('本ごとに分かれ、clearDraft で消える', () => {
    setDraft('b1', 'いち')
    setDraft('b2', 'に')
    expect(getDraft('b1')).toBe('いち')
    expect(getDraft('b2')).toBe('に')
    clearDraft('b1')
    expect(getDraft('b1')).toBe('')
    expect(getDraft('b2')).toBe('に')
  })

  it('空にすると消える', () => {
    setDraft('b1', 'a')
    setDraft('b1', '')
    expect(localStorage.getItem('pr_note_drafts')).toBe('{}')
  })

  it('壊れた保存でも空を返す', () => {
    localStorage.setItem('pr_note_drafts', '{壊れ')
    expect(getDraft('b1')).toBe('')
    localStorage.setItem('pr_note_drafts', '[1]')
    expect(getDraft('b1')).toBe('')
  })
})

describe('setSessionPage（本の画面で、回の「何ページまで」を入れる・直す。Issue #235）', () => {
  const s1 = session({ id: 's1', endedAt: '2026-12-10T09:00:00Z', endPage: 50 })
  const s2 = session({ id: 's2', endedAt: '2026-12-10T10:00:00Z', endPage: 80 })
  const s3 = session({ id: 's3', endedAt: '2026-12-10T11:00:00Z' }) // ページのない回（いちばん新しい）

  it('ページのある回のうちいちばん新しい回を直したら、本のいまのページも直す（小さくしてもよい）', () => {
    const r = setSessionPage({ sessions: [s1, s2, s3], books: [book()], notes: [] }, 's2', 70)
    expect(r?.session).toMatchObject({ id: 's2', endPage: 70 })
    expect(r?.book).toMatchObject({ currentPage: 70, status: 'reading' })
  })

  it('それより前の回を直しても、本のいまのページは変えない', () => {
    const r = setSessionPage({ sessions: [s1, s2, s3], books: [book()], notes: [] }, 's1', 60)
    expect(r?.session).toMatchObject({ id: 's1', endPage: 60 })
    expect(r?.book).toMatchObject({ currentPage: 80 })
  })

  it('ページのない、いちばん新しい回に入れたら、本のいまのページになり、総ページに届けば読了になる', () => {
    const r = setSessionPage({ sessions: [s1, s2, s3], books: [book()], notes: [] }, 's3', 300)
    expect(r?.session).toMatchObject({ id: 's3', endPage: 300 })
    expect(r?.book).toMatchObject({ currentPage: 300, status: 'done' })
    expect(r?.finished).toBe(true)
  })

  it('ページは 0 から総ページ数までにおさめる', () => {
    const r = setSessionPage({ sessions: [s2], books: [book()], notes: [] }, 's2', 999)
    expect(r?.session.endPage).toBe(300)
  })

  it('その回のメモのページも直す', () => {
    const note: ReadingNote = { id: sessionNoteId('s2'), bookId: 'b1', sessionId: 's2', page: 80, body: 'm', createdAt: 'x', updatedAt: 'x' }
    const r = setSessionPage({ sessions: [s1, s2], books: [book()], notes: [note] }, 's2', 75, '2026-12-11T00:00:00Z')
    expect(r?.note).toMatchObject({ id: note.id, page: 75, updatedAt: '2026-12-11T00:00:00Z' })
  })

  it('回か本が見つからなければ null', () => {
    expect(setSessionPage({ sessions: [], books: [book()], notes: [] }, 's9', 10)).toBeNull()
    expect(setSessionPage({ sessions: [s1], books: [], notes: [] }, 's1', 10)).toBeNull()
  })
})

describe('setSessionPage: 本棚で動かしたページを戻さない（Issue #235 のレビュー）', () => {
  const old = session({ id: 'old', endedAt: '2026-12-01T09:00:00Z' })
  const newer = session({ id: 'new', endedAt: '2026-12-10T09:00:00Z' })

  it('ページのない古い回に入れても、あとに回があれば本のページは変えない', () => {
    const r = setSessionPage({ sessions: [old, newer], books: [book({ currentPage: 120 })], notes: [] }, 'old', 30)
    expect(r?.session.endPage).toBe(30)
    expect(r?.book.currentPage).toBe(120)
  })

  it('ページのない、いちばん新しい回に入れたときは、本のページより大きいときだけ本を進める', () => {
    const low = setSessionPage({ sessions: [old, newer], books: [book({ currentPage: 120 })], notes: [] }, 'new', 30)
    expect(low?.book.currentPage).toBe(120)
    const high = setSessionPage({ sessions: [old, newer], books: [book({ currentPage: 120 })], notes: [] }, 'new', 150)
    expect(high?.book.currentPage).toBe(150)
  })

  it('いちばん新しい回のページが、本棚で動かしたあとの本のページと違うなら、直しても本は変えない', () => {
    const s = session({ id: 's', endedAt: '2026-12-10T09:00:00Z', endPage: 80 })
    const r = setSessionPage({ sessions: [s], books: [book({ currentPage: 200 })], notes: [] }, 's', 70)
    expect(r?.book.currentPage).toBe(200)
  })
})
