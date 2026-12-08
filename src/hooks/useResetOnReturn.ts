import { useEffect, useRef } from 'react'

/**
 * Google・Apple のログインの画面などから戻ったときに、実行中の表示が残らないようにする（Issue #165）。
 * 実行中にアプリ（タブ）が裏に回り、表に戻ってから delayMs たっても終わっていなければ onReturn を呼ぶ。
 * 戻った直後は、ログインの結果がまだ届いていないことがあるので、少し待つ。
 */
export function useResetOnReturn(active: boolean, onReturn: () => void, delayMs = 3000) {
  const onReturnRef = useRef(onReturn)
  useEffect(() => { onReturnRef.current = onReturn }, [onReturn])

  useEffect(() => {
    if (!active) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return
      clearTimeout(timer)
      timer = setTimeout(() => onReturnRef.current(), delayMs)
    }
    // ブラウザの「戻る」で、前の画面が保存されたまま表示されたとき
    const onPageShow = (e: PageTransitionEvent) => { if (e.persisted) onVisible() }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('pageshow', onPageShow)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('pageshow', onPageShow)
    }
  }, [active, delayMs])
}
