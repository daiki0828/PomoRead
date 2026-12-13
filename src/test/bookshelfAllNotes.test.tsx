import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, within, act } from '@testing-library/react'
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

describe('詳しい画面から戻ったとき（Issue #230 のレビュー）', () => {
  it('探した言葉と絞り込みが残っている', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const other: ReadingNote = { ...note, id: 'n2', body: 'ほかのメモ #名言' }
    render(<BookshelfTab books={[book]} notes={[note, other]} onAdd={vi.fn()} onUpdate={vi.fn()} onDelete={vi.fn()} />)
    fireEvent.click(switcher().getByRole('button', { name: 'メモ' }))
    fireEvent.change(screen.getByRole('searchbox', { name: 'メモを探す' }), { target: { value: '海' } })
    act(() => { vi.advanceTimersByTime(200) })
    expect(screen.queryByText(/ほかのメモ/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '白鯨（上）' }))
    fireEvent.click(screen.getByRole('button', { name: '本棚' }))
    expect(screen.getByRole('searchbox', { name: 'メモを探す' })).toHaveValue('海')
    // 探した言葉に色が付いて文字が分かれるので、カードの中身で確かめる
    const cards = document.querySelectorAll('.all-note')
    expect(cards).toHaveLength(1)
    expect(cards[0].textContent).toContain('海の話のメモ')
    expect(screen.queryByText(/ほかのメモ/)).toBeNull()
    vi.useRealTimers()
  })
})
