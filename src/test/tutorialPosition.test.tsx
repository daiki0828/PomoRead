import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react'
import TutorialOverlay from '../components/TutorialOverlay'

const renderTutorial = (onTabChange = vi.fn()) => {
  // スポットライトを当てるタブのボタン（画面の上のタブ）
  const nav = document.createElement('div')
  nav.id = 'test-nav'
  nav.innerHTML = `
    <nav class="tab-nav"><button class="tab-btn">タイマー</button><button class="tab-btn">本棚</button><button class="tab-btn">統計</button></nav>
    <div class="tab-nav-right"><button class="tab-btn">設定</button></div>`
  document.body.prepend(nav)
  render(<TutorialOverlay onDone={vi.fn()} onTabChange={onTabChange} />)
  return onTabChange
}

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  document.getElementById('test-nav')?.remove()
})

// 出てくるときのアニメーション（tutorialFadeIn）は transform を動かす。
// 画面の真ん中に寄せるのに transform を使うと、アニメーションの間だけ打ち消されて、カードが右下にずれて見える
describe('チュートリアルのカードの位置', () => {
  it('最初のカードは、transform を使わずに真ん中に寄せる', () => {
    renderTutorial()
    const card = screen.getByText('PomoRead へようこそ！').closest('.tutorial-tooltip') as HTMLElement
    expect(card.style.transform).toBe('')
    expect(card.style.translate).toBe('-50% -50%')
  })
})

// ステップを進めたときの動き（iPhone でガタガタしないように）
describe('チュートリアルの動き', () => {
  it('スポットライトは、位置を transform で動かす（top・left を毎回計算し直さない）', () => {
    renderTutorial()
    fireEvent.click(screen.getByText('次へ →'))
    const spot = document.querySelector('.tutorial-spotlight') as HTMLElement
    expect(spot).not.toBeNull()
    expect(spot.style.transform).toMatch(/^translate\(/)
    expect(spot.style.top).toBe('')
    expect(spot.style.left).toBe('')
  })

  it('タブの切り替えは、スポットライトが動き終わってから行う（描き直しで動きが止まらないように）', () => {
    vi.useFakeTimers()
    const onTabChange = renderTutorial()
    fireEvent.click(screen.getByText('次へ →'))
    expect(onTabChange).not.toHaveBeenCalled()
    act(() => { vi.advanceTimersByTime(400) })
    expect(onTabChange).toHaveBeenCalledWith('timer')
  })
})
