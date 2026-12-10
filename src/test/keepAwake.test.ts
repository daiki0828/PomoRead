import { describe, it, expect, beforeEach, vi } from 'vitest'
import { act, renderHook } from '@testing-library/react'

// iPhone アプリではない（Web）として動かす
vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => false, getPlatform: () => 'web' },
  registerPlugin: () => ({ set: vi.fn() }),
}))

import { setKeepAwake } from '../lib/native'
import { isKeepAwakeEnabled, setKeepAwakeEnabled } from '../lib/keepAwake'
import { useKeepAwake } from '../hooks/useKeepAwake'

const flush = () => new Promise(r => setTimeout(r, 0))
let release: ReturnType<typeof vi.fn>
let request: ReturnType<typeof vi.fn>
let visibility: DocumentVisibilityState = 'visible'

beforeEach(async () => {
  localStorage.clear()
  await setKeepAwake(false)
  release = vi.fn(() => Promise.resolve())
  request = vi.fn(() => Promise.resolve({ release }))
  Object.defineProperty(navigator, 'wakeLock', { value: { request }, configurable: true })
  visibility = 'visible'
  Object.defineProperty(document, 'visibilityState', { get: () => visibility, configurable: true })
})

describe('Web で画面を消さない（Wake Lock）', () => {
  it('オンで画面のロックを取り、オフで外す', async () => {
    await setKeepAwake(true)
    expect(request).toHaveBeenCalledWith('screen')
    await setKeepAwake(false)
    expect(release).toHaveBeenCalled()
  })

  it('タブを裏に回して戻ったとき、オンのままなら取り直す', async () => {
    await setKeepAwake(true)
    visibility = 'hidden'
    document.dispatchEvent(new Event('visibilitychange'))
    visibility = 'visible'
    document.dispatchEvent(new Event('visibilitychange'))
    await flush()
    expect(request).toHaveBeenCalledTimes(2)
  })

  it('オフにしたあとは、戻っても取り直さない', async () => {
    await setKeepAwake(true)
    await setKeepAwake(false)
    document.dispatchEvent(new Event('visibilitychange'))
    await flush()
    expect(request).toHaveBeenCalledTimes(1)
  })

  // 取っている途中に、オン→オフ→オン（React の StrictMode や、設定のすばやい切り替え）が重なると、
  // ロックが 2 つ取れて、1 つが外れないまま残っていた（レビューの指摘）
  it('取っている途中にオン・オフ・オンが重なっても、ロックを残さない', async () => {
    const pending: Array<(l: { release: () => Promise<void> }) => void> = []
    const releases = [vi.fn(() => Promise.resolve()), vi.fn(() => Promise.resolve())]
    request.mockImplementation(() => new Promise(r => pending.push(r)))
    const a = setKeepAwake(true)
    const b = setKeepAwake(false)
    const c = setKeepAwake(true)
    pending.forEach((r, i) => r({ release: releases[i] ?? releases[1] }))
    await Promise.all([a, b, c])
    await setKeepAwake(false)
    // 取れたロックは、最後にすべて外れている
    const taken = pending.length
    const released = releases.slice(0, taken).filter(f => f.mock.calls.length > 0).length
    expect(released).toBe(taken)
  })

  it('ブラウザがロックを外したあとは、次のオンで取り直す', async () => {
    let onRelease: (() => void) | undefined
    request.mockImplementation(() => Promise.resolve({
      release,
      addEventListener: (_t: string, cb: () => void) => { onRelease = cb },
    }))
    await setKeepAwake(true)
    onRelease?.()
    await setKeepAwake(true)
    expect(request).toHaveBeenCalledTimes(2)
  })

  it('Wake Lock のないブラウザでも止まらない', async () => {
    Object.defineProperty(navigator, 'wakeLock', { value: undefined, configurable: true })
    await expect(setKeepAwake(true)).resolves.toBeUndefined()
  })

  it('ロックを取れなくても止まらない', async () => {
    request.mockRejectedValueOnce(new Error('NotAllowedError'))
    await expect(setKeepAwake(true)).resolves.toBeUndefined()
  })
})

describe('画面を消さない設定（端末ごと）', () => {
  it('はじめはオンで、切るとオフを覚える', () => {
    expect(isKeepAwakeEnabled()).toBe(true)
    setKeepAwakeEnabled(false)
    expect(isKeepAwakeEnabled()).toBe(false)
  })
})

describe('タイマーが動いている間だけ画面を消さない', () => {
  it('動き始めたら取り、止まったら外す', async () => {
    const { rerender } = renderHook(({ on }) => useKeepAwake(on), { initialProps: { on: true } })
    await flush()
    expect(request).toHaveBeenCalledTimes(1)
    rerender({ on: false })
    await flush()
    expect(release).toHaveBeenCalled()
  })

  it('動いている間に設定をオフにしたら、すぐに外す', async () => {
    renderHook(() => useKeepAwake(true))
    await flush()
    await act(async () => { setKeepAwakeEnabled(false); await flush() })
    expect(release).toHaveBeenCalled()
  })

  it('設定がオフなら、動いていても取らない', async () => {
    setKeepAwakeEnabled(false)
    renderHook(() => useKeepAwake(true))
    await flush()
    expect(request).not.toHaveBeenCalled()
  })
})
