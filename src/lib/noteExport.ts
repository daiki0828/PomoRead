import type { Book, BookStatus, ReadingNote, Session } from '../types'
import { toLocalDate } from './format'

// 読書メモを、Obsidian・Notion に貼れる Markdown にする（Issue #273）

export type ExportFormat = 'obsidian' | 'notion'
export interface ExportFile { name: string; text: string }

const STATUS_LABEL: Record<BookStatus, string> = { want: '読みたい', reading: '読書中', done: '読了' }
const MARK = /==(?:\{"(?:yellow|red|blue|green)"\})?(.+?)==/g
// 本へのつながり `[[名前]]`（Issue #232）。中身が空や、改行・[[ を含むものは、アプリと同じく文字のまま
const BOOK_LINK = /\[\[([^\n]*?)\]\]/g

function bookLink(inner: string, format: ExportFormat): string | null {
  const title = inner.trim()
  if (!title || inner.includes('[[')) return null
  if (format === 'notion') return `『${title}』`
  // Obsidian は本ごとのファイルの名前でつながるので、ファイル名に直した名前が違うときは [[ファイル名|名前]] にする
  const file = safeFileName(title)
  return file === title ? `[[${title}]]` : `[[${file}|${title}]]`
}

type LineKind = 'blank' | 'quote' | 'list' | 'heading' | 'rule' | 'text'
function lineKind(line: string): LineKind {
  if (line.trim() === '') return 'blank'
  if (line.trim() === '---') return 'rule'
  if (line.startsWith('>')) return 'quote'
  if (/^(- |\d+\. )/.test(line)) return 'list'
  if (/^#{1,6} /.test(line)) return 'heading'
  return 'text'
}

/**
 * 本文の見出しの段。1 段目は本の名前、2 段目は日付に使うので、本文の見出しはその下にする。
 * Obsidian は 3 つ下げる（6 段まで）。Notion は見出しが 4 段までで 5・6 段目は 4 段目にそろえられるため、
 * 大見出しを 3 段、それより小さい見出しを 4 段にして、大見出しとの違いを残す
 */
function headingLevel(level: number, format: ExportFormat): number {
  if (format === 'notion') return level === 1 ? 3 : 4
  return Math.min(6, level + 3)
}

/**
 * 本文を書き出し用に直す。見出しの段を下げ（headingLevel）、マーカーを置き換える。
 * アプリは引用・箇条書きを次のふつうの行で終え、区切り線の上の行は見出しにしないので、
 * ふつうの Markdown でも同じ見え方になるよう、そこに空行を足す
 */
export function noteBodyToMarkdown(body: string, format: ExportFormat): string {
  const out: string[] = []
  let prev: LineKind = 'blank'
  for (const line of body.split('\n')) {
    const kind = lineKind(line)
    if (kind === 'rule' && prev !== 'blank') out.push('')
    else if (kind === 'text' && (prev === 'quote' || prev === 'list')) out.push('')
    const h = /^(#{1,6}) /.exec(line)
    const shifted = h ? `${'#'.repeat(headingLevel(h[1].length, format))} ${line.slice(h[0].length)}` : line
    out.push(shifted
      .replace(BOOK_LINK, (all: string, inner: string) => bookLink(inner, format) ?? all)
      .replace(MARK, (_, inner: string) => format === 'obsidian' ? `==${inner}==` : `**${inner}**`))
    prev = kind
  }
  return out.join('\n')
}

/** ファイル名に使えない文字を - にし、80 文字で切る */
export function safeFileName(name: string): string {
  const s = name.replace(/[\\/:*?"<>|\r\n]/g, '-').trim() || 'notes'
  // 80 文字まで。さらに、ファイル名の上限（255 バイト）に番号と .md の分を残して、UTF-8 で 200 バイトまで
  const chars = [...s].slice(0, 80)
  const enc = new TextEncoder()
  while (enc.encode(chars.join('')).length > 200) chars.pop()
  return chars.join('')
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
    // 付けた名前とぶつからないよう番号を上げる。iPhone・Mac は大文字小文字や合成の違いを同じ名前とみなすので、そろえて比べる
    const used = new Set<string>()
    const key = (n: string) => n.normalize('NFC').toLowerCase()
    files = ordered.map(g => {
      const base = safeFileName(g.book.title)
      let name = `${base}.md`
      for (let i = 2; used.has(key(name)); i++) name = `${base} (${i}).md`
      used.add(key(name))
      return { name, text: `${properties(g.book, now)}\n\n${bookBody(g.book, g.notes)}\n` }
    })
  } else {
    files = [{ name: `pomoread-notes-${toLocalDate(now)}.md`, text }]
  }
  return { files, text, bookCount: ordered.length, noteCount: ordered.reduce((s, g) => s + g.notes.length, 0) }
}
