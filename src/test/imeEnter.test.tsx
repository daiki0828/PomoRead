import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'

vi.mock('../auth/AuthContext', () => ({ useAuth: () => ({ user: null }) }))
vi.mock('../lib/db', () => ({ addSuggestBook: vi.fn(() => Promise.resolve()) }))

import BookshelfTab from '../components/BookshelfTab'

// 日本語の変換を確定する Enter で、本が追加されてしまわないこと
// （Firefox は変換中に isComposing の Enter を、Safari は確定のあとに keyCode 229 の Enter を送る）
const setup = () => {
  const onAdd = vi.fn()
  render(<BookshelfTab books={[]} onAdd={onAdd} onUpdate={vi.fn()} onDelete={vi.fn()} />)
  fireEvent.change(screen.getByPlaceholderText('タイトル *'), { target: { value: '架空の本' } })
  fireEvent.change(screen.getByPlaceholderText('著者名 *'), { target: { value: '架空太郎' } })
  return onAdd
}

describe('変換を確定する Enter では本を追加しない', () => {
  it('著者名の欄: 変換中の Enter（isComposing）', () => {
    const onAdd = setup()
    fireEvent.keyDown(screen.getByPlaceholderText('著者名 *'), { key: 'Enter', isComposing: true })
    expect(onAdd).not.toHaveBeenCalled()
  })

  it('著者名の欄: 確定の直後に届く Enter（keyCode 229）', () => {
    const onAdd = setup()
    fireEvent.keyDown(screen.getByPlaceholderText('著者名 *'), { key: 'Enter', keyCode: 229 })
    expect(onAdd).not.toHaveBeenCalled()
  })

  it('タイトルの欄: 変換中の Enter（isComposing）', () => {
    const onAdd = setup()
    fireEvent.keyDown(screen.getByPlaceholderText('タイトル *'), { key: 'Enter', isComposing: true })
    expect(onAdd).not.toHaveBeenCalled()
  })

  it('タイトルの欄: 確定の直後に届く Enter（keyCode 229）', () => {
    const onAdd = setup()
    fireEvent.keyDown(screen.getByPlaceholderText('タイトル *'), { key: 'Enter', keyCode: 229 })
    expect(onAdd).not.toHaveBeenCalled()
  })

  it('候補が出ているときも、変換を確定する Enter では候補を選ばず、一覧も閉じない', () => {
    const onAdd = vi.fn()
    render(<BookshelfTab books={[]} onAdd={onAdd} onUpdate={vi.fn()} onDelete={vi.fn()} />)
    const author = screen.getByPlaceholderText('著者名 *')
    fireEvent.change(author, { target: { value: '太宰' } })
    fireEvent.keyDown(author, { key: 'ArrowDown' })
    fireEvent.keyDown(author, { key: 'Enter', keyCode: 229 })
    expect(screen.getByPlaceholderText('タイトル *')).toHaveValue('')
    expect(screen.queryByRole('listbox')).not.toBeNull()
    expect(onAdd).not.toHaveBeenCalled()
  })

  it('ふつうの Enter では、これまでどおり本を追加する', () => {
    const onAdd = setup()
    fireEvent.keyDown(screen.getByPlaceholderText('著者名 *'), { key: 'Enter', keyCode: 13 })
    expect(onAdd).toHaveBeenCalledTimes(1)
  })
})
