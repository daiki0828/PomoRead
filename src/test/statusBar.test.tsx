import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook } from '@testing-library/react'
import type { Theme } from '../App'

const setStatusBarStyle = vi.hoisted(() => vi.fn())
vi.mock('../lib/native', () => ({ setStatusBarStyle }))

import { useStatusBarStyle } from '../hooks/useStatusBarStyle'

beforeEach(() => setStatusBarStyle.mockReset())

// iPhone 本体の明るさではなく、アプリの明るさの設定に、ステータスバーの文字の色を合わせる（Issue #207）
describe('useStatusBarStyle', () => {
  it('テーマが light なら setStatusBarStyle("light")、dark なら "dark"、system なら "system"', () => {
    for (const t of ['light', 'dark', 'system'] as Theme[]) {
      setStatusBarStyle.mockReset()
      renderHook(() => useStatusBarStyle(t))
      expect(setStatusBarStyle).toHaveBeenCalledWith(t)
    }
  })
  it('テーマを変えるたびに呼び直す', () => {
    const { rerender } = renderHook(({ t }: { t: Theme }) => useStatusBarStyle(t), { initialProps: { t: 'light' as Theme } })
    rerender({ t: 'dark' })
    expect(setStatusBarStyle.mock.calls.map(c => c[0])).toEqual(['light', 'dark'])
  })
})
