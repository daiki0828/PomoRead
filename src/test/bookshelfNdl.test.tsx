import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, within, act } from '@testing-library/react'

vi.mock('../auth/AuthContext', () => ({ useAuth: () => ({ user: null }) }))
vi.mock('../lib/db', () => ({ addSuggestBook: vi.fn(() => Promise.resolve()) }))

import BookshelfTab from '../components/BookshelfTab'
import { resetNdlClientForTest, NDL_DEBOUNCE_MS, NDL_RETRY_MS } from '../lib/ndlClient'
import { NDL_RSS_HAKASE_SHELF, NDL_ERROR_429, xmlResponse } from './fixtures/ndlRss'

const fetchMock = vi.fn()
const renderTab = () => render(<BookshelfTab books={[]} onAdd={vi.fn()} onUpdate={vi.fn()} onDelete={vi.fn()} />)
const list = () => screen.queryByRole('listbox')
const titleInput = () => screen.getByPlaceholderText('タイトル *')
const flush = () => act(async () => { for (let i = 0; i < 5; i++) await Promise.resolve() })

async function typeAndWait(value: string) {
  const input = titleInput()
  fireEvent.focus(input)
  fireEvent.change(input, { target: { value } })
  act(() => { vi.advanceTimersByTime(NDL_DEBOUNCE_MS) })
  await flush()
}

beforeEach(() => {
  vi.useFakeTimers()
  localStorage.clear()
  resetNdlClientForTest()
  fetchMock.mockReset()
  fetchMock.mockImplementation(() => Promise.resolve(xmlResponse(NDL_RSS_HAKASE_SHELF)))
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('本棚のタイトルの欄 — 国立国会図書館サーチの本', () => {
  it('入力が止まると、いまの候補の下にネットの本が出て、ページ数と注記も出る', async () => {
    renderTab()
    await typeAndWait('博士の')
    const options = within(list()!).getAllByRole('option')
    expect(options[0]).toHaveTextContent('博士の愛した数式')
    expect(options[options.length - 1]).toHaveTextContent('博士の本棚')
    expect(options[options.length - 1]).toHaveTextContent('253 ページ')
    expect(screen.getByText('国立国会図書館サーチの情報を含みます')).toBeInTheDocument()
  })

  it('待っている間は「探しています…」が出る', () => {
    renderTab()
    fireEvent.focus(titleInput())
    fireEvent.change(titleInput(), { target: { value: '博士の' } })
    expect(screen.getByText('探しています…')).toBeInTheDocument()
  })

  it('ネットの本を選ぶと欄に入り、そのあとは問い合わせない。追加すると ISBN も残る', async () => {
    const onAdd = vi.fn()
    render(<BookshelfTab books={[]} onAdd={onAdd} onUpdate={vi.fn()} onDelete={vi.fn()} />)
    await typeAndWait('博士の')
    fireEvent.mouseDown(within(list()!).getByText('博士の本棚'))
    expect(titleInput()).toHaveValue('博士の本棚')
    expect(screen.getByPlaceholderText('著者名 *')).toHaveValue('小川洋子')
    expect(screen.getByPlaceholderText('出版社名')).toHaveValue('新潮社')
    expect(screen.getByDisplayValue('253')).toBeInTheDocument()
    act(() => { vi.advanceTimersByTime(NDL_DEBOUNCE_MS * 3) })
    await flush()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    fireEvent.keyDown(titleInput(), { key: 'Enter' })
    expect(onAdd).toHaveBeenCalledWith(expect.objectContaining({ title: '博士の本棚', totalPages: 253, isbn: '978-4-10-401305-0' }))
  })

  it('混んでいて断られても、いまの候補は出たままで、混んでいることを一言出す', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(xmlResponse(NDL_ERROR_429, 429)))
    renderTab()
    await typeAndWait('博士の')
    expect(screen.getByText('探しています…')).toBeInTheDocument()
    await act(async () => { await vi.advanceTimersByTimeAsync(NDL_RETRY_MS) })
    await flush()
    expect(within(list()!).getByText('博士の愛した数式')).toBeInTheDocument()
    expect(screen.queryByText('国立国会図書館サーチの情報を含みます')).toBeNull()
    expect(screen.getByText('国立国会図書館サーチが混んでいるため、いまは探せません。少し待ってから打ち直してください')).toBeInTheDocument()
  })

  it('日本語を変換している間は、止まっても国立国会図書館にたずねず、確定してからたずねる', async () => {
    renderTab()
    const input = titleInput()
    fireEvent.focus(input)
    fireEvent.compositionStart(input)
    fireEvent.change(input, { target: { value: 'はかせの' } })
    act(() => { vi.advanceTimersByTime(NDL_DEBOUNCE_MS * 2) })
    await flush()
    expect(fetchMock).not.toHaveBeenCalled()
    fireEvent.change(input, { target: { value: '博士の' } })
    fireEvent.compositionEnd(input)
    act(() => { vi.advanceTimersByTime(NDL_DEBOUNCE_MS) })
    await flush()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(decodeURIComponent(String(fetchMock.mock.calls[0][0]))).toContain('title=博士の')
  })

  it('つながらないときは、そのことを一言出す', async () => {
    fetchMock.mockImplementation(() => Promise.reject(new TypeError('Failed to fetch')))
    renderTab()
    await typeAndWait('博士の')
    expect(screen.getByText('国立国会図書館サーチにつながりませんでした')).toBeInTheDocument()
  })

  it('ネットの本が届いても、上の行の並びと、矢印キーで選んでいた行は変わらない', async () => {
    renderTab()
    const input = titleInput()
    fireEvent.focus(input)
    fireEvent.change(input, { target: { value: '博士の' } })
    const before = within(list()!).getAllByRole('option').map(o => o.textContent)
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    act(() => { vi.advanceTimersByTime(NDL_DEBOUNCE_MS) })
    await flush()
    const after = within(list()!).getAllByRole('option')
    expect(after.slice(0, before.length).map(o => o.textContent)).toEqual(before)
    expect(after[0]).toHaveAttribute('aria-selected', 'true')
  })
})

