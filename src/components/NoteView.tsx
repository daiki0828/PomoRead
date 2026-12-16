import { Fragment, type ReactNode } from 'react'
import { parseNote, toggleCheck, type Block, type Inline } from '../lib/noteMarkdown'
import { normalize } from '../../supabase/functions/_shared/ndlBook'
import type { Book } from '../types'
import { resolveBook } from '../lib/bookLinks'
import { inlineText } from '../lib/noteSearch'

// 読書メモを整えて出す（Issue #223）。HTML は使わず、React の要素だけで組み立てる
// （メモに書かれた HTML のタグは、文字のまま出る）

function renderText(text: string, key: string): ReactNode {
  const parts = text.split('\n')
  return parts.map((p, i) => (
    <span key={`${key}-${i}`}>
      {i > 0 && <br />}
      {p}
    </span>
  ))
}

/**
 * 探した言葉（そろえたもの）に合う、元の文字の範囲を返す（Issue #230）。
 * 1 つずつそろえて、そろえた文字の位置から元の文字の位置へ戻す。半角の濁点などは前の文字とひとまとまりにする
 */
function hitRanges(text: string, words: string[]): [number, number][] {
  let norm = ''
  const from: number[] = [] // そろえた文字の位置 → 元の文字のまとまりの始まり
  const to: number[] = []   // そろえた文字の位置 → 元の文字のまとまりの終わり
  for (let i = 0; i < text.length; ) {
    // 半角の「ｳﾞ」のあとの小さい「ｧｨｪｫ」もまとめる（ﾊﾞ→バ、ｳﾞｧ→バ のように、まとめてそろえると 1 文字になるため。#272）
    const len = text[i] === 'ｳ' && text[i + 1] === 'ﾞ' && /^[ｧｨｪｫ]$/.test(text[i + 2] ?? '') ? 3
      : /^[ﾞﾟ]$/.test(text[i + 1] ?? '') || (text[i] === 'ヴ' && /^[ァィェォ]$/.test(text[i + 1] ?? '')) ? 2 : 1
    const n = normalize(text.slice(i, i + len))
    for (let j = 0; j < n.length; j++) { from.push(i); to.push(i + len) }
    norm += n
    i += len
  }
  const ranges: [number, number][] = []
  for (const w of words) {
    if (!w) continue
    for (let at = norm.indexOf(w); at !== -1; at = norm.indexOf(w, at + w.length)) {
      ranges.push([from[at], to[at + w.length - 1]])
    }
  }
  ranges.sort((a, b) => a[0] - b[0])
  const merged: [number, number][] = []
  for (const r of ranges) {
    const last = merged[merged.length - 1]
    if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1])
    else merged.push([r[0], r[1]])
  }
  return merged
}

/** 合った範囲（ranges）に色を付けて出す。ranges は text の中の位置 */
function renderRanges(text: string, key: string, ranges: [number, number][]): ReactNode {
  if (!ranges.length) return renderText(text, key)
  const out: ReactNode[] = []
  let pos = 0
  ranges.forEach(([a, b], i) => {
    if (a > pos) out.push(renderText(text.slice(pos, a), `${key}-p${i}`))
    out.push(<mark key={`${key}-h${i}`} className="note-hit">{renderText(text.slice(a, b), `${key}-h${i}`)}</mark>)
    pos = b
  })
  if (pos < text.length) out.push(renderText(text.slice(pos), `${key}-end`))
  return out
}

/** 本へのつながりを押せるようにするための本棚の本と、押したときの動き（Issue #232） */
export interface BookLinks { books: Book[]; onOpen: (bookId: string) => void }

interface InlineOpts { onTagClick?: (tag: string) => void; highlight?: string[]; bookLinks?: BookLinks }

/**
 * 1 つの段落の中で、いま描いている部品が、段落の見えている文字（inlineText と同じ順）のどこにあるかを数える（#272）。
 * 段落全体で合う範囲を出しておき、部品ごとに自分の分だけを切り出す。太字の境目やタグ・ページの中の言葉にも色が付く
 */
interface HitCursor { pos: number; ranges: [number, number][] }

/** いまの部品の文字（長さ len）に入る範囲を、部品の中の位置にして返し、数えを進める */
/** 札（タグ・ページ・本の名前）の文字。色を付けないときは文字のまま */
function label(text: string, key: string, ranges: [number, number][]): ReactNode {
  return ranges.length ? renderRanges(text, key, ranges) : text
}

function take(cur: HitCursor | null, len: number): [number, number][] {
  if (!cur) return []
  const start = cur.pos
  cur.pos += len
  return cur.ranges
    .filter(([a, b]) => a < start + len && b > start)
    .map(([a, b]) => [Math.max(a, start) - start, Math.min(b, start + len) - start] as [number, number])
}

