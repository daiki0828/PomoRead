import { describe, it, expect, vi, beforeEach } from 'vitest'

// Issue #165: ログインしているのにサーバーに届かず、端末の記録を出したときに「同期済み」と出ていた
const getUser = vi.fn()
const order = vi.fn()
vi.mock('../lib/supabase', () => ({
  supabase: {
    auth: { getUser: () => getUser() },
    // 1000 行ずつ分けて読む（order を 2 回、range で範囲）
    from: () => ({ select: () => ({ eq: () => ({ order: () => ({ order: () => ({ range: () => order() }) }) }) }), upsert: () => Promise.resolve({ error: null }) }),
  },
}))

import { getBooks, getSessions, saveBook, usedLocalFallback, resetLocalFallback } from '../lib/db'

describe('サーバーに届かなかったことを覚えておく', () => {
  beforeEach(() => {
    resetLocalFallback()
    order.mockResolvedValue({ data: [], error: null })
  })

  it('ログインの確認が通信の失敗で終わったら、届かなかったことにする', async () => {
    getUser.mockResolvedValue({ data: { user: null }, error: { name: 'AuthRetryableFetchError', message: 'Failed to fetch' } })
    await getBooks()
    expect(usedLocalFallback()).toBe(true)
  })

  it('ログインしていないだけなら、届かなかったことにはしない', async () => {
    getUser.mockResolvedValue({ data: { user: null }, error: { name: 'AuthSessionMissingError', message: 'Auth session missing!' } })
    await getBooks()
    await getSessions()
    expect(usedLocalFallback()).toBe(false)
  })

  it('一覧の読み込みに失敗したら、届かなかったことにする', async () => {
    getUser.mockResolvedValue({ data: { user: { id: 'u1' } }, error: null })
    order.mockResolvedValue({ data: null, error: { message: 'Failed to fetch' } })
    await getSessions()
    expect(usedLocalFallback()).toBe(true)
  })
  it('保存のときも、ログインの確認が通信の失敗で終わったら、届かなかったことにする', async () => {
    getUser.mockResolvedValue({ data: { user: null }, error: { name: 'AuthRetryableFetchError', message: 'Failed to fetch' } })
    await saveBook({ id: 'b1', title: 't', author: 'a', genre: '小説', totalPages: 1, currentPage: 0, sessions: 0, status: 'reading', createdAt: '2026-12-08T00:00:00.000Z' } as never)
    expect(usedLocalFallback()).toBe(true)
  })
})
