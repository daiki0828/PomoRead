import { useEffect, useState } from 'react'

/** 実行中のまま決まった時間がたったら true を返す（「時間がかかっています」の表示に使う） */
export function useSlow(active: boolean, ms = 5000): boolean {
  const [slowSince, setSlowSince] = useState<boolean>(false)
  useEffect(() => {
    if (!active) return
    const t = setTimeout(() => setSlowSince(true), ms)
    return () => { clearTimeout(t); setSlowSince(false) }
  }, [active, ms])
  return active && slowSince
}
