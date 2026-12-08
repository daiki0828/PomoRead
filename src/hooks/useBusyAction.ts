import { useCallback, useRef, useState } from 'react'
import { withTimeout, errorText, TIMEOUT_MS } from '../lib/withTimeout'

/**
 * ボタンで始める操作の「実行中」と「失敗」をまとめて扱う（Issue #165）。
 * key で、どのボタンの操作かを区別する（同じ一覧の中の、押したボタンだけに印を出すため）。
 */
export function useBusyAction() {
  const [busyKey, setBusyKey] = useState<string | null>(null)
  const [error, setError] = useState<{ key: string; message: string } | null>(null)
  const running = useRef(false)

  const run = useCallback(async (key: string, fn: () => Promise<unknown>, ms = TIMEOUT_MS): Promise<boolean> => {
    if (running.current) return false
    running.current = true
    setBusyKey(key)
    setError(null)
    try {
      await withTimeout(fn(), ms)
      return true
    } catch (e) {
      setError({ key, message: errorText(e) })
      return false
    } finally {
      running.current = false
      setBusyKey(null)
    }
  }, [])

  const errorFor = (key: string) => (error?.key === key ? error.message : null)
  const clearError = useCallback(() => setError(null), [])

  return { busyKey, isBusy: (key: string) => busyKey === key, run, errorFor, clearError }
}
