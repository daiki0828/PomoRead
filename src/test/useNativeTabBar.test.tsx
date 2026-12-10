import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, waitFor, act } from '@testing-library/react'
import type { NativeTabBarState } from '../lib/nativeTabBar'
import type { Tab } from '../components/TabBar'

// Issue #202: iPhone アプリの本物のタブバーと、Web の画面の状態をそろえる
const env = vi.hoisted(() => ({ platform: 'ios', flag: true }))
const listeners = vi.hoisted(() => ({} as Record<string, (d: { tab: Tab }) => void>))
const remove = vi.hoisted(() => vi.fn(() => Promise.resolve()))
const plugin = vi.hoisted(() => ({
  isAvailable: vi.fn(() => Promise.resolve({ available: true })),
  setState: vi.fn((_s: unknown) => Promise.resolve()),
  setVisible: vi.fn((_o: unknown) => Promise.resolve()),
  setInteractive: vi.fn((_o: unknown) => Promise.resolve()),
  getTabFrames: vi.fn(() => Promise.resolve({ frames: [] })),
  getHeight: vi.fn(() => Promise.resolve({ height: 83 })),
  addListener: vi.fn((name: string, cb: (d: { tab: Tab }) => void) => { listeners[name] = cb; return Promise.resolve({ remove }) }),
}))
const fetchFlag = vi.hoisted(() => vi.fn(() => Promise.resolve(env.flag)))

vi.mock('@capacitor/core', () => ({
  Capacitor: { getPlatform: () => env.platform, isNativePlatform: () => env.platform !== 'web' },
  registerPlugin: () => plugin,
}))
vi.mock('../lib/appFlags', () => ({ fetchNativeTabBarFlag: () => fetchFlag() }))
const haptic = vi.hoisted(() => vi.fn())
vi.mock('../lib/native', () => ({ haptic: (k: string) => haptic(k) }))

import { useNativeTabBar } from '../hooks/useNativeTabBar'

const base: NativeTabBarState = { tab: 'timer', timerRunning: false, isAdmin: false, feedbackUnread: 0, theme: 'system' }
const heightVar = () => document.documentElement.style.getPropertyValue('--native-tab-bar-height')

