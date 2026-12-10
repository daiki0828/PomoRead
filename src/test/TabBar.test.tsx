import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, act } from '@testing-library/react'
import TabBar from '../components/TabBar'

const haptic = vi.hoisted(() => vi.fn())
vi.mock('../lib/native', () => ({ haptic: (k: string) => haptic(k) }))

function setup(props: Partial<Parameters<typeof TabBar>[0]> = {}) {
  const onChange = vi.fn()
  render(<TabBar tab="timer" onChange={onChange} timerRunning={false} isAdmin={false} feedbackUnread={0} {...props} />)
  return { onChange }
}
const labels = () => screen.getAllByRole('button').map(b => b.textContent)

describe('画面の下のタブ', () => {
  it('一般の利用者には 4 つのタブが、タイマー・本棚・統計・設定の順に並ぶ', () => {
    setup()
    expect(labels()).toEqual(['タイマー', '本棚', '統計', '設定'])
  })

  it('管理者には 5 つ並び、管理は設定の前に来る', () => {
    setup({ isAdmin: true })
    expect(labels()).toEqual(['タイマー', '本棚', '統計', '管理', '設定'])
  })

  it('チュートリアルが照らせるよう、どのボタンにも data-tab が付く', () => {
    setup({ isAdmin: true })
    const tabs = [...document.querySelectorAll('.tab-nav [data-tab]')].map(b => b.getAttribute('data-tab'))
    expect(tabs).toEqual(['timer', 'bookshelf', 'stats', 'admin', 'settings'])
  })

  it('タイマーが動いている間は、本棚と統計だけ押せない', () => {
    const { onChange } = setup({ timerRunning: true })
    expect(screen.getByRole('button', { name: '本棚' })).toBeDisabled()
    expect(screen.getByRole('button', { name: '統計' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'タイマー' })).not.toBeDisabled()
    expect(screen.getByRole('button', { name: '設定' })).not.toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: '本棚' }))
    expect(onChange).not.toHaveBeenCalled()
  })

  it('押したタブが onChange に渡る', () => {
    const { onChange } = setup()
    fireEvent.click(screen.getByRole('button', { name: '統計' }))
    expect(onChange).toHaveBeenCalledWith('stats')
  })

  it('未読があると管理のタブに数が出る', () => {
    setup({ isAdmin: true, feedbackUnread: 3 })
    expect(screen.getByLabelText('未読のフィードバック 3 件')).toBeInTheDocument()
  })

  it('選ばれているタブに active が付く', () => {
    setup({ tab: 'bookshelf' })
    expect(screen.getByRole('button', { name: '本棚' })).toHaveClass('active')
  })
})

// 選んでいるタブの印（ガラスのレンズ）は 1 つだけで、タブを切り替えるとその位置へ滑って動く
describe('選んでいるタブの印', () => {
  const place = () => {
    screen.getAllByRole('button').forEach((b, i) => {
      Object.defineProperty(b, 'offsetLeft', { configurable: true, value: 6 + i * 80 })
      Object.defineProperty(b, 'offsetWidth', { configurable: true, value: 76 })
    })
  }
  const lens = () => document.querySelector('.tab-indicator') as HTMLElement

  it('選んでいるタブの位置と幅に合わせて置く', () => {
    const onChange = vi.fn()
    const { rerender } = render(<TabBar tab="timer" onChange={onChange} timerRunning={false} isAdmin={false} feedbackUnread={0} />)
    place()
    rerender(<TabBar tab="stats" onChange={onChange} timerRunning={false} isAdmin={false} feedbackUnread={0} />)
    // 位置は translate で動かす。transform で動かすと、動いている間にふくらませる scale が位置まで引き伸ばし、
    // 右のタブほど行き先を通り過ぎて見える
    expect(lens().style.translate).toBe('166px')
    expect(lens().style.transform).toBe('')
    expect(lens().style.width).toBe('76px')
  })

  it('切り替えている間だけ、レンズを少しふくらませる（moving）', () => {
    vi.useFakeTimers()
    const onChange = vi.fn()
    const { rerender } = render(<TabBar tab="timer" onChange={onChange} timerRunning={false} isAdmin={false} feedbackUnread={0} />)
    place()
    rerender(<TabBar tab="bookshelf" onChange={onChange} timerRunning={false} isAdmin={false} feedbackUnread={0} />)
    expect(lens()).toHaveClass('moving')
    act(() => { vi.advanceTimersByTime(600) })
    expect(lens()).not.toHaveClass('moving')
    vi.useRealTimers()
  })

  it('画面の読み上げには出さない', () => {
    setup()
    expect(lens()).toHaveAttribute('aria-hidden', 'true')
  })
})

describe('タブの振動（Issue #204）', () => {
  it('タブを切り替えると haptic("selection")。今のタブを押しても呼ばない', () => {
    haptic.mockReset()
    setup()
    fireEvent.click(screen.getByRole('button', { name: 'タイマー' }))
    expect(haptic).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: '設定' }))
    expect(haptic).toHaveBeenCalledWith('selection')
  })

  it('押せないタブ（タイマー中の本棚）を押しても haptic を呼ばない', () => {
    haptic.mockReset()
    setup({ timerRunning: true })
    fireEvent.click(screen.getByRole('button', { name: '本棚' }))
    expect(haptic).not.toHaveBeenCalled()
  })
})
