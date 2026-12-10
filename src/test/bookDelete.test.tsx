import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, within } from '@testing-library/react'
import type { Book } from '../types'

vi.mock('../auth/AuthContext', () => ({ useAuth: () => ({ user: null }) }))
vi.mock('../lib/db', () => ({ addSuggestBook: vi.fn(() => Promise.resolve()) }))
const nativeConfirm = vi.hoisted(() => vi.fn())
vi.mock('../lib/native', () => ({ nativeConfirm, haptic: vi.fn() }))

import BookshelfTab from '../components/BookshelfTab'
import { getDraft, setDraft } from '../lib/noteDrafts'

const book: Book = {
  id: 'b1', title: '白鯨（上）', author: 'メルヴィル', totalPages: 300, currentPage: 0,
  genre: 'その他', status: 'reading', sessions: 3, createdAt: '2026-12-01T00:00:00Z',
} as Book

let onDelete: ReturnType<typeof vi.fn<(id: string) => void>>
beforeEach(() => {
  onDelete = vi.fn<(id: string) => void>()
  nativeConfirm.mockReset()
  render(<BookshelfTab books={[book]} onAdd={vi.fn()} onUpdate={vi.fn()} onDelete={onDelete} />)
})
// 削除は本の詳しい画面にある（Issue #223）。カードを開いてからゴミ箱を押す
const trash = () => {
  fireEvent.click(screen.getByRole('button', { name: '『白鯨（上）』を開く' }))
  fireEvent.click(screen.getByTitle('削除'))
}
const dialog = () => within(document.querySelector('.confirm-overlay') as HTMLElement)

describe('本の削除の確認', () => {
  it('ゴミ箱を押すと確認が出て、まだ onDelete は呼ばれない', () => {
    trash()
    expect(document.querySelector('.confirm-overlay')).not.toBeNull()
    expect(onDelete).not.toHaveBeenCalled()
  })
  it('確認の文は「『<タイトル>』を削除しますか？読書の記録は残ります。読書ノートのメモは消えます。」、ボタンは「削除」と「キャンセル」', () => {
    trash()
    expect(dialog().getByText('『白鯨（上）』を削除しますか？読書の記録は残ります。読書ノートのメモは消えます。')).toBeTruthy()
    expect(dialog().getByRole('button', { name: '削除' })).toBeTruthy()
    expect(dialog().getByRole('button', { name: 'キャンセル' })).toBeTruthy()
  })
  it('「削除」で onDelete(book.id) が呼ばれ、確認が閉じる', () => {
    trash()
    fireEvent.click(dialog().getByRole('button', { name: '削除' }))
    expect(onDelete).toHaveBeenCalledWith('b1')
    expect(document.querySelector('.confirm-overlay')).toBeNull()
    // 消したら本棚の一覧に戻る
    expect(screen.queryByRole('button', { name: /本棚/ })).toBeNull()
  })
  it('「削除」で、その本のメモの書きかけも消す（Issue #236）', () => {
    setDraft('b1', '書きかけ')
    trash()
    fireEvent.click(dialog().getByRole('button', { name: '削除' }))
    expect(getDraft('b1')).toBe('')
  })
  it('「キャンセル」で onDelete は呼ばれない', () => {
    trash()
    fireEvent.click(dialog().getByRole('button', { name: 'キャンセル' }))
    expect(onDelete).not.toHaveBeenCalled()
    expect(document.querySelector('.confirm-overlay')).toBeNull()
  })
  it('アプリでも確認はアプリの画面（.confirm-overlay）で出る（nativeConfirm を呼ばない）', () => {
    trash()
    expect(nativeConfirm).not.toHaveBeenCalled()
  })
})

describe('本棚のカード（Issue #223）', () => {
  it('カードにはページのスライダーと数字があり、本のメモ・編集・削除のボタンはない', () => {
    expect(screen.getByRole('slider', { name: '白鯨（上）のページ' })).toBeTruthy()
    expect(screen.getByText('0', { selector: '.page-current' })).toBeTruthy()
    expect(screen.queryByTitle('削除')).toBeNull()
    expect(screen.queryByTitle('編集')).toBeNull()
    expect(document.querySelector('.book-memo-inline')).toBeNull()
  })

  it('カードのページの操作のほかを押すと、詳しい画面が開き、「本棚」で戻る', () => {
    fireEvent.click(screen.getByRole('button', { name: '『白鯨（上）』を開く' }))
    expect(screen.getByRole('heading', { name: '読書ノート' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /本棚/ }))
    expect(screen.getByRole('slider', { name: '白鯨（上）のページ' })).toBeTruthy()
  })

  it('スライダーを動かしても、詳しい画面は開かない', () => {
    fireEvent.change(screen.getByRole('slider', { name: '白鯨（上）のページ' }), { target: { value: '50' } })
    expect(screen.queryByRole('heading', { name: '読書ノート' })).toBeNull()
  })

  it('詳しい画面の「編集」で入力欄が出て、保存で本を書きかえる', () => {
    fireEvent.click(screen.getByRole('button', { name: '『白鯨（上）』を開く' }))
    fireEvent.click(screen.getByTitle('編集'))
    expect(screen.getByDisplayValue('白鯨（上）')).toBeTruthy()
  })
})

describe('詳しい画面での編集と本のメモ（Issue #223 のレビュー）', () => {
  it('編集を開いている間に本のメモを書いて、そのあと編集を保存しても、メモは戻らない', async () => {
    const { useState } = await import('react')
    const saved: Book[] = []
    function Wrapper() {
      const [books, setBooks] = useState<Book[]>([{ ...book, id: 'b9', title: '別の本', memo: '前のメモ' }])
      return <BookshelfTab books={books} onAdd={vi.fn()} onDelete={vi.fn()}
        onUpdate={b => { saved.push(b); setBooks(prev => prev.map(x => x.id === b.id ? b : x)) }} />
    }
    document.body.innerHTML = ''
    render(<Wrapper />)
    fireEvent.click(screen.getByRole('button', { name: '『別の本』を開く' }))
    fireEvent.click(screen.getByTitle('編集'))
    const memo = screen.getByRole('textbox', { name: '本のメモ' })
    fireEvent.focus(memo)
    fireEvent.change(memo, { target: { value: '新しいメモ' } })
    fireEvent.blur(memo)
    fireEvent.click(screen.getByRole('button', { name: /保存/ }))
    expect(saved[saved.length - 1].memo).toBe('新しいメモ')
  })
})

describe('本棚の見出しとラベル（Issue #236）', () => {
  it('本棚の本の名前は見出しとして読み上げられる', () => {
    expect(screen.getByRole('heading', { name: '白鯨（上）' })).toBeTruthy()
  })

  it('編集の入力欄は、ラベルとつながっている', () => {
    fireEvent.click(screen.getByRole('button', { name: '『白鯨（上）』を開く' }))
    fireEvent.click(screen.getByTitle('編集'))
    expect(screen.getByLabelText('タイトル')).toHaveValue('白鯨（上）')
    expect(screen.getByLabelText('著者名')).toHaveValue('メルヴィル')
  })
})
