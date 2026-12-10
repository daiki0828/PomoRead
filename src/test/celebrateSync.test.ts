import { describe, it, expect, beforeEach, vi } from 'vitest'

// サーバーの設定の読み書きは偽物にする。server が null なら「まだ行がない」
// servers は利用者ごとのサーバーの値。readGate / saveGates を置くと、その通信を手で終わらせるまで待たせる
let servers: Record<string, boolean | null> = {}
let failRead = false
let failSave = false
const saved: [string, boolean][] = []
let readGate: Promise<void> | null = null
let saveGates: Promise<void>[] = []
vi.mock('../lib/db', () => ({
  getUserSettings: vi.fn(async (userId: string) => {
    const v = servers[userId] ?? null
    if (readGate) await readGate
    if (failRead) throw new Error('Failed to fetch')
    return v === null ? null : { celebrate: v, focusMin: null, breakMin: null }
  }),
  saveUserSettings: vi.fn(async (userId: string, patch: { celebrate?: boolean }) => {
    const gate = saveGates.shift()
    if (gate) await gate
    if (failSave) throw new Error('Failed to fetch')
    const on = patch.celebrate as boolean
    saved.push([userId, on])
    servers[userId] = on
  }),
}))

function gate(): { promise: Promise<void>; open: () => void } {
  let open = () => {}
  const promise = new Promise<void>(r => { open = r })
  return { promise, open }
}
const flush = () => new Promise(r => setTimeout(r, 0))

import { syncCelebrateOnLogin, changeCelebrate } from '../lib/celebrateSync'
import { isCelebrateEnabled, setCelebrateEnabled } from '../lib/celebrations'

beforeEach(() => {
  localStorage.clear()
  servers = {}
  failRead = false
  failSave = false
  saved.length = 0
  readGate = null
  saveGates = []
})

describe('ログインしたとき、お祝いのオン・オフをサーバーとそろえる', () => {
  it('サーバーにオフが入っていれば、この端末もオフにする', async () => {
    servers.u1 = false
    await syncCelebrateOnLogin('u1')
    expect(isCelebrateEnabled()).toBe(false)
  })

  it('サーバーにオンが入っていれば、この端末でオフにしていてもオンにする', async () => {
    setCelebrateEnabled(false)
    servers.u1 = true
    await syncCelebrateOnLogin('u1')
    expect(isCelebrateEnabled()).toBe(true)
  })

  it('サーバーにまだ値がなければ、この端末の値を送る', async () => {
    setCelebrateEnabled(false)
    await syncCelebrateOnLogin('u1')
    expect(saved).toEqual([['u1', false]])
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
    expect(saved).toEqual([['u1', false]])
  })

  it('ログインしていなければ、この端末にだけ覚える', async () => {
    await changeCelebrate(false, null)
    expect(isCelebrateEnabled()).toBe(false)
    expect(saved).toEqual([])
  })

  // 送れなかったまま次にログインすると、サーバーの古い値で上書きされて、切り替えが元に戻ってしまう
  it('送れなかった値は、次にログインしたときにサーバーの値より優先して送り直す', async () => {
    servers.u1 = true
    failSave = true
    await changeCelebrate(false, 'u1')
    expect(isCelebrateEnabled()).toBe(false)

    failSave = false
    await syncCelebrateOnLogin('u1')
    expect(isCelebrateEnabled()).toBe(false)
    expect(servers.u1).toBe(false)

    // 送り直せたあとは、ふつうにサーバーの値を読む
    servers.u1 = true
    await syncCelebrateOnLogin('u1')
    expect(isCelebrateEnabled()).toBe(true)
  })
})

// 同じ端末で別の人がログインしたとき、前の人の送れなかった値を、その人のサーバーに送らない
describe('同じ端末で別の人がログインしたとき', () => {
  it('前の人が送れなかった値は、次の人のサーバーに送らず、次の人の値に合わせる', async () => {
    servers = { u1: true, u2: true }
    failSave = true
    await changeCelebrate(false, 'u1')
    failSave = false

    await syncCelebrateOnLogin('u2')
    expect(servers.u2).toBe(true)
    expect(isCelebrateEnabled()).toBe(true)
  })

  it('前の人の印は、次の人のログインで消える（あとで前の人が戻っても、サーバーの値に合わせる）', async () => {
    servers = { u1: true, u2: true }
    failSave = true
    await changeCelebrate(false, 'u1')
    failSave = false
    await syncCelebrateOnLogin('u2')

    await syncCelebrateOnLogin('u1')
    expect(servers.u1).toBe(true)
    expect(isCelebrateEnabled()).toBe(true)
  })
})

describe('読み込みの途中で切り替えたとき', () => {
  it('あとから届いたサーバーの古い値で、切り替えを戻さない', async () => {
    servers.u1 = true
    const g = gate()
    readGate = g.promise
    const sync = syncCelebrateOnLogin('u1')
    await flush()

    readGate = null
    await changeCelebrate(false, 'u1')
    g.open()
    await sync

    expect(isCelebrateEnabled()).toBe(false)
    expect(servers.u1).toBe(false)
  })
})

describe('すばやく何度も切り替えたとき', () => {
  it('サーバーには、最後に選んだ値が残る', async () => {
    const first = gate()
    saveGates = [first.promise]
    const a = changeCelebrate(false, 'u1')
    const b = changeCelebrate(true, 'u1')
    await flush()
    first.open()
    await Promise.all([a, b])

    expect(servers.u1).toBe(true)
    expect(isCelebrateEnabled()).toBe(true)
  })
})
