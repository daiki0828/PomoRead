import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { IconBook, IconFlame, IconShare } from '@tabler/icons-react'
import { celebrationText, type Celebration } from '../lib/celebrations'
import { formatMinutes } from '../lib/shareStats'
import { drawCelebrationImage } from '../lib/shareImage'
import { shareImage } from '../lib/native'

interface Props {
  celebration: Celebration
  onClose: () => void
}

export default function CelebrationModal({ celebration: c, onClose }: Props) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // 画像は開いたときに描いておく。Web の共有は「押した直後」でないと拒まれるので、押してから描くと間に合わないことがある
  const [image, setImage] = useState<Blob | null>(null)

  useEffect(() => {
    let cancelled = false
    drawCelebrationImage(c)
      .then(blob => { if (!cancelled) setImage(blob) })
      .catch(() => { if (!cancelled) setError('画像を作れませんでした') })
    return () => { cancelled = true }
  }, [c])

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
      await shareImage({ blob: image, text: celebrationText(c), fileName: 'pomoread-celebration.png' })
    } catch {
      setError('共有できませんでした。もう一度お試しください')
    } finally {
      setBusy(false)
    }
  }

  const title = c.kind === 'book' ? '読了おめでとうございます' : `${c.days}日連続！`
  return createPortal(
    <div className="confirm-overlay" onClick={onClose}>
      <div className="confirm-dialog celebration" role="dialog" aria-modal="true" aria-label={title} onClick={e => e.stopPropagation()}>
        <div className="celebration-icon">{c.kind === 'book' ? <IconBook size={30} /> : <IconFlame size={30} />}</div>
        <h2 className="celebration-title">{title}</h2>
        {c.kind === 'book' ? (
          <>
            <p className="celebration-main">『{c.title}』を読了しました</p>
            <p className="celebration-sub">集中した時間 {formatMinutes(c.totalMin)}・{c.sessionCount}回</p>
          </>
        ) : (
          <p className="celebration-main">{c.days}日連続で読書しています</p>
        )}
        {error && <p className="share-error" role="alert">{error}</p>}
        <div className="confirm-actions">
          <button className="confirm-cancel-btn" onClick={onClose}>閉じる</button>
          <button className="btn-primary celebration-share" disabled={busy || !image} onClick={() => { void handleShare() }}>
            <IconShare size={16} />共有する
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
