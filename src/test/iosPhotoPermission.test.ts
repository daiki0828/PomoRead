// 共有の画面（iOS の共有シート）の「画像を保存」は、写真ライブラリに書き込む。
// Info.plist にその理由の文（NSPhotoLibraryAddUsageDescription）がないと、押した瞬間にアプリが落ちる
import { describe, expect, it } from 'vitest'
import infoPlist from '../../ios/App/App/Info.plist?raw'

describe('写真に保存するための許可の説明', () => {
  it('Info.plist に、写真に保存する理由が日本語で書いてある', () => {
    const m = infoPlist.match(/<key>NSPhotoLibraryAddUsageDescription<\/key>\s*<string>([^<]+)<\/string>/)
    expect(m).not.toBeNull()
    expect(m?.[1]).toMatch(/画像|写真/)
  })
})
