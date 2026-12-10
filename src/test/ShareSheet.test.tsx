import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import type { Session } from '../types'

const shareImage = vi.fn<(o: { blob: Blob; text: string; fileName: string }) => Promise<'shared' | 'saved' | 'cancelled'>>()
vi.mock('../lib/native', async (orig) => ({
  ...(await orig<typeof import('../lib/native')>()),
  shareImage: (o: { blob: Blob; text: string; fileName: string }) => shareImage(o),
}))
const fakeBlob = new Blob(['png'], { type: 'image/png' })
vi.mock('../lib/shareImage', () => ({ drawSummaryImage: vi.fn(async () => fakeBlob) }))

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
    expect(arg.text).toBe('今日は 1時間15分 読書しました #PomoRead https://pomoread.com')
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
