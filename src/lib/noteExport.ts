import type { Book, BookStatus, ReadingNote, Session } from '../types'
import { toLocalDate } from './format'
import { resolveBook } from './bookLinks'

// 読書メモを、Obsidian・Notion に貼れる Markdown にする（Issue #273）

export type ExportFormat = 'obsidian' | 'notion'
export interface ExportFile { name: string; text: string }

const STATUS_LABEL: Record<BookStatus, string> = { want: '読みたい', reading: '読書中', done: '読了' }
// マーカー。iPhone のキーボードが " を “” に変えることがあるので、アプリと同じくどちらも受け付ける（#276）。
// 段落の中では 2 行にまたがることがある
const MARK = /==(?:\{["“”](?:yellow|red|blue|green)["“”]\})?([\s\S]+?)==/g
// 本へのつながり `[[名前]]`（Issue #232）。中身が空や改行を含むものは、アプリと同じく文字のまま。
// 中身に [[ を含めないので、入れ子の [[a [[b]] はアプリと同じく内側の b だけをつなぐ（#317）
const BOOK_LINK = /\[\[((?:(?!\[\[)[^\n])*?)\]\]/g

/** Obsidian で、本の名前からつなぐファイルの名前（.md なし）を決める */
export type LinkFile = (title: string) => string

function bookLink(inner: string, format: ExportFormat, linkFile: LinkFile): string | null {
  const title = inner.trim()
  if (!title) return null
  if (format === 'notion') return `『${title}』`
  // Obsidian は本ごとのファイルの名前でつながるので、ファイル名が名前と違うときは [[ファイル名|名前]] にする
  const file = linkFile(title)
  return file === title ? `[[${title}]]` : `[[${file}|${title}]]`
}

type LineKind = 'blank' | 'quote' | 'list' | 'heading' | 'rule' | 'text'
function lineKind(line: string): LineKind {
  if (line.trim() === '') return 'blank'
  if (line.trim() === '---') return 'rule'
  if (line.startsWith('>')) return 'quote'
  if (/^(- |\d+\. )/.test(line)) return 'list'
  // アプリで見出しになるのは 3 段まで（noteMarkdown の HEADING）
  if (/^#{1,3} /.test(line)) return 'heading'
  return 'text'
}

/**
 * マーカーを置き換える。行ごとに囲み直す（Markdown の太字やハイライトは行をまたげないため）。
 * Notion は太字にし、内側の空白は太字の外に出し（`** x **` は太字にならない）、中の太字の記号は外す
 */
function replaceMarks(s: string, format: ExportFormat): string {
  return s.replace(MARK, (_, inner: string) => inner.split('\n').map(part => {
    if (format === 'obsidian') return part.trim() ? `==${part}==` : part
    const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(part.replace(/\*\*/g, '')) as RegExpExecArray
    return m[2] ? `${m[1]}**${m[2]}**${m[3]}` : part
  }).join('\n'))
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
export function noteBodyToMarkdown(body: string, format: ExportFormat, linkFile: LinkFile = safeFileName): string {
  const lines = body.split('\n')
  const kinds = lines.map(lineKind)
  // マーカーは、アプリと同じく段落（続いたふつうの行）の中ではまたげるので、段落ごとに置き換える。ほかの行は行ごと
  const marked: string[] = []
  for (let i = 0; i < lines.length; ) {
    let j = i + 1
    if (kinds[i] === 'text') while (j < lines.length && kinds[j] === 'text') j++
    marked.push(...replaceMarks(lines.slice(i, j).join('\n'), format).split('\n'))
    i = j
  }
  const out: string[] = []
  let prev: LineKind = 'blank'
  marked.forEach((line, i) => {
    const kind = kinds[i]
    if (kind === 'rule' && prev !== 'blank') out.push('')
    else if (kind === 'text' && (prev === 'quote' || prev === 'list')) out.push('')
    const h = kind === 'heading' ? /^(#{1,3}) /.exec(line) : null
    let shifted = h ? `${'#'.repeat(headingLevel(h[1].length, format))} ${line.slice(h[0].length)}` : line
    // アプリで見出しにならない #### 以上の行は、書き出し先でも見出しにならないよう # を逃がす（#276）
    if (kind === 'text' && /^#{4,} /.test(lines[i])) shifted = `\\${shifted}`
    out.push(shifted.replace(BOOK_LINK, (all: string, inner: string) => bookLink(inner, format, linkFile) ?? all))
    prev = kind
  })
  return out.join('\n')
}

// Windows で使えない名前（拡張子が付いていても使えない）
const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i
// 前の . は隠しファイルになり、終わりの . と空白は Windows で消えるので外す
const trimEnds = (s: string) => s.replace(/^[.\s]+/, '').replace(/[.\s]+$/, '')

/**
 * ファイル名に使えない文字（と、Obsidian のリンクを壊す # ^ [ ] |、制御文字）を - にし、80 文字で切る。
 * 前の . と終わりの . ・空白を外し、Windows の予約名（CON・NUL など）には _ を付ける（#276）
 */
export function safeFileName(name: string): string {
  // eslint-disable-next-line no-control-regex
  const replaced = trimEnds(name.replace(/[\\/:*?"<>|#^[\]\u0000-\u001f\u007f]/g, '-'))
  // 80 文字まで。さらに、ファイル名の上限（255 バイト）に番号と .md の分を残して、UTF-8 で 200 バイトまで
  const chars = [...replaced].slice(0, 80)
  const enc = new TextEncoder()
  while (enc.encode(chars.join('')).length > 200) chars.pop()
  const s = trimEnds(chars.join('')) || 'notes'
  return WINDOWS_RESERVED.test(s) ? `_${s}` : s
}

function ms(iso: string): number {
  const t = Date.parse(iso)
  return Number.isNaN(t) ? 0 : t
}

function noteHeader(n: ReadingNote, endPage: Map<string, number | undefined>): string {
  const parts: string[] = []
  // 日時が読めないメモは、日付を出さない（1970年1月1日にしない。#276）
  const t = Date.parse(n.createdAt)
  if (!Number.isNaN(t)) {
    const d = new Date(t)
    parts.push(`${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日 ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`)
  }
  const page = n.page ?? (n.sessionId ? endPage.get(n.sessionId) : undefined)
  if (page !== undefined && page !== null) parts.push(`p.${page}`)
  if (n.starred) parts.push('★')
  if (n.chapter) parts.push(n.chapter)
  return parts.join(' ・ ') || 'メモ'
}

function properties(b: Book, now: Date): string {
  // JSON の文字列は YAML の "…" としても読める。ただし DEL・C1 制御文字・U+FEFF・行区切りは YAML が読めないので \uXXXX にする（#276）
  const q = (s: string) => JSON.stringify(s).replace(/[\u007f-\u009f\ufeff\u2028\u2029]/g, c => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`)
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

  // Obsidian のファイルの名前。付けた名前とぶつからないよう番号を上げる。
  // iPhone・Mac は大文字小文字や合成の違いを同じ名前とみなすので、そろえて比べる
  const fileName = new Map<string, string>()
  if (format === 'obsidian') {
    const used = new Set<string>()
    const key = (n: string) => n.normalize('NFC').toLowerCase()
    for (const g of ordered) {
      const base = safeFileName(g.book.title)
      let name = base
      for (let i = 2; used.has(key(name)); i++) name = `${base} (${i})`
      used.add(key(name))
      fileName.set(g.book.id, name)
    }
  }
  // [[名前]] は、アプリと同じ本（同じ名前なら本棚で先の本）のファイルにつなぐ。書き出さない本は名前から作る（#317）
  const linkFile: LinkFile = title => {
    const target = resolveBook(books, title)
    return (target && fileName.get(target.id)) ?? safeFileName(title)
  }

  const bookBody = (b: Book, list: ReadingNote[]) => {
    const head = `# ${b.title}\n${[b.author, b.publisher].filter(Boolean).join(' ・ ')}`
    const items = list.map(n => `## ${noteHeader(n, endPage)}\n\n${noteBodyToMarkdown(n.body, format, linkFile)}`)
    return [head, ...items].join('\n\n')
  }

  const text = ordered.map(g => bookBody(g.book, g.notes)).join('\n\n---\n\n') + (ordered.length ? '\n' : '')
  let files: ExportFile[]
  if (format === 'obsidian') {
    files = ordered.map(g => ({ name: `${fileName.get(g.book.id)}.md`, text: `${properties(g.book, now)}\n\n${bookBody(g.book, g.notes)}\n` }))
  } else {
    files = [{ name: `pomoread-notes-${toLocalDate(now)}.md`, text }]
  }
  return { files, text, bookCount: ordered.length, noteCount: ordered.reduce((s, g) => s + g.notes.length, 0) }
}
