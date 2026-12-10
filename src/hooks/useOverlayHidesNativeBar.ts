// 画面全体に重なる表示が出ている間は、本物のタブバーを隠す（Issue #202）。
// iOS の画面の出し方（下からせり上がる画面はタブバーを覆う）にならう。チュートリアルは含めない
import { useEffect } from 'react'
import { NativeTabBar } from '../lib/nativeTabBar'

export const OVERLAY_SELECTOR = '.app-splash, .auth-overlay, .confirm-overlay, .help-overlay, .feedback-overlay'

export function useOverlayHidesNativeBar(active: boolean): void {
  useEffect(() => {
    if (!active) return
    let last: boolean | null = null
    const sync = () => {
      const visible = document.querySelector(OVERLAY_SELECTOR) === null
      if (visible === last) return
      last = visible
      // 失敗したら、次の変化のときにもう一度送る
      NativeTabBar.setVisible({ visible }).catch(() => { last = null })
    }
    sync()
    const observer = new MutationObserver(sync)
    observer.observe(document.body, { childList: true, subtree: true })
    return () => observer.disconnect()
  }, [active])
}
