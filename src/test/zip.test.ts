import { describe, it, expect } from 'vitest'
import { makeZip } from '../lib/zip'

const bytes = async (b: Blob) => new Uint8Array(await b.arrayBuffer())
const u32 = (a: Uint8Array, at: number) => (a[at] | (a[at + 1] << 8) | (a[at + 2] << 16) | (a[at + 3] << 24)) >>> 0
const u16 = (a: Uint8Array, at: number) => a[at] | (a[at + 1] << 8)
const indexOf = (a: Uint8Array, sub: Uint8Array) => {
  outer: for (let i = 0; i + sub.length <= a.length; i++) { for (let j = 0; j < sub.length; j++) if (a[i + j] !== sub[j]) continue outer; return i }
  return -1
}

describe('makeZip', () => {
  it('zipの頭と終わりの印が正しく、ファイルの数と名前が入る', async () => {
    const a = await bytes(makeZip([{ name: '三四郎.md', text: 'こんにちは' }, { name: 'b.md', text: 'b' }], new Date(2026, 11, 13)))
    expect(Array.from(a.slice(0, 4))).toEqual([0x50, 0x4b, 0x03, 0x04])
    const end = indexOf(a, new Uint8Array([0x50, 0x4b, 0x05, 0x06]))
    expect(end).toBeGreaterThan(0)
    expect(u16(a, end + 10)).toBe(2)
    expect(indexOf(a, new TextEncoder().encode('三四郎.md'))).toBeGreaterThan(0)
    expect(u16(a, 6) & 0x0800).toBe(0x0800)
  })

  it('CRC-32が正しい', async () => {
    const a = await bytes(makeZip([{ name: 'h.txt', text: 'hello' }], new Date(2026, 11, 13)))
    expect(u32(a, 14)).toBe(0x3610a686)
  })
})
