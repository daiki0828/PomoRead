import type { Session } from '../types'
import { toLocalDate, parseLocalDate } from './format'

/** 連続日数。current は今日から過去へ途切れずに記録がある日数、best はいちばん長かった日数。today を省くと今日 */
export function calcStreak(sessions: Session[], today: Date = new Date()): { current: number; best: number } {
  if (sessions.length === 0) return { current: 0, best: 0 }
  const dates = new Set(sessions.map(s => s.date))

  let current = 0
  const todayBase = new Date(today)
  todayBase.setHours(0, 0, 0, 0)
  for (let i = 0; ; i++) {
    const d = new Date(todayBase)
    d.setDate(todayBase.getDate() - i)
    if (dates.has(toLocalDate(d))) {
      current++
    } else {
      break
    }
  }

  const sorted = Array.from(dates).sort()
  let best = 0
  let run = 0
  for (let i = 0; i < sorted.length; i++) {
    if (i === 0) {
      run = 1
    } else {
      const prev = parseLocalDate(sorted[i - 1])
      prev.setDate(prev.getDate() + 1)
      run = toLocalDate(prev) === sorted[i] ? run + 1 : 1
    }
    if (run > best) best = run
  }
  return { current, best }
}
