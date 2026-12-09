import { describe, it, expect } from 'vitest'
import css from '../index.css?raw'

// 見た目の指定（CSS）は jsdom では効かないので、指定そのものを読んで確かめる
// 狭い画面（スマホのブラウザ、600px 以下）向けの、上のタブの指定だけを集める
const mobileRules = (() => {
  const out: Record<string, string> = {}
  for (const block of css.split('@media (max-width: 600px)').slice(1)) {
    const body = block.slice(block.indexOf('{') + 1)
    for (const m of body.matchAll(/^\s*([^{}@]+?)\s*\{([^}]*)\}/gm)) {
      const sel = m[1].trim()
      if (sel.startsWith('.top-nav')) out[sel] = (out[sel] ?? '') + m[2]
      if (sel.startsWith('}')) break
    }
  }
  return out
})()
const px = (decl: string, prop: string) => Number(decl.match(new RegExp(`(?:^|;|\\s)${prop}:\\s*(\\d+)px`))?.[1] ?? NaN)

describe('スマホのブラウザでの、上のタブ（アイコンだけのとき）', () => {
  // 指で押しやすい大きさ（Apple の目安は 44px 四方）
  it('ボタンは高さ 44px 以上ある', () => {
    expect(px(mobileRules['.top-nav-btn'] ?? '', 'min-height')).toBeGreaterThanOrEqual(44)
  })

  it('ボタンは帯の幅いっぱいに、同じ幅で並ぶ（設定や管理も同じ並びに入る）', () => {
    expect(mobileRules['.top-nav-btn']).toMatch(/flex:\s*1/)
    expect(mobileRules['.top-nav-btn']).toMatch(/justify-content:\s*center/)
    expect(mobileRules['.top-nav-right']).toMatch(/display:\s*contents/)
  })

  it('アイコンは 22px 以上に大きくする', () => {
    const svg = mobileRules['.top-nav-btn svg'] ?? ''
    expect(px(svg, 'width')).toBeGreaterThanOrEqual(22)
    expect(px(svg, 'height')).toBeGreaterThanOrEqual(22)
  })
})
