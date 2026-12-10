import { useState } from 'react'
import type { Book } from '../types'
import NoteEditor from './NoteEditor'
import { clearDraft, getDraft, setDraft } from '../lib/noteDrafts'
import { pickNotePrompt } from '../lib/notePrompts'

interface Props {
  book: Book
  /** その回の集中の長さ（分） */
  sessionMinutes: number
  /** 「何ページまで」のはじめの値（いまのページ） */
  initialPage: number
  onSave: (endPage: number, body: string) => void
  onLater: () => void
}

// 集中が終わったあとに、読んだページとメモを聞くカード（Issue #223）
export default function AfterFocusCard({ book, sessionMinutes, initialPage, onSave, onLater }: Props) {
  const [pageText, setPageText] = useState(String(initialPage))
  // 書きかけは本ごとに端末に覚える（休憩が終わってカードが閉じても消えない）
  const [body, setBody] = useState(() => getDraft(book.id))
  const [prompt] = useState(() => pickNotePrompt(Date.now()))

  const page = pageText.trim() === '' ? NaN : Number(pageText)
  const tooLarge = book.totalPages > 0 && page > book.totalPages
  const invalid = !Number.isInteger(page) || page < 0 || tooLarge

  const changeBody = (v: string) => {
    setBody(v)
    setDraft(book.id, v)
  }

  const save = () => {
    if (invalid) return
    clearDraft(book.id)
    onSave(page, body)
  }

  return (
    <section className="after-focus-card" aria-label="読んだところの記録">
      <p className="after-focus-title">
        さっきの {sessionMinutes} 分<span className="after-focus-book">『{book.title}』</span>
      </p>
      <div className="after-focus-page">
        <label htmlFor="after-focus-page">何ページまで</label>
        <input
          id="after-focus-page"
          type="number"
          inputMode="numeric"
          min={0}
          max={book.totalPages > 0 ? book.totalPages : undefined}
          value={pageText}
          onChange={e => setPageText(e.target.value)}
        />
        {book.totalPages > 0 && <span className="after-focus-total">/ {book.totalPages}</span>}
      </div>
      {tooLarge && <p className="hint">{book.totalPages} ページまでの数を入れてください</p>}
      <NoteEditor value={body} onChange={changeBody} placeholder={prompt} label="メモ" />
      <div className="after-focus-actions">
        <button type="button" className="btn-ghost" onClick={onLater}>あとで</button>
        <button type="button" className="btn-primary" onClick={save} disabled={invalid}>記録</button>
      </div>
    </section>
  )
}
