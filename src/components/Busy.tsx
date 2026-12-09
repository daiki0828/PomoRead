import type { ReactNode } from 'react'
import { useSlow } from '../hooks/useSlow'

export const SLOW_TEXT = '時間がかかっています…'

/**
 * 小さな回る印。動きを減らす設定の人には止まって見える（文字で伝える）
 * size を省くと、まわりの文字の大きさに合わせる（BusyLabel の中では文字のベースラインにそろう）
 */
export function Spinner({ size }: { size?: number }) {
  return <span className="spinner" style={size ? { width: size, height: size } : undefined} aria-hidden="true" />
}

interface BusyLabelProps {
  busy: boolean
  /** 実行中の文字（例: 送信中...） */
  busyText: string
  /** ふだんの中身 */
  children: ReactNode
  /** この時間がたっても終わらなければ「時間がかかっています…」にする */
  slowAfter?: number
}

/** ボタンの中身。実行中は回る印と文字を出し、長引いたら文字を変える */
export function BusyLabel({ busy, busyText, children, slowAfter = 5000 }: BusyLabelProps) {
  const slow = useSlow(busy, slowAfter)
  if (!busy) return <>{children}</>
  return (
    <span className="busy-label" role="status" aria-live="polite">
      <Spinner />
      <span>{slow ? SLOW_TEXT : busyText}</span>
    </span>
  )
}
