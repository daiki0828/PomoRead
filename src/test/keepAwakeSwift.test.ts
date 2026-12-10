import { describe, it, expect } from 'vitest'
import plugin from '../../ios/App/App/KeepAwakePlugin.swift?raw'
import bridge from '../../ios/App/App/PomoBridgeViewController.swift?raw'
import pbxproj from '../../ios/App/App.xcodeproj/project.pbxproj?raw'

// Swift は CI でビルドできないので、部品が入っていることだけを文字で確かめる（動きは TestFlight で見る）
describe('画面を消さない部品（Swift）', () => {
  it('Web から KeepAwake の名前で呼べ、メインスレッドで画面の自動消灯を切り替える', () => {
    expect(plugin).toMatch(/jsName = "KeepAwake"/)
    expect(plugin).toMatch(/CAPPluginMethod\(name: "set"/)
    expect(plugin).toMatch(/isIdleTimerDisabled/)
    expect(plugin).toMatch(/DispatchQueue\.main/)
  })
  it('アプリの起動時に部品を登録し、Xcode のプロジェクトにも入っている', () => {
    expect(bridge).toMatch(/registerPluginInstance\(KeepAwakePlugin\(\)\)/)
    expect(pbxproj.match(/^.*KeepAwakePlugin\.swift.*$/gm)?.length).toBe(4)
  })
})
