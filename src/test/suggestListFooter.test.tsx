import { describe, it, expect } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { SuggestList } from '../components/SuggestList'

// 一覧の下の注記（「探しています…」など）は、一覧（listbox）の外に出し、読み上げられるようにする（Issue #250）
describe('SuggestList の注記', () => {
  it('注記は listbox の中に入れず、role="status" で出す', () => {
    render(<SuggestList items={['こころ']} active={-1} onPick={() => {}} render={s => s} footer="探しています…" />)
    const listbox = screen.getByRole('listbox')
    expect(within(listbox).queryByText('探しています…')).toBeNull()
    expect(screen.getByRole('status')).toHaveTextContent('探しています…')
  })
  it('listbox の中は、選べる行と組の見出しだけ', () => {
    render(<SuggestList items={['こころ']} active={-1} onPick={() => {}} render={s => s} footer="探しています…" />)
    const children = Array.from(screen.getByRole('listbox').children)
    expect(children.every(c => c.getAttribute('role') === 'option' || c.getAttribute('role') === 'presentation')).toBe(true)
    expect(children.some(c => c.textContent === '探しています…')).toBe(false)
  })
  it('候補がなく注記だけのときは、listbox を出さず注記だけ出す', () => {
    render(<SuggestList items={[] as string[]} active={-1} onPick={() => {}} render={s => s} footer="探しています…" />)
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(screen.getByRole('status')).toHaveTextContent('探しています…')
  })
})
