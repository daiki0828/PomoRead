import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook, act, waitFor } from '@testing-library/react'
import type { Book } from '../types'
import type { SharedNote } from '../lib/shareInbox'

// アプリを開いたときに共有のメモを取り込む（Issue #319）

const m = vi.hoisted(() => ({
  native: true,
  write: vi.fn(async () => {}),
  read: vi.fn(async (): Promise<unknown> => inbox([])),
  remove: vi.fn(async () => {}),
  clear: vi.fn(async () => {}),
  listeners: [] as ((s: { isActive: boolean }) => void)[],
}))
vi.mock('../lib/native', () => ({
  isNativeApp: () => m.native,
  writeShareBooks: (...a: unknown[]) => m.write(...(a as [])),
  readSharedNotes: () => m.read(),
  removeSharedNotes: (...a: unknown[]) => m.remove(...(a as [])),
  clearSharedNotes: () => m.clear(),
}))
vi.mock('@capacitor/app', () => ({
  App: { addListener: async (_: string, cb: (s: { isActive: boolean }) => void) => { m.listeners.push(cb); return { remove: () => {} } } },
}))

import { useShareInbox } from '../hooks/useShareInbox'

const book = (id: string, title: string): Book =>
  ({ id, title, author: '著者', totalPages: 100, currentPage: 0, genre: '小説', status: 'reading', sessions: 0, createdAt: '2026-12-01' } as Book)
function inbox(notes: unknown[], dropIds: string[] = [], dirty = false) {
  return { notes, dropIds, dirty }
}
const sent = (over: Partial<SharedNote>): SharedNote =>
  ({ id: 'n1', text: '言葉', page: null, bookId: 'b1', newBook: null, createdAt: '2026-12-16T01:00:00.000Z', ...over })

beforeEach(() => {
  m.native = true
  m.listeners = []
  m.write.mockClear(); m.read.mockReset(); m.read.mockResolvedValue(inbox([])); m.remove.mockClear(); m.clear.mockClear()
})

function setup(init: { loggedIn?: boolean; ready?: boolean; books?: Book[] } = {}) {
  const onAddBook = vi.fn(async (_b: Book) => true), onSaveNote = vi.fn()
  const r = renderHook(p => useShareInbox({ onAddBook, onSaveNote, ...p }), {
    initialProps: { loggedIn: init.loggedIn ?? true, ready: init.ready ?? true, books: init.books ?? [book('b1', '夜と霧')] },
  })
  return { ...r, onAddBook, onSaveNote }
}

