import { describe, it, expect } from 'vitest'
import swift from '../../ios/App/App/PomoBridgeViewController.swift?raw'

// Swift は CI でビルドできないので、見た目の指定が入っていることだけを文字で確かめる（動きは TestFlight で見る）
describe('本物のタブバーの見た目（Swift）', () => {
  it('押せないタブ（タイマー中の本棚・統計）の色を、灰色にする', () => {
    expect(swift).toMatch(/disabled\.iconColor\s*=/)
    expect(swift).toMatch(/disabled\.titleTextAttributes\s*=/)
  })
  it('選んでいるタブを、アプリの紫（#534AB7、ダークでは #7C75D4）にする', () => {
    expect(swift).toMatch(/0x534AB7/)
    expect(swift).toMatch(/0x7C75D4/)
    expect(swift).toMatch(/tabBar\.tintColor\s*=/)
  })
  it('帯に、アプリの背景の色（#F7F7FB、ダークでは #13131F）をうっすら重ねる', () => {
    expect(swift).toMatch(/0xF7F7FB/)
    expect(swift).toMatch(/0x13131F/)
    expect(swift).toMatch(/backgroundColor\s*=/)
  })
})

// iOS 26 では、すでに並んでいるタブの isEnabled を変えても、タブを選び直すまで灰色にならなかった（TestFlight のビルド 196）。
// 押せる・押せないが変わったときは、タブを作り直して、すぐに見た目へ反映する
describe('タイマーを始めたら、すぐに本棚と統計を灰色にする（Swift）', () => {
  it('押せる・押せないの並びが変わったら、タブを作り直す', () => {
    expect(swift).toMatch(/itemsKey/)
    expect(swift).toMatch(/if key != itemsKey/)
  })
})