function renderBook(title: string, k: string, bookLinks: BookLinks | undefined, ranges: [number, number][]): ReactNode {
  const name = `『${title}』`
  const content = label(name, k, ranges)
  if (!bookLinks) return <span key={k} className="note-book-link">{content}</span>
  const target = resolveBook(bookLinks.books, title)
  // 本棚にない名前（名前を直した本など）は押せない
  if (!target) return <span key={k} className="note-book-link missing">{content}<span className="sr-only">（本棚にありません）</span></span>
  return <button key={k} type="button" className="note-book-link" aria-label={`本${name}を開く`} onClick={() => bookLinks.onOpen(target.id)}>{content}</button>
}

function renderParts(list: Inline[], key: string, opts: InlineOpts, cur: HitCursor | null): ReactNode {
  const { onTagClick } = opts
  return list.map((n, i) => {
    const k = `${key}-${i}`
    if (n.kind === 'text') return <Fragment key={k}>{renderRanges(n.text, k, take(cur, n.text.length))}</Fragment>
    if (n.kind === 'bold') return <strong key={k}>{renderParts(n.children, k, opts, cur)}</strong>
    if (n.kind === 'tag') {
      const text = `#${n.tag}`
      const content = label(text, k, take(cur, text.length))
      // タグ（Issue #229）。押せるときは、そのタグで絞り込む
      return onTagClick
        ? <button key={k} type="button" className="note-tag" aria-label={`タグ ${n.tag}`} onClick={() => onTagClick(n.tag)}>{content}</button>
        : <span key={k} className="note-tag">{content}</span>
    }
    if (n.kind === 'book') return renderBook(n.title, k, opts.bookLinks, take(cur, `『${n.title}』`.length))
    if (n.kind === 'page') {
      const text = `p.${n.page}`
      // span の aria-label は読み上げられないことがあるので、読み上げ用の文字を中に置く（#271）
      return <span key={k} className="note-page"><span aria-hidden="true">{label(text, k, take(cur, text.length))}</span><span className="sr-only">{n.page}ページ</span></span>
    }
    return <mark key={k} className={`note-mark mark-${n.color}`}>{renderParts(n.children, k, opts, cur)}</mark>
  })
}

function renderInline(list: Inline[], key: string, opts: InlineOpts): ReactNode {
  const words = opts.highlight
  const cur = words?.length ? { pos: 0, ranges: hitRanges(inlineText(list), words) } : null
  return renderParts(list, key, opts, cur)
}

interface Props {
  body: string
  /** チェックを押したときに、印を入れかえた文章を渡す。渡さないときは押せない */
  onToggleCheck?: (nextBody: string) => void
  /** タグを押したときに、タグ（# なし）を渡す。渡さないときは押せない（Issue #229） */
  onTagClick?: (tag: string) => void
  /** 探した言葉（normalize でそろえたもの）。合ったところに色を付ける（Issue #230） */
  highlight?: string[]
  /** 本へのつながり（Issue #232）を押せるようにする。渡さないときは押せない */
  bookLinks?: BookLinks
}

export default function NoteView({ body, onToggleCheck, onTagClick, highlight, bookLinks }: Props) {
  const inline = (list: Inline[], key: string) => renderInline(list, key, { onTagClick, highlight, bookLinks })
  const renderBlocks = (blocks: Block[], key: string): ReactNode =>
    blocks.map((b, i) => {
      const k = `${key}-${i}`
      switch (b.kind) {
        case 'heading': {
          const H = (['h4', 'h5', 'h6'] as const)[b.level - 1]
          return <H key={k} className={`note-h note-h${b.level}`}>{inline(b.inline, k)}</H>
        }
        case 'paragraph':
          return <p key={k}>{inline(b.inline, k)}</p>
        case 'bullet':
          return <ul key={k}>{b.items.map((it, j) => <li key={j}>{inline(it, `${k}-${j}`)}</li>)}</ul>
        case 'ordered':
          return <ol key={k}>{b.items.map((it, j) => <li key={j}>{inline(it, `${k}-${j}`)}</li>)}</ol>
        case 'check':
          return (
            <ul key={k} className="note-checks">
              {b.items.map(it => (
                <li key={it.line} className={it.checked ? 'checked' : undefined}>
                  <label>
                    <input
                      type="checkbox"
                      checked={it.checked}
                      disabled={!onToggleCheck}
                      onChange={() => onToggleCheck?.(toggleCheck(body, it.line))}
                    />
                    <span>{inline(it.inline, `${k}-${it.line}`)}</span>
                  </label>
                </li>
              ))}
            </ul>
          )
        case 'quote':
          return <blockquote key={k}>{renderBlocks(b.blocks, k)}</blockquote>
        case 'rule':
          return <hr key={k} />
      }
    })

  return <div className="note-view">{renderBlocks(parseNote(body), 'b')}</div>
}