describe('最終レビューの指摘（Issue #234）', () => {
  it('Escape で閉じたら、あとから結果が届いても開き直さない', async () => {
    renderTab()
    const input = titleInput()
    fireEvent.focus(input)
    fireEvent.change(input, { target: { value: '博士の' } })
    fireEvent.keyDown(input, { key: 'Escape' })
    act(() => { vi.advanceTimersByTime(NDL_DEBOUNCE_MS) })
    await flush()
    expect(list()).toBeNull()
    expect(screen.queryByText('探しています…')).toBeNull()
  })

  it('候補が空でも、Escape で「探しています…」を閉じられる', () => {
    renderTab()
    const input = titleInput()
    fireEvent.focus(input)
    fireEvent.change(input, { target: { value: 'ずずず' } })
    expect(screen.getByText('探しています…')).toBeInTheDocument()
    fireEvent.keyDown(input, { key: 'Escape' })
    expect(screen.queryByText('探しています…')).toBeNull()
  })

  it('文字が入った欄に戻ると、その文字で探す。同じ文字なら、覚えた答えを使ってたずね直さない（Issue #262）', async () => {
    renderTab()
    const input = titleInput()
    fireEvent.focus(input)
    fireEvent.change(input, { target: { value: '博士の' } })
    fireEvent.blur(input)
    act(() => { vi.advanceTimersByTime(NDL_DEBOUNCE_MS * 2) })
    fireEvent.focus(input)
    act(() => { vi.advanceTimersByTime(NDL_DEBOUNCE_MS * 2) })
    await flush()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    fireEvent.blur(input)
    act(() => { vi.advanceTimersByTime(NDL_DEBOUNCE_MS * 2) })
    fireEvent.focus(input)
    act(() => { vi.advanceTimersByTime(NDL_DEBOUNCE_MS * 2) })
    await flush()
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('選んだあとでも、打ち直せばまた探す', async () => {
    renderTab()
    await typeAndWait('博士の')
    fireEvent.mouseDown(within(list()!).getByText('博士の本棚'))
    fireEvent.change(titleInput(), { target: { value: '博士の本' } })
    fireEvent.change(titleInput(), { target: { value: '博士の本棚' } })
    act(() => { vi.advanceTimersByTime(NDL_DEBOUNCE_MS) })
    await flush()
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
})
