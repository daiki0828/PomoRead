import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ChangeEvent } from 'react'
import { createPortal } from 'react-dom'
import { IconX, IconShare } from '@tabler/icons-react'
import type { Book, ReadingNote } from '../types'
import { noteQuotes, noteFirstLine, noteShareText, NOTE_WORDS_MAX } from '../lib/noteShare'
import { drawNoteImage, type ImageShape, type NoteCard } from '../lib/shareImage'
import { shareImage } from '../lib/native'

// 読書メモを画像で共有するシート（Issue #274）。本の引用か自分の一言のどちらか 1 つを、縦長か横長の画像にする

interface Props {
  note: ReadingNote
  book: Book
  onClose: () => void
}

const WORDS_DELAY_MS = 300
// 一言は 1 行。改行（とその前後の空白）は空白 1 つにする（#280）
const flat = (s: string): string => s.replace(/[^\S\n]*\n\s*/g, ' ')
const count = (s: string): number => Array.from(s).length
const short = (s: string): string => {
  const flat = s.replace(/\n/g, ' ')
  return Array.from(flat).length > 30 ? `${Array.from(flat).slice(0, 30).join('')}…` : flat
}

export default function NoteShareSheet({ note, book, onClose }: Props) {
  const quotes = useMemo(() => noteQuotes(note.body), [note.body])
  const [choice, setChoice] = useState<number | 'words'>(() => (quotes.length > 0 ? 0 : 'words'))
  const [words, setWords] = useState(() => noteFirstLine(note.body))
  const wordsRef = useRef<HTMLTextAreaElement>(null)
  // 文字を切ったあとに置くカーソルの位置（切らなかったときは触らない）
  const caretRef = useRef<number | null>(null)
  // 画像に使う一言。打つ手が止まってから画像を作り直す
  const [settledWords, setSettledWords] = useState(words)
  const [shape, setShape] = useState<ImageShape>('portrait')
  const [drawn, setDrawn] = useState<{ key: string; blob: Blob; url: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const t = setTimeout(() => setSettledWords(words), WORDS_DELAY_MS)
    return () => clearTimeout(t)
  }, [words])

  // 前後の空白だけを変えても同じ画像なので、作り直さない（#280）
  const trimmedWords = settledWords.trim()
  const card = useMemo<NoteCard | null>(() => {
    const base = { title: book.title, author: book.author }
    if (choice === 'words') return trimmedWords === '' ? null : { kind: 'words', text: trimmedWords, ...base }
    const q = quotes[choice]
    if (!q) return null
    return { kind: 'quote', text: q.text, ...(q.page !== undefined ? { page: q.page } : {}), ...base }
  }, [choice, trimmedWords, quotes, book.title, book.author])
  const key = card ? JSON.stringify([card, shape]) : null
  const image = key !== null && drawn?.key === key ? drawn : null
  // 一言を打っている途中（画像がまだ追いついていない）は共有しない
  const wordsPending = choice === 'words' && settledWords !== words
  const empty = choice === 'words' && words.trim() === ''

  useEffect(() => {
    if (!card || key === null) return
    let cancelled = false
    drawNoteImage(card, shape)
      .then(blob => {
        if (cancelled) return
        setDrawn({ key, blob, url: URL.createObjectURL(blob) })
        setError(null)
      })
      .catch(() => { if (!cancelled) setError('画像を作れませんでした') })
    return () => { cancelled = true }
  }, [card, shape, key])

  // 見本の画像の URL は、次の画像に替わったとき（または閉じたとき）に取り消す
  const drawnUrl = drawn?.url
  useEffect(() => {
    if (!drawnUrl) return
    return () => URL.revokeObjectURL(drawnUrl)
  }, [drawnUrl])

  useLayoutEffect(() => {
    const at = caretRef.current
    if (at === null || !wordsRef.current) return
    caretRef.current = null
    wordsRef.current.setSelectionRange(at, at)
  }, [words])

  // 上限を超えたら、いま入れた分（カーソルの前の終わり）を切る。前からある言葉とカーソルのあとは残す（#280）
  const handleWords = (e: ChangeEvent<HTMLTextAreaElement>) => {
    const raw = e.target.value
    const at = e.target.selectionEnd ?? raw.length
    const before = flat(raw.slice(0, at))
    const after = flat(raw.slice(at))
    const room = Math.max(0, NOTE_WORDS_MAX - count(after))
    const head = Array.from(before).slice(0, room).join('')
    const next = head + after
    if (next !== raw) caretRef.current = head.length
    setWords(next)
  }

  useEffect(() => {
    // 日本語の変換中の Escape は変換の取り消しなので、閉じない（打った一言が消えないように）
    const handler = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.isComposing) onClose() }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [onClose])

  const handleShare = async () => {
    if (!image || !card) return
    setError(null)
    setBusy(true)
    try {
      await shareImage({ blob: image.blob, text: noteShareText(book, card.kind), fileName: `pomoread-note${shape === 'landscape' ? '-wide' : ''}.png` })
    } catch {
      setError('共有できませんでした。もう一度お試しください')
    } finally {
      setBusy(false)
    }
  }

  return createPortal(
    <div className="confirm-overlay" onClick={onClose}>
      <div className={`share-sheet note-share-sheet${shape === 'landscape' ? ' wide' : ''}`} role="dialog" aria-modal="true" aria-label="メモを共有" onClick={e => e.stopPropagation()}>
        <div className="share-sheet-head">
          <h2>メモを共有</h2>
          <button className="share-close" aria-label="閉じる" onClick={onClose}><IconX size={18} /></button>
        </div>
        <fieldset className="note-share-choices">
          <legend>載せるもの</legend>
          {quotes.map((q, i) => (
            <label key={i} className={`note-share-choice${choice === i ? ' checked' : ''}`}>
              <input type="radio" name="note-share" checked={choice === i} onChange={() => { setChoice(i); setError(null) }} />
              <span className="note-share-choice-body">
                <span className="note-share-choice-kind">本の言葉{q.page !== undefined && ` p.${q.page}`}</span>
                <span className="note-share-choice-text">「{short(q.text)}」</span>
              </span>
            </label>
          ))}
          <label className={`note-share-choice${choice === 'words' ? ' checked' : ''}`}>
            <input type="radio" name="note-share" checked={choice === 'words'} onChange={() => { setChoice('words'); setError(null) }} />
            <span className="note-share-choice-body">
              <span className="note-share-choice-kind">一言</span>
            </span>
          </label>
          {choice === 'words' && (
            <>
              <textarea
                ref={wordsRef}
                className="note-share-words"
                aria-label="一言"
                aria-describedby="note-share-count"
                rows={2}
                value={words}
                placeholder={`${NOTE_WORDS_MAX}文字まで`}
                onChange={handleWords}
                onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.preventDefault() }}
              />
              <p id="note-share-count" className="note-share-count">あと {NOTE_WORDS_MAX - count(words)} 文字</p>
            </>
          )}
        </fieldset>
        <div className="share-period share-shape" role="group" aria-label="画像の形">
          {(['portrait', 'landscape'] as const).map(v => (
            <button key={v} className={v === shape ? 'active' : ''} aria-pressed={v === shape} onClick={() => { setShape(v); setError(null) }}>
              {v === 'portrait' ? '縦長' : '横長（X 向け）'}
            </button>
          ))}
        </div>
        <div className={`share-preview${shape === 'landscape' ? ' wide' : ''}`}>
          {empty
            ? <p className="share-empty">一言を書いてください</p>
            : image && <img src={image.url} alt="共有する画像の見本" />}
        </div>
        {error && <p className="share-error" role="alert">{error}</p>}
        <button className="btn-primary share-go" disabled={empty || wordsPending || !image || busy} onClick={() => { void handleShare() }}>
          <IconShare size={16} />共有する
        </button>
      </div>
    </div>,
    document.body,
  )
}
