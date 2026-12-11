import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { IconAlertTriangle } from '@tabler/icons-react'
import { BusyLabel } from './Busy'
import { withTimeout, errorText, TIMEOUT_MS } from '../lib/withTimeout'

interface Props {
  message: string
  confirmLabel?: string
  cancelLabel?: string
  danger?: boolean
  requireReason?: boolean
  /** Promise を返すと、終わるまで実行中の表示を出す。失敗したら閉じずに理由を出す */
  onConfirm: (reason: string) => void | Promise<void>
  onCancel: () => void
}

export default function ConfirmDialog({
  message,
  confirmLabel = '確認',
  cancelLabel = 'キャンセル',
  danger = false,
  requireReason = false,
  onConfirm,
  onCancel,
}: Props) {
  const [reason, setReason] = useState('')
  const messageId = useId()
  // 開いたら「キャンセル」にフォーカスを移す（読み上げでも、確認の画面にすぐ気づけるように）。理由の欄があるときはそちらを先にする
  const cancelRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!requireReason) cancelRef.current?.focus()
  }, [requireReason])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleConfirm = async () => {
    setError(null)
    const result = onConfirm(reason.trim())
    if (!result) return
    setBusy(true)
    try {
      await withTimeout(result, TIMEOUT_MS)
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onCancel()
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [onCancel, busy])

  const canConfirm = !requireReason || reason.trim().length > 0

  return createPortal(
    <div className="confirm-overlay" onClick={() => { if (!busy) onCancel() }}>
      <div className="confirm-dialog" role="alertdialog" aria-modal="true" aria-describedby={messageId} onClick={e => e.stopPropagation()}>
        <div className="confirm-icon">
          <IconAlertTriangle size={24} />
        </div>
        <p className="confirm-message" id={messageId}>{message}</p>
        {requireReason && (
          <div className="confirm-reason">
            <label className="confirm-reason-label">理由（必須）</label>
            <textarea
              className="confirm-reason-input"
              placeholder="変更理由を入力してください..."
              value={reason}
              onChange={e => setReason(e.target.value)}
              rows={3}
              autoFocus
            />
          </div>
        )}
        {error && <p className="confirm-error error-shake" role="alert">{error}</p>}
        <div className="confirm-actions">
          <button ref={cancelRef} className="confirm-cancel-btn" onClick={onCancel} disabled={busy}>{cancelLabel}</button>
          <button
            className={`confirm-ok-btn${danger ? ' danger' : ''}`}
            onClick={() => { void handleConfirm() }}
            disabled={!canConfirm || busy}
          >
            <BusyLabel busy={busy} busyText="実行中...">{confirmLabel}</BusyLabel>
          </button>
        </div>
      </div>
    </div>,
    document.body
  )
}
