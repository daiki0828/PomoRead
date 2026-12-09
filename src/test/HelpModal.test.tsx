import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import HelpModal, { type HelpItem } from '../components/HelpModal'

const items: HelpItem[] = [
  { icon: null, title: 'タイマー', desc: '', detail: 'タイマーの説明' },
  { icon: null, title: '本棚', desc: '', detail: '本棚の説明' },
  { icon: null, title: '統計', desc: '', detail: '統計の説明' },
]

function open() {
  const onClose = vi.fn()
  render(<HelpModal title="使い方" items={items} onClose={onClose} />)
  return onClose
}

const detail = () => document.querySelector('.help-detail-text')?.textContent

describe('使い方の画面', () => {
  it('最初の項目が出て、「前へ」は押せない', () => {
    open()
    expect(detail()).toBe('タイマーの説明')
    expect(screen.getByText('1 / 3')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /前へ/ })).toBeDisabled()
  })

  it('「次へ」「前へ」で項目を移り、最後では「次へ」が押せない', () => {
    open()
    fireEvent.click(screen.getByRole('button', { name: /次へ/ }))
    fireEvent.click(screen.getByRole('button', { name: /次へ/ }))
    expect(detail()).toBe('統計の説明')
    expect(screen.getByRole('button', { name: /次へ/ })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: /前へ/ }))
    expect(detail()).toBe('本棚の説明')
  })

  it('左の一覧から項目を選べる', () => {
    open()
    fireEvent.click(screen.getAllByText('統計')[0])
    expect(detail()).toBe('統計の説明')
    expect(screen.getByText('3 / 3')).toBeInTheDocument()
  })

  it('左右の矢印キーで移り、端より先には進まない', () => {
    open()
    fireEvent.keyDown(window, { key: 'ArrowLeft' })
    expect(detail()).toBe('タイマーの説明')
    for (let i = 0; i < 5; i++) fireEvent.keyDown(window, { key: 'ArrowRight' })
    expect(detail()).toBe('統計の説明')
  })

  it('Esc・×ボタン・外側を押すと閉じる。中を押しても閉じない', () => {
    const onClose = open()
    fireEvent.click(document.querySelector('.help-modal-v2') as HTMLElement)
    expect(onClose).not.toHaveBeenCalled()
    fireEvent.keyDown(window, { key: 'Escape' })
    fireEvent.click(document.querySelector('.help-close-btn') as HTMLElement)
    fireEvent.click(document.querySelector('.help-overlay') as HTMLElement)
    expect(onClose).toHaveBeenCalledTimes(3)
  })
})
