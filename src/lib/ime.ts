import type { KeyboardEvent } from 'react'

/**
 * 日本語などの変換中のキーか（変換を確定する Enter を含む）。
 * Firefox は変換中に isComposing の付いたキーを、Safari は確定の直後に keyCode 229 のキーを送るので、両方を見る。
 * これを無視しないと、変換を確定しただけで本が追加されてしまう。
 */
export function isImeKey(e: KeyboardEvent): boolean {
  return e.nativeEvent.isComposing || e.keyCode === 229
}
