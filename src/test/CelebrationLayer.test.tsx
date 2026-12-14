import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'

vi.mock('../lib/shareImage', () => ({ drawCelebrationImage: vi.fn(async () => new Blob(['png'])) }))

import CelebrationLayer from '../components/CelebrationLayer'
import type { Book } from '../types'
import type { Celebration } from '../lib/celebrations'

const book = { id: 'b1', title: 'こころ', author: '夏目漱石', status: 'done', totalPages: 300, currentPage: 300, memo: '前' } as unknown as Book
const bookC: Celebration = { kind: 'book', bookId: 'b1', title: 'こころ', totalMin: 60, sessionCount: 3 }

function setup(books: Book[] = [book], hidden = false) {
  const p = { onDismiss: vi.fn(), onUpdateBook: vi.fn() }
  const view = render(<CelebrationLayer celebration={bookC} hidden={hidden} books={books} sessions={[]} notes={[]} {...p} />)
  return { ...p, view }
}

describe('お祝いから感想の画面へ（#275）', () => {
  it('「感想を書く」でお祝いを閉じ、感想の画面を開き、保存で本のメモを書き換える', () => {
    const { onDismiss, onUpdateBook, view } = setup()
    fireEvent.click(screen.getByRole('button', { name: '感想を書く' }))
    expect(onDismiss).toHaveBeenCalled()
    view.rerender(<CelebrationLayer celebration={null} hidden={false} books={[book]} sessions={[]} notes={[]} onDismiss={onDismiss} onUpdateBook={onUpdateBook} />)
    fireEvent.change(screen.getByLabelText('本全体の感想'), { target: { value: '読み終えた' } })
    fireEvent.click(screen.getByRole('button', { name: '保存する' }))
    expect(onUpdateBook).toHaveBeenCalledWith(expect.objectContaining({ id: 'b1', memo: '読み終えた' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('その本が消されていたら、感想の画面を出さない', () => {
    const { view, onDismiss, onUpdateBook } = setup()
    fireEvent.click(screen.getByRole('button', { name: '感想を書く' }))
    view.rerender(<CelebrationLayer celebration={null} hidden={false} books={[]} sessions={[]} notes={[]} onDismiss={onDismiss} onUpdateBook={onUpdateBook} />)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('チュートリアルの間（hidden）は何も出さない', () => {
    setup([book], true)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
})
