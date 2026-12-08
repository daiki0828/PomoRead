import { describe, it, expect } from 'vitest'
import { readingFor, onReadingsUpdated } from '../lib/japanese'

describe('readingFor — 管理画面で保存する読み', () => {
  it('同梱の読みがある本は、辞書を使わずにその読みを返す', async () => {
    expect(await readingFor('東野圭吾')).toBe('ひがしのけいご')
    expect(await readingFor('人間失格')).toBe('にんげんしっかく')
  })
})

describe('onReadingsUpdated', () => {
  it('登録した関数は、戻り値を呼ぶと外れる', () => {
    let called = 0
    const off = onReadingsUpdated(() => { called++ })
    off()
    expect(called).toBe(0)
  })
})
