import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, within } from '@testing-library/react'

vi.mock('../auth/AuthContext', () => ({ useAuth: () => ({ user: null }) }))
vi.mock('../lib/db', () => ({ addSuggestBook: vi.fn(() => Promise.resolve()) }))

import BookshelfTab from '../components/BookshelfTab'
import { searchSuggestions, searchBooksBy } from '../suggestBooks'

// ほかの欄に入力済みの著者名・出版社で、本の候補をしぼる
describe('searchSuggestions / searchBooksBy — 入力済みの項目でしぼる', () => {
  it('著者名でしぼると、その著者の本だけが出る', () => {
    const results = searchSuggestions('こ', { author: '夏目漱石' })
    expect(results.length).toBeGreaterThan(0)
    expect(results.every(b => b.author === '夏目漱石')).toBe(true)
  })

  it('著者名は一部や読みでもしぼれる', () => {
    expect(searchSuggestions('こ', { author: '夏目' }).every(b => b.author === '夏目漱石')).toBe(true)
    expect(searchSuggestions('こ', { author: 'なつめ' }).every(b => b.author === '夏目漱石')).toBe(true)
  })

  it('出版社でしぼると、その出版社の本だけが出る', () => {
    const results = searchSuggestions('の', { publisher: '新潮社' })
    expect(results.length).toBeGreaterThan(0)
    expect(results.every(b => b.publisher === '新潮社')).toBe(true)
  })

  it('空の項目ではしぼらない', () => {
    expect(searchSuggestions('こ', { author: '  ', publisher: '' })).toEqual(searchSuggestions('こ'))
  })

  it('著者名の欄の本は、入力済みの出版社でしぼる', () => {
    const books = searchBooksBy('author', '太宰', { publisher: '新潮社' })
    expect(books.length).toBeGreaterThan(0)
    expect(books.every(b => b.publisher === '新潮社')).toBe(true)
  })

  it('出版社の欄の本は、入力済みの著者名でしぼる', () => {
    const books = searchBooksBy('publisher', '新潮', { author: '太宰治' })
    expect(books.length).toBeGreaterThan(0)
    expect(books.every(b => b.author === '太宰治')).toBe(true)
  })
})

describe('本を追加 — 著者名を先に入れたとき', () => {
  it('タイトルの候補は、その著者の本だけになる', () => {
    render(<BookshelfTab books={[]} onAdd={vi.fn()} onUpdate={vi.fn()} onDelete={vi.fn()} />)
    fireEvent.change(screen.getByPlaceholderText('著者名 *'), { target: { value: '夏目漱石' } })
    fireEvent.keyDown(screen.getByPlaceholderText('著者名 *'), { key: 'Escape' })
    fireEvent.change(screen.getByPlaceholderText('タイトル *'), { target: { value: 'こ' } })
    const list = screen.getByRole('listbox')
    expect(within(list).getByText('こころ')).toBeTruthy()
    expect(within(list).queryByText('白夜行')).toBeNull()
    expect(within(list).queryByText('伊豆の踊子')).toBeNull()
  })
})