describe('useShareInbox', () => {
  it('本が変わるたびに本の一覧を書き出し、ログアウトしたら消す', async () => {
    const { rerender } = setup()
    await waitFor(() => expect(m.write).toHaveBeenCalledWith([{ id: 'b1', title: '夜と霧', status: 'reading' }]))
    rerender({ loggedIn: true, ready: true, books: [book('b1', '夜と霧'), book('b2', '自省録')] })
    await waitFor(() => expect(m.write).toHaveBeenLastCalledWith(expect.arrayContaining([expect.objectContaining({ id: 'b2' })])))
    rerender({ loggedIn: false, ready: true, books: [] })
    await waitFor(() => expect(m.write).toHaveBeenLastCalledWith(null))
  })

  it('本棚をサーバーから読めていない間（ready が false）は、本の一覧を書き出さない。ログアウトなら消す', async () => {
    const { rerender } = setup({ ready: false })
    await act(async () => {})
    expect(m.write).not.toHaveBeenCalled()
    rerender({ loggedIn: false, ready: false, books: [] })
    await waitFor(() => expect(m.write).toHaveBeenLastCalledWith(null))
  })

  it('読めない行しかなくても、置き場所から消す', async () => {
    m.read.mockResolvedValue(inbox([], ['bad'], true))
    const { result } = setup()
    await waitFor(() => expect(m.remove).toHaveBeenCalledWith(['bad']))
    expect(result.current.message).toBeNull()
  })

  it('読めた行と読めない行の両方を消す', async () => {
    m.read.mockResolvedValue(inbox([sent({ id: 'a' })], ['bad'], true))
    setup()
    await waitFor(() => expect(m.remove).toHaveBeenCalledWith(['a', 'bad']))
  })

  it('開いたときに取り込み、本を足してメモを保存し、置き場所から消して知らせる', async () => {
    m.read.mockResolvedValue(inbox([sent({ id: 'a' }), sent({ id: 'b', bookId: null, newBook: { id: 'nb', title: '自省録', author: 'A' } })]))
    const { result, onAddBook, onSaveNote } = setup()
    await waitFor(() => expect(m.remove).toHaveBeenCalledWith(['a', 'b']))
    expect(onAddBook).toHaveBeenCalledTimes(1)
    expect(onSaveNote).toHaveBeenCalledTimes(2)
    expect(result.current.message).toBe('共有から 2 件のメモを入れました（本を 1 冊足しました。ページ数などは本の画面の「編集」から入れられます）')
    act(() => result.current.dismiss())
    expect(result.current.message).toBeNull()
  })

  it('本を足さないときの知らせ', async () => {
    m.read.mockResolvedValue(inbox([sent({ id: 'a' })]))
    const { result } = setup()
    await waitFor(() => expect(result.current.message).toBe('共有から 1 件のメモを入れました'))
  })

  it('捨てたメモも消し、取り込めた件数が 0 なら知らせない', async () => {
    m.read.mockResolvedValue(inbox([sent({ id: 'gone', bookId: 'x' })]))
    const { result, onSaveNote } = setup()
    await waitFor(() => expect(m.remove).toHaveBeenCalledWith(['gone']))
    expect(onSaveNote).not.toHaveBeenCalled()
    expect(result.current.message).toBeNull()
  })

  it('読み終える前（ready が false）と、ログインしていない間は読まない', async () => {
    const { rerender } = setup({ ready: false })
    rerender({ loggedIn: false, ready: true, books: [] })
    await act(async () => {})
    expect(m.read).not.toHaveBeenCalled()
  })

  it('裏から戻ったときにも取り込む', async () => {
    setup()
    await waitFor(() => expect(m.read).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(m.listeners.length).toBe(1))
    m.read.mockResolvedValue(inbox([sent({ id: 'c' })]))
    await act(async () => { m.listeners[0]({ isActive: true }) })
    await waitFor(() => expect(m.remove).toHaveBeenCalledWith(['c']))
  })

  it('新しい本の保存に失敗したら、その本のメモは保存せず置き場所に残す。ほかのメモは取り込む', async () => {
    m.read.mockResolvedValue(inbox([sent({ id: 'a', bookId: null, newBook: { id: 'nb', title: '自省録', author: 'A' } }), sent({ id: 'b', bookId: 'nb' }), sent({ id: 'c' })]))
    const { result, onAddBook, onSaveNote } = setup()
    onAddBook.mockResolvedValue(false)
    await waitFor(() => expect(m.remove).toHaveBeenCalledWith(['c']))
    expect(onSaveNote).toHaveBeenCalledTimes(1)
    expect(onSaveNote.mock.calls[0][0]).toMatchObject({ id: 'c' })
    expect(result.current.message).toBe('共有から 1 件のメモを入れました')
  })

  it('メモは、本の保存が終わってから保存する', async () => {
    let done: (v: boolean) => void = () => {}
    m.read.mockResolvedValue(inbox([sent({ id: 'a', bookId: null, newBook: { id: 'nb', title: '自省録', author: 'A' } })]))
    const { onAddBook, onSaveNote } = setup()
    onAddBook.mockImplementation(() => new Promise<boolean>(r => { done = r }))
    await waitFor(() => expect(onAddBook).toHaveBeenCalled())
    expect(onSaveNote).not.toHaveBeenCalled()
    expect(m.remove).not.toHaveBeenCalled()
    await act(async () => { done(true) })
    await waitFor(() => expect(m.remove).toHaveBeenCalledWith(['a']))
    expect(onSaveNote).toHaveBeenCalledTimes(1)
  })

  it('ログインしていた人がログアウトしたら、まだ取り込んでいないメモも消す', async () => {
    const { rerender } = setup()
    await act(async () => {})
    expect(m.clear).not.toHaveBeenCalled()
    rerender({ loggedIn: false, ready: false, books: [] })
    await waitFor(() => expect(m.clear).toHaveBeenCalledTimes(1))
  })

  it('開いた直後のログインの確かめ中（はじめからログインしていない）は、メモを消さない', async () => {
    setup({ loggedIn: false, ready: false, books: [] })
    await act(async () => {})
    expect(m.clear).not.toHaveBeenCalled()
  })

  it('取り込みが重なって走らない', async () => {
    let release: (v: unknown) => void = () => {}
    m.read.mockImplementation(() => new Promise(r => { release = r }))
    setup()
    await waitFor(() => expect(m.listeners.length).toBe(1))
    await act(async () => { m.listeners[0]({ isActive: true }) })
    expect(m.read).toHaveBeenCalledTimes(1)
    await act(async () => { release(inbox([])) })
  })
})
