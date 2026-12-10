import type { ReadingNote, Session } from '../types'

// 本の詳しい画面の読書ノートの並べ方（Issue #223）

export type NotebookEntry =
  | { kind: 'session'; session: Session; note?: ReadingNote; fromPage?: number; pagesRead?: number }
  | { kind: 'note'; note: ReadingNote }

// 集中の回の時刻。終わった時刻がない古い記録は、その日の終わり（端末の時刻）として並べる
export function sessionTime(s: Session): number {
  if (s.endedAt) {
    const t = Date.parse(s.endedAt)
    if (!Number.isNaN(t)) return t
  }
  const [y, m, d] = s.date.split('-').map(Number)
  return new Date(y, (m || 1) - 1, d || 1, 23, 59, 59, 999).getTime()
}

function noteTime(n: ReadingNote): number {
  const t = Date.parse(n.createdAt)
  return Number.isNaN(t) ? 0 : t
}

/**
 * その本の集中の回とメモを、新しい順に並べる。メモのない回も入れる（あとからメモを足せるように）。
 * onlyWithNotes のときは、メモのある回と、集中と関係のないメモだけにする
 */
export function buildNotebook(bookId: string, sessions: Session[], notes: ReadingNote[], onlyWithNotes: boolean): NotebookEntry[] {
  const mySessions = sessions.filter(s => s.bookId === bookId)
  const myNotes = notes.filter(n => n.bookId === bookId)
  const sessionIds = new Set(mySessions.map(s => s.id))

  // 古い順にたどって、ページを記録した 1 つ前の回からの進み具合を求める（ページのない回は飛ばす）
  const ascending = mySessions.map((s, i) => ({ s, i, t: sessionTime(s) })).sort((a, b) => a.t - b.t || a.i - b.i)
  const progress = new Map<string, { fromPage?: number; pagesRead?: number }>()
  let lastPage: number | undefined
  for (const { s } of ascending) {
    if (s.endPage === undefined || s.endPage === null) continue
    const p: { fromPage?: number; pagesRead?: number } = {}
    if (lastPage !== undefined) {
      p.fromPage = lastPage
      if (s.endPage - lastPage > 0) p.pagesRead = s.endPage - lastPage
    }
    progress.set(s.id, p)
    lastPage = s.endPage
  }

  const items: { entry: NotebookEntry; t: number; order: number }[] = []
  ascending.forEach(({ s, t }, order) => {
    const note = myNotes.find(n => n.sessionId === s.id)
    if (onlyWithNotes && !note) return
    items.push({ entry: { kind: 'session', session: s, ...(note ? { note } : {}), ...progress.get(s.id) }, t, order })
  })
  myNotes.forEach((n, i) => {
    // 回に付いたメモは、その回の中に出す。回が見つからないメモは、集中と関係のないメモとして出す
    if (n.sessionId && sessionIds.has(n.sessionId)) return
    items.push({ entry: { kind: 'note', note: n }, t: noteTime(n), order: ascending.length + i })
  })
  return items.sort((a, b) => b.t - a.t || b.order - a.order).map(x => x.entry)
}
