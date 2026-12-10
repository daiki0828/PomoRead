import { describe, it, expect } from 'vitest'
import css from '../index.css?raw'

// 長い一覧の下に出ると見えないので、画面に固定して重ねる
describe('管理画面のエラーの帯', () => {
  it('.admin-toast は画面に固定（position: fixed）', () => {
    const block = css.match(/\.admin-toast\s*\{[^}]*\}/)?.[0] ?? ''
    expect(block).toMatch(/position:\s*fixed/)
  })
})
