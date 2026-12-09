import { IconClock, IconBooks, IconChartBar, IconSettings, IconShield } from '@tabler/icons-react'
import type { Tab } from './TabBar'

interface Props {
  tab: Tab
  onChange: (tab: Tab) => void
  timerRunning: boolean
  isAdmin: boolean
  feedbackUnread: number
}

const LOCKED_TITLE = 'タイマー動作中は移動できません'

// ブラウザで開いたときの、画面の上のタブ。iPhone・iPad のアプリでは、画面の下のタブ（TabBar）を使う
export default function TopTabNav({ tab, onChange, timerRunning, isAdmin, feedbackUnread }: Props) {
  const cls = (t: Tab, extra = '') => `top-nav-btn${extra}${tab === t ? ' active' : ''}`
  const lockedCls = timerRunning ? ' top-nav-btn-locked' : ''

  return (
    <nav className="top-nav">
      <button className={cls('timer')} data-tab="timer" onClick={() => onChange('timer')}>
        <IconClock size={18} />
        タイマー
      </button>
      <button
        className={cls('bookshelf', lockedCls)}
        data-tab="bookshelf"
        onClick={() => { if (!timerRunning) onChange('bookshelf') }}
        disabled={timerRunning}
        title={timerRunning ? LOCKED_TITLE : undefined}
      >
        <IconBooks size={18} />
        本棚
      </button>
      <button
        className={cls('stats', lockedCls)}
        data-tab="stats"
        onClick={() => { if (!timerRunning) onChange('stats') }}
        disabled={timerRunning}
        title={timerRunning ? LOCKED_TITLE : undefined}
      >
        <IconChartBar size={18} />
        統計
      </button>
      <div className="top-nav-right">
        {isAdmin && (
          <button className={cls('admin', ' top-nav-admin')} data-tab="admin" onClick={() => onChange('admin')}>
            <IconShield size={18} />
            管理
            {feedbackUnread > 0 && (
              <span className="top-nav-badge" aria-label={`未読のフィードバック ${feedbackUnread} 件`}>{feedbackUnread}</span>
            )}
          </button>
        )}
        <button className={cls('settings')} data-tab="settings" onClick={() => onChange('settings')}>
          <IconSettings size={18} />
          設定
        </button>
      </div>
    </nav>
  )
}
