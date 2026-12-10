import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, within } from '@testing-library/react'
import type { Book } from '../types'

vi.mock('../auth/AuthContext', () => ({ useAuth: () => ({ user: null }) }))
vi.mock('../lib/db', () => ({ addSuggestBook: vi.fn(() => Promise.resolve()) }))
const nativeConfirm = vi.hoisted(() => vi.fn())
vi.mock('../lib/native', () => ({ nativeConfirm, haptic: vi.fn() }))

import BookshelfTab from '../components/BookshelfTab'

const book: Book = {
  id: 'b1', title: '白鯨（上）', author: 'メルヴィル', totalPages: 300, currentPage: 0,
  genre: 'その他', status: 'reading', sessions: 3, createdAt: '2026-12-01T00:00:00Z',
} as Book

let onDelete: ReturnType<typeof vi.fn<(id: string) => void>>
beforeEach(() => {
  onDelete = vi.fn<(id: string) => void>()
  nativeConfirm.mockReset()
  render(<BookshelfTab books={[book]} onAdd={vi.fn()} onUpdate={vi.fn()} onDelete={onDelete} />)
})
const trash = () => fireEvent.click(screen.getByTitle('削除'))
const dialog = () => within(document.querySelector('.confirm-overlay') as HTMLElement)

describe('本の削除の確認', () => {
  it('ゴミ箱を押すと確認が出て、まだ onDelete は呼ばれない', () => {
    trash()
    expect(document.querySelector('.confirm-overlay')).not.toBeNull()
    expect(onDelete).not.toHaveBeenCalled()
  })
  it('確認の文は「『<タイトル>』を削除しますか？読書の記録は残ります。」、ボタンは「削除」と「キャンセル」', () => {
    trash()
    expect(dialog().getByText('『白鯨（上）』を削除しますか？読書の記録は残ります。')).toBeTruthy()
    expect(dialog().getByRole('button', { name: '削除' })).toBeTruthy()
    expect(dialog().getByRole('button', { name: 'キャンセル' })).toBeTruthy()
  })
  it('「削除」で onDelete(book.id) が呼ばれ、確認が閉じる', () => {
    trash()
    fireEvent.click(dialog().getByRole('button', { name: '削除' }))
    expect(onDelete).toHaveBeenCalledWith('b1')
    expect(document.querySelector('.confirm-overlay')).toBeNull()
  })
  it('「キャンセル」で onDelete は呼ばれない', () => {
    trash()
    fireEvent.click(dialog().getByRole('button', { name: 'キャンセル' }))
    expect(onDelete).not.toHaveBeenCalled()
    expect(document.querySelector('.confirm-overlay')).toBeNull()
  })
  it('アプリでも確認はアプリの画面（.confirm-overlay）で出る（nativeConfirm を呼ばない）', () => {
    trash()
    expect(nativeConfirm).not.toHaveBeenCalled()
  })
})
