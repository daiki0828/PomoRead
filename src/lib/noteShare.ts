import type { Book } from '../types'
import { parseNote, type Block, type Inline } from './noteMarkdown'
import { blocksText, inlineText } from './noteSearch'
import { ellipsize, TITLE_MAX } from './shareStats'

// 読書メモを画像で共有する（Issue #274）。載せるのは「本の引用」か「自分の一言」のどちらか 1 つ

export interface NoteQuote { text: string; page?: number }
export type NoteShareKind = 'quote' | 'words'

/** 一言の長さの上限（コードポイント単位） */
export const NOTE_WORDS_MAX = 60

const cut = (s: string, max: number): string => Array.from(s).slice(0, max).join('')

/** 引用の中の 1 つの段落。途中のページの札は（p.数字）の文字に戻し、最後の札だけをページとして返す */
function quoteLine(list: Inline[], takePage: boolean): { text: string; page?: number } {
  const last = list[list.length - 1]
  const page = takePage && last?.kind === 'page' ? last.page : undefined
  const body = page === undefined ? list : list.slice(0, -1)
  const text = body.map(n => n.kind === 'page' ? `（p.${n.page}）` : inlineText([n])).join('')
  return page === undefined ? { text } : { text, page }
}

/** メモの中の引用を、引用ごとに 1 つ取り出す。段落は改行でつなぐ。空の引用は除く */
// 言葉全体を囲む括弧の組。画像では「」を付けるので、メモに書いた括弧は外す（二重にならないように）
const WRAPS: [string, string][] = [['「', '」'], ['『', '』'], ['“', '”'], ['"', '"']]

// 言葉全体が 1 組の括弧で囲まれていて、中にその括弧がなければ外す（「A」と「B」のようなものは外さない）
function unwrap(text: string): string {
  for (const [open, close] of WRAPS) {
    if (text.length < 2 || !text.startsWith(open) || !text.endsWith(close)) continue
    const inner = text.slice(open.length, text.length - close.length)
    if (inner.includes(open) || inner.includes(close)) continue
    return inner.trim()
  }
  return text
}

export function noteQuotes(body: string): NoteQuote[] {
  const out: NoteQuote[] = []
  for (const b of parseNote(body)) {
    if (b.kind !== 'quote') continue
    const lines: string[] = []
    let page: number | undefined
    b.blocks.forEach((inner: Block, i) => {
      const isLast = i === b.blocks.length - 1
      if (inner.kind === 'paragraph' || inner.kind === 'heading') {
        const l = quoteLine(inner.inline, isLast)
        if (l.page !== undefined) page = l.page
        lines.push(l.text)
      } else {
        lines.push(...blocksText([inner]))
      }
    })
    const text = unwrap(lines.map(l => l.trim()).filter(l => l !== '').join('\n'))
    if (text === '') continue
    out.push(page === undefined ? { text } : { text, page })
  }
  return out
}

/** 引用以外で最初の空でない行（書式の記号を除く）を、一言の長さまで */
export function noteFirstLine(body: string): string {
  for (const b of parseNote(body)) {
    if (b.kind === 'quote') continue
    for (const text of blocksText([b])) {
      const line = text.split('\n').map(l => l.trim()).find(l => l !== '')
      if (line) return cut(line, NOTE_WORDS_MAX)
    }
  }
  return ''
}

/** 一覧に出す 1 行。引用以外の最初の行、なければ最初の引用の言葉（改行は空白にする。#317） */
export function notePreviewLine(body: string): string {
  const line = noteFirstLine(body)
  if (line) return line
  const q = noteQuotes(body)[0]
  return q ? cut(q.text.replace(/\s*\n\s*/g, ' '), NOTE_WORDS_MAX) : ''
}

/** 画像といっしょに付く文。引用や一言の言葉そのものは入れない（利用者と決めた） */
export function noteShareText(book: Pick<Book, 'title' | 'author'>, kind: NoteShareKind): string {
  const title = ellipsize(book.title, TITLE_MAX, t => Array.from(t).length)
  const author = book.author.trim()
  return `『${title}』${author}${kind === 'quote' ? ' より' : ''} #PomoRead #読書 #読書記録 https://pomoread.com`
}
