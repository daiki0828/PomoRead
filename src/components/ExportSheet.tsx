import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { IconX } from '@tabler/icons-react'
import type { Book, ReadingNote, Session } from '../types'
import { exportNotes, type ExportFormat } from '../lib/noteExport'
import { makeZip } from '../lib/zip'
import { copyText, shareFile } from '../lib/native'
import { toLocalDate } from '../lib/format'
import { useSheetFocus } from '../hooks/useSheetFocus'

// 読書メモを書き出すシート（Issue #273）。Obsidian 向け・Notion 向けを選び、コピーかファイルに保存

const FORMAT_KEY = 'pr_export_format'

function loadFormat(): ExportFormat {
  try {
    return localStorage.getItem(FORMAT_KEY) === 'notion' ? 'notion' : 'obsidian'
  } catch {
    return 'obsidian'
  }
}

function saveFormat(f: ExportFormat) {
  try { localStorage.setItem(FORMAT_KEY, f) } catch { /* 覚えられなくても書き出しはできる */ }
}

type Props = {
  books: Book[]
  notes: ReadingNote[]
  sessions: Session[]
  onClose: () => void
}

export default function ExportSheet({ books, notes, sessions, onClose }: Props) {
  const [format, setFormat] = useState<ExportFormat>(loadFormat)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  // 書き出した日（プロパティとファイル名）は、シートを開いた時刻で決める
  const [now] = useState(() => new Date())
  // 書き出す中身は、シートを開いたときのものにする（親が描き直すたびに作り直さないように。#276）
  const [input] = useState(() => ({ books, notes, sessions }))
  const result = useMemo(() => exportNotes(input.books, input.notes, input.sessions, format, now), [input, format, now])
  const sheetRef = useRef<HTMLDivElement>(null)
  useSheetFocus(sheetRef)

  useEffect(() => {
    const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [onClose])

  const choose = (f: ExportFormat) => { setFormat(f); saveFormat(f); setMessage(null) }

  const handleCopy = async () => {
    const ok = await copyText(result.text)
    setMessage(ok ? { ok: true, text: 'コピーしました' } : { ok: false, text: 'コピーできませんでした。ファイルに保存を使ってください' })
  }

  const handleSave = async () => {
    setMessage(null)
    setBusy(true)
    try {
      let done: Awaited<ReturnType<typeof shareFile>> | null = null
      if (result.files.length > 1) {
        done = await shareFile({ blob: makeZip(result.files, now), fileName: `pomoread-notes-${toLocalDate(now)}.zip` })
      } else if (result.files.length === 1) {
        done = await shareFile({ blob: new Blob([result.files[0].text], { type: 'text/markdown' }), fileName: result.files[0].name })
      }
      // Web でダウンロードしたときは、保存したことが分かりにくいので知らせる（#276）
      if (done === 'saved') setMessage({ ok: true, text: '保存しました' })
    } catch {
      setMessage({ ok: false, text: '保存できませんでした。もう一度お試しください' })
    } finally {
      setBusy(false)
    }
  }

  const empty = result.noteCount === 0

  return createPortal(
    <div className="confirm-overlay" onClick={onClose}>
      <div ref={sheetRef} tabIndex={-1} className="share-sheet" role="dialog" aria-modal="true" aria-label="メモを書き出す" onClick={e => e.stopPropagation()}>
        <div className="share-sheet-head">
          <h2>メモを書き出す</h2>
          <button className="share-close" aria-label="閉じる" onClick={onClose}><IconX size={18} /></button>
        </div>
        <p className="export-count">{result.bookCount} 冊・{result.noteCount} 件</p>
        <div className="share-period" role="group" aria-label="書き出す形">
          {(['obsidian', 'notion'] as const).map(f => (
            <button key={f} className={f === format ? 'active' : ''} aria-pressed={f === format} onClick={() => choose(f)}>
              {f === 'obsidian' ? 'Obsidian' : 'Notion'}
            </button>
          ))}
        </div>
        <p className="export-hint">
          {format === 'obsidian'
            ? '本ごとのファイルに、本の情報（プロパティ）を付けます。何冊かあるときは zip にまとめます'
            : '1 つの文章にまとめます。Notion に貼ると、見出しや箇条書きになります'}
        </p>
        {message && <p className={message.ok ? 'export-ok' : 'share-error'} role={message.ok ? 'status' : 'alert'}>{message.text}</p>}
        <div className="export-actions">
          <button className="btn-secondary" disabled={empty || busy} onClick={() => { void handleCopy() }}>コピー</button>
          <button className="btn-primary" disabled={empty || busy} onClick={() => { void handleSave() }}>ファイルに保存</button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
