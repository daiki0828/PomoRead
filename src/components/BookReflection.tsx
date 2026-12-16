import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { IconChevronDown, IconChevronRight, IconX } from '@tabler/icons-react'
import type { Book, ReadingNote, Session } from '../types'
import type { NotebookEntry } from '../lib/readingNotebook'
import { reflectionGroups, reflectionSummary } from '../lib/bookReflection'
import { formatMinutes } from '../lib/shareStats'
import NoteView from './NoteView'

// 読み終えたあとに、読書ノートを章ごとに読み返しながら本全体の感想（本のメモ）を書く画面（Issue #275）

interface Props {
  book: Book
  sessions: Session[]
  notes: ReadingNote[]
  onSave: (memo: string) => void
  onClose: () => void
}

/** YYYY-MM-DD を M/D に */
function md(date: string): string {
  const [, m, d] = date.split('-').map(Number)
  return `${m}/${d}`
}

function entryDate(e: NotebookEntry): string {
  if (e.kind === 'session') return md(e.session.date)
  const d = new Date(e.note.createdAt)
  return Number.isNaN(d.getTime()) ? '' : `${d.getMonth() + 1}/${d.getDate()}`
}

export default function BookReflection({ book, sessions, notes, onSave, onClose }: Props) {
  // 開いたときの本のメモと比べて、変わっていたときだけ保存する（ほかで書き換わった中身を上書きしないため）
  const [initial] = useState(() => book.memo ?? '')
  const [memo, setMemo] = useState(initial)
  const [onlyStarred, setOnlyStarred] = useState(false)
  // 閉じた章（章なしは空文字）
  const [closed, setClosed] = useState<Set<string>>(() => new Set())

  const summary = reflectionSummary(book.id, sessions)
  // 絞る前の本全体を 1 回だけ組み立て、★だけはそこから選ぶ（#308）。
  // 章の見出しを出すかは、絞る前の本全体で決める（★だけでも章の分け方を残すため）
  const allGroups = reflectionGroups(book.id, sessions, notes, false)
  const groups = onlyStarred
    ? allGroups.map(g => ({ ...g, entries: g.entries.filter(e => e.note?.starred) })).filter(g => g.entries.length > 0)
    : allGroups
  const hasAnyNote = allGroups.length > 0
  const hasChapters = allGroups.some(g => g.chapter !== null)

  // 押し始めも外のときだけ、外を押したとみなして閉じる（欄で文字を選びながら外までなぞったときに閉じないように。#308）
  const downOutside = useRef(false)

  const close = () => {
    if (memo !== initial) onSave(memo)
    onClose()
  }
  // Esc で閉じる（ほかのシートと同じ）。漢字に変換している間の Esc では閉じない
  const closeRef = useRef(close)
  useEffect(() => { closeRef.current = close })
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.isComposing) closeRef.current() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  const toggle = (key: string) => setClosed(prev => {
    const next = new Set(prev)
    if (next.has(key)) next.delete(key)
    else next.add(key)
    return next
  })

  const period = summary.firstDate && summary.lastDate
    ? (summary.firstDate === summary.lastDate ? md(summary.firstDate) : `${md(summary.firstDate)}〜${md(summary.lastDate)}`)
    : null

  // 期間と集中の時間・回数。集中の記録がない本では時間と回数を出さない（#308）
  const summaryText = [period, summary.count > 0 ? `集中 ${formatMinutes(summary.totalMin)}・${summary.count}回` : null]
    .filter(Boolean).join(' ・ ')

  const renderEntry = (e: NotebookEntry) => e.note ? (
    <article key={e.note.id} className="reflection-note">
      <div className="reflection-note-date">{entryDate(e)}</div>
      <NoteView body={e.note.body} />
    </article>
  ) : null

  const title = `『${book.title}』の感想`
  return createPortal(
    <div
      className="confirm-overlay"
      onMouseDown={e => { downOutside.current = e.target === e.currentTarget }}
      onClick={e => {
        const outside = downOutside.current && e.target === e.currentTarget
        downOutside.current = false
        if (outside) close()
      }}
    >
      <div className="share-sheet reflection-sheet" role="dialog" aria-modal="true" aria-label={title} onClick={e => e.stopPropagation()}>
        <div className="share-sheet-head">
          <h2>{title}</h2>
          <button className="share-close" aria-label="閉じる" onClick={close}><IconX size={18} /></button>
        </div>
        {summaryText && <p className="reflection-summary">{summaryText}</p>}

        <div className="reflection-notes">
          <div className="reflection-notes-head">
            <h3>読書ノート</h3>
            <div className="share-period" role="group" aria-label="絞り込み">
              <button className={!onlyStarred ? 'active' : ''} aria-pressed={!onlyStarred} onClick={() => setOnlyStarred(false)}>すべて</button>
              <button className={onlyStarred ? 'active' : ''} aria-pressed={onlyStarred} onClick={() => setOnlyStarred(true)}>★だけ</button>
            </div>
          </div>
          {!hasAnyNote ? (
            <p className="reflection-empty">この本の読書ノートはまだありません</p>
          ) : groups.length === 0 ? (
            <p className="reflection-empty">★を付けたメモはありません</p>
          ) : hasChapters ? groups.map(g => {
            const key = g.chapter ?? ''
            const open = !closed.has(key)
            return (
              <section key={key} className="reflection-chapter">
                <button type="button" className="reflection-chapter-head" aria-expanded={open} onClick={() => toggle(key)}>
                  {open ? <IconChevronDown size={16} /> : <IconChevronRight size={16} />}
                  <span>{g.chapter ?? '章なし'}</span>
                  {!open && <span className="reflection-chapter-count">（{g.entries.length}）</span>}
                </button>
                {open && g.entries.map(renderEntry)}
              </section>
            )
          }) : groups.flatMap(g => g.entries).map(renderEntry)}
        </div>

        <label className="book-detail-label" htmlFor="reflection-memo">本全体の感想</label>
        <textarea
          id="reflection-memo"
          className="reflection-memo"
          value={memo}
          onChange={e => setMemo(e.target.value)}
          placeholder="読み終えて感じたこと、心に残ったこと..."
        />
        <div className="reflection-actions">
          <button type="button" className="btn-primary" onClick={close}>保存する</button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
