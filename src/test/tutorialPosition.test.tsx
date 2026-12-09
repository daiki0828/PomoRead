import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import TutorialOverlay from '../components/TutorialOverlay'

// 出てくるときのアニメーション（tutorialFadeIn）は transform を動かす。
// 画面の真ん中に寄せるのに transform を使うと、アニメーションの間だけ打ち消されて、カードが右下にずれて見える
describe('チュートリアルのカードの位置', () => {
  it('最初のカードは、transform を使わずに真ん中に寄せる', () => {
    render(<TutorialOverlay onDone={vi.fn()} onTabChange={vi.fn()} />)
    const card = screen.getByText('PomoRead へようこそ！').closest('.tutorial-tooltip') as HTMLElement
    expect(card.style.transform).toBe('')
    expect(card.style.translate).toBe('-50% -50%')
  })
})
