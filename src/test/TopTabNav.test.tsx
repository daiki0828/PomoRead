import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import TopTabNav from '../components/TopTabNav'

function setup(props: Partial<Parameters<typeof TopTabNav>[0]> = {}) {
  const onChange = vi.fn()
  const r = render(<TopTabNav tab="timer" onChange={onChange} timerRunning={false} isAdmin={false} feedbackUnread={0} {...props} />)
  return { onChange, ...r }
}
const labels = () => screen.getAllByRole('button').map(b => b.textContent)

// ブラウザで開いたときの、画面の上のタブ（タブを下に移す前と同じ形）
describe('画面の上のタブ（ブラウザ）', () => {
  it('タイマー・本棚・統計が左に並び、設定は右の組に入る', () => {
    const { container } = setup()
    expect(labels()).toEqual(['タイマー', '本棚', '統計', '設定'])
    const right = container.querySelector('.top-nav-right')
    expect(right?.textContent).toBe('設定')
  })

  it('管理者には、右の組の設定の前に管理が出る。未読があれば数を出す', () => {
    const { container } = setup({ isAdmin: true, feedbackUnread: 3 })
    expect(container.querySelector('.top-nav-right')?.textContent).toBe('管理3設定')
    expect(screen.getByLabelText('未読のフィードバック 3 件')).toBeInTheDocument()
  })

  it('選んでいるタブに active が付き、押すと onChange が呼ばれる', () => {
    const { onChange } = setup({ tab: 'stats' })
    expect(screen.getByRole('button', { name: '統計' })).toHaveClass('active')
    fireEvent.click(screen.getByRole('button', { name: '本棚' }))
    expect(onChange).toHaveBeenCalledWith('bookshelf')
  })

  it('タイマーが動いている間は、本棚と統計だけ押せない', () => {
    const { onChange } = setup({ timerRunning: true })
    expect(screen.getByRole('button', { name: '本棚' })).toBeDisabled()
    expect(screen.getByRole('button', { name: '統計' })).toBeDisabled()
    expect(screen.getByRole('button', { name: '設定' })).not.toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: '統計' }))
    expect(onChange).not.toHaveBeenCalled()
  })

  it('チュートリアルが照らせるよう、どのボタンにも data-tab が付く', () => {
    const { container } = setup({ isAdmin: true })
    const tabs = [...container.querySelectorAll('[data-tab]')].map(b => b.getAttribute('data-tab'))
    expect(tabs).toEqual(['timer', 'bookshelf', 'stats', 'admin', 'settings'])
  })
})
