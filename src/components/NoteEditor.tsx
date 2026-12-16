import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { IconBold, IconHeading, IconList, IconListCheck, IconHighlight, IconQuote, IconDots, IconBook } from '@tabler/icons-react'
import { applyFormat, type Format, type MarkColor } from '../lib/noteMarkdown'
import { normalize } from '../../supabase/functions/_shared/ndlBook'

// 読書メモの入力欄と、書式の記号を入れるボタン（Issue #223）。
// 書式は記号（Markdown）で入れ、表示のときに NoteView が整える

const MARKS: { color: MarkColor; label: string }[] = [
  { color: 'yellow', label: '黄' },
  { color: 'red', label: '赤' },
  { color: 'blue', label: '青' },
  { color: 'green', label: '緑' },
]

function ToolButton({ name, expanded, onClick, children }: { name: string; expanded?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      className="note-tool"
      aria-label={name}
      title={name}
      aria-expanded={expanded}
      // 押しても入力欄の選択を外さない
      onMouseDown={e => e.preventDefault()}
      onClick={onClick}
    >
      {children}
    </button>
  )
}

interface Props {
  value: string
  onChange: (v: string) => void
  placeholder?: string
  autoFocus?: boolean
  /** 読み上げ用の名前 */
  label?: string
  /** 本へのつながり（Issue #232）で選べる本の名前。渡したときだけ「本」のボタンを出す */
  bookTitles?: string[]
}

// サーバーの上限（reading_notes_body_length）と同じ
export const NOTE_MAX_LENGTH = 20000

