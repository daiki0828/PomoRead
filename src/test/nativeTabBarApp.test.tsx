import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'

// Issue #202: 本物のタブバーを使うときの、App のふるまい
const plugin = vi.hoisted(() => ({ setVisible: vi.fn((_o: { visible: boolean }) => Promise.resolve()) }))
vi.mock('../lib/nativeTabBar', () => ({ NativeTabBar: plugin }))

import { useOverlayHidesNativeBar, OVERLAY_SELECTOR } from '../hooks/useOverlayHidesNativeBar'
import { tabBarKind, tabForRole } from '../lib/tabLayout'

const add = (cls: string) => { const el = document.createElement('div'); el.className = cls; document.body.appendChild(el); return el }
const lastVisible = () => { const c = plugin.setVisible.mock.calls; return c[c.length - 1]?.[0].visible }

describe('どのタブの帯を出すか', () => {
  it('ブラウザでは上のタブ', () => {
    expect(tabBarKind(false, false)).toBe('top')
  })
  it('アプリで本物のタブバーを使わないときは、下の Web の帯', () => {
    expect(tabBarKind(true, false)).toBe('bottom')
  })
  it('アプリで本物のタブバーを使うときは、Web の帯を出さない', () => {
    expect(tabBarKind(true, true)).toBe('native')
  })
})

describe('管理者でなくなったとき', () => {
  it('管理を開いたまま管理者でなくなったら、タイマーに戻す', () => {
    expect(tabForRole('admin', false)).toBe('timer')
  })
  it('管理者のままなら、管理のまま', () => {
    expect(tabForRole('admin', true)).toBe('admin')
  })
  it('管理以外のタブは変えない', () => {
    expect(tabForRole('stats', false)).toBe('stats')
  })
})

describe('画面全体に重なる表示の間は、本物のタブバーを隠す', () => {
  beforeEach(() => { plugin.setVisible.mockClear() })
  afterEach(() => { document.body.innerHTML = '' })

  it('重なる表示のセレクタに、チュートリアルは入れない', () => {
    expect(OVERLAY_SELECTOR).not.toMatch(/tutorial/)
    for (const c of ['.app-splash', '.auth-overlay', '.confirm-overlay', '.help-overlay', '.feedback-overlay']) {
      expect(OVERLAY_SELECTOR).toContain(c)
    }
  })

  it('.auth-overlay が出たら隠し、消えたら出す', async () => {
    renderHook(() => useOverlayHidesNativeBar(true))
    await waitFor(() => expect(lastVisible()).toBe(true))
    const el = add('auth-overlay')
    await waitFor(() => expect(lastVisible()).toBe(false))
    el.remove()
    await waitFor(() => expect(lastVisible()).toBe(true))
  })

  it('.confirm-overlay と .help-overlay が両方出て、片方だけ消えても隠したまま', async () => {
    renderHook(() => useOverlayHidesNativeBar(true))
    const a = add('confirm-overlay')
    add('help-overlay')
    await waitFor(() => expect(lastVisible()).toBe(false))
    a.remove()
    await new Promise(r => setTimeout(r, 20))
    expect(lastVisible()).toBe(false)
  })

  it('.app-splash が出ている間は隠す', async () => {
    add('app-splash')
    renderHook(() => useOverlayHidesNativeBar(true))
    await waitFor(() => expect(lastVisible()).toBe(false))
  })

  it('.tutorial-overlay が出ても隠さない', async () => {
    renderHook(() => useOverlayHidesNativeBar(true))
    await waitFor(() => expect(lastVisible()).toBe(true))
    add('tutorial-overlay')
    await new Promise(r => setTimeout(r, 20))
    expect(lastVisible()).toBe(true)
  })

  it('active が false なら setVisible を呼ばない', async () => {
    renderHook(() => useOverlayHidesNativeBar(false))
    add('auth-overlay')
    await new Promise(r => setTimeout(r, 20))
    expect(plugin.setVisible).not.toHaveBeenCalled()
  })

  it('出す指示（setVisible）が失敗したら、次の変化のときにもう一度送る', async () => {
    renderHook(() => useOverlayHidesNativeBar(true))
    const el = add('auth-overlay')
    await waitFor(() => expect(lastVisible()).toBe(false))
    plugin.setVisible.mockImplementationOnce(() => Promise.reject(new Error('x')))
    el.remove()
    await waitFor(() => expect(lastVisible()).toBe(true))
    const n = plugin.setVisible.mock.calls.length
    add('some-other-element')
    await waitFor(() => expect(plugin.setVisible.mock.calls.length).toBe(n + 1))
    expect(lastVisible()).toBe(true)
  })
})
