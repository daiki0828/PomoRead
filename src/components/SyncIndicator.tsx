import { useEffect, useState } from 'react'
import { IconCloudCheck, IconCloudOff, IconRefresh, IconUser } from '@tabler/icons-react'
import type { SyncState } from '../App'
import { Spinner } from './Busy'

interface Props {
  state: SyncState
  isLoggedIn: boolean
  /** オフラインのときに押すと、読み込み直す */
  onRetry?: () => void
}

const LABELS: Record<SyncState, string> = {
  idle: '',
  syncing: '同期中',
  synced: '同期済み',
  offline: 'オフライン',
}

// 同期が終わってから「同期済み」の文字を消すまでの時間（印は残す）
const SYNCED_LABEL_MS = 2500

export default function SyncIndicator({ state, isLoggedIn, onRetry }: Props) {
  const [labelHidden, setLabelHidden] = useState(false)

  useEffect(() => {
    if (state !== 'synced') return
    const t = setTimeout(() => setLabelHidden(true), SYNCED_LABEL_MS)
    return () => { clearTimeout(t); setLabelHidden(false) }
  }, [state])

  if (!isLoggedIn) {
    return (
      <div className="sync-indicator offline" title="未ログイン（ローカル保存）">
        <IconUser size={14} />
        <span>未ログイン</span>
      </div>
    )
  }

  if (state === 'idle') return null

  if (state === 'offline' && onRetry) {
    return (
      <button
        type="button"
        className="sync-indicator offline sync-retry"
        onClick={onRetry}
        title="通信できませんでした。押すと再読み込みします"
        aria-label="オフライン。押すと再読み込みします"
      >
        <IconCloudOff size={14} />
        <span>オフライン</span>
        <IconRefresh size={13} />
      </button>
    )
  }

  return (
    <div className={`sync-indicator ${state}`} title={LABELS[state]} role="status">
      {state === 'syncing' && <Spinner size={12} />}
      {state === 'synced' && <IconCloudCheck size={14} className="pop-in" />}
      {state === 'offline' && <IconCloudOff size={14} />}
      {!(state === 'synced' && labelHidden) && <span className="sync-label">{LABELS[state]}</span>}
    </div>
  )
}
