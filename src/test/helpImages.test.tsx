import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'

vi.mock('../auth/AuthContext', () => ({ useAuth: () => ({ user: null }) }))
vi.mock('../lib/db', () => ({ addSuggestBook: vi.fn(() => Promise.resolve()) }))
vi.mock('../lib/native', () => ({
  nativeConfirm: vi.fn(), haptic: vi.fn(), setKeepAwake: vi.fn(() => Promise.resolve()),
}))

import TimerTab from '../components/TimerTab'
import BookshelfTab from '../components/BookshelfTab'
import StatsTab from '../components/StatsTab'

// 使い方の説明を 1 つずつ開き、どれにも画像があることを確かめる（Issue #363）
function expectEveryItemHasImage() {
  const items = Array.from(document.querySelectorAll('.help-sidebar-item'))
  expect(items.length).toBeGreaterThan(0)
  const missing: string[] = []
  for (const item of items) {
    fireEvent.click(item)
    const ill = document.querySelector('.help-illustration')
    if (!ill || ill.childElementCount === 0) missing.push(item.textContent ?? '')
  }
  expect(missing).toEqual([])
}

describe('使い方の説明には、どれも画像がある', () => {
  it('タイマー', () => {
    render(<TimerTab books={[]} sessions={[]} onSessionComplete={vi.fn()} onStatusChange={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: /使い方/ }))
    expectEveryItemHasImage()
  })

  it('本棚', () => {
    render(<BookshelfTab books={[]} notes={[]} onAdd={vi.fn()} onUpdate={vi.fn()} onDelete={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: /使い方/ }))
    expectEveryItemHasImage()
  })

  it('統計', () => {
    render(<StatsTab books={[]} sessions={[]} />)
    fireEvent.click(screen.getByRole('button', { name: /使い方/ }))
    expectEveryItemHasImage()
  })
})
