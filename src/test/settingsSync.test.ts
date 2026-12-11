import { describe, it, expect, beforeEach, vi } from 'vitest'
import type { RemoteSettings, SettingsPatch } from '../lib/db'

// サーバーの設定の読み書きは偽物にする。servers[id] が null（または無い）なら「まだ行がない」
// readGate / saveGates を置くと、その通信を手で終わらせるまで待たせる
let servers: Record<string, RemoteSettings | null> = {}
let failRead = false
let failSave = false
const saved: [string, SettingsPatch][] = []
let readGate: Promise<void> | null = null
let saveGates: Promise<void>[] = []
vi.mock('../lib/db', () => ({
  getUserSettings: vi.fn(async (userId: string) => {
    const v = servers[userId] ?? null
    if (readGate) await readGate
    if (failRead) throw new Error('Failed to fetch')
    return v ? { ...v } : null
  }),
  saveUserSettings: vi.fn(async (userId: string, patch: SettingsPatch) => {
    const gate = saveGates.shift()
    if (gate) await gate
    if (failSave) throw new Error('Failed to fetch')
    saved.push([userId, patch])
    const cur = servers[userId] ?? { celebrate: true, focusMin: null, breakMin: null, longBreakEvery: null, longBreakMin: null, dailyGoal: null }
    servers[userId] = { ...cur, ...patch }
  }),
}))

function gate(): { promise: Promise<void>; open: () => void } {
  let open = () => {}
  const promise = new Promise<void>(r => { open = r })
  return { promise, open }
}
const flush = () => new Promise(r => setTimeout(r, 0))
// 長さもそろっているサーバーの行（お祝いのテストで、長さの送り直しが混ざらないように）
const row = (celebrate: boolean, focusMin: number | null = 25, breakMin: number | null = 5): RemoteSettings =>
  ({ celebrate, focusMin, breakMin, longBreakEvery: 4, longBreakMin: 15, dailyGoal: 0 })
// 長い休憩まで・長い休憩の分・今日の目標の既定（#224）
const NEW = { longBreakEvery: 4, longBreakMin: 15, dailyGoal: 0 }
const celebrateOf = (id: string) => servers[id]?.celebrate

import { syncSettingsOnLogin, forgetSettingsUser, changeCelebrate, changeTimerDurations } from '../lib/settingsSync'
import { isCelebrateEnabled, setCelebrateEnabled } from '../lib/celebrations'
import { loadTimerDurations, setTimerDurations } from '../lib/timerSettings'

beforeEach(() => {
  localStorage.clear()
  forgetSettingsUser()
  servers = {}
  failRead = false
  failSave = false
  saved.length = 0
  readGate = null
  saveGates = []
})

describe('ログインしたとき、お祝いのオン・オフをサーバーとそろえる', () => {
  it('サーバーにオフが入っていれば、この端末もオフにする', async () => {
    servers.u1 = row(false)
    await syncSettingsOnLogin('u1')
    expect(isCelebrateEnabled()).toBe(false)
  })

  it('サーバーにオンが入っていれば、この端末でオフにしていてもオンにする', async () => {
    setCelebrateEnabled(false)
    servers.u1 = row(true)
    await syncSettingsOnLogin('u1')
    expect(isCelebrateEnabled()).toBe(true)
  })

  it('サーバーにまだ値がなければ、この端末の値を送る', async () => {
    setCelebrateEnabled(false)
    await syncSettingsOnLogin('u1')
    expect(saved).toEqual([['u1', { celebrate: false, focusMin: 25, breakMin: 5, ...NEW }]])
    expect(isCelebrateEnabled()).toBe(false)
  })

  it('読み込みに失敗しても、この端末の値はそのまま', async () => {
    setCelebrateEnabled(false)
    failRead = true
    await expect(syncSettingsOnLogin('u1')).resolves.toBeUndefined()
    expect(isCelebrateEnabled()).toBe(false)
  })
})

