import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import type { Book, ReadingNote } from '../types'

const shareImage = vi.fn<(o: { blob: Blob; text: string; fileName: string }) => Promise<'shared' | 'saved' | 'cancelled'>>()
vi.mock('../lib/native', async (orig) => ({
  ...(await orig<typeof import('../lib/native')>()),
  shareImage: (o: { blob: Blob; text: string; fileName: string }) => shareImage(o),
}))
const fakeBlob = new Blob(['png'], { type: 'image/png' })
type Card = { kind: string; text: string; page?: number; title: string; author: string }
const drawNoteImage = vi.fn(async (_c: Card, _shape?: string) => fakeBlob)
vi.mock('../lib/shareImage', () => ({
  drawNoteImage: (c: Card, shape?: string) => drawNoteImage(c, shape),
}))

import NoteShareSheet from '../components/NoteShareSheet'

const book = { id: 'b1', title: 'こころ', author: '夏目漱石', publisher: '', totalPages: 300, currentPage: 0, genre: '小説', status: 'reading', createdAt: '' } as Book
const note = (body: string): ReadingNote => ({ id: 'n1', bookId: 'b1', body, createdAt: '', updatedAt: '' })
const tags = '#PomoRead #読書 #読書記録 https://pomoread.com'

beforeEach(() => {
  shareImage.mockReset().mockResolvedValue('shared')
  drawNoteImage.mockClear()
  URL.createObjectURL = vi.fn(() => 'blob:preview')
  URL.revokeObjectURL = vi.fn()
})

