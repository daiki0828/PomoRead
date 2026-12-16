import { useEffect, useRef, useState } from 'react'
import type { Book, Session } from '../types'
import { buildWidgetState, type TimerSnapshot } from '../lib/widgetState'
import { isNativeApp, writeWidgetState } from '../lib/native'
import { toLocalDate } from '../lib/format'

interface Options {
  loggedIn: boolean
  /** 今の利用者の本棚をサーバーから読めたか（読めていない間は、前の値を残す） */
  ready: boolean
  books: Book[]
  sessions: Session[]
  /** タイマーの様子。まだ届いていなければ null（止まっているものとして書く） */
  snapshot: TimerSnapshot | null
}

const IDLE: TimerSnapshot = { phase: 'focus', running: false, endAt: null, pausedLeftMs: null, selectedBookId: null, dailyGoal: 0, totalMs: 25 * 60 * 1000 }

/**
 * ホーム画面のウィジェット（Issue #320）に、今日の回数・目標・前の本・タイマーの様子を書く。
 * 中身が前と同じなら書かない。ログアウトしたら消す。裏から戻ったときは日付を見直す
 */
export function useWidgetSync({ loggedIn, ready, books, sessions, snapshot }: Options): void {
  const [today, setToday] = useState(toLocalDate)
  const lastRef = useRef<string | null>(null)

  useEffect(() => {
    if (!loggedIn) {
      if (lastRef.current === 'null') return
      lastRef.current = 'null'
      void writeWidgetState(null)
      return
    }
    if (!ready) return
    const state = buildWidgetState(snapshot ?? IDLE, books, sessions, today)
    const json = JSON.stringify(state)
    if (json === lastRef.current) return
    lastRef.current = json
    void writeWidgetState(state)
  }, [loggedIn, ready, books, sessions, snapshot, today])

  // 裏から戻ったとき、日付が変わっていれば書き直す
  useEffect(() => {
    if (!isNativeApp()) return
    let handle: { remove: () => void } | null = null
    let cleanedUp = false
    import('@capacitor/app').then(({ App }) =>
      App.addListener('appStateChange', ({ isActive }: { isActive: boolean }) => { if (isActive) setToday(toLocalDate()) }),
    ).then(h => {
      handle = h
      if (cleanedUp) h.remove()
    }).catch(() => {})
    return () => {
      cleanedUp = true
      handle?.remove()
    }
  }, [])
}
