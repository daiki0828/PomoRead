// 本物のタブバーを使うかを決め、使うときは Web の画面の状態をそろえる（Issue #202）
import { useEffect, useRef, useState } from 'react'
import { fetchNativeTabBarFlag } from '../lib/appFlags'
import { NativeTabBar, isNativeTabBarAvailable, type NativeTabBarState } from '../lib/nativeTabBar'
import type { Tab } from '../components/TabBar'

const HEIGHT_VAR = '--native-tab-bar-height'

const clearHeight = () => document.documentElement.style.removeProperty(HEIGHT_VAR)

/** タイマー中の本棚・統計、管理者でない人の管理は選べない（iPhone 側でも押せなくしてある） */
function canSelect(tab: Tab, s: NativeTabBarState): boolean {
  if (s.timerRunning && (tab === 'bookshelf' || tab === 'stats')) return false
  if (tab === 'admin' && !s.isAdmin) return false
  return true
}

/**
 * スイッチ（Supabase）と iPhone 側の両方が「使える」ときだけ active になる。
 * 途中で失敗したら active を false に戻し、Web の帯を出す（タブが 1 つもない状態にしない）
 */
export function useNativeTabBar(state: NativeTabBarState, onSelect: (tab: Tab) => void): { active: boolean } {
  const [active, setActive] = useState(false)
  const stateRef = useRef(state)
  const onSelectRef = useRef(onSelect)
  useEffect(() => {
    stateRef.current = state
    onSelectRef.current = onSelect
  })

  // 起動時に 1 回だけ、使うかどうかを決める
  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const [flag, available] = await Promise.all([fetchNativeTabBarFlag(), isNativeTabBarAvailable()])
        if (!flag || !available || cancelled) return
        const { height } = await NativeTabBar.getHeight()
        if (cancelled) return
        document.documentElement.style.setProperty(HEIGHT_VAR, `${height}px`)
        setActive(true)
      } catch {
        clearHeight()
      }
    })()
    return () => {
      cancelled = true
      clearHeight()
    }
  }, [])

  // 押されたタブを受け取る
  useEffect(() => {
    if (!active) return
    let handle: { remove(): Promise<void> } | null = null
    let removed = false
    void NativeTabBar.addListener('tabSelected', ({ tab }) => {
      if (canSelect(tab, stateRef.current)) onSelectRef.current(tab)
    }).then(h => {
      if (removed) void h.remove()
      else handle = h
    }).catch(() => {})
    return () => {
      removed = true
      if (handle) void handle.remove()
    }
  }, [active])

  // 状態が変わるたびに送る
  const { tab, timerRunning, isAdmin, feedbackUnread, theme } = state
  useEffect(() => {
    if (!active) return
    NativeTabBar.setState({ tab, timerRunning, isAdmin, feedbackUnread, theme }).catch(() => {
      clearHeight()
      setActive(false)
    })
  }, [active, tab, timerRunning, isAdmin, feedbackUnread, theme])

  return { active }
}
