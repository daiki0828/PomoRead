import { describe, it, expect } from 'vitest'
import { reflectionGroups, reflectionSummary } from '../lib/bookReflection'
import type { ReadingNote, Session } from '../types'

const D = (day: number) => new Date(2026, 11, day, 10).toISOString()
const s = (id: string, day: number, duration = 25, bookId = 'b1'): Session =>
  ({ id, bookId, bookTitle: '本', date: `2026-12-${String(day).padStart(2, '0')}`, duration, endedAt: D(day) })
const n = (id: string, day: number, opts: { sessionId?: string; chapter?: string; starred?: boolean; bookId?: string } = {}): ReadingNote =>
  ({ id, bookId: opts.bookId ?? 'b1', sessionId: opts.sessionId, body: id, createdAt: D(day), updatedAt: D(day), chapter: opts.chapter, starred: opts.starred })

const ids = (g: { entries: { note?: ReadingNote }[] }) => g.entries.map(e => e.note?.id)

describe('感想の画面の読書ノート', () => {
  it('メモを古い順に、章は読んだ順で、章なしは最後にまとめる', () => {
    const notes = [n('二', 5, { chapter: '第二章' }), n('一a', 3, { chapter: '第一章' }), n('なし', 4), n('一b', 6, { chapter: '第一章' })]
    const r = reflectionGroups('b1', [], notes, false)
    expect(r.map(g => g.chapter)).toEqual(['第一章', '第二章', null])
    expect(ids(r[0])).toEqual(['一a', '一b'])
  })

  it('メモのない集中の回は出さない', () => {
    const r = reflectionGroups('b1', [s('empty', 2), s('with', 3)], [n('m', 3, { sessionId: 'with' })], false)
    expect(r.flatMap(g => g.entries)).toHaveLength(1)
    expect(ids(r[0])).toEqual(['m'])
  })

  it('★だけでは、★のメモだけを章ごとに残す', () => {
    const notes = [n('a', 3, { chapter: '第一章', starred: true }), n('b', 4, { chapter: '第一章' }), n('c', 5, { chapter: '第二章' })]
    const r = reflectionGroups('b1', [], notes, true)
    expect(r.map(g => g.chapter)).toEqual(['第一章'])
    expect(ids(r[0])).toEqual(['a'])
  })

  it('ほかの本のメモは入れない', () => {
    const r = reflectionGroups('b1', [], [n('mine', 3), n('other', 4, { bookId: 'b2' })], false)
    expect(r.flatMap(ids)).toEqual(['mine'])
  })

  it('集計: 最初と最後の日・合計の分・回数', () => {
    expect(reflectionSummary('b1', [s('x', 13, 30), s('y', 1, 25), s('z', 5, 40, 'b2')]))
      .toEqual({ firstDate: '2026-12-01', lastDate: '2026-12-13', totalMin: 55, count: 2 })
    expect(reflectionSummary('b1', [])).toEqual({ firstDate: null, lastDate: null, totalMin: 0, count: 0 })
  })
})
