import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, within } from '@testing-library/react'

vi.mock('../auth/AuthContext', () => ({ useAuth: () => ({ user: null }) }))
vi.mock('../lib/db', () => ({ addSuggestBook: vi.fn(() => Promise.resolve()) }))

import BookshelfTab from '../components/BookshelfTab'

const renderTab = () => render(<BookshelfTab books={[]} onAdd={vi.fn()} onUpdate={vi.fn()} onDelete={vi.fn()} />)
const list = () => screen.queryByRole('listbox')

// サジェストは入力欄ごとに分ける（タイトルの欄・著者名の欄・出版社の欄）
describe('本を追加 — 入力欄ごとのサジェスト', () => {
  it('タイトルの欄ではタイトルの候補を出し、選ぶと著者名も入る', () => {
    renderTab()
    fireEvent.change(screen.getByPlaceholderText('タイトル *'), { target: { value: '人間失格' } })
    fireEvent.mouseDown(within(list()!).getByText('人間失格'))
    expect(screen.getByPlaceholderText('著者名 *')).toHaveValue('太宰治')
  })

  it('タイトルの欄に著者名を打っても、タイトルの候補は出ない', () => {
    renderTab()
    fireEvent.change(screen.getByPlaceholderText('タイトル *'), { target: { value: '太宰' } })
    // 国立国会図書館サーチを探している間は「探しています…」だけが出る（Issue #234）。選べる行は出ない
    expect(list() ? within(list()!).queryAllByRole('option') : []).toHaveLength(0)
  })

  it('著者名の欄では著者名の候補を出し、選ぶと著者名の欄に入る', () => {
    renderTab()
    const author = screen.getByPlaceholderText('著者名 *')
    fireEvent.change(author, { target: { value: 'なつめ' } })
    fireEvent.mouseDown(within(list()!).getByText('夏目漱石'))
    expect(author).toHaveValue('夏目漱石')
    expect(screen.getByPlaceholderText('タイトル *')).toHaveValue('')
    expect(list()).toBeNull()
  })

  it('出版社の欄では出版社の候補を出し、選ぶと出版社の欄に入る', () => {
    renderTab()
    fireEvent.click(screen.getByText(/詳細設定/))
    const publisher = screen.getByPlaceholderText('出版社名')
    fireEvent.change(publisher, { target: { value: '新潮' } })
    fireEvent.mouseDown(within(list()!).getByText('新潮社'))
    expect(publisher).toHaveValue('新潮社')
  })

  it('矢印キーと Enter でも著者名を選べる', () => {
    renderTab()
    const author = screen.getByPlaceholderText('著者名 *')
    fireEvent.change(author, { target: { value: '太宰' } })
    fireEvent.keyDown(author, { key: 'ArrowDown' })
    fireEvent.keyDown(author, { key: 'Enter' })
    expect(author).toHaveValue('太宰治')
  })

  it('著者名の欄で本を選ぶと、タイトルなどもまとめて入る', () => {
    renderTab()
    fireEvent.change(screen.getByPlaceholderText('著者名 *'), { target: { value: '太宰' } })
    fireEvent.mouseDown(within(list()!).getByText('人間失格'))
    expect(screen.getByPlaceholderText('タイトル *')).toHaveValue('人間失格')
    expect(screen.getByPlaceholderText('著者名 *')).toHaveValue('太宰治')
    expect(screen.getByPlaceholderText('出版社名')).toHaveValue('新潮社')
  })

  it('出版社の欄で本を選ぶと、タイトルなどもまとめて入る', () => {
    renderTab()
    fireEvent.click(screen.getByText(/詳細設定/))
    fireEvent.change(screen.getByPlaceholderText('出版社名'), { target: { value: '新潮社' } })
    fireEvent.mouseDown(within(list()!).getByText('人間失格'))
    expect(screen.getByPlaceholderText('タイトル *')).toHaveValue('人間失格')
    expect(screen.getByPlaceholderText('著者名 *')).toHaveValue('太宰治')
  })
})
