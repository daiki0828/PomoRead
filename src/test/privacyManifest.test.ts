import { describe, it, expect } from 'vitest'
import manifest from '../../ios/App/App/PrivacyInfo.xcprivacy?raw'
import pkg from '../../package.json'

// App Store Connect は、決められた API を使うのに申告がないと受け付けない（ITMS-91053）
describe('iOS のプライバシーの申告', () => {
  it('@capacitor/filesystem を使うなら、ファイルの日時（C617.1）を申告している', () => {
    expect(Object.keys(pkg.dependencies)).toContain('@capacitor/filesystem')
    const block = manifest.match(/<string>NSPrivacyAccessedAPICategoryFileTimestamp<\/string>\s*<key>NSPrivacyAccessedAPITypeReasons<\/key>\s*<array>([\s\S]*?)<\/array>/)
    expect(block?.[1]).toContain('<string>C617.1</string>')
  })
})
