import { describe, it, expect, beforeEach, vi } from 'vitest'

// サーバーの設定の読み書きは偽物にする。server が null なら「まだ行がない」
let server: boolean | null = null
let failRead = false
let failSave = false
const saved: boolean[] = []
vi.mock('../lib/db', () => ({
  getCelebrateSetting: vi.fn(async () => {
    if (failRead) throw new Error('Failed to fetch')
    return server
  }),
  saveCelebrateSetting: vi.fn(async (_userId: string, on: boolean) => {
    if (failSave) throw new Error('Failed to fetch')
    saved.push(on)
    server = on
  }),
}))

import { syncCelebrateOnLogin, changeCelebrate } from '../lib/celebrateSync'
import { isCelebrateEnabled, setCelebrateEnabled } from '../lib/celebrations'

beforeEach(() => {
  localStorage.clear()
  server = null
  failRead = false
  failSave = false
  saved.length = 0
})

describe('ログインしたとき、お祝いのオン・オフをサーバーとそろえる', () => {
  it('サーバーにオフが入っていれば、この端末もオフにする', async () => {
    server = false
    await syncCelebrateOnLogin('u1')
    expect(isCelebrateEnabled()).toBe(false)
  })

  it('サーバーにオンが入っていれば、この端末でオフにしていてもオンにする', async () => {
    setCelebrateEnabled(false)
    server = true
    await syncCelebrateOnLogin('u1')
    expect(isCelebrateEnabled()).toBe(true)
  })

  it('サーバーにまだ値がなければ、この端末の値を送る', async () => {
    setCelebrateEnabled(false)
    await syncCelebrateOnLogin('u1')
    expect(saved).toEqual([false])
    expect(isCelebrateEnabled()).toBe(false)
  })

  it('読み込みに失敗しても、この端末の値はそのまま', async () => {
    setCelebrateEnabled(false)
    failRead = true
    await expect(syncCelebrateOnLogin('u1')).resolves.toBeUndefined()
    expect(isCelebrateEnabled()).toBe(false)
  })
})

describe('設定の画面で切り替えたとき', () => {
  it('ログインしていれば、サーバーにも送る', async () => {
    await changeCelebrate(false, 'u1')
    expect(isCelebrateEnabled()).toBe(false)
    expect(saved).toEqual([false])
  })

  it('ログインしていなければ、この端末にだけ覚える', async () => {
    await changeCelebrate(false, null)
    expect(isCelebrateEnabled()).toBe(false)
    expect(saved).toEqual([])
  })

  // 送れなかったまま次にログインすると、サーバーの古い値で上書きされて、切り替えが元に戻ってしまう
  it('送れなかった値は、次にログインしたときにサーバーの値より優先して送り直す', async () => {
    server = true
    failSave = true
    await changeCelebrate(false, 'u1')
    expect(isCelebrateEnabled()).toBe(false)

    failSave = false
    await syncCelebrateOnLogin('u1')
    expect(isCelebrateEnabled()).toBe(false)
    expect(server).toBe(false)

    // 送り直せたあとは、ふつうにサーバーの値を読む
    server = true
    await syncCelebrateOnLogin('u1')
    expect(isCelebrateEnabled()).toBe(true)
  })
})
