import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import TabBar from '../components/TabBar'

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
