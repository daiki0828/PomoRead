// アメリカなど UTC より遅れた時間帯の端末でも、連続日数を正しく数えるか。
// "YYYY-MM-DD" を new Date() に渡すと UTC の 0 時として読まれ、その時間帯では前の日の夕方になる。
// このファイルだけ、端末の時間帯をロサンゼルスにする（テストはファイルごとに別のプロセスで動く）
// （Node は TZ を書き換えた時点から、日付の計算に新しい時間帯を使う）
;(globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env.TZ = 'America/Los_Angeles'

import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import StatsTab from '../components/StatsTab'
import type { Session } from '../types'

function session(date: string, i: number): Session {
  return { id: `s${i}`, bookId: 'b1', bookTitle: 'A', date, duration: 25 }
}

function summary(label: string): string {
  const card = screen.getByText(label).closest('.summary-card') as HTMLElement
  return within(card).getByText((_, el) => el?.classList.contains('summary-value') ?? false).textContent ?? ''
}

afterEach(() => { vi.useRealTimers() })

describe('統計の画面: UTC より遅れた時間帯', () => {
  it('時間帯がロサンゼルスになっている', () => {
    expect(new Date(2026, 11, 9).getTimezoneOffset()).toBe(480)
  })

  it('ベスト連続: 11/1〜11/4 の 4 日続けて読んだら 4', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 9, 21, 0, 0))
    const sessions = ['2026-11-01', '2026-11-02', '2026-11-03', '2026-11-04'].map(session)
    render(<StatsTab books={[]} sessions={sessions} />)
    expect(summary('ベスト連続')).toBe('4')
  })
})

describe('parseLocalDate（UTC より遅れた時間帯）', () => {
  it('"YYYY-MM-DD" を、その日の端末の 0 時として読む', async () => {
    const { parseLocalDate, toLocalDate } = await import('../lib/format')
    const d = parseLocalDate('2026-11-01')
    expect(toLocalDate(d)).toBe('2026-11-01')
    expect(d.getHours()).toBe(0)
    expect(d.getDay()).toBe(0) // 2026-11-01 は日曜
  })
})
