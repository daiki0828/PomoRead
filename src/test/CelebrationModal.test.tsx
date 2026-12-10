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
  it('「共有する」で shareImage、「閉じる」で onClose', async () => {
    const onClose = vi.fn()
    render(<CelebrationModal celebration={{ kind: 'streak', days: 7, startDate: '2026-12-01' }} onClose={onClose} />)
    fireEvent.click(screen.getByRole('button', { name: '共有する' }))
    await waitFor(() => expect(shareImage).toHaveBeenCalledTimes(1))
    expect(shareImage.mock.calls[0][0].blob).toBe(fakeBlob)
    expect(shareImage.mock.calls[0][0].text).toBe('7日連続で読書しました #PomoRead https://pomoread.com')
    fireEvent.click(screen.getByRole('button', { name: '閉じる' }))
    expect(onClose).toHaveBeenCalled()
  })
})
