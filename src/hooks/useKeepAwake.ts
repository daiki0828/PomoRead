import { useEffect, useState } from 'react'
import { setKeepAwake } from '../lib/native'
import { isKeepAwakeEnabled, onKeepAwakeEnabledChange } from '../lib/keepAwake'

/** active の間（タイマーが動いている間）、設定がオンなら画面を消さない。外れたらふだんどおりに戻す */
export function useKeepAwake(active: boolean): void {
  const [enabled, setEnabled] = useState(isKeepAwakeEnabled)
  useEffect(() => onKeepAwakeEnabledChange(setEnabled), [])
  const on = active && enabled
  useEffect(() => {
    if (!on) return
    void setKeepAwake(true)
    return () => { void setKeepAwake(false) }
  }, [on])
}
