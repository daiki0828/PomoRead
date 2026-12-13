import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, within } from '@testing-library/react'
import type { Book, ReadingNote } from '../types'

vi.mock('../auth/AuthContext', () => ({ useAuth: () => ({ user: null }) }))
vi.mock('../lib/db', () => ({ addSuggestBook: vi.fn(() => Promise.resolve()) }))
vi.mock('../lib/native', () => ({ nativeConfirm: vi.fn(), haptic: vi.fn() }))

import BookshelfTab from '../components/BookshelfTab'

const book: Book = {
  id: 'b1', title: '白鯨（上）', author: 'メルヴィル', totalPages: 300, currentPage: 0,
  genre: 'その他', status: 'reading', sessions: 3, createdAt: '2026-12-01T00:00:00Z',
} as Book
const note: ReadingNote = { id: 'n1', bookId: 'b1', body: '海の話のメモ', createdAt: '2026-12-10T03:00:00Z', updatedAt: '2026-12-10T03:00:00Z' }

const setup = () => render(<BookshelfTab books={[book]} notes={[note]} onAdd={vi.fn()} onUpdate={vi.fn()} onDelete={vi.fn()} />)
const switcher = () => within(screen.getByRole('group', { name: '表示の切り替え' }))

describe('本棚の「本｜メモ」の切り替え（Issue #230）', () => {
  it('はじめは本の一覧で、メモを押すとすべてのメモが出る', () => {
    setup()
    expect(switcher().getByRole('button', { name: '本' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: '『白鯨（上）』を開く' })).toBeInTheDocument()
    expect(screen.queryByText('海の話のメモ')).toBeNull()
    fireEvent.click(switcher().getByRole('button', { name: 'メモ' }))
    expect(switcher().getByRole('button', { name: 'メモ' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText('海の話のメモ')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '『白鯨（上）』を開く' })).toBeNull()
  })

  it('メモの本の名前を押すと本の詳しい画面が開き、戻るとメモの一覧に戻る', () => {
    setup()
    fireEvent.click(switcher().getByRole('button', { name: 'メモ' }))
    fireEvent.click(screen.getByRole('button', { name: '白鯨（上）' }))
    expect(screen.getByRole('heading', { level: 2, name: '白鯨（上）' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '本棚' }))
    expect(screen.getByText('海の話のメモ')).toBeInTheDocument()
    expect(switcher().getByRole('button', { name: 'メモ' })).toHaveAttribute('aria-pressed', 'true')
  })
})
