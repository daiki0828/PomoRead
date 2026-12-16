import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import type { Book, Session } from '../types'

const shareImage = vi.fn<(o: { blob: Blob; text: string; fileName: string }) => Promise<'shared' | 'saved' | 'cancelled'>>()
vi.mock('../lib/native', async (orig) => ({
  ...(await orig<typeof import('../lib/native')>()),
  shareImage: (o: { blob: Blob; text: string; fileName: string }) => shareImage(o),
}))
const fakeBlob = new Blob(['png'], { type: 'image/png' })
type Shape = 'portrait' | 'landscape'
const drawSummaryImage = vi.fn(async (_s: { finishedBooks: number; period: string }, _shape?: Shape) => fakeBlob)
vi.mock('../lib/shareImage', () => ({
  drawSummaryImage: (x: { finishedBooks: number; period: string }, shape?: Shape) => drawSummaryImage(x, shape),
}))

import StatsTab from '../components/StatsTab'

const NOW = new Date(2026, 11, 9, 21, 0, 0)
function s(date: string, duration: number): Session {
  return { id: `${date}-${duration}`, bookId: 'b1', bookTitle: 'リーダブルコード', date, duration }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
  shareImage.mockReset().mockResolvedValue('shared')
  URL.createObjectURL = vi.fn(() => 'blob:preview')
  URL.revokeObjectURL = vi.fn()
})
afterEach(() => { vi.useRealTimers() })

describe('ふり返りの共有', () => {
  it('統計の画面に「共有」ボタンがあり、押すと見本が出る', async () => {
    render(<StatsTab books={[]} sessions={[s('2026-12-09', 25)]} />)
    fireEvent.click(screen.getByRole('button', { name: '共有' }))
    expect(await screen.findByRole('dialog', { name: 'ふり返りを共有' })).toBeInTheDocument()
    expect(await screen.findByAltText('共有する画像の見本')).toHaveAttribute('src', 'blob:preview')
  })

  it('「今日」「一週間」を切り替えると、表示の数字が変わる', async () => {
    render(<StatsTab books={[]} sessions={[s('2026-12-09', 25), s('2026-12-05', 60)]} />)
    fireEvent.click(screen.getByRole('button', { name: '共有' }))
    expect(await screen.findByText('25分')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '一週間' }))
    expect(await screen.findByText('1時間25分')).toBeInTheDocument()
  })

  it('記録のない期間を選ぶと「共有する」が押せない', async () => {
    render(<StatsTab books={[]} sessions={[s('2026-12-05', 60)]} />)
    fireEvent.click(screen.getByRole('button', { name: '共有' }))
    expect(await screen.findByRole('button', { name: '共有する' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: '一週間' }))
    await waitFor(() => expect(screen.getByRole('button', { name: '共有する' })).toBeEnabled())
  })

  it('「共有する」で shareImage に画像と shareText の文が渡る', async () => {
    render(<StatsTab books={[]} sessions={[s('2026-12-09', 75)]} />)
    fireEvent.click(screen.getByRole('button', { name: '共有' }))
    const btn = await screen.findByRole('button', { name: '共有する' })
    await waitFor(() => expect(btn).toBeEnabled())
    fireEvent.click(btn)
    await waitFor(() => expect(shareImage).toHaveBeenCalledTimes(1))
    const arg = shareImage.mock.calls[0][0]
    expect(arg.blob).toBe(fakeBlob)
    expect(arg.text).toBe('今日は 1時間15分 読書しました。『リーダブルコード』 #PomoRead #読書 #読書記録 https://pomoread.com')
    expect(arg.fileName).toMatch(/\.png$/)
  })

  it('共有に失敗したら、画面にエラーを出す', async () => {
    shareImage.mockRejectedValueOnce(new Error('boom'))
    render(<StatsTab books={[]} sessions={[s('2026-12-09', 25)]} />)
    fireEvent.click(screen.getByRole('button', { name: '共有' }))
    const btn = await screen.findByRole('button', { name: '共有する' })
    await waitFor(() => expect(btn).toBeEnabled())
    fireEvent.click(btn)
    expect(await screen.findByRole('alert')).toHaveTextContent('共有できませんでした')
  })
})

