import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import BookReflection from '../components/BookReflection'
import type { Book, ReadingNote, Session } from '../types'

const book = { id: 'b1', title: 'こころ', author: '夏目漱石', status: 'done', totalPages: 300, currentPage: 300, memo: '前の感想' } as unknown as Book
const D = (day: number) => new Date(2026, 11, day, 10).toISOString()
const s = (id: string, day: number, duration: number): Session =>
  ({ id, bookId: 'b1', bookTitle: 'こころ', date: `2026-12-${String(day).padStart(2, '0')}`, duration, endedAt: D(day) })
const n = (id: string, body: string, day: number, opts: { chapter?: string; starred?: boolean } = {}): ReadingNote =>
  ({ id, bookId: 'b1', body, createdAt: D(day), updatedAt: D(day), ...opts })

const sessions = [s('s1', 1, 25), s('s2', 13, 30)]
const chapterNotes = [n('a', '一つ目のメモ', 3, { chapter: '第一章' }), n('b', '二つ目のメモ', 4, { chapter: '第一章', starred: true }), n('c', '三つ目のメモ', 5, { chapter: '第二章' })]

function setup(notes: ReadingNote[] = chapterNotes, b: Book = book) {
  const onSave = vi.fn<(memo: string) => void>()
  const onClose = vi.fn()
  render(<BookReflection book={b} sessions={sessions} notes={notes} onSave={onSave} onClose={onClose} />)
  return { onSave, onClose }
}

describe('感想の画面', () => {
  it('本の名前・読んだ期間・集中した時間と回数が出る', () => {
    setup()
    const dialog = screen.getByRole('dialog', { name: '『こころ』の感想' })
    expect(dialog).toHaveTextContent('12/1〜12/13')
    expect(dialog).toHaveTextContent('55分')
    expect(dialog).toHaveTextContent('2回')
  })

  it('章ごとに見出しが出て、押すと閉じ、閉じると数が出る', () => {
    setup()
    const head = screen.getByRole('button', { name: /第一章/ })
    expect(head).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText('一つ目のメモ')).toBeInTheDocument()
    fireEvent.click(head)
    expect(head).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByText('一つ目のメモ')).not.toBeInTheDocument()
    expect(head).toHaveTextContent('（2）')
    fireEvent.click(head)
    expect(screen.getByText('一つ目のメモ')).toBeInTheDocument()
  })

  it('章が 1 つもない本では見出しを出さない', () => {
    setup([n('x', '章のないメモ', 3)])
    expect(screen.queryByRole('button', { expanded: true })).not.toBeInTheDocument()
    expect(screen.getByText('章のないメモ')).toBeInTheDocument()
  })

  it('★だけで絞れる。合わなければ「★を付けたメモはありません」', () => {
    setup()
    fireEvent.click(screen.getByRole('button', { name: '★だけ' }))
    expect(screen.getByText('二つ目のメモ')).toBeInTheDocument()
    expect(screen.queryByText('一つ目のメモ')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /第二章/ })).not.toBeInTheDocument()
  })

  it('★のメモがないと「★を付けたメモはありません」', () => {
    setup([n('x', 'ふつうのメモ', 3)])
    fireEvent.click(screen.getByRole('button', { name: '★だけ' }))
    expect(screen.getByText('★を付けたメモはありません')).toBeInTheDocument()
  })

  it('メモがない本は「この本の読書ノートはまだありません」', () => {
    setup([])
    expect(screen.getByText('この本の読書ノートはまだありません')).toBeInTheDocument()
    expect(screen.getByLabelText('本全体の感想')).toBeInTheDocument()
  })

  it('感想の欄には本のメモが入っていて、保存するで onSave と onClose', () => {
    const { onSave, onClose } = setup()
    const box = screen.getByLabelText('本全体の感想')
    expect(box).toHaveValue('前の感想')
    fireEvent.change(box, { target: { value: '新しい感想' } })
    fireEvent.click(screen.getByRole('button', { name: '保存する' }))
    expect(onSave).toHaveBeenCalledWith('新しい感想')
    expect(onClose).toHaveBeenCalled()
  })

  it('変えずに閉じると onSave を呼ばない', () => {
    const { onSave, onClose } = setup()
    fireEvent.click(screen.getByRole('button', { name: '閉じる' }))
    expect(onSave).not.toHaveBeenCalled()
    expect(onClose).toHaveBeenCalled()
  })

  it('変えてから閉じると保存してから閉じる', () => {
    const { onSave, onClose } = setup()
    fireEvent.change(screen.getByLabelText('本全体の感想'), { target: { value: '新しい感想' } })
    fireEvent.click(screen.getByRole('button', { name: '閉じる' }))
    expect(onSave).toHaveBeenCalledWith('新しい感想')
    expect(onClose).toHaveBeenCalled()
    expect(onSave.mock.invocationCallOrder[0]).toBeLessThan(onClose.mock.invocationCallOrder[0])
  })

  it('メモは読むだけ', () => {
    setup()
    expect(screen.queryByRole('button', { name: '直す' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '消す' })).not.toBeInTheDocument()
  })
})

