import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, within } from '@testing-library/react'

vi.mock('../auth/AuthContext', () => ({ useAuth: () => ({ user: null }) }))
vi.mock('../lib/db', () => ({ addSuggestBook: vi.fn(() => Promise.resolve()) }))

import BookshelfTab from '../components/BookshelfTab'
import { searchSuggestions, searchBooksBy } from '../suggestBooks'

const renderTab = () => render(<BookshelfTab books={[]} onAdd={vi.fn()} onUpdate={vi.fn()} onDelete={vi.fn()} />)
const list = () => screen.queryByRole('listbox')

// 著者名・出版社が入っていれば、文字を打たなくても、欄を選んだだけでその本の候補を出す
describe('空の文字で探す — しぼり込みの条件があるときだけ出す', () => {
  it('著者名があれば、その著者の本を出す', () => {
    const results = searchSuggestions('', { author: '夏目漱石' })
    expect(results.length).toBeGreaterThan(0)
    expect(results.every(b => b.author === '夏目漱石')).toBe(true)
  })

  it('条件がなければ、これまでどおり何も出さない', () => {
    expect(searchSuggestions('')).toHaveLength(0)
    expect(searchSuggestions('  ', { author: ' ' })).toHaveLength(0)
    expect(searchBooksBy('author', '')).toHaveLength(0)
  })

  it('著者名の欄の本は、出版社があれば空でも出す', () => {
    const books = searchBooksBy('author', '', { publisher: '新潮社' })
    expect(books.length).toBeGreaterThan(0)
    expect(books.every(b => b.publisher === '新潮社')).toBe(true)
  })
})

describe('本を追加 — 欄を選んだだけで候補を出す', () => {
  it('著者名が入っていれば、空のタイトルの欄を選ぶとその著者の本が出る', () => {
    renderTab()
    const author = screen.getByPlaceholderText('著者名 *')
    fireEvent.change(author, { target: { value: '夏目漱石' } })
    fireEvent.keyDown(author, { key: 'Escape' })
    fireEvent.focus(screen.getByPlaceholderText('タイトル *'))
    const options = within(list()!).getAllByRole('option')
    expect(options.length).toBeGreaterThan(0)
    for (const o of options) expect(o.textContent).toContain('夏目漱石')
  })

  it('何も入っていなければ、タイトルの欄を選んでも候補は出ない', () => {
    renderTab()
    fireEvent.focus(screen.getByPlaceholderText('タイトル *'))
    expect(list()).toBeNull()
  })

  it('出版社が入っていれば、空の著者名の欄を選ぶとその出版社の本が出る', () => {
    renderTab()
    fireEvent.click(screen.getByText(/詳細設定/))
    const publisher = screen.getByPlaceholderText('出版社名')
    fireEvent.change(publisher, { target: { value: '新潮社' } })
    fireEvent.keyDown(publisher, { key: 'Escape' })
    fireEvent.focus(screen.getByPlaceholderText('著者名 *'))
    const options = within(list()!).getAllByRole('option')
    for (const o of options) expect(o.textContent).toContain('新潮社')
  })

  it('著者名の欄の候補から本を選んだあと、タイトルの欄に移っても候補は出し直さない', () => {
    renderTab()
    const author = screen.getByPlaceholderText('著者名 *')
    fireEvent.change(author, { target: { value: '太宰' } })
    fireEvent.mouseDown(within(list()!).getByText('人間失格'))
    fireEvent.focus(screen.getByPlaceholderText('タイトル *'))
    expect(list()).toBeNull()
  })
})
