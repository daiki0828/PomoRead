import { useCallback, useState } from 'react'
import type { Book, Session } from '../types'
import { bookDoneCelebration, goalCelebration, streakCelebration, markCelebrated, type Celebration } from '../lib/celebrations'
import { loadTimerDurations } from '../lib/timerSettings'

/** 読了・連続日数の節目・今日の目標のお祝いを、起きた順に 1 つずつ出すための待ち行列 */
export function useCelebrations() {
  const [queue, setQueue] = useState<Celebration[]>([])

  const push = useCallback((c: Celebration | null) => {
    if (!c) return
    // 並べた時点で「出した」と記録する。同じお祝いが二重に並ぶのを防ぐため
    markCelebrated(c)
    setQueue(q => [...q, c])
  }, [])

  /** 本を書き換えたとき。prev がない（新しく足した本）は対象にしない */
  const bookChanged = useCallback((prev: Book | undefined, next: Book, sessions: Session[]) => {
    if (prev) push(bookDoneCelebration(prev, next, sessions))
  }, [push])

  const sessionAdded = useCallback((before: Session[], session: Session) => {
    push(streakCelebration(before, session))
    // 目標は、この端末に覚えている今日の目標で判定する（#224）
    push(goalCelebration(before, session, loadTimerDurations().dailyGoal))
  }, [push])

  const dismiss = useCallback(() => setQueue(q => q.slice(1)), [])

  return { current: queue[0] ?? null, bookChanged, sessionAdded, dismiss }
}
