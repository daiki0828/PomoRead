import type { ReadingNote, Session } from '../types'
import { buildNotebook, filterNotebook, groupByChapter, type NotebookEntry } from './readingNotebook'

// 読み終えたあとの感想の画面（Issue #275）の、読書ノートの並べ方と集計

export type ReflectionGroup = { chapter: string | null; entries: NotebookEntry[] }

/** メモのある回とメモを古い順にして、★で絞り、章ごとにまとめる（章は読んだ順、章なしは最後） */
export function reflectionGroups(bookId: string, sessions: Session[], notes: ReadingNote[], onlyStarred: boolean): ReflectionGroup[] {
  const oldestFirst = buildNotebook(bookId, sessions, notes, true).reverse()
  const filtered = onlyStarred ? filterNotebook(oldestFirst, { kind: 'starred' }) : oldestFirst
  return groupByChapter(filtered)
}

/** その本の集中の、最初と最後の日（YYYY-MM-DD）・合計の分・回数 */
export function reflectionSummary(bookId: string, sessions: Session[]): { firstDate: string | null; lastDate: string | null; totalMin: number; count: number } {
  const mine = sessions.filter(s => s.bookId === bookId)
  const dates = mine.map(s => s.date).sort()
  return {
    firstDate: dates[0] ?? null,
    lastDate: dates[dates.length - 1] ?? null,
    totalMin: mine.reduce((sum, s) => sum + s.duration, 0),
    count: mine.length,
  }
}
