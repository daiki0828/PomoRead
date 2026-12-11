import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'

const registerSuggestBook = vi.fn(() => Promise.resolve())
vi.mock('../auth/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }))
vi.mock('../lib/db', () => ({ addSuggestBook: vi.fn(() => Promise.resolve()), registerSuggestBook: (...a: unknown[]) => registerSuggestBook(...(a as [])) }))

import BookshelfTab from '../components/BookshelfTab'

function addBook(title: string, author: string, publisher: string, pages: string) {
  render(<BookshelfTab books={[]} onAdd={vi.fn()} onUpdate={vi.fn()} onDelete={vi.fn()} />)
  fireEvent.change(screen.getByPlaceholderText('タイトル *'), { target: { value: title } })
  fireEvent.change(screen.getByPlaceholderText('著者名 *'), { target: { value: author } })
  fireEvent.click(screen.getByText(/詳細設定/))
  fireEvent.change(screen.getByPlaceholderText('出版社名'), { target: { value: publisher } })
  fireEvent.change(screen.getByRole('spinbutton'), { target: { value: pages } })
  fireEvent.keyDown(screen.getByPlaceholderText('タイトル *'), { key: 'Escape' })
  fireEvent.keyDown(screen.getByPlaceholderText('タイトル *'), { key: 'Enter' })
}

beforeEach(() => { registerSuggestBook.mockClear(); localStorage.clear() })

describe('本を登録したとき、候補に残す（ログインしているとき）', () => {
  // アプリに入っている本も、選ばれた回数を数えるために関数を呼ぶ。アプリの本だと伝え、関数を呼べないときに候補の表へ入れないようにする（Issue #253）
  it('アプリに入っている本と同じなら、アプリの本だと伝えて関数を呼ぶ', () => {
    addBook('こころ', '夏目漱石', '岩波書店', '256')
    expect(registerSuggestBook).toHaveBeenCalledWith(expect.objectContaining({ title: 'こころ' }), { builtin: true })
  })

  it('アプリにない本なら、照らし合わせる関数を呼ぶ', () => {
    addBook('博士の本棚', '小川洋子', '新潮社', '253')
    expect(registerSuggestBook).toHaveBeenCalledWith(expect.objectContaining({ title: '博士の本棚', author: '小川洋子', publisher: '新潮社', totalPages: 253 }), { builtin: false })
  })
})
