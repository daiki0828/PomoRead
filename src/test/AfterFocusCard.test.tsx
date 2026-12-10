import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import AfterFocusCard from '../components/AfterFocusCard'
import { getDraft, setDraft } from '../lib/noteDrafts'
import type { Book } from '../types'

const book = {
  id: 'b1', title: 'テスト本', author: '著者', totalPages: 300, currentPage: 80,
  genre: 'other', status: 'reading', sessions: 0, createdAt: '2026-11-01',
} as unknown as Book

function renderCard(over: Partial<{ onSave: (p: number, b: string) => void; onLater: () => void }> = {}) {
  const onSave = over.onSave ?? vi.fn()
  const onLater = over.onLater ?? vi.fn()
  render(<AfterFocusCard book={book} sessionMinutes={25} initialPage={80} onSave={onSave} onLater={onLater} />)
  return { onSave, onLater }
}

const pageInput = () => screen.getByLabelText('何ページまで')
const memo = () => screen.getByRole('textbox', { name: 'メモ' })

describe('集中のあとのカード', () => {
  beforeEach(() => localStorage.clear())

  it('はじめは、いまのページが入っている', () => {
    renderCard()
    expect(pageInput()).toHaveValue(80)
    expect(screen.getByText(/25 分/)).toBeInTheDocument()
  })

  it('総ページ数より大きい数では「記録」を押せず、理由を出す', () => {
    renderCard()
    fireEvent.change(pageInput(), { target: { value: '301' } })
    expect(screen.getByRole('button', { name: '記録' })).toBeDisabled()
    expect(screen.getByText(/300 ページまで/)).toBeInTheDocument()
  })

  it('いまより小さい数も記録できる', () => {
    const { onSave } = renderCard()
    fireEvent.change(pageInput(), { target: { value: '40' } })
    fireEvent.click(screen.getByRole('button', { name: '記録' }))
    expect(onSave).toHaveBeenCalledWith(40, '')
  })

  it('メモを書いて「記録」すると、ページとメモを渡し、書きかけを消す', () => {
    const { onSave } = renderCard()
    fireEvent.change(pageInput(), { target: { value: '120' } })
    fireEvent.change(memo(), { target: { value: '伏線がつながる' } })
    expect(getDraft('b1')).toBe('伏線がつながる')
    fireEvent.click(screen.getByRole('button', { name: '記録' }))
    expect(onSave).toHaveBeenCalledWith(120, '伏線がつながる')
    expect(getDraft('b1')).toBe('')
  })

  it('「あとで」で閉じ、書いたメモは書きかけとして残る', () => {
    const { onLater, onSave } = renderCard()
    fireEvent.change(memo(), { target: { value: '途中まで' } })
    fireEvent.click(screen.getByRole('button', { name: 'あとで' }))
    expect(onLater).toHaveBeenCalledTimes(1)
    expect(onSave).not.toHaveBeenCalled()
    expect(getDraft('b1')).toBe('途中まで')
  })

  it('書きかけがあれば、開いたときに出す', () => {
    setDraft('b1', '前に書いた分')
    renderCard()
    expect(memo()).toHaveValue('前に書いた分')
  })
})
