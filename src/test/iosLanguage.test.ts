// App Store の「言語」は、iOS アプリが自分の言語として書いている設定から決まる。
// 英語（en）のままだと、日本語のアプリなのに「英語」と表示される
import { describe, expect, it } from 'vitest'
import infoPlist from '../../ios/App/App/Info.plist?raw'
import pbxproj from '../../ios/App/App.xcodeproj/project.pbxproj?raw'

describe('iOS アプリの言語の設定', () => {
  it('Info.plist の開発言語が日本語（ja）になっている', () => {
    expect(infoPlist).toMatch(/<key>CFBundleDevelopmentRegion<\/key>\s*<string>ja<\/string>/)
  })

  it('Info.plist で対応する言語として日本語だけを書いている', () => {
    expect(infoPlist).toMatch(/<key>CFBundleLocalizations<\/key>\s*<array>\s*<string>ja<\/string>\s*<\/array>/)
  })

  it('Xcode のプロジェクトの開発言語も日本語になっている', () => {
    expect(pbxproj).toMatch(/developmentRegion = ja;/)
    expect(pbxproj).not.toMatch(/knownRegions = \([^)]*\ben\b/)
  })
})