export default function NoteEditor({ value, onChange, placeholder, autoFocus, label = 'メモ', bookTitles }: Props) {
  const ref = useRef<HTMLTextAreaElement>(null)
  const [menu, setMenu] = useState<'none' | 'mark' | 'more' | 'quote' | 'book'>('none')
  // 引用のページの欄（Issue #229）。欄を開いたときの選択を覚えておき、「入れる」でその位置に引用を入れる
  const [quotePage, setQuotePage] = useState('')
  // 欄を開いたときの選択と本文。開いている間に本文が変わったら、覚えた位置は使わずに、いまの選択に入れる（#271）
  const quoteSel = useRef<{ start: number; end: number; body: string } | null>(null)
  const quotePageValid = quotePage.trim() === '' || /^[1-9]\d{0,5}$/.test(quotePage.trim())
  const pendingSel = useRef<{ start: number; end: number } | null>(null)
  // 本へのつながり（Issue #232）。一覧を開いたときの選択を覚えておき、選んだ本をその位置に入れる
  const [bookQuery, setBookQuery] = useState('')
  const bookSel = useRef<{ start: number; end: number; body: string } | null>(null)
  const bookHits = (() => {
    if (!bookTitles) return []
    const q = normalize(bookQuery)
    return q ? bookTitles.filter(t => normalize(t).includes(q)) : bookTitles
  })()

  // 書いた分だけ高くする（はじめは 3 行）。
  // タイマーの画面が隠れている間に出たときなど、高さが測れない（0）ときは決めず、見えてから（フォーカスで）測り直す
  const fitHeight = () => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    const h = el.scrollHeight
    el.style.height = h > 0 ? `${h}px` : ''
  }
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    fitHeight()
    if (pendingSel.current) {
      el.setSelectionRange(pendingSel.current.start, pendingSel.current.end)
      pendingSel.current = null
    }
  }, [value])

  const currentSel = () => {
    const el = ref.current
    return el ? { start: el.selectionStart, end: el.selectionEnd } : { start: value.length, end: value.length }
  }

  const apply = (fmt: Format, at?: { start: number; end: number; body: string }) => {
    const el = ref.current
    const sel = at && at.body === value ? at : currentSel()
    const next = applyFormat(value, sel, fmt)
    pendingSel.current = next.sel
    // 入力欄の値はすぐに変え、親にも伝える（テストや、書式を続けて押したときに、選択がずれないように）
    if (el) el.value = next.body
    onChange(next.body)
    setMenu('none')
    el?.focus()
  }

  const closeOnEscape = (e: React.KeyboardEvent) => {
    if (e.key !== 'Escape') return
    e.stopPropagation()
    setMenu('none')
    ref.current?.focus()
  }

  return (
    <div className="note-editor">
      {/* 矢印キーでの移動はしないので、toolbar ではなく、ふつうのまとまりにする */}
      <div className="note-toolbar" role="group" aria-label="書式">
        <ToolButton name="太字" onClick={() => apply('bold')}><IconBold size={18} /></ToolButton>
        <ToolButton name="見出し" onClick={() => apply('heading')}><IconHeading size={18} /></ToolButton>
        <ToolButton name="箇条書き" onClick={() => apply('bullet')}><IconList size={18} /></ToolButton>
        <ToolButton name="チェックリスト" onClick={() => apply('check')}><IconListCheck size={18} /></ToolButton>
        <ToolButton name="マーカー" expanded={menu === 'mark'} onClick={() => setMenu(m => (m === 'mark' ? 'none' : 'mark'))}><IconHighlight size={18} /></ToolButton>
        <ToolButton name="引用" expanded={menu === 'quote'} onClick={() => {
          if (menu === 'quote') { setMenu('none'); return }
          quoteSel.current = { ...currentSel(), body: value }
          setQuotePage('')
          setMenu('quote')
        }}><IconQuote size={18} /></ToolButton>
        {bookTitles && (
          <ToolButton name="本へのつながり" expanded={menu === 'book'} onClick={() => {
            if (menu === 'book') { setMenu('none'); return }
            bookSel.current = { ...currentSel(), body: value }
            setBookQuery('')
            setMenu('book')
          }}><IconBook size={18} /></ToolButton>
        )}
        <ToolButton name="その他の書式" expanded={menu === 'more'} onClick={() => setMenu(m => (m === 'more' ? 'none' : 'more'))}><IconDots size={18} /></ToolButton>
      </div>
      {menu === 'mark' && (
        <div className="note-menu" onKeyDown={closeOnEscape}>
          {MARKS.map(m => (
            <button key={m.color} type="button" className={`note-color mark-${m.color}`} onMouseDown={e => e.preventDefault()} onClick={() => apply({ mark: m.color })}>
              {m.label}
            </button>
          ))}
        </div>
      )}
      {menu === 'quote' && (
        <form
          className="note-menu note-quote-page"
          onKeyDown={closeOnEscape}
          onSubmit={e => {
            e.preventDefault()
            if (!quotePageValid) return
            const t = quotePage.trim()
            apply({ quote: t === '' ? null : Number(t) }, quoteSel.current ?? undefined)
          }}
        >
          <label>
            ページ（空でもよい）
            <input type="text" inputMode="numeric" value={quotePage} onChange={e => setQuotePage(e.target.value)} autoFocus aria-invalid={!quotePageValid} />
          </label>
          <button type="submit" disabled={!quotePageValid}>入れる</button>
        </form>
      )}
      {menu === 'more' && (
        <div className="note-menu" onKeyDown={closeOnEscape}>
          <button type="button" onMouseDown={e => e.preventDefault()} onClick={() => apply('ordered')}>番号つきの箇条書き</button>
          <button type="button" onMouseDown={e => e.preventDefault()} onClick={() => apply('rule')}>区切り線</button>
        </div>
      )}
      {menu === 'book' && (
        <div className="note-menu note-book-menu" onKeyDown={closeOnEscape}>
          <input type="search" aria-label="本の名前で絞る" placeholder="本の名前で絞る" value={bookQuery} onChange={e => setBookQuery(e.target.value)} autoFocus />
          {bookTitles?.length === 0 ? (
            <p className="note-book-empty">本棚に本がありません</p>
          ) : bookHits.length === 0 ? (
            <p className="note-book-empty">合う本がありません</p>
          ) : (
            <div className="note-book-list">
              {bookHits.map(t => (
                <button key={t} type="button" onMouseDown={e => e.preventDefault()} onClick={() => apply({ book: t }, bookSel.current ?? undefined)}>{t}</button>
              ))}
            </div>
          )}
        </div>
      )}
      <textarea
        ref={ref}
        className="note-input"
        aria-label={label}
        value={value}
        rows={3}
        placeholder={placeholder}
        autoFocus={autoFocus}
        onChange={e => onChange(e.target.value)}
        onFocus={fitHeight}
        maxLength={NOTE_MAX_LENGTH}
      />
    </div>
  )
}
