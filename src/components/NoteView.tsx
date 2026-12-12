import type { ReactNode } from 'react'
import { parseNote, toggleCheck, type Block, type Inline } from '../lib/noteMarkdown'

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

function renderInline(list: Inline[], key: string, onTagClick?: (tag: string) => void): ReactNode {
  return list.map((n, i) => {
    const k = `${key}-${i}`
    if (n.kind === 'text') return renderText(n.text, k)
    if (n.kind === 'bold') return <strong key={k}>{renderInline(n.children, k, onTagClick)}</strong>
    if (n.kind === 'tag') {
      // タグ（Issue #229）。押せるときは、そのタグで絞り込む
      return onTagClick
        ? <button key={k} type="button" className="note-tag" aria-label={`タグ ${n.tag}`} onClick={() => onTagClick(n.tag)}>#{n.tag}</button>
        : <span key={k} className="note-tag">#{n.tag}</span>
    }
    if (n.kind === 'page') return <span key={k} className="note-page" aria-label={`${n.page}ページ`}>p.{n.page}</span>
    return <mark key={k} className={`note-mark mark-${n.color}`}>{renderInline(n.children, k, onTagClick)}</mark>
  })
}

interface Props {
  body: string
  /** チェックを押したときに、印を入れかえた文章を渡す。渡さないときは押せない */
  onToggleCheck?: (nextBody: string) => void
  /** タグを押したときに、タグ（# なし）を渡す。渡さないときは押せない（Issue #229） */
  onTagClick?: (tag: string) => void
}

export default function NoteView({ body, onToggleCheck, onTagClick }: Props) {
  const inline = (list: Inline[], key: string) => renderInline(list, key, onTagClick)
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
