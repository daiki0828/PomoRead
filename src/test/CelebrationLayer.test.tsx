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
  it('「感想を書く」で感想の画面を開き、保存で本のメモを書き換える', () => {
    const { onUpdateBook } = setup()
    fireEvent.click(screen.getByRole('button', { name: '感想を書く' }))
    expect(screen.getByRole('dialog', { name: '『こころ』の感想' })).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('本全体の感想'), { target: { value: '読み終えた' } })
    fireEvent.click(screen.getByRole('button', { name: '保存する' }))
    expect(onUpdateBook).toHaveBeenCalledWith(expect.objectContaining({ id: 'b1', memo: '読み終えた' }))
    expect(screen.queryByRole('dialog', { name: '『こころ』の感想' })).not.toBeInTheDocument()
  })

  it('感想の画面を閉じると、お祝いの画面に戻り、共有できる', async () => {
    const { onDismiss } = setup()
    fireEvent.click(screen.getByRole('button', { name: '感想を書く' }))
    expect(onDismiss).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: '保存する' }))
    expect(await screen.findByRole('button', { name: /共有/ })).toBeInTheDocument()
  })

  it('その本が消されていたら、感想の画面を出さない', () => {
    const { view, onDismiss, onUpdateBook } = setup()
    fireEvent.click(screen.getByRole('button', { name: '感想を書く' }))
    view.rerender(<CelebrationLayer celebration={bookC} hidden={false} books={[]} sessions={[]} notes={[]} onDismiss={onDismiss} onUpdateBook={onUpdateBook} />)
    expect(screen.queryByRole('dialog', { name: '『こころ』の感想' })).not.toBeInTheDocument()
  })

  it('チュートリアルの間（hidden）は何も出さない', () => {
    setup([book], true)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
})
