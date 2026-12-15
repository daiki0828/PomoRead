import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

const shareImage = vi.fn<(o: { blob: Blob; text: string; fileName: string }) => Promise<'shared' | 'saved' | 'cancelled'>>()
vi.mock('../lib/native', async (orig) => ({
  ...(await orig<typeof import('../lib/native')>()),
  shareImage: (o: { blob: Blob; text: string; fileName: string }) => shareImage(o),
}))
const fakeBlob = new Blob(['png'], { type: 'image/png' })
vi.mock('../lib/shareImage', () => ({ drawCelebrationImage: vi.fn(async () => fakeBlob) }))

import CelebrationModal from '../components/CelebrationModal'

beforeEach(() => { shareImage.mockReset().mockResolvedValue('shared') })

describe('お祝いの画面', () => {
  it('book のお祝い: 本のタイトルと「読了」、時間とセッション数が出る', () => {
    render(<CelebrationModal celebration={{ kind: 'book', bookId: 'b1', title: 'リーダブルコード', totalMin: 320, sessionCount: 12 }} onClose={vi.fn()} />)
    expect(screen.getByRole('dialog')).toHaveTextContent('リーダブルコード')
    expect(screen.getByRole('dialog')).toHaveTextContent('読了')
    expect(screen.getByText(/5時間20分/)).toBeInTheDocument()
    expect(screen.getByText(/12回/)).toBeInTheDocument()
  })
  it('streak のお祝い: 「30日連続」が出る', () => {
    render(<CelebrationModal celebration={{ kind: 'streak', days: 30, startDate: '2026-11-10' }} onClose={vi.fn()} />)
    expect(screen.getByRole('dialog')).toHaveTextContent('30日連続')
  })
  it('goal のお祝い: 「今日の目標を達成しました」と、回数が出て、共有できる（#224）', async () => {
    render(<CelebrationModal celebration={{ kind: 'goal', date: '2026-12-11', goal: 6, count: 6, totalMin: 150 }} onClose={vi.fn()} />)
    const dialog = screen.getByRole('dialog')
    expect(dialog).toHaveTextContent('今日の目標を達成しました')
    expect(dialog).toHaveTextContent('今日 6 回集中しました')
    expect(dialog).toHaveTextContent('目標 6 回')
    expect(dialog).toHaveTextContent('2時間30分')
    await waitFor(() => expect(screen.getByRole('button', { name: '共有する' })).toBeEnabled())
    fireEvent.click(screen.getByRole('button', { name: '共有する' }))
    await waitFor(() => expect(shareImage).toHaveBeenCalledTimes(1))
    expect(shareImage.mock.calls[0][0].text).toBe('今日の読書の目標（6 回）を達成しました #PomoRead #読書 #読書記録')
  })
  it('「共有する」で shareImage、「閉じる」で onClose', async () => {
    const onClose = vi.fn()
    render(<CelebrationModal celebration={{ kind: 'streak', days: 7, startDate: '2026-12-01' }} onClose={onClose} />)
    // 画像を描き終わるまでは押せない
    await waitFor(() => expect(screen.getByRole('button', { name: '共有する' })).toBeEnabled())
    fireEvent.click(screen.getByRole('button', { name: '共有する' }))
    await waitFor(() => expect(shareImage).toHaveBeenCalledTimes(1))
    expect(shareImage.mock.calls[0][0].blob).toBe(fakeBlob)
    expect(shareImage.mock.calls[0][0].text).toBe('7日連続で読書しました #PomoRead https://pomoread.com')
    fireEvent.click(screen.getByRole('button', { name: '閉じる' }))
    expect(onClose).toHaveBeenCalled()
  })
})

describe('お祝いの画面: 共有の画像', () => {
  it('画像は開いたときに描いておき、「共有する」を押したら描かずにすぐ共有する（Web の共有は押した直後でないと拒まれるため）', async () => {
    const { drawCelebrationImage } = await import('../lib/shareImage')
    const draw = vi.mocked(drawCelebrationImage)
    draw.mockClear()
    render(<CelebrationModal celebration={{ kind: 'streak', days: 7, startDate: '2026-12-01' }} onClose={vi.fn()} />)
    await waitFor(() => expect(draw).toHaveBeenCalledTimes(1))
    const btn = screen.getByRole('button', { name: '共有する' })
    await waitFor(() => expect(btn).toBeEnabled())
    fireEvent.click(btn)
    await waitFor(() => expect(shareImage).toHaveBeenCalledTimes(1))
    expect(draw).toHaveBeenCalledTimes(1)
  })
})

describe('お祝いの画面の「感想を書く」（#275）', () => {
  const bookC = { kind: 'book' as const, bookId: 'b1', title: 'こころ', totalMin: 60, sessionCount: 3 }

  it('読了のお祝いで「感想を書く」を押すと onWriteReflection が呼ばれる', () => {
    const onWrite = vi.fn()
    render(<CelebrationModal celebration={bookC} onClose={vi.fn()} onWriteReflection={onWrite} />)
    fireEvent.click(screen.getByRole('button', { name: '感想を書く' }))
    expect(onWrite).toHaveBeenCalled()
  })

  it('連続日数のお祝いには「感想を書く」がない', () => {
    render(<CelebrationModal celebration={{ kind: 'streak', days: 7, startDate: '2026-12-01' }} onClose={vi.fn()} onWriteReflection={vi.fn()} />)
    expect(screen.queryByRole('button', { name: '感想を書く' })).not.toBeInTheDocument()
  })

  it('onWriteReflection を渡さなければボタンは出ない', () => {
    render(<CelebrationModal celebration={bookC} onClose={vi.fn()} />)
    expect(screen.queryByRole('button', { name: '感想を書く' })).not.toBeInTheDocument()
  })
})
