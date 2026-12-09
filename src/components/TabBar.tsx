import { IconClock, IconBooks, IconChartBar, IconSettings, IconShield } from '@tabler/icons-react'

export type Tab = 'timer' | 'bookshelf' | 'stats' | 'settings' | 'admin'

interface Props {
  tab: Tab
  onChange: (tab: Tab) => void
  timerRunning: boolean
  isAdmin: boolean
  feedbackUnread: number
}

const LOCKED_TITLE = 'タイマー動作中は移動できません'

// 画面の下に固定するタブの帯。親指で届きやすいように、設定や管理も含めてすべてここに並べる
export default function TabBar({ tab, onChange, timerRunning, isAdmin, feedbackUnread }: Props) {
  const cls = (t: Tab, extra = '') => `tab-btn${extra}${tab === t ? ' active' : ''}`
  const lockedCls = timerRunning ? ' tab-btn-locked' : ''
  // 選んでいるタブは、アイコンの線を太くして目立たせる
  const sw = (t: Tab) => (tab === t ? 2.3 : 1.7)

  return (
    <nav className="tab-nav">
      <button className={cls('timer')} onClick={() => onChange('timer')}>
        <IconClock size={24} stroke={sw('timer')} />
        <span className="tab-label">タイマー</span>
      </button>
      <button
        className={cls('bookshelf', lockedCls)}
        onClick={() => { if (!timerRunning) onChange('bookshelf') }}
        disabled={timerRunning}
        title={timerRunning ? LOCKED_TITLE : undefined}
      >
        <IconBooks size={24} stroke={sw('bookshelf')} />
        <span className="tab-label">本棚</span>
      </button>
      <button
        className={cls('stats', lockedCls)}
        onClick={() => { if (!timerRunning) onChange('stats') }}
        disabled={timerRunning}
        title={timerRunning ? LOCKED_TITLE : undefined}
      >
        <IconChartBar size={24} stroke={sw('stats')} />
        <span className="tab-label">統計</span>
      </button>
      {isAdmin && (
        <button className={cls('admin', ' admin-tab-btn')} onClick={() => onChange('admin')}>
          <IconShield size={24} stroke={sw('admin')} />
          <span className="tab-label">管理</span>
          {feedbackUnread > 0 && (
            <span className="tab-badge" aria-label={`未読のフィードバック ${feedbackUnread} 件`}>{feedbackUnread}</span>
          )}
        </button>
      )}
      <button className={cls('settings')} onClick={() => onChange('settings')}>
        <IconSettings size={24} stroke={sw('settings')} />
        <span className="tab-label">設定</span>
      </button>
    </nav>
  )
}