describe('設定の画面で切り替えたとき', () => {
  it('ログインしていれば、サーバーにも送る', async () => {
    await changeCelebrate(false, 'u1')
    expect(isCelebrateEnabled()).toBe(false)
    expect(saved).toEqual([['u1', { celebrate: false, focusMin: 25, breakMin: 5, ...NEW }]])
  })

  it('ログインしていなければ、この端末にだけ覚える', async () => {
    await changeCelebrate(false, null)
    expect(isCelebrateEnabled()).toBe(false)
    expect(saved).toEqual([])
  })

  // 送れなかったまま次にログインすると、サーバーの古い値で上書きされて、切り替えが元に戻ってしまう
  it('送れなかった値は、次にログインしたときにサーバーの値より優先して送り直す', async () => {
    servers.u1 = row(true)
    failSave = true
    await changeCelebrate(false, 'u1')
    expect(isCelebrateEnabled()).toBe(false)

    failSave = false
    await syncSettingsOnLogin('u1')
    expect(isCelebrateEnabled()).toBe(false)
    expect(celebrateOf('u1')).toBe(false)

    // 送り直せたあとは、ふつうにサーバーの値を読む
    servers.u1 = row(true)
    await syncSettingsOnLogin('u1')
    expect(isCelebrateEnabled()).toBe(true)
  })
})

// 同じ端末で別の人がログインしたとき、前の人の送れなかった値を、その人のサーバーに送らない
describe('同じ端末で別の人がログインしたとき', () => {
  it('前の人が送れなかった値は、次の人のサーバーに送らず、次の人の値に合わせる', async () => {
    servers = { u1: row(true), u2: row(true) }
    failSave = true
    await changeCelebrate(false, 'u1')
    failSave = false

    await syncSettingsOnLogin('u2')
    expect(celebrateOf('u2')).toBe(true)
    expect(isCelebrateEnabled()).toBe(true)
  })

  it('前の人の印は、次の人のログインで消える（あとで前の人が戻っても、サーバーの値に合わせる）', async () => {
    servers = { u1: row(true), u2: row(true) }
    failSave = true
    await changeCelebrate(false, 'u1')
    failSave = false
    await syncSettingsOnLogin('u2')

    await syncSettingsOnLogin('u1')
    expect(celebrateOf('u1')).toBe(true)
    expect(isCelebrateEnabled()).toBe(true)
  })
})

describe('読み込みの途中で切り替えたとき', () => {
  it('あとから届いたサーバーの古い値で、切り替えを戻さない', async () => {
    servers.u1 = row(true)
    const g = gate()
    readGate = g.promise
    const sync = syncSettingsOnLogin('u1')
    await flush()

    readGate = null
    await changeCelebrate(false, 'u1')
    g.open()
    await sync

    expect(isCelebrateEnabled()).toBe(false)
    expect(celebrateOf('u1')).toBe(false)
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

    expect(celebrateOf('u1')).toBe(true)
    expect(isCelebrateEnabled()).toBe(true)
  })
})