describe('感想の画面（見直しで足したこと）', () => {
  it('Esc で閉じる。変えていれば保存してから閉じる', () => {
    const { onSave, onClose } = setup()
    fireEvent.change(screen.getByLabelText('本全体の感想'), { target: { value: '新しい感想' } })
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(onSave).toHaveBeenCalledWith('新しい感想')
    expect(onClose).toHaveBeenCalled()
  })

  it('漢字に変換している間の Esc では閉じない', () => {
    const { onClose } = setup()
    fireEvent.keyDown(window, { key: 'Escape', isComposing: true })
    expect(onClose).not.toHaveBeenCalled()
  })

  it('章のある本で、★のメモに章がなくても、★だけで「章なし」の見出しを残す', () => {
    setup([n('a', '章のあるメモ', 3, { chapter: '第一章' }), n('b', '章のない★のメモ', 4, { starred: true })])
    fireEvent.click(screen.getByRole('button', { name: '★だけ' }))
    expect(screen.getByRole('button', { name: /章なし/ })).toBeInTheDocument()
    expect(screen.getByText('章のない★のメモ')).toBeInTheDocument()
  })

  it('開いている間に本のメモがほかで書き換わっても、何も変えずに閉じれば保存しない', () => {
    const onSave = vi.fn<(memo: string) => void>()
    const { rerender } = render(<BookReflection book={book} sessions={sessions} notes={chapterNotes} onSave={onSave} onClose={vi.fn()} />)
    rerender(<BookReflection book={{ ...book, memo: 'ほかで書いた' } as Book} sessions={sessions} notes={chapterNotes} onSave={onSave} onClose={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: '閉じる' }))
    expect(onSave).not.toHaveBeenCalled()
  })
})

describe('感想の画面（#308）', () => {
  it('欄の中で押し始めて外で離しても閉じない（文字を選びながら外までなぞったとき）', () => {
    const { onClose } = setup()
    const memo = screen.getByLabelText('本全体の感想')
    const overlay = document.querySelector('.confirm-overlay') as HTMLElement
    fireEvent.mouseDown(memo)
    fireEvent.mouseUp(overlay)
    fireEvent.click(overlay)
    expect(onClose).not.toHaveBeenCalled()
  })

  it('外で押し始めて外で離したときは閉じる', () => {
    const { onClose } = setup()
    const overlay = document.querySelector('.confirm-overlay') as HTMLElement
    fireEvent.mouseDown(overlay)
    fireEvent.mouseUp(overlay)
    fireEvent.click(overlay)
    expect(onClose).toHaveBeenCalled()
  })

  it('集中の記録がない本では、集中の時間と回数を出さない', () => {
    cleanup()
    const onSave = vi.fn<(memo: string) => void>()
    render(<BookReflection book={book} sessions={[]} notes={chapterNotes} onSave={onSave} onClose={vi.fn()} />)
    const dialog = screen.getByRole('dialog', { name: '『こころ』の感想' })
    expect(dialog).not.toHaveTextContent('集中')
    expect(dialog).not.toHaveTextContent('0回')
  })
})