describe('useNativeTabBar', () => {
  beforeEach(() => {
    env.platform = 'ios'
    env.flag = true
    vi.clearAllMocks()
    plugin.isAvailable.mockImplementation(() => Promise.resolve({ available: true }))
    plugin.getHeight.mockImplementation(() => Promise.resolve({ height: 83 }))
    plugin.setState.mockImplementation(() => Promise.resolve())
    document.documentElement.style.removeProperty('--native-tab-bar-height')
  })
  afterEach(() => { document.documentElement.style.removeProperty('--native-tab-bar-height') })

  it('スイッチが false なら active は false で、プラグインの setState を呼ばない', async () => {
    env.flag = false
    const { result } = renderHook(() => useNativeTabBar(base, vi.fn()))
    await waitFor(() => expect(fetchFlag).toHaveBeenCalled())
    await act(async () => {})
    expect(result.current.active).toBe(false)
    expect(plugin.setState).not.toHaveBeenCalled()
  })

  it('スイッチが true でも、ios でなければ active は false', async () => {
    env.platform = 'web'
    const { result } = renderHook(() => useNativeTabBar(base, vi.fn()))
    await act(async () => {})
    expect(result.current.active).toBe(false)
    expect(plugin.isAvailable).not.toHaveBeenCalled()
  })

  it('スイッチが true で isAvailable が true なら active が true になり、setState を今の状態で呼ぶ', async () => {
    const { result } = renderHook(() => useNativeTabBar(base, vi.fn()))
    await waitFor(() => expect(result.current.active).toBe(true))
    await waitFor(() => expect(plugin.setState).toHaveBeenLastCalledWith(base))
  })

  it('isAvailable が false なら active は false', async () => {
    plugin.isAvailable.mockImplementation(() => Promise.resolve({ available: false }))
    const { result } = renderHook(() => useNativeTabBar(base, vi.fn()))
    await waitFor(() => expect(plugin.isAvailable).toHaveBeenCalled())
    await act(async () => {})
    expect(result.current.active).toBe(false)
  })

  it('tab・timerRunning・isAdmin・feedbackUnread・theme が変わるたびに setState を送り直す', async () => {
    const { result, rerender } = renderHook(({ s }) => useNativeTabBar(s, vi.fn()), { initialProps: { s: base } })
    await waitFor(() => expect(result.current.active).toBe(true))
    const next: NativeTabBarState = { tab: 'stats', timerRunning: true, isAdmin: true, feedbackUnread: 3, theme: 'dark' }
    rerender({ s: next })
    await waitFor(() => expect(plugin.setState).toHaveBeenLastCalledWith(next))
  })

  it('tabSelected を受けたら onSelect を呼ぶ', async () => {
    const onSelect = vi.fn()
    const { result } = renderHook(() => useNativeTabBar(base, onSelect))
    await waitFor(() => expect(result.current.active).toBe(true))
    await waitFor(() => expect(listeners.tabSelected).toBeDefined())
    act(() => listeners.tabSelected({ tab: 'bookshelf' }))
    expect(onSelect).toHaveBeenCalledWith('bookshelf')
  })

  it('本物のタブバーで別のタブを選ぶと haptic("selection")。今のタブ・押せないタブでは呼ばない（Issue #204）', async () => {
    haptic.mockReset()
    const { result } = renderHook(() => useNativeTabBar({ ...base, timerRunning: true }, vi.fn()))
    await waitFor(() => expect(result.current.active).toBe(true))
    await waitFor(() => expect(listeners.tabSelected).toBeDefined())
    act(() => { listeners.tabSelected({ tab: 'timer' }); listeners.tabSelected({ tab: 'bookshelf' }) })
    expect(haptic).not.toHaveBeenCalled()
    act(() => listeners.tabSelected({ tab: 'settings' }))
    expect(haptic).toHaveBeenCalledWith('selection')
  })

  it('タイマー中に本棚・統計の tabSelected が来ても onSelect を呼ばない', async () => {
    const onSelect = vi.fn()
    const { result } = renderHook(() => useNativeTabBar({ ...base, timerRunning: true }, onSelect))
    await waitFor(() => expect(result.current.active).toBe(true))
    await waitFor(() => expect(listeners.tabSelected).toBeDefined())
    act(() => { listeners.tabSelected({ tab: 'bookshelf' }); listeners.tabSelected({ tab: 'stats' }) })
    expect(onSelect).not.toHaveBeenCalled()
    act(() => listeners.tabSelected({ tab: 'settings' }))
    expect(onSelect).toHaveBeenCalledWith('settings')
  })

  it('管理者でないのに admin の tabSelected が来ても onSelect を呼ばない', async () => {
    const onSelect = vi.fn()
    const { result } = renderHook(() => useNativeTabBar(base, onSelect))
    await waitFor(() => expect(result.current.active).toBe(true))
    await waitFor(() => expect(listeners.tabSelected).toBeDefined())
    act(() => listeners.tabSelected({ tab: 'admin' }))
    expect(onSelect).not.toHaveBeenCalled()
  })

  it('active の間、--native-tab-bar-height に getHeight の値が入る', async () => {
    const { result } = renderHook(() => useNativeTabBar(base, vi.fn()))
    await waitFor(() => expect(result.current.active).toBe(true))
    expect(heightVar()).toBe('83px')
  })

  it('getHeight が失敗したら active は false のまま（Web の帯を出す）', async () => {
    plugin.getHeight.mockImplementation(() => Promise.reject(new Error('x')))
    const { result } = renderHook(() => useNativeTabBar(base, vi.fn()))
    await waitFor(() => expect(plugin.getHeight).toHaveBeenCalled())
    await act(async () => {})
    expect(result.current.active).toBe(false)
    expect(heightVar()).toBe('')
  })

  it('setState が失敗したら active は false に戻り、余白も消す', async () => {
    plugin.setState.mockImplementation(() => Promise.reject(new Error('x')))
    const { result } = renderHook(() => useNativeTabBar(base, vi.fn()))
    await waitFor(() => expect(plugin.setState).toHaveBeenCalled())
    await waitFor(() => expect(result.current.active).toBe(false))
    expect(heightVar()).toBe('')
  })

  it('スイッチと isAvailable は 1 回しか問い合わせない（状態が変わっても）', async () => {
    const { result, rerender } = renderHook(({ s }) => useNativeTabBar(s, vi.fn()), { initialProps: { s: base } })
    await waitFor(() => expect(result.current.active).toBe(true))
    rerender({ s: { ...base, tab: 'stats' } })
    rerender({ s: { ...base, tab: 'settings' } })
    await act(async () => {})
    expect(fetchFlag).toHaveBeenCalledTimes(1)
    expect(plugin.isAvailable).toHaveBeenCalledTimes(1)
  })

  it('アンマウントでリスナーを外し、余白を消す', async () => {
    const { result, unmount } = renderHook(() => useNativeTabBar(base, vi.fn()))
    await waitFor(() => expect(result.current.active).toBe(true))
    await waitFor(() => expect(plugin.addListener).toHaveBeenCalled())
    unmount()
    await waitFor(() => expect(remove).toHaveBeenCalled())
    expect(heightVar()).toBe('')
  })

  // 最後のレビューで見つかったこと
  it('ios でなければ、スイッチ（Supabase）を読みに行かない', async () => {
    env.platform = 'web'
    renderHook(() => useNativeTabBar(base, vi.fn()))
    await act(async () => {})
    expect(fetchFlag).not.toHaveBeenCalled()
  })

  it('使い始めたら、押せる状態に戻す（チュートリアルの途中で画面が読み込み直されたとき）', async () => {
    const { result } = renderHook(() => useNativeTabBar(base, vi.fn()))
    await waitFor(() => expect(result.current.active).toBe(true))
    await waitFor(() => expect(plugin.setInteractive).toHaveBeenCalledWith({ interactive: true }))
  })

  it('setState が失敗して Web の帯に戻すときは、本物のタブバーを隠す', async () => {
    plugin.setState.mockImplementation(() => Promise.reject(new Error('x')))
    const { result } = renderHook(() => useNativeTabBar(base, vi.fn()))
    await waitFor(() => expect(plugin.setState).toHaveBeenCalled())
    await waitFor(() => expect(result.current.active).toBe(false))
    expect(plugin.setVisible).toHaveBeenCalledWith({ visible: false })
  })

  it('addListener が失敗したら（押しても届かない）、Web の帯に戻す', async () => {
    plugin.addListener.mockImplementationOnce(() => Promise.reject(new Error('x')))
    const { result } = renderHook(() => useNativeTabBar(base, vi.fn()))
    await waitFor(() => expect(plugin.addListener).toHaveBeenCalled())
    await waitFor(() => expect(result.current.active).toBe(false))
    expect(heightVar()).toBe('')
  })

  it('選べないタブが押されたら、本物のタブバーの選択を今のタブに戻す', async () => {
    const { result } = renderHook(() => useNativeTabBar({ ...base, timerRunning: true }, vi.fn()))
    await waitFor(() => expect(result.current.active).toBe(true))
    await waitFor(() => expect(listeners.tabSelected).toBeDefined())
    plugin.setState.mockClear()
    act(() => listeners.tabSelected({ tab: 'stats' }))
    await waitFor(() => expect(plugin.setState).toHaveBeenCalledWith({ ...base, timerRunning: true }))
  })

  it('知らないタブの名前が来ても onSelect を呼ばない', async () => {
    const onSelect = vi.fn()
    const { result } = renderHook(() => useNativeTabBar(base, onSelect))
    await waitFor(() => expect(result.current.active).toBe(true))
    await waitFor(() => expect(listeners.tabSelected).toBeDefined())
    act(() => listeners.tabSelected({ tab: 'nope' as Tab }))
    expect(onSelect).not.toHaveBeenCalled()
  })

  it('画面の大きさが変わったら（向きを変えたとき）、高さを測り直す', async () => {
    const { result } = renderHook(() => useNativeTabBar(base, vi.fn()))
    await waitFor(() => expect(result.current.active).toBe(true))
    plugin.getHeight.mockImplementation(() => Promise.resolve({ height: 53 }))
    act(() => { window.dispatchEvent(new Event('resize')) })
    await waitFor(() => expect(heightVar()).toBe('53px'))
  })
})