describe('ふり返りの共有: エラーの表示', () => {
  it('共有に失敗したあと期間を切り替えると、エラーの表示は消える', async () => {
    shareImage.mockRejectedValueOnce(new Error('boom'))
    render(<StatsTab books={[]} sessions={[s('2026-12-09', 25)]} />)
    fireEvent.click(screen.getByRole('button', { name: '共有' }))
    const btn = await screen.findByRole('button', { name: '共有する' })
    await waitFor(() => expect(btn).toBeEnabled())
    fireEvent.click(btn)
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '一週間' }))
    expect(screen.queryByRole('alert')).toBeNull()
  })
})

describe('ふり返りの共有: 今月・今年', () => {
  it('「今月」「今年」を選べて、数字が変わる', async () => {
    render(<StatsTab books={[]} sessions={[s('2026-12-09', 25), s('2026-12-01', 60), s('2026-03-01', 100)]} />)
    fireEvent.click(screen.getByRole('button', { name: '共有' }))
    expect(await screen.findByText('25分')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '今月' }))
    expect(await screen.findByText('1時間25分')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '今年' }))
    expect(await screen.findByText('3時間5分')).toBeInTheDocument()
  })

  it('統計の画面の本の一覧から、読み終えた冊数が画像に渡る', async () => {
    const done: Book = { id: 'b1', title: 'リーダブルコード', author: '', totalPages: 100, currentPage: 100, genre: 'その他', status: 'done', sessions: 1, createdAt: '2026-01-01' }
    drawSummaryImage.mockClear()
    render(<StatsTab books={[done]} sessions={[s('2026-12-09', 25)]} />)
    fireEvent.click(screen.getByRole('button', { name: '共有' }))
    await waitFor(() => expect(drawSummaryImage).toHaveBeenCalled())
    expect(drawSummaryImage.mock.calls[drawSummaryImage.mock.calls.length - 1][0].finishedBooks).toBe(1)
  })
})

describe('ふり返りの共有: 画像の形', () => {
  it('はじめは縦長。「横長（X 向け）」を選ぶと横長の画像を作り、その画像を共有する', async () => {
    drawSummaryImage.mockClear()
    render(<StatsTab books={[]} sessions={[s('2026-12-09', 25)]} />)
    fireEvent.click(screen.getByRole('button', { name: '共有' }))
    await waitFor(() => expect(drawSummaryImage).toHaveBeenCalled())
    expect(drawSummaryImage.mock.calls[drawSummaryImage.mock.calls.length - 1][1]).toBe('portrait')
    expect(screen.getByRole('button', { name: '縦長' })).toHaveAttribute('aria-pressed', 'true')

    fireEvent.click(screen.getByRole('button', { name: '横長（X 向け）' }))
    await waitFor(() => expect(drawSummaryImage.mock.calls[drawSummaryImage.mock.calls.length - 1][1]).toBe('landscape'))
    const btn = screen.getByRole('button', { name: '共有する' })
    await waitFor(() => expect(btn).toBeEnabled())
    fireEvent.click(btn)
    await waitFor(() => expect(shareImage).toHaveBeenCalledTimes(1))
    expect(shareImage.mock.calls[0][0].fileName).toMatch(/-wide\.png$/)
  })
})

describe('ふり返りの共有: 見本の画像', () => {
  it('記録が更新されて描き直す間は、今の見本の画像を取り消さない（壊れた画像を出さない）', async () => {
    const revoke = vi.fn()
    URL.revokeObjectURL = revoke
    drawSummaryImage.mockClear()
    const { rerender } = render(<StatsTab books={[]} sessions={[s('2026-12-09', 25)]} />)
    fireEvent.click(screen.getByRole('button', { name: '共有' }))
    expect(await screen.findByAltText('共有する画像の見本')).toBeInTheDocument()
    drawSummaryImage.mockImplementationOnce(() => new Promise<Blob>(() => {}))
    rerender(<StatsTab books={[]} sessions={[s('2026-12-09', 25), s('2026-12-09', 30)]} />)
    await waitFor(() => expect(drawSummaryImage.mock.calls.length).toBeGreaterThanOrEqual(2))
    expect(revoke).not.toHaveBeenCalled()
  })

  it('開いたらシートの中にフォーカスを移し、閉じたら共有のボタンに戻す（#276）', async () => {
    render(<StatsTab books={[]} sessions={[s('2026-12-09', 25)]} />)
    const open = screen.getByRole('button', { name: '共有' })
    open.focus()
    fireEvent.click(open)
    const dialog = await screen.findByRole('dialog', { name: 'ふり返りを共有' })
    expect(dialog.contains(document.activeElement)).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: '閉じる' }))
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: '共有' })))
  })
})
