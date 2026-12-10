import { describe, it, expect } from 'vitest'
import { bubbleTail } from '../components/TutorialOverlay'

// しっぽの根もとは、カード（幅 320px・画面の真ん中）の下のふちの中に収め、先はタブの真ん中に置く
describe('bubbleTail', () => {
  it('タブがカードの真下なら、根もとはタブの真上', () => {
    expect(bubbleTail(195, 390)).toEqual({ baseLeft: 183, baseRight: 207, tip: 195 })
  })
  it('タブが左はしなら、根もとはカードの左はしの内側にとどめる', () => {
    // カードの左はしは 35px。角の丸みをよけて 24px 内側（59）を根もとの真ん中にする
    expect(bubbleTail(40, 390)).toEqual({ baseLeft: 47, baseRight: 71, tip: 40 })
  })
  it('タブが右はしなら、根もとはカードの右はしの内側にとどめる', () => {
    expect(bubbleTail(360, 390)).toEqual({ baseLeft: 319, baseRight: 343, tip: 360 })
  })
  it('画面がカードより狭いときも、根もとは画面の中に収める', () => {
    const t = bubbleTail(10, 300)
    expect(t.baseLeft).toBeGreaterThanOrEqual(0)
    expect(t.baseRight).toBeLessThanOrEqual(300)
  })
})