describe('読書メモを画像で共有する', () => {
  it('引用があると、最初の引用が選ばれた状態で開き、その言葉で画像を作る', async () => {
    render(<NoteShareSheet book={book} note={note('感想\n> 一つ目の言葉（p.42）\n\n> 二つ目')} onClose={() => {}} />)
    expect(screen.getByRole('dialog', { name: 'メモを共有' })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: /一つ目の言葉/ })).toBeChecked()
    expect(await screen.findByAltText('共有する画像の見本')).toHaveAttribute('src', 'blob:preview')
    expect(drawNoteImage).toHaveBeenLastCalledWith({ kind: 'quote', text: '一つ目の言葉', page: 42, title: 'こころ', author: '夏目漱石' }, 'portrait')
  })

  it('選ぶものは、引用が「本の言葉」とページ、一言が「一言」と分かる名前で並ぶ', () => {
    render(<NoteShareSheet book={book} note={note('> 一つ目の言葉（p.42）\n\n> 二つ目')} onClose={() => {}} />)
    expect(screen.getByRole('radio', { name: /^本の言葉 p\.42\s*「一つ目の言葉」$/ })).toBeChecked()
    expect(screen.getByRole('radio', { name: /^本の言葉\s*「二つ目」$/ })).not.toBeChecked()
    expect(screen.getByRole('radio', { name: '一言' })).not.toBeChecked()
  })

  it('横長にすると、見本が大きく見えるようにシートを広げる', () => {
    render(<NoteShareSheet book={book} note={note('> 言葉')} onClose={() => {}} />)
    const dialog = screen.getByRole('dialog', { name: 'メモを共有' })
    expect(dialog).not.toHaveClass('wide')
    fireEvent.click(screen.getByRole('button', { name: '横長（X 向け）' }))
    expect(dialog).toHaveClass('wide')
  })

  it('引用がないと一言が選ばれ、欄に最初の行が入っている', () => {
    render(<NoteShareSheet book={book} note={note('**感想**の行\n次')} onClose={() => {}} />)
    expect(screen.getByRole('radio', { name: '一言' })).toBeChecked()
    expect(screen.getByRole('textbox', { name: '一言' })).toHaveValue('感想の行')
  })

  it('一言が空白だけだと共有できない', async () => {
    render(<NoteShareSheet book={book} note={note('本文')} onClose={() => {}} />)
    fireEvent.change(screen.getByRole('textbox', { name: '一言' }), { target: { value: '  \n ' } })
    expect(screen.getByRole('button', { name: '共有する' })).toBeDisabled()
  })

  it('一言は 60 文字で止める', () => {
    render(<NoteShareSheet book={book} note={note('本文')} onClose={() => {}} />)
    fireEvent.change(screen.getByRole('textbox', { name: '一言' }), { target: { value: 'あ'.repeat(70) } })
    expect(Array.from((screen.getByRole('textbox', { name: '一言' }) as HTMLTextAreaElement).value)).toHaveLength(60)
  })

  it('60 文字を超えて貼り付けても、前からある言葉は消さず、貼った分を切ってその後ろにカーソルを置く（#280）', () => {
    render(<NoteShareSheet book={book} note={note('本文')} onClose={() => {}} />)
    const box = screen.getByRole('textbox', { name: '一言' }) as HTMLTextAreaElement
    fireEvent.change(box, { target: { value: 'い'.repeat(58) } })
    fireEvent.change(box, { target: { value: 'ABCD' + 'い'.repeat(58), selectionStart: 4, selectionEnd: 4 } })
    expect(box.value).toBe('AB' + 'い'.repeat(58))
    expect(box.selectionEnd).toBe(2)
  })

  it('一言の欄に、あと何文字書けるかを出す（#280）', () => {
    render(<NoteShareSheet book={book} note={note('本文')} onClose={() => {}} />)
    fireEvent.change(screen.getByRole('textbox', { name: '一言' }), { target: { value: 'あ'.repeat(55) } })
    expect(screen.getByText('あと 5 文字')).toBeInTheDocument()
  })

  it('一言に改行は入れず、空白 1 つにする（#280）', () => {
    render(<NoteShareSheet book={book} note={note('本文')} onClose={() => {}} />)
    const box = screen.getByRole('textbox', { name: '一言' })
    fireEvent.change(box, { target: { value: 'あ\n\n\nい' } })
    expect(box).toHaveValue('あ い')
  })

  it('画像を作れなかった知らせは、次に作れたら消す（#280）', async () => {
    drawNoteImage.mockRejectedValueOnce(new Error('x'))
    render(<NoteShareSheet book={book} note={note('ひとこと')} onClose={() => {}} />)
    expect(await screen.findByRole('alert')).toHaveTextContent('画像を作れませんでした')
    fireEvent.change(screen.getByRole('textbox', { name: '一言' }), { target: { value: 'ふたこと' } })
    await screen.findByAltText('共有する画像の見本')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('一言の終わりの空白だけを変えても、画像を作り直さない（#280）', async () => {
    render(<NoteShareSheet book={book} note={note('ひとこと')} onClose={() => {}} />)
    await screen.findByAltText('共有する画像の見本')
    const calls = drawNoteImage.mock.calls.length
    fireEvent.change(screen.getByRole('textbox', { name: '一言' }), { target: { value: 'ひとこと ' } })
    await new Promise(r => setTimeout(r, 400))
    expect(drawNoteImage.mock.calls.length).toBe(calls)
  })

  it('引用を共有すると「より」の付いた文を渡す', async () => {
    render(<NoteShareSheet book={book} note={note('> 言葉')} onClose={() => {}} />)
    await screen.findByAltText('共有する画像の見本')
    fireEvent.click(screen.getByRole('button', { name: '共有する' }))
    await waitFor(() => expect(shareImage).toHaveBeenCalledWith({ blob: fakeBlob, text: `『こころ』夏目漱石 より ${tags}`, fileName: 'pomoread-note.png' }))
  })

  it('一言を共有すると「より」を付けず、横長なら横長の画像とファイル名', async () => {
    render(<NoteShareSheet book={book} note={note('ひとこと')} onClose={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: '横長（X 向け）' }))
    await waitFor(() => expect(drawNoteImage).toHaveBeenLastCalledWith(expect.objectContaining({ kind: 'words', text: 'ひとこと' }), 'landscape'))
    await screen.findByAltText('共有する画像の見本')
    fireEvent.click(screen.getByRole('button', { name: '共有する' }))
    await waitFor(() => expect(shareImage).toHaveBeenCalledWith({ blob: fakeBlob, text: `『こころ』夏目漱石 ${tags}`, fileName: 'pomoread-note-wide.png' }))
  })

  it('共有に失敗したら知らせる', async () => {
    shareImage.mockRejectedValue(new Error('x'))
    render(<NoteShareSheet book={book} note={note('> 言葉')} onClose={() => {}} />)
    await screen.findByAltText('共有する画像の見本')
    fireEvent.click(screen.getByRole('button', { name: '共有する' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('共有できませんでした。もう一度お試しください')
  })

  it('日本語の変換中の Escape では閉じない（打った一言が消えないように。レビュー）', () => {
    const onClose = vi.fn()
    render(<NoteShareSheet book={book} note={note('本文')} onClose={onClose} />)
    fireEvent.keyDown(window, { key: 'Escape', isComposing: true })
    expect(onClose).not.toHaveBeenCalled()
  })

  it('Escape で閉じる', () => {
    const onClose = vi.fn()
    render(<NoteShareSheet book={book} note={note('本文')} onClose={onClose} />)
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(onClose).toHaveBeenCalled()
  })
})