describe('タイマーの長さもサーバーとそろえる', () => {
  it('サーバーに長さがあれば、この端末の長さもそれにする', async () => {
    servers.u1 = row(false, 40, 10)
    await syncSettingsOnLogin('u1')
    expect(isCelebrateEnabled()).toBe(false)
    expect(loadTimerDurations()).toEqual({ ...NEW, focusMin: 40, breakMin: 10 })
  })

  // お祝いだけを保存していた人（1.1.0 までの行）。お祝いはサーバーに合わせ、長さは端末の値を送る
  it('サーバーの長さが空なら、お祝いはサーバーに合わせ、端末の長さを送る', async () => {
    servers.u1 = row(false, null, null)
    setTimerDurations({ ...NEW, focusMin: 30, breakMin: 5 })
    await syncSettingsOnLogin('u1')
    expect(isCelebrateEnabled()).toBe(false)
    expect(saved).toEqual([['u1', { celebrate: false, focusMin: 30, breakMin: 5, ...NEW }]])
  })

  it('ログインしているときに長さを変えると、6 項目まとめてサーバーへ送る', async () => {
    servers.u1 = row(true)
    await syncSettingsOnLogin('u1')
    await changeTimerDurations({ ...NEW, focusMin: 45, breakMin: 5 })
    expect(loadTimerDurations()).toEqual({ ...NEW, focusMin: 45, breakMin: 5 })
    expect(saved).toEqual([['u1', { celebrate: true, focusMin: 45, breakMin: 5, ...NEW }]])
  })

  it('ログアウトしたあとに長さを変えると、端末にだけ覚える', async () => {
    servers.u1 = row(true)
    await syncSettingsOnLogin('u1')
    forgetSettingsUser()
    await changeTimerDurations({ ...NEW, focusMin: 45, breakMin: 5 })
    expect(loadTimerDurations()).toEqual({ ...NEW, focusMin: 45, breakMin: 5 })
    expect(saved).toEqual([])
  })

  it('読み込みの途中で長さを変えたら、あとから届いた古い長さで戻さない', async () => {
    servers.u1 = row(true, 40, 10)
    const g = gate()
    readGate = g.promise
    const sync = syncSettingsOnLogin('u1')
    await flush()

    readGate = null
    await changeTimerDurations({ ...NEW, focusMin: 50, breakMin: 5 })
    g.open()
    await sync

    expect(loadTimerDurations()).toEqual({ ...NEW, focusMin: 50, breakMin: 5 })
  })

  it('サーバーに新しい 3 つがあれば、端末もそれにする（#224）', async () => {
    servers.u1 = { ...row(true), longBreakEvery: 0, longBreakMin: 20, dailyGoal: 6 }
    await syncSettingsOnLogin('u1')
    expect(loadTimerDurations()).toEqual({ focusMin: 25, breakMin: 5, longBreakEvery: 0, longBreakMin: 20, dailyGoal: 6 })
    expect(saved).toEqual([])
  })

  // 古いアプリが作った行（新しい列が空）。長さはサーバーに合わせ、新しい 3 つは端末の値を送って埋める
  it('新しい列が空なら、端末の値を送る（#224）', async () => {
    servers.u1 = { celebrate: true, focusMin: 40, breakMin: 10, longBreakEvery: null, longBreakMin: null, dailyGoal: null }
    setTimerDurations({ focusMin: 25, breakMin: 5, longBreakEvery: 3, longBreakMin: 20, dailyGoal: 3 })
    await syncSettingsOnLogin('u1')
    expect(loadTimerDurations()).toEqual({ focusMin: 40, breakMin: 10, longBreakEvery: 3, longBreakMin: 20, dailyGoal: 3 })
    expect(saved).toEqual([['u1', { celebrate: true, focusMin: 40, breakMin: 10, longBreakEvery: 3, longBreakMin: 20, dailyGoal: 3 }]])
  })

  it('サーバーの値が範囲の外なら、その項目は端末の値のまま送り直す（#224）', async () => {
    servers.u1 = { ...row(true), longBreakEvery: 1, dailyGoal: 6 }
    setTimerDurations({ focusMin: 25, breakMin: 5, longBreakEvery: 2, longBreakMin: 15, dailyGoal: 0 })
    await syncSettingsOnLogin('u1')
    expect(loadTimerDurations()).toMatchObject({ longBreakEvery: 2, dailyGoal: 6 })
    expect(saved[0][1]).toMatchObject({ longBreakEvery: 2, dailyGoal: 6 })
  })

  // 1.1.0 までのアプリが残した、お祝いの送れなかった印も同じ意味として扱う
  it('古い印（pr_celebrate_dirty）が同じ人のものなら、送り直して印を消す', async () => {
    servers.u1 = row(true)
    setCelebrateEnabled(false)
    localStorage.setItem('pr_celebrate_dirty', 'u1')
    await syncSettingsOnLogin('u1')
    expect(celebrateOf('u1')).toBe(false)
    expect(localStorage.getItem('pr_celebrate_dirty')).toBeNull()
    expect(localStorage.getItem('pr_settings_dirty')).toBeNull()
  })
})
