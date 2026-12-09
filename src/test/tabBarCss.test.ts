import { describe, it, expect } from 'vitest'
import css from '../index.css?raw'

// 見た目の指定（CSS）は jsdom では効かないので、指定そのものを読んで確かめる
const rule = (selector: string) => {
  const m = css.match(new RegExp(`(^|\\n)${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{([^}]*)\\}`))
  return m ? m[2] : ''
}
const zIndex = (selector: string) => Number(rule(selector).match(/z-index:\s*(\d+)/)?.[1])

describe('画面の下のタブの帯', () => {
  // #root がスクロールの箱なので、帯の外（下）に描いたものは切れて、そのうえ余分にスクロールできてしまう
  it('iPhone の下の余白は、帯の外に描いて埋めない（スクロールの箱で切れて、余分にスクロールできてしまう）', () => {
    expect(css).not.toMatch(/\.tab-nav::after/)
    expect(rule('body')).not.toMatch(/padding-bottom:\s*env\(safe-area-inset-bottom\)/)
  })

  // 見本（角の丸いカプセルの形で、画面の下に浮かぶ帯）に合わせる
  it('帯は角の丸いカプセルの形で、iPhone の下のバーの上に浮かせる', () => {
    const nav = rule('.tab-nav')
    expect(nav).toMatch(/border-radius:\s*999px/)
    expect(nav).toMatch(/bottom:\s*calc\([^;]*env\(safe-area-inset-bottom\)/)
    expect(nav).toMatch(/margin(-bottom)?:[^;]*env\(safe-area-inset-bottom\)/)
  })

  it('選んでいるタブの印は、カプセルの形のレンズで、滑って動く', () => {
    const lens = rule('.tab-indicator')
    expect(lens).toMatch(/border-radius:\s*999px/)
    expect(lens).toMatch(/transition:[^;]*transform/)
    expect(rule('.tab-indicator.moving')).toMatch(/scale/)
  })

  // 本の選択や入力の候補の一覧が、帯の下に潜らないようにする
  it('帯は、下に開く一覧より下に重なる', () => {
    const bar = zIndex('.tab-nav')
    for (const sel of ['.book-select-dropdown', '.suggest-list']) {
      expect(bar).toBeLessThan(zIndex(sel))
    }
  })
})
