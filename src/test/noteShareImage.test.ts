import { describe, it, expect } from 'vitest'
import { fitText, NOTE_SIZES, quotedTitle } from '../lib/shareImage'

// 全角 1 字 = 字の大きさの幅、として測る
const measure = (s: string, size: number) => Array.from(s).length * size

describe('fitText', () => {
  it('字の大きさは 72・60・48・40 の 4 段階', () => {
    expect([...NOTE_SIZES]).toEqual([72, 60, 48, 40])
  })
  it('短い言葉は いちばん大きい 72 で載る', () => {
    expect(fitText('あ'.repeat(5), 840, 700, measure)).toEqual({ size: 72, lines: ['あ'.repeat(5)] })
  })
  it('72 で入らなければ、入るいちばん大きい字にする', () => {
    // 72: 1 行 11 字 × 6 行 = 66 字まで。60: 1 行 14 字 × 7 行 = 98 字まで
    const r = fitText('あ'.repeat(90), 840, 700, measure)
    expect(r.size).toBe(60)
    expect(r.lines).toHaveLength(7)
  })
  it('40 でも入らなければ、入る行数まで残して最後を「…」にする', () => {
    const r = fitText('あ'.repeat(300), 840, 700, measure)
    expect(r.size).toBe(40)
    expect(r.lines).toHaveLength(11)
    expect(r.lines[10].endsWith('…')).toBe(true)
    expect(r.lines.every(l => measure(l, 40) <= 840)).toBe(true)
  })
  it('改行で段落を分ける', () => {
    expect(fitText('前\n後', 840, 700, measure).lines).toEqual(['前', '後'])
  })
  it('句読点や閉じかっこを行の頭にしない', () => {
    // 幅 3 字。「ああああ。」は「あああ」「あ。」ではなく、句点を前の行に残す
    const r = fitText('ああああ。', 72 * 3, 700, measure)
    expect(r.lines.some(l => l.startsWith('。'))).toBe(false)
  })
  it('句読点が 2 つ続いても、行が幅からはみ出さない（前の字といっしょに次の行へ送る。レビュー）', () => {
    const r = fitText('あああ。」あ', 72 * 3, 700, measure)
    expect(r.lines.every(l => measure(l, r.size) <= 72 * 3)).toBe(true)
    expect(r.lines.some(l => l.startsWith('。') || l.startsWith('」'))).toBe(false)
    expect(r.lines.join('')).toBe('あああ。」あ')
  })
})

describe('quotedTitle（#280）', () => {
  const m = (s: string) => Array.from(s).length * 10
  it('入るときは『』で囲むだけ', () => {
    expect(quotedTitle('こころ', 100, m)).toBe('『こころ』')
  })
  it('長い名前は、名前だけを切って閉じかっこ 』を残す', () => {
    const r = quotedTitle('あ'.repeat(30), 100, m)
    expect(r.startsWith('『')).toBe(true)
    expect(r.endsWith('…』')).toBe(true)
    expect(m(r)).toBeLessThanOrEqual(100)
  })
})
