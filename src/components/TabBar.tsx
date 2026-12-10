import { useLayoutEffect, useRef, useState, useEffect } from 'react'
import { IconClock, IconBooks, IconChartBar, IconSettings, IconShield } from '@tabler/icons-react'
import { haptic } from '../lib/native'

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
  // 別のタブに移るときだけ、軽く振動させる（アプリのみ）
  const select = (t: Tab) => {
    if (t !== tab) haptic('selection')
    onChange(t)
  }
  // 選んでいるタブは、アイコンの線を太くして目立たせる
  const sw = (t: Tab) => (tab === t ? 2.3 : 1.7)

  // 選んでいるタブの印（ガラスのレンズ）。1 つだけ置いて、選んだタブの位置へ滑らせる
  const navRef = useRef<HTMLElement>(null)
  const [lens, setLens] = useState<{ left: number; width: number } | null>(null)
  const [moving, setMoving] = useState(false)
  const firstRef = useRef(true)

  useLayoutEffect(() => {
    const measure = () => {
      const btn = navRef.current?.querySelector<HTMLElement>('.tab-btn.active')
      if (btn) setLens({ left: btn.offsetLeft, width: btn.offsetWidth })
    }
    // 画面上のボタンの位置（DOM）を読んで合わせるため、effect の中で更新する
    // oxlint-disable-next-line react/set-state-in-effect
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [tab, isAdmin])

  // 切り替えている間だけ、レンズを少しふくらませる（最初に開いたときは動かさない）
  useEffect(() => {
    if (firstRef.current) { firstRef.current = false; return }
    // oxlint-disable-next-line react/set-state-in-effect
    setMoving(true)
    const id = setTimeout(() => setMoving(false), 400)
    return () => clearTimeout(id)
  }, [tab])

  return (
    <nav className="tab-nav" ref={navRef}>
      <span
        className={`tab-indicator${moving ? ' moving' : ''}`}
        aria-hidden="true"
        style={lens ? { translate: `${lens.left}px`, width: `${lens.width}px` } : { opacity: 0 }}
      />
      <button data-tab="timer" className={cls('timer')} onClick={() => select('timer')}>
        <IconClock size={24} stroke={sw('timer')} />
        <span className="tab-label">タイマー</span>
      </button>
      <button
        className={cls('bookshelf', lockedCls)}
        data-tab="bookshelf"
        onClick={() => { if (!timerRunning) select('bookshelf') }}
        disabled={timerRunning}
        title={timerRunning ? LOCKED_TITLE : undefined}
      >
        <IconBooks size={24} stroke={sw('bookshelf')} />
        <span className="tab-label">本棚</span>
      </button>
      <button
        className={cls('stats', lockedCls)}
        data-tab="stats"
        onClick={() => { if (!timerRunning) select('stats') }}
        disabled={timerRunning}
        title={timerRunning ? LOCKED_TITLE : undefined}
      >
        <IconChartBar size={24} stroke={sw('stats')} />
        <span className="tab-label">統計</span>
      </button>
      {isAdmin && (
        <button data-tab="admin" className={cls('admin', ' admin-tab-btn')} onClick={() => select('admin')}>
          <IconShield size={24} stroke={sw('admin')} />
          <span className="tab-label">管理</span>
          {feedbackUnread > 0 && (
            <span className="tab-badge" aria-label={`未読のフィードバック ${feedbackUnread} 件`}>{feedbackUnread}</span>
          )}
        </button>
      )}
      <button data-tab="settings" className={cls('settings')} onClick={() => select('settings')}>
        <IconSettings size={24} stroke={sw('settings')} />
        <span className="tab-label">設定</span>
      </button>
    </nav>
  )
}
