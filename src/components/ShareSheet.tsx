import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { IconX, IconShare } from '@tabler/icons-react'
import type { Book, Session } from '../types'
import { summarize, formatMinutes, shareText, PERIOD_LABEL, type SharePeriod } from '../lib/shareStats'
import { drawSummaryImage, type ImageShape } from '../lib/shareImage'
import { shareImage } from '../lib/native'
import { toLocalDate } from '../lib/format'
import { useSheetFocus } from '../hooks/useSheetFocus'

const PERIODS: SharePeriod[] = ['today', 'week', 'month', 'year']

interface Props {
  books: Book[]
  sessions: Session[]
  onClose: () => void
}

export default function ShareSheet({ books, sessions, onClose }: Props) {
  const [period, setPeriod] = useState<SharePeriod>('today')
  const [shape, setShape] = useState<ImageShape>('portrait')
  const [now] = useState(() => new Date())
  const sheetRef = useRef<HTMLDivElement>(null)
  useSheetFocus(sheetRef)
  const summary = useMemo(() => summarize(sessions, period, now, books), [sessions, period, now, books])
  // 期間と形ごとに作った画像。いまの期間と形のものだけを使う（切り替えた直後に前の画像を出さないため）
  const [drawn, setDrawn] = useState<{ period: SharePeriod; shape: ImageShape; blob: Blob; url: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const empty = summary.sessionCount === 0
  const image = !empty && drawn?.period === period && drawn.shape === shape ? drawn : null

  useEffect(() => {
    if (empty) return
    let cancelled = false
    drawSummaryImage(summary, shape)
      .then(blob => {
        if (cancelled) return
        setDrawn({ period: summary.period, shape, blob, url: URL.createObjectURL(blob) })
      })
      .catch(() => { if (!cancelled) setError('画像を作れませんでした') })
    return () => { cancelled = true }
  }, [summary, shape, empty])

  // 見本の画像の URL は、次の画像に替わったとき（または閉じたとき）に取り消す。描き直しの間は今の画像を出したままにする
  const drawnUrl = drawn?.url
  useEffect(() => {
    if (!drawnUrl) return
    return () => URL.revokeObjectURL(drawnUrl)
  }, [drawnUrl])

  useEffect(() => {
    const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [onClose])

  const handleShare = async () => {
    if (!image) return
    setError(null)
    setBusy(true)
    try {
      await shareImage({ blob: image.blob, text: shareText(summary), fileName: `pomoread-${toLocalDate(now)}${shape === 'landscape' ? '-wide' : ''}.png` })
    } catch {
      setError('共有できませんでした。もう一度お試しください')
    } finally {
      setBusy(false)
    }
  }

  return createPortal(
    <div className="confirm-overlay" onClick={onClose}>
      <div ref={sheetRef} tabIndex={-1} className="share-sheet" role="dialog" aria-modal="true" aria-label="ふり返りを共有" onClick={e => e.stopPropagation()}>
        <div className="share-sheet-head">
          <h2>ふり返りを共有</h2>
          <button className="share-close" aria-label="閉じる" onClick={onClose}><IconX size={18} /></button>
        </div>
        <div className="share-period" role="group" aria-label="期間">
          {PERIODS.map(p => (
            <button key={p} className={p === period ? 'active' : ''} aria-pressed={p === period} onClick={() => { setPeriod(p); setError(null) }}>
              {PERIOD_LABEL[p]}
            </button>
          ))}
        </div>
        <div className="share-period share-shape" role="group" aria-label="画像の形">
          {(['portrait', 'landscape'] as const).map(v => (
            <button key={v} className={v === shape ? 'active' : ''} aria-pressed={v === shape} onClick={() => { setShape(v); setError(null) }}>
              {v === 'portrait' ? '縦長' : '横長（X 向け）'}
            </button>
          ))}
        </div>
        <div className="share-numbers">
          <span className="share-total">{formatMinutes(summary.totalMin)}</span>
          <span className="share-sub">{summary.rangeText}・{summary.sessionCount}回</span>
        </div>
        <div className={`share-preview${shape === 'landscape' ? ' wide' : ''}`}>
          {empty
            ? <p className="share-empty">この期間の記録はまだありません</p>
            : image && <img src={image.url} alt="共有する画像の見本" />}
        </div>
        {error && <p className="share-error" role="alert">{error}</p>}
        <button className="btn-primary share-go" disabled={empty || !image || busy} onClick={() => { void handleShare() }}>
          <IconShare size={16} />共有する
        </button>
      </div>
    </div>,
    document.body,
  )
}
