import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react'

// Issue #202: 本物のタブバーのときは、光の枠ではなく、下向きの矢印でタブを指す
const plugin = vi.hoisted(() => ({
  setInteractive: vi.fn((_o: { interactive: boolean }) => Promise.resolve()),
  getTabFrames: vi.fn(() => Promise.resolve({ frames: [
    { tab: 'timer', left: 0, width: 80 },
    { tab: 'bookshelf', left: 80, width: 80 },
    { tab: 'stats', left: 160, width: 80 },
    { tab: 'settings', left: 240, width: 80 },
  ] })),
}))
vi.mock('../lib/nativeTabBar', () => ({ NativeTabBar: plugin }))

import TutorialOverlay from '../components/TutorialOverlay'

const next = () => fireEvent.click(screen.getByText('次へ →'))
const lastInteractive = () => { const c = plugin.setInteractive.mock.calls; return c[c.length - 1]?.[0].interactive }

describe('本物のタブバーのときのチュートリアル', () => {
  beforeEach(() => { vi.clearAllMocks() })
  afterEach(() => { cleanup(); document.getElementById('test-nav')?.remove() })

  it('開いたら本物のタブバーを押せなくする', async () => {
    render(<TutorialOverlay nativeTabBar onDone={vi.fn()} onTabChange={vi.fn()} />)
    await waitFor(() => expect(lastInteractive()).toBe(false))
  })

  it('スキップで閉じたら、押せるように戻す', async () => {
    const onDone = vi.fn()
    const { unmount } = render(<TutorialOverlay nativeTabBar onDone={onDone} onTabChange={vi.fn()} />)
    fireEvent.click(screen.getByText('スキップ'))
    expect(onDone).toHaveBeenCalled()
    unmount()
    await waitFor(() => expect(lastInteractive()).toBe(true))
  })

  it('タブのステップでも、光の枠（.tutorial-spotlight）を出さない', async () => {
    render(<TutorialOverlay nativeTabBar onDone={vi.fn()} onTabChange={vi.fn()} />)
    next(); next()
    await screen.findByText('下の本棚のタブ')
    expect(document.querySelector('.tutorial-spotlight')).toBeNull()
  })

  it('タブのステップで、カードに「下の〇〇のタブ」と出る', async () => {
    render(<TutorialOverlay nativeTabBar onDone={vi.fn()} onTabChange={vi.fn()} />)
    next()
    expect(await screen.findByText('下のタイマーのタブ')).toBeTruthy()
    next(); expect(await screen.findByText('下の本棚のタブ')).toBeTruthy()
    next(); expect(await screen.findByText('下の統計のタブ')).toBeTruthy()
    next(); expect(await screen.findByText('下の設定のタブ')).toBeTruthy()
  })

  it('矢印（.tutorial-arrow）の left が、そのタブの真ん中', async () => {
    render(<TutorialOverlay nativeTabBar onDone={vi.fn()} onTabChange={vi.fn()} />)
    next(); next()
    await waitFor(() => expect((document.querySelector('.tutorial-arrow') as HTMLElement | null)?.style.left).toBe('120px'))
  })

  it('最初のステップ（ようこそ）では矢印を出さない', async () => {
    render(<TutorialOverlay nativeTabBar onDone={vi.fn()} onTabChange={vi.fn()} />)
    await waitFor(() => expect(plugin.getTabFrames).toHaveBeenCalled())
    expect(document.querySelector('.tutorial-arrow')).toBeNull()
  })

  it('getTabFrames が失敗したら矢印を出さず、カードは画面の真ん中', async () => {
    plugin.getTabFrames.mockImplementationOnce(() => Promise.reject(new Error('x')))
    render(<TutorialOverlay nativeTabBar onDone={vi.fn()} onTabChange={vi.fn()} />)
    await waitFor(() => expect(plugin.getTabFrames).toHaveBeenCalled())
    next(); next()
    await screen.findByText('下の本棚のタブ')
    expect(document.querySelector('.tutorial-arrow')).toBeNull()
    const card = screen.getByText('本棚').closest('.tutorial-tooltip') as HTMLElement
    expect(card.style.translate).toBe('-50% -50%')
  })

  it('本物のタブバーでないときは、いまと同じく光の枠を出し、プラグインを呼ばない', () => {
    const nav = document.createElement('div')
    nav.id = 'test-nav'
    nav.innerHTML = '<button data-tab="timer">タイマー</button><button data-tab="bookshelf">本棚</button>'
    document.body.prepend(nav)
    render(<TutorialOverlay onDone={vi.fn()} onTabChange={vi.fn()} />)
    next()
    expect(document.querySelector('.tutorial-spotlight')).not.toBeNull()
    expect(document.querySelector('.tutorial-arrow')).toBeNull()
    expect(screen.queryByText('下のタイマーのタブ')).toBeNull()
    expect(plugin.setInteractive).not.toHaveBeenCalled()
    expect(plugin.getTabFrames).not.toHaveBeenCalled()
  })
})
