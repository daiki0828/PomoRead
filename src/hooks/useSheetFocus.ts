import { useEffect, type RefObject } from 'react'

/**
 * シート（確かめる画面など）を開いたら、フォーカスをシートの中に移し、閉じたら開く前の場所（開いたボタン）に戻す（#276）。
 * シートの外側の要素には tabIndex={-1} を付けて、フォーカスを受けられるようにしておく
 */
export function useSheetFocus(ref: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null
    ref.current?.focus()
    return () => {
      // 閉じたあとに開いたボタンが描き直されていても、同じ要素が残っていれば戻す
      if (before && before.isConnected) before.focus()
    }
  }, [ref])
}
