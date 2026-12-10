// 本物のタブバーを使うかを決め、使うときは Web の画面の状態をそろえる（Issue #202）
import { useCallback, useEffect, useRef, useState } from 'react'
import { fetchNativeTabBarFlag } from '../lib/appFlags'
import { NativeTabBar, isNativeTabBarAvailable, type NativeTabBarState } from '../lib/nativeTabBar'
import type { Tab } from '../components/TabBar'
import { haptic } from '../lib/native'

const HEIGHT_VAR = '--native-tab-bar-height'
const TABS: readonly Tab[] = ['timer', 'bookshelf', 'stats', 'settings', 'admin']

const setHeight = (height: number) => document.documentElement.style.setProperty(HEIGHT_VAR, `${height}px`)
const clearHeight = () => document.documentElement.style.removeProperty(HEIGHT_VAR)

/** タイマー中の本棚・統計、管理者でない人の管理、知らない名前は選べない（iPhone 側でも押せなくしてある） */
function canSelect(tab: Tab, s: NativeTabBarState): boolean {
  if (!TABS.includes(tab)) return false
  if (s.timerRunning && (tab === 'bookshelf' || tab === 'stats')) return false
  if (tab === 'admin' && !s.isAdmin) return false
  return true
}

/**
 * スイッチ（Supabase）と iPhone 側の両方が「使える」ときだけ active になる。
 * 途中で失敗したら active を false に戻し、本物のタブバーを隠して Web の帯を出す（タブが 1 つもない状態にしない）
 */
export function useNativeTabBar(state: NativeTabBarState, onSelect: (tab: Tab) => void): { active: boolean } {
  const [active, setActive] = useState(false)
  const stateRef = useRef(state)
  const onSelectRef = useRef(onSelect)
  useEffect(() => {
    stateRef.current = state
    onSelectRef.current = onSelect
  })

  // 本物のタブバーをやめて、Web の帯に戻す
  const deactivate = useCallback(() => {
    clearHeight()
    setActive(false)
    NativeTabBar.setVisible({ visible: false }).catch(() => {})
  }, [])

  // 起動時に 1 回だけ、使うかどうかを決める。iPhone でなければスイッチを読みに行かない
  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        if (!(await isNativeTabBarAvailable()) || cancelled) return
        if (!(await fetchNativeTabBarFlag()) || cancelled) return
        const { height } = await NativeTabBar.getHeight()
        if (cancelled) return
        setHeight(height)
        setActive(true)
      } catch {
        if (!cancelled) clearHeight()
      }
    })()
    return () => {
      cancelled = true
      clearHeight()
    }
  }, [])

  // 使い始めたら押せる状態にする（チュートリアルの途中で画面が読み込み直されて、押せないまま残らないように）。
  // 押されたタブを受け取る。受け取れないときは Web の帯に戻す
  useEffect(() => {
    if (!active) return
    NativeTabBar.setInteractive({ interactive: true }).catch(() => {})
    let handle: { remove(): Promise<void> } | null = null
    let removed = false
    NativeTabBar.addListener('tabSelected', ({ tab }) => {
      const s = stateRef.current
      if (canSelect(tab, s)) {
        if (tab !== s.tab) haptic('selection')
        onSelectRef.current(tab)
      } else {
        // iPhone 側は押したタブを選んだ状態にしているので、今のタブに戻す
        NativeTabBar.setState({ tab: s.tab, timerRunning: s.timerRunning, isAdmin: s.isAdmin, feedbackUnread: s.feedbackUnread, theme: s.theme }).catch(() => {})
      }
    }).then(h => {
      if (removed) void h.remove()
      else handle = h
    }).catch(() => {
      if (!removed) deactivate()
    })
    return () => {
      removed = true
      if (handle) void handle.remove()
    }
  }, [active, deactivate])

  // 画面の大きさが変わったら（向き・iPad の画面分割）、タブバーの高さを測り直す
  useEffect(() => {
    if (!active) return
    const remeasure = () => {
      NativeTabBar.getHeight().then(({ height }) => setHeight(height)).catch(() => {})
    }
    window.addEventListener('resize', remeasure)
    window.addEventListener('orientationchange', remeasure)
    return () => {
      window.removeEventListener('resize', remeasure)
      window.removeEventListener('orientationchange', remeasure)
    }
  }, [active])

  // 状態が変わるたびに送る
  const { tab, timerRunning, isAdmin, feedbackUnread, theme } = state
  useEffect(() => {
    if (!active) return
    NativeTabBar.setState({ tab, timerRunning, isAdmin, feedbackUnread, theme }).catch(deactivate)
  }, [active, tab, timerRunning, isAdmin, feedbackUnread, theme, deactivate])

  return { active }
}
