import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, within, act } from '@testing-library/react'
import appSource from '../App.tsx?raw'
import adminSource from '../components/AdminTab.tsx?raw'
import type { SuggestBookDB } from '../types'

const server = vi.hoisted(() => ({ byQ: {} as Record<string, SuggestBookDB[]>, calls: [] as { q: string; field: string }[] }))
vi.mock('../auth/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }))
vi.mock('../lib/suggestServerClient', () => ({
  SERVER_DEBOUNCE_MS: 300,
  SERVER_MIN_CHARS: 1,
  fetchServerSuggestions: (q: string, field: string) => {
    server.calls.push({ q, field })
    return Promise.resolve(server.byQ[`${field}:${q}`] ?? [])
  },
}))
const registerSuggestBook = vi.hoisted(() => vi.fn((..._a: unknown[]) => Promise.resolve()))
const addSuggestBook = vi.hoisted(() => vi.fn(() => Promise.resolve()))
// サーバーに貯めた国立国会図書館の答え（Issue #256）は使えない扱いにして、直接たずねる形を確かめる
vi.mock('../lib/db', () => ({ addSuggestBook, registerSuggestBook, searchNdlViaServer: () => Promise.resolve(null) }))

import BookshelfTab from '../components/BookshelfTab'
import { resetNdlClientForTest } from '../lib/ndlClient'
import { NDL_RSS_HAKASE_SHELF, xmlResponse } from './fixtures/ndlRss'
import { getRecentPicks } from '../lib/recentPicks'

const fetchMock = vi.fn()
const dbBook = (title: string, o: Partial<SuggestBookDB> = {}): SuggestBookDB =>
  ({ id: title, title, author: '小川洋子', genre: '小説', publisher: 'サーバー社', totalPages: 200, status: 'approved', ...o })
const renderTab = (onAdd = vi.fn()) => render(<BookshelfTab books={[]} onAdd={onAdd} onUpdate={vi.fn()} onDelete={vi.fn()} />)
const titleInput = () => screen.getByPlaceholderText('タイトル *')
const options = () => within(screen.getByRole('listbox')).getAllByRole('option').map(o => o.textContent ?? '')
const flush = () => act(async () => { for (let i = 0; i < 6; i++) await Promise.resolve() })
const advance = async (ms: number) => { act(() => { vi.advanceTimersByTime(ms) }); await flush() }

beforeEach(() => {
  vi.useFakeTimers()
  localStorage.clear()
  resetNdlClientForTest()
  server.byQ = {}
  server.calls.length = 0
  registerSuggestBook.mockClear()
  addSuggestBook.mockClear()
  fetchMock.mockReset()
  fetchMock.mockImplementation(() => Promise.resolve(xmlResponse(NDL_RSS_HAKASE_SHELF)))
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('本棚のタイトルの欄 — サーバーの候補（Issue #253）', () => {
  it('端末の候補がすぐ出て、0.3 秒後にサーバーの本、0.8 秒後に国立国会図書館の本が下に足される。上の行は動かない', async () => {
    server.byQ['title:博士の'] = [dbBook('博士のサーバー本')]
    renderTab()
    fireEvent.focus(titleInput())
    fireEvent.change(titleInput(), { target: { value: '博士の' } })
    const first = options()
    expect(first[0]).toContain('博士の愛した数式')
    expect(first.some(t => t.includes('博士のサーバー本'))).toBe(false)

    await advance(300)
    const second = options()
    expect(second.slice(0, first.length)).toEqual(first)
    expect(second[first.length]).toContain('博士のサーバー本')

    await advance(500)
    const third = options()
    expect(third.slice(0, second.length).map(t => t.replace(/\d+ ページ/, ''))).toEqual(second.map(t => t.replace(/\d+ ページ/, '')))
    expect(third[third.length - 1]).toContain('博士の本棚')
  })

  it('一覧を出している間に、ほかのタブで「前に選んだ本」が増えても、届いた候補で上の行が動かない（#254）', async () => {
    server.byQ['title:博士の'] = [dbBook('博士のサーバー本')]
    renderTab()
    fireEvent.focus(titleInput())
    fireEvent.change(titleInput(), { target: { value: '博士の' } })
    const first = options()
    localStorage.setItem('pr_recent_picks', JSON.stringify([{ title: '博士のほかのタブの本', author: '著者', genre: '小説', publisher: '社', totalPages: 100 }]))
    await advance(300)
    const second = options()
    expect(second.slice(0, first.length)).toEqual(first)
    expect(second.some(t => t.includes('ほかのタブ'))).toBe(false)
  })

  it('サーバーが何も返さないときは端末の候補だけで、国立国会図書館の結果のあとに「探しています…」が残らない', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(xmlResponse('<?xml version="1.0"?><rss version="2.0"><channel></channel></rss>')))
    renderTab()
    fireEvent.focus(titleInput())
    fireEvent.change(titleInput(), { target: { value: '博士の' } })
    const first = options()
    await advance(300)
    expect(options()).toEqual(first)
    await advance(500)
    expect(options()).toEqual(first)
    expect(screen.queryByText('探しています…')).toBeNull()
  })

  it('候補を選ぶと端末に覚え、次に同じ文字を打つといちばん上に出る', async () => {
    server.byQ['title:博士の'] = [dbBook('博士のサーバー本')]
    renderTab()
    fireEvent.focus(titleInput())
    fireEvent.change(titleInput(), { target: { value: '博士の' } })
    await advance(300)
    fireEvent.mouseDown(within(screen.getByRole('listbox')).getByText('博士のサーバー本'))
    expect(getRecentPicks()[0].title).toBe('博士のサーバー本')
    fireEvent.change(titleInput(), { target: { value: '博士' } })
    expect(options()[0]).toContain('博士のサーバー本')
  })
})

describe('本棚の著者名・出版社の欄 — サーバーの候補（Issue #253）', () => {
  it('著者名の欄でも、サーバーの本が下に足される', async () => {
    server.byQ['author:村上'] = [dbBook('ねじまき鳥クロニクル 第1部', { author: '村上春樹' })]
    renderTab()
    fireEvent.click(screen.getByText(/詳細設定/))
    const author = screen.getByPlaceholderText('著者名 *')
    fireEvent.focus(author)
    fireEvent.change(author, { target: { value: '村上' } })
    const first = options()
    await advance(300)
    const second = options()
    expect(second.slice(0, first.length)).toEqual(first)
    expect(second.some(t => t.includes('ねじまき鳥クロニクル'))).toBe(true)
  })

  it('出版社の欄でも、サーバーに出版社でたずねる', async () => {
    renderTab()
    fireEvent.click(screen.getByText(/詳細設定/))
    const pub = screen.getByPlaceholderText('出版社名')
    fireEvent.focus(pub)
    fireEvent.change(pub, { target: { value: '講談' } })
    await advance(300)
    expect(server.calls).toContainEqual({ q: '講談', field: 'publisher' })
  })
})

describe('欄が空でも、ほかの欄に文字があれば、欄に入っただけでサーバーにたずねる（#253 の直し）', () => {
  it('著者名を入れてからタイトルの欄に入ると、その著者のサーバーの本が出る', async () => {
    server.byQ['title:'] = [dbBook('ことり', { author: '小川洋子' })]
    renderTab()
    const author = screen.getByPlaceholderText('著者名 *')
    fireEvent.change(author, { target: { value: '小川洋子' } })
    fireEvent.blur(author)
    await advance(300)
    fireEvent.focus(titleInput())
    await advance(300)
    expect(server.calls).toContainEqual({ q: '', field: 'title' })
    expect(options().some(t => t.includes('ことり'))).toBe(true)
  })

  it('出版社を入れてから著者名の欄に入ると、その出版社のサーバーの本が出る', async () => {
    server.byQ['author:'] = [dbBook('出版社の本', { author: '誰か', publisher: 'サーバー社' })]
    renderTab()
    fireEvent.click(screen.getByText(/詳細設定/))
    const pub = screen.getByPlaceholderText('出版社名')
    fireEvent.change(pub, { target: { value: 'サーバー社' } })
    fireEvent.blur(pub)
    await advance(300)
    fireEvent.focus(screen.getByPlaceholderText('著者名 *'))
    await advance(300)
    expect(server.calls).toContainEqual({ q: '', field: 'author' })
    expect(options().some(t => t.includes('出版社の本'))).toBe(true)
  })

  it('ほかの欄が空なら、欄に入っただけではたずねない', async () => {
    renderTab()
    fireEvent.focus(titleInput())
    await advance(1000)
    expect(server.calls.filter(c => c.field === 'title')).toHaveLength(0)
  })
})

describe('文字の入った欄に戻ったときも、候補を出す（Issue #262）', () => {
  it('タイトル→著者名の順に入れてタイトルの欄に戻ると、その文字と著者でサーバーにたずねて候補を出す', async () => {
    server.byQ['title:三四郎'] = [dbBook('三四郎', { author: '夏目漱石' })]
    renderTab()
    fireEvent.focus(titleInput())
    fireEvent.change(titleInput(), { target: { value: '三四郎' } })
    fireEvent.blur(titleInput())
    await advance(200)
    const author = screen.getByPlaceholderText('著者名 *')
    fireEvent.focus(author)
    fireEvent.change(author, { target: { value: '夏目漱石' } })
    fireEvent.blur(author)
    await advance(200)
    server.calls.length = 0
    fireEvent.focus(titleInput())
    await advance(300)
    expect(server.calls).toContainEqual({ q: '三四郎', field: 'title' })
    expect(options().some(t => t.includes('三四郎'))).toBe(true)
  })

  it('著者名の欄に文字があるまま戻ると、その文字で候補を出す', async () => {
    server.byQ['author:小川'] = [dbBook('ことり', { author: '小川洋子' })]
    renderTab()
    const author = screen.getByPlaceholderText('著者名 *')
    fireEvent.focus(author)
    fireEvent.change(author, { target: { value: '小川' } })
    fireEvent.blur(author)
    await advance(200)
    fireEvent.focus(author)
    await advance(300)
    expect(options().some(t => t.includes('ことり'))).toBe(true)
  })

  it('候補から本を選んで欄が埋まった直後は、戻っても出さない', async () => {
    renderTab()
    fireEvent.focus(titleInput())
    fireEvent.change(titleInput(), { target: { value: '博士の' } })
    fireEvent.mouseDown(within(screen.getByRole('listbox')).getAllByRole('option')[0])
    fireEvent.blur(titleInput())
    await advance(200)
    fireEvent.focus(titleInput())
    await advance(300)
    expect(screen.queryByRole('listbox')).toBeNull()
  })
})

describe('サーバーの本からも、著者名・出版社の名前の行を作る（#253 の直し）', () => {
  it('著者名の欄で、データベースにだけある著者の名前の行が出る', async () => {
    server.byQ['author:架空'] = [dbBook('架空の本', { author: '架空作家' })]
    renderTab()
    const author = screen.getByPlaceholderText('著者名 *')
    fireEvent.focus(author)
    fireEvent.change(author, { target: { value: '架空' } })
    expect(screen.queryByRole('option', { name: '架空作家' })).toBeNull()
    await advance(300)
    expect(options().some(t => t === '架空作家')).toBe(true)
  })

  it('出版社の欄で、データベースにだけある出版社の名前の行が出る', async () => {
    server.byQ['publisher:架空'] = [dbBook('架空の本', { publisher: '架空書房' })]
    renderTab()
    fireEvent.click(screen.getByText(/詳細設定/))
    const pub = screen.getByPlaceholderText('出版社名')
    fireEvent.focus(pub)
    fireEvent.change(pub, { target: { value: '架空' } })
    await advance(300)
    expect(options().some(t => t === '架空書房')).toBe(true)
  })
})

describe('本を登録したとき（Issue #253）', () => {
  function addBook(title: string, author: string, publisher: string, pages: string) {
    renderTab()
    fireEvent.change(titleInput(), { target: { value: title } })
    fireEvent.change(screen.getByPlaceholderText('著者名 *'), { target: { value: author } })
    fireEvent.click(screen.getByText(/詳細設定/))
    fireEvent.change(screen.getByPlaceholderText('出版社名'), { target: { value: publisher } })
    fireEvent.change(screen.getByRole('spinbutton'), { target: { value: pages } })
    fireEvent.keyDown(titleInput(), { key: 'Escape' })
    fireEvent.keyDown(titleInput(), { key: 'Enter' })
  }

  it('端末に覚える', () => {
    addBook('博士の本棚', '小川洋子', '新潮社', '253')
    expect(getRecentPicks()[0].title).toBe('博士の本棚')
  })

  it('アプリに入っている本でも関数を呼ぶ（選ばれた回数を数えるため）。アプリの本だと伝える', () => {
    addBook('こころ', '夏目漱石', '岩波書店', '256')
    expect(registerSuggestBook).toHaveBeenCalledWith(expect.objectContaining({ title: 'こころ' }), { builtin: true })
  })

  it('アプリにない本は、アプリの本ではないと伝える', () => {
    addBook('博士の本棚', '小川洋子', '新潮社', '253')
    expect(registerSuggestBook).toHaveBeenCalledWith(expect.objectContaining({ title: '博士の本棚' }), { builtin: false })
  })
})

describe('アプリを開いたとき（Issue #253）', () => {
  it('候補の表の全件を読み込まない（管理の画面を開いたときだけ読む）', () => {
    expect(appSource).not.toContain('getSuggestBooks')
    expect(adminSource).toContain('getSuggestBooks()')
  })
})

describe('閉じた一覧は、あとから届いた候補で開き直さない（Issue #253 の見直し）', () => {
  it('著者名の欄で Escape を押して閉じたら、0.3 秒後の答えで開かない', async () => {
    server.byQ['author:村上'] = [dbBook('ねじまき鳥クロニクル 第1部', { author: '村上春樹' })]
    renderTab()
    fireEvent.click(screen.getByText(/詳細設定/))
    const author = screen.getByPlaceholderText('著者名 *')
    fireEvent.focus(author)
    fireEvent.change(author, { target: { value: '村上' } })
    fireEvent.keyDown(author, { key: 'Escape' })
    expect(screen.queryByRole('listbox')).toBeNull()
    await advance(300)
    expect(screen.queryByRole('listbox')).toBeNull()
  })

  it('出版社の欄で Escape を押して閉じたら、0.3 秒後の答えで開かない', async () => {
    server.byQ['publisher:講談'] = [dbBook('講談社の本', { publisher: '講談社' })]
    renderTab()
    fireEvent.click(screen.getByText(/詳細設定/))
    const pub = screen.getByPlaceholderText('出版社名')
    fireEvent.focus(pub)
    fireEvent.change(pub, { target: { value: '講談' } })
    fireEvent.keyDown(pub, { key: 'Escape' })
    await advance(300)
    expect(screen.queryByRole('listbox')).toBeNull()
  })

  it('タイトルの欄で Enter を押して閉じたら（追加できなくても）、あとの答えで開かない', async () => {
    server.byQ['title:博士の'] = [dbBook('博士のサーバー本')]
    renderTab()
    fireEvent.focus(titleInput())
    fireEvent.change(titleInput(), { target: { value: '博士の' } })
    fireEvent.keyDown(titleInput(), { key: 'Enter' })
    expect(screen.queryByRole('listbox')).toBeNull()
    await advance(800)
    expect(screen.queryByRole('listbox')).toBeNull()
  })
})

describe('変換を確定しても、届いた候補は消えない（Issue #253 の見直し）', () => {
  it('タイトルの欄', async () => {
    server.byQ['title:博士の'] = [dbBook('博士のサーバー本')]
    renderTab()
    fireEvent.focus(titleInput())
    fireEvent.change(titleInput(), { target: { value: '博士の' } })
    await advance(300)
    expect(options().some(t => t.includes('博士のサーバー本'))).toBe(true)
    fireEvent.compositionEnd(titleInput(), { target: { value: '博士の' } })
    expect(options().some(t => t.includes('博士のサーバー本'))).toBe(true)
  })

  it('著者名の欄', async () => {
    server.byQ['author:村上'] = [dbBook('ねじまき鳥クロニクル 第1部', { author: '村上春樹' })]
    renderTab()
    fireEvent.click(screen.getByText(/詳細設定/))
    const author = screen.getByPlaceholderText('著者名 *')
    fireEvent.focus(author)
    fireEvent.change(author, { target: { value: '村上' } })
    await advance(300)
    fireEvent.compositionEnd(author, { target: { value: '村上' } })
    expect(options().some(t => t.includes('ねじまき鳥クロニクル'))).toBe(true)
  })
})
