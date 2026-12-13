import type { Book, BookStatus, ReadingNote, Session } from '../types'
import { toLocalDate } from './format'

// 読書メモを、Obsidian・Notion に貼れる Markdown にする（Issue #273）

export type ExportFormat = 'obsidian' | 'notion'
export interface ExportFile { name: string; text: string }

const STATUS_LABEL: Record<BookStatus, string> = { want: '読みたい', reading: '読書中', done: '読了' }
const MARK = /==(?:\{"(?:yellow|red|blue|green)"\})?(.+?)==/g

/** 本文を書き出し用に直す。見出しの段を 3 つ下げ（6 段まで）、マーカーを置き換える */
export function noteBodyToMarkdown(body: string, format: ExportFormat): string {
  return body.split('\n').map(line => {
    const h = /^(#{1,6}) /.exec(line)
    const out = h ? `${'#'.repeat(Math.min(6, h[1].length + 3))} ${line.slice(h[0].length)}` : line
    return out.replace(MARK, (_, inner: string) => format === 'obsidian' ? `==${inner}==` : `**${inner}**`)
  }).join('\n')
}

/** ファイル名に使えない文字を - にし、80 文字で切る */
export function safeFileName(name: string): string {
  const s = name.replace(/[\\/:*?"<>|\r\n]/g, '-').trim() || 'notes'
  return [...s].slice(0, 80).join('')
}

function ms(iso: string): number {
  const t = Date.parse(iso)
  return Number.isNaN(t) ? 0 : t
}

function noteHeader(n: ReadingNote, endPage: Map<string, number | undefined>): string {
  const d = new Date(ms(n.createdAt))
  const parts = [`${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日 ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`]
  const page = n.page ?? (n.sessionId ? endPage.get(n.sessionId) : undefined)
  if (page !== undefined && page !== null) parts.push(`p.${page}`)
  if (n.starred) parts.push('★')
  if (n.chapter) parts.push(n.chapter)
  return parts.join(' ・ ')
}

function properties(b: Book, now: Date): string {
  const q = (s: string) => JSON.stringify(s)
  const lines = ['---', `title: ${q(b.title)}`, `author: ${q(b.author)}`]
  if (b.publisher) lines.push(`publisher: ${q(b.publisher)}`)
  lines.push(`status: ${q(STATUS_LABEL[b.status] ?? b.status)}`)
  if (b.totalPages) lines.push(`pages: ${b.totalPages}`)
  lines.push('tags: [PomoRead]', `exported: ${toLocalDate(now)}`, '---')
  return lines.join('\n')
}

/**
 * メモを書き出す。files は保存用（Obsidian は本ごと、Notion は 1 つ）、text はコピー用の 1 つの文章。
 * 本の中は古い順、本は最後にメモを書いた時刻の新しい順。本棚にない本のメモは入れない
 */
export function exportNotes(books: Book[], notes: ReadingNote[], sessions: Session[], format: ExportFormat, now: Date): { files: ExportFile[]; text: string; bookCount: number; noteCount: number } {
  const byId = new Map(books.map(b => [b.id, b]))
  const endPage = new Map(sessions.map(s => [s.id, s.endPage]))
  const groups = new Map<string, ReadingNote[]>()
  for (const n of notes) {
    if (!byId.has(n.bookId)) continue
    const list = groups.get(n.bookId) ?? []
    list.push(n)
    groups.set(n.bookId, list)
  }
  const ordered = [...groups.entries()].map(([bookId, list]) => {
    const sorted = list.map((n, i) => ({ n, i })).sort((a, b) => ms(a.n.createdAt) - ms(b.n.createdAt) || a.i - b.i).map(x => x.n)
    return { book: byId.get(bookId) as Book, notes: sorted, last: Math.max(...sorted.map(n => ms(n.createdAt))) }
  }).sort((a, b) => b.last - a.last)

  const bookBody = (b: Book, list: ReadingNote[]) => {
    const head = `# ${b.title}\n${[b.author, b.publisher].filter(Boolean).join(' ・ ')}`
    const items = list.map(n => `## ${noteHeader(n, endPage)}\n\n${noteBodyToMarkdown(n.body, format)}`)
    return [head, ...items].join('\n\n')
  }

  const text = ordered.map(g => bookBody(g.book, g.notes)).join('\n\n---\n\n') + (ordered.length ? '\n' : '')
  let files: ExportFile[]
  if (format === 'obsidian') {
    const used = new Map<string, number>()
    files = ordered.map(g => {
      const base = safeFileName(g.book.title)
      const count = (used.get(base) ?? 0) + 1
      used.set(base, count)
      return { name: count === 1 ? `${base}.md` : `${base} (${count}).md`, text: `${properties(g.book, now)}\n\n${bookBody(g.book, g.notes)}\n` }
    })
  } else {
    files = [{ name: `pomoread-notes-${toLocalDate(now)}.md`, text }]
  }
  return { files, text, bookCount: ordered.length, noteCount: ordered.reduce((s, g) => s + g.notes.length, 0) }
}
