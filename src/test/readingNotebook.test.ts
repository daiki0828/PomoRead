import { describe, it, expect } from 'vitest'
import { buildNotebook, filterNotebook, bookTags, groupByChapter, type NotebookEntry } from '../lib/readingNotebook'
import type { ReadingNote, Session } from '../types'

const s = (id: string, endedAt: string | undefined, endPage?: number, bookId = 'b1', date = '2026-12-10'): Session =>
  ({ id, bookId, bookTitle: '本', date, duration: 25, endedAt, endPage })
const n = (id: string, createdAt: string, sessionId?: string, bookId = 'b1'): ReadingNote =>
  ({ id, bookId, sessionId, body: id, createdAt, updatedAt: createdAt })

const T = (h: number, m = 0) => new Date(2026, 11, 10, h, m).toISOString()

describe('読書ノートの並べ方', () => {
  it('集中の回を新しい順に並べ、メモのない回も入れる', () => {
    const r = buildNotebook('b1', [s('a', T(9)), s('b', T(21))], [], false)
    expect(r.map(e => e.kind === 'session' && e.session.id)).toEqual(['b', 'a'])
  })

  it('その回のメモを付ける', () => {
    const r = buildNotebook('b1', [s('a', T(9))], [n('m', T(9, 5), 'a')], false)
    expect(r).toHaveLength(1)
    expect(r[0]).toMatchObject({ kind: 'session', note: { id: 'm' } })
  })

  it('集中と関係のないメモは、日時の位置に混ぜる', () => {
    const r = buildNotebook('b1', [s('a', T(9)), s('b', T(21))], [n('free', T(12))], false)
    expect(r.map(e => e.kind === 'session' ? e.session.id : e.note.id)).toEqual(['b', 'free', 'a'])
  })

  it('時刻のない回は、その日の終わりとして並べる', () => {
    const r = buildNotebook('b1', [s('old', undefined), s('a', T(21))], [], false)
    expect(r.map(e => e.kind === 'session' && e.session.id)).toEqual(['old', 'a'])
  })

  it('「メモのある回だけ」では、メモのある回とメモだけのものに絞る', () => {
    const r = buildNotebook('b1', [s('a', T(9)), s('b', T(10))], [n('m', T(9), 'a'), n('free', T(12))], true)
    expect(r.map(e => e.kind === 'session' ? e.session.id : e.note.id)).toEqual(['free', 'a'])
  })

  it('前の回からどこまで進んだかを入れる', () => {
    const r = buildNotebook('b1', [s('a', T(9), 80), s('b', T(21), 120)], [], false)
    expect(r[0]).toMatchObject({ kind: 'session', fromPage: 80, pagesRead: 40 })
    expect(r[1]).not.toHaveProperty('fromPage')
  })

  it('ページが減った回と同じ回は、読んだページ数を入れない', () => {
    const r = buildNotebook('b1', [s('a', T(9), 80), s('b', T(10), 80), s('c', T(11), 60)], [], false)
    expect(r[0]).toMatchObject({ fromPage: 80 })
    expect(r[0]).not.toHaveProperty('pagesRead')
    expect(r[1]).not.toHaveProperty('pagesRead')
  })

  it('ページを入れなかった回は、前のページも読んだページ数も入れない', () => {
    const r = buildNotebook('b1', [s('a', T(9), 80), s('b', T(10))], [], false)
    expect(r[0]).not.toHaveProperty('fromPage')
    expect(r[0]).not.toHaveProperty('pagesRead')
  })

  it('ページを入れなかった回は飛ばして、その前の記録から数える', () => {
    const r = buildNotebook('b1', [s('a', T(9), 80), s('b', T(10)), s('c', T(11), 100)], [], false)
    expect(r[0]).toMatchObject({ fromPage: 80, pagesRead: 20 })
  })

  it('ほかの本の回とメモは入れない', () => {
    const r = buildNotebook('b1', [s('x', T(9), 10, 'b2')], [n('y', T(9), undefined, 'b2')], false)
    expect(r).toEqual([])
  })
})

describe('読書ノートの絞り込みと章（Issue #229）', () => {
  const sessions = [s('a', T(9)), s('b', T(12)), s('c', T(15))]
  const notes: ReadingNote[] = [
    { ...n('n1', T(9, 5), 'a'), starred: true, chapter: '第2章', body: 'ふつう' },
    { ...n('n2', T(12, 5), 'b'), chapter: '第1章', body: '#名言 と #あとで調べる' },
    { ...n('free', T(18)), body: '#名言 もう一度' },
  ]
  const entries = buildNotebook('b1', sessions, notes, false)
  const id = (e: NotebookEntry) => e.kind === 'session' ? e.session.id : e.note.id

  it('すべては、そのまま', () => {
    expect(filterNotebook(entries, { kind: 'all' }).map(id)).toEqual(['free', 'c', 'b', 'a'])
  })
  it('★だけは、星のメモのある回とメモだけ', () => {
    expect(filterNotebook(entries, { kind: 'starred' }).map(id)).toEqual(['a'])
  })
  it('タグは、そのタグのあるメモだけ（メモのない回は出さない）', () => {
    expect(filterNotebook(entries, { kind: 'tag', tag: '名言' }).map(id)).toEqual(['free', 'b'])
    expect(filterNotebook(entries, { kind: 'tag', tag: 'ない' })).toEqual([])
  })
  it('その本のタグを、使った数の多い順に（同じ数は先に出た順）', () => {
    expect(bookTags([...notes, { ...n('other', T(20), undefined, 'b2'), body: '#ほかの本' }], 'b1')).toEqual(['名言', 'あとで調べる'])
  })
  it('章ごとにまとめ、章の順は出てきた順、章なしは最後', () => {
    const g = groupByChapter(entries)
    expect(g.map(x => x.chapter)).toEqual(['第1章', '第2章', null])
    expect(g[2].entries.map(id)).toEqual(['free', 'c'])
  })
})
