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
    expect(lens).toMatch(/transition:[^;]*translate/)
    expect(lens).not.toMatch(/transition:[^;]*transform/)
    expect(rule('.tab-indicator.moving')).toMatch(/scale/)
  })

  // パソコンや iPad では、帯を広めにして、タブどうしの間隔をゆったりさせる
  it('パソコン・iPad での帯の幅は、最大 720px まで広がる', () => {
    expect(rule('.tab-nav')).toMatch(/max-width:\s*720px/)
  })

  // 動いている間にふくらんだレンズが、帯の上下や端から外にはみ出さないようにする
  // （帯の内側の余白は 6px。いちばん端のタブでも、横に 6px 以上広がらない大きさにする）
  it('動いている間のレンズは、縦にはふくらまず、横も少しだけ広がる', () => {
    const m = rule('.tab-indicator.moving').match(/scale:\s*([\d.]+)(?:\s+([\d.]+))?/)
    expect(m).not.toBeNull()
    const sx = Number(m![1])
    const sy = Number(m![2] ?? m![1])
    expect(sy).toBeLessThanOrEqual(1)
    expect(sx).toBeLessThanOrEqual(1.08)
  })

  // 行き先を通り過ぎてから戻る、ばねのような動きにしない
  it('レンズは行き先を通り過ぎずに止まる', () => {
    const t = rule('.tab-indicator').match(/transition:([^;]*)/)?.[1] ?? ''
    const curves = [...t.matchAll(/cubic-bezier\(([^)]*)\)/g)].map(c => c[1].split(',').map(Number))
    expect(curves.length).toBeGreaterThan(0)
    for (const [, y1, , y2] of curves) {
      expect(y1).toBeLessThanOrEqual(1)
      expect(y2).toBeLessThanOrEqual(1)
    }
  })

  // 本の選択や入力の候補の一覧が、帯の下に潜らないようにする
  it('帯は、下に開く一覧より下に重なる', () => {
    const bar = zIndex('.tab-nav')
    for (const sel of ['.book-select-dropdown', '.suggest-list']) {
      expect(bar).toBeLessThan(zIndex(sel))
    }
  })
})

// Issue #202: iPhone アプリの本物のタブバーは Web の画面の上に重なるので、その高さぶんの余白を取る
describe('本物のタブバーの余白', () => {
  it('アプリの枠の下の余白に --native-tab-bar-height を使う', () => {
    expect(rule('.app-native')).toMatch(/padding-bottom:\s*var\(--native-tab-bar-height,\s*0px\)/)
  })
  it('画面の下に出るお知らせ（.banned-toast）を、タブバーの高さぶん上にずらす', () => {
    expect(rule('.banned-toast')).toMatch(/bottom:\s*calc\([^;]*var\(--native-tab-bar-height,\s*0px\)/)
  })
})

// 動いている間も、丸はアプリの色（紫）のまま。白いガラスにすると、ダークでは灰色に見えて、下の文字も白っぽく隠れる
describe('動いている間の丸の色', () => {
  it('背景とふちに、アプリの色（--accent）を使う', () => {
    const moving = rule('.tab-indicator.moving')
    expect(moving).toMatch(/background:[^;]*var\(--accent/)
    expect(moving).toMatch(/border-color:[^;]*var\(--accent/)
  })
  it('白い背景・白いふち・白い光を使わない', () => {
    const moving = rule('.tab-indicator.moving')
    expect(moving).not.toMatch(/rgba\(255,\s*255,\s*255/)
  })
})
