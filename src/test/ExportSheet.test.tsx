import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import type { Book, ReadingNote } from '../types'

const m = vi.hoisted(() => ({ copyText: vi.fn(), shareFile: vi.fn() }))
vi.mock('../lib/native', () => ({ copyText: m.copyText, shareFile: m.shareFile, haptic: vi.fn(), nativeConfirm: vi.fn() }))

import ExportSheet from '../components/ExportSheet'
import AllNotes from '../components/AllNotes'

const book = (id: string, title: string): Book =>
  ({ id, title, author: '著者', totalPages: 100, currentPage: 0, genre: '小説', status: 'reading', createdAt: '' } as Book)
const note = (id: string, bookId: string, body = 'x'): ReadingNote =>
  ({ id, bookId, body, createdAt: '2026-12-10T03:00:00Z', updatedAt: '2026-12-10T03:00:00Z' })

const books = [book('b1', '三四郎'), book('b2', 'こころ')]
const notes = [note('a', 'b1'), note('b', 'b1'), note('c', 'b2')]
const setup = (ns = notes, bs = books) => render(<ExportSheet books={bs} notes={ns} sessions={[]} onClose={vi.fn()} />)
const sheet = () => within(screen.getByRole('dialog', { name: 'メモを書き出す' }))

beforeEach(() => {
  localStorage.clear()
  m.copyText.mockReset()
  m.shareFile.mockReset().mockResolvedValue('saved')
})

describe('ExportSheet（Issue #273）', () => {
  it('前に選んだ形で開き、選んだ形を覚える', () => {
    localStorage.setItem('pr_export_format', 'notion')
    setup()
    expect(sheet().getByRole('button', { name: 'Notion' })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(sheet().getByRole('button', { name: 'Obsidian' }))
    expect(sheet().getByRole('button', { name: 'Obsidian' })).toHaveAttribute('aria-pressed', 'true')
    expect(localStorage.getItem('pr_export_format')).toBe('obsidian')
  })

  it('件数を出す', () => {
    setup()
    expect(sheet().getByText('2 冊・3 件')).toBeInTheDocument()
  })

  it('コピーできたら「コピーしました」、できなければ失敗の文言', async () => {
    m.copyText.mockResolvedValueOnce(true).mockResolvedValueOnce(false)
    setup()
    fireEvent.click(sheet().getByRole('button', { name: 'コピー' }))
    expect(await sheet().findByText('コピーしました')).toBeInTheDocument()
    expect(m.copyText).toHaveBeenCalledWith(expect.stringContaining('# 三四郎'))
    fireEvent.click(sheet().getByRole('button', { name: 'コピー' }))
    expect(await sheet().findByText('コピーできませんでした。ファイルに保存を使ってください')).toBeInTheDocument()
  })

  it('Obsidianで2冊以上はzip、1冊はmd、Notionはmdで保存する', async () => {
    const { unmount } = setup()
    fireEvent.click(sheet().getByRole('button', { name: 'ファイルに保存' }))
    await waitFor(() => expect(m.shareFile).toHaveBeenCalledTimes(1))
    expect(m.shareFile.mock.calls[0][0].fileName).toMatch(/^pomoread-notes-\d{4}-\d{2}-\d{2}\.zip$/)
    unmount()

    const r2 = setup([note('a', 'b1')])
    fireEvent.click(sheet().getByRole('button', { name: 'ファイルに保存' }))
    await waitFor(() => expect(m.shareFile).toHaveBeenCalledTimes(2))
    expect(m.shareFile.mock.calls[1][0].fileName).toBe('三四郎.md')
    r2.unmount()

    setup()
    fireEvent.click(sheet().getByRole('button', { name: 'Notion' }))
    fireEvent.click(sheet().getByRole('button', { name: 'ファイルに保存' }))
    await waitFor(() => expect(m.shareFile).toHaveBeenCalledTimes(3))
    expect(m.shareFile.mock.calls[2][0].fileName).toMatch(/^pomoread-notes-.*\.md$/)
  })
})

describe('書き出すボタン（Issue #273）', () => {
  it('メモの画面に書き出すボタンがあり、押すとシートが開き、0件なら押せない', () => {
    const { unmount } = render(<AllNotes books={books} notes={notes} sessions={[]} onOpenBook={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: '書き出す' }))
    expect(screen.getByRole('dialog', { name: 'メモを書き出す' })).toBeInTheDocument()
    unmount()
    render(<AllNotes books={books} notes={[]} sessions={[]} onOpenBook={vi.fn()} />)
    expect(screen.getByRole('button', { name: '書き出す' })).toBeDisabled()
  })

  it('Web でダウンロードしたら「保存しました」を出す（#276）', async () => {
    m.shareFile.mockResolvedValue('saved')
    setup([note('a', 'b1')])
    fireEvent.click(sheet().getByRole('button', { name: 'ファイルに保存' }))
    expect(await sheet().findByText('保存しました')).toBeInTheDocument()
  })

  it('開いたらシートの中にフォーカスを移し、閉じたら元のボタンに戻す（#276）', () => {
    render(<AllNotes books={books} notes={notes} sessions={[]} onOpenBook={vi.fn()} />)
    const open = screen.getByRole('button', { name: '書き出す' })
    open.focus()
    fireEvent.click(open)
    const dialog = screen.getByRole('dialog', { name: 'メモを書き出す' })
    expect(dialog.contains(document.activeElement)).toBe(true)
    fireEvent.click(within(dialog).getByRole('button', { name: '閉じる' }))
    expect(document.activeElement).toBe(screen.getByRole('button', { name: '書き出す' }))
  })

  it('開いている間に親が描き直しても、書き出す文章は作り直さない（#276）', async () => {
    const mod = await import('../lib/noteExport')
    const spy = vi.spyOn(mod, 'exportNotes')
    const onClose = vi.fn()
    const r = render(<ExportSheet books={books} notes={[...notes]} sessions={[]} onClose={onClose} />)
    const calls = spy.mock.calls.length
    r.rerender(<ExportSheet books={books} notes={[...notes]} sessions={[]} onClose={onClose} />)
    expect(spy.mock.calls.length).toBe(calls)
    spy.mockRestore()
  })
})
