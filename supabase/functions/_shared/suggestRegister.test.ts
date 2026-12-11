// @vitest-environment node
import { describe, it, expect } from 'vitest'
import { validateInput, matchesNdl, decideRegistration, type RegisterInput, type ExistingRow } from './suggestRegister.ts'
import type { NdlBook } from './ndlBook.ts'

const ndl: NdlBook = { title: '博士の本棚', titleReading: 'はかせのほんだな', author: '小川洋子', publisher: '新潮社', totalPages: 253, isbn: '978-4-10-401305-0', year: 2007 }
const input: RegisterInput = { title: '博士の本棚', author: '小川洋子', publisher: '新潮社', totalPages: 253, genre: 'その他', isbn: '9784104013050' }
const row = (over: Partial<ExistingRow>): ExistingRow => ({ id: 'r1', title: '博士の本棚', author: '小川洋子', publisher: '新潮社', total_pages: 253, isbn: '9784104013050', status: 'approved', ...over })

describe('validateInput', () => {
  it('前後の空白を落として受け取る', () => {
    expect(validateInput({ ...input, title: '  博士の本棚 ', author: ' 小川洋子' })).toEqual(input)
  })
  it('決まったジャンル・1 以上のページ数・200 文字までのタイトルでなければ受け取らない', () => {
    expect(validateInput({ ...input, genre: 'まんが' })).toBeNull()
    expect(validateInput({ ...input, totalPages: 0 })).toBeNull()
    expect(validateInput({ ...input, totalPages: 1.5 })).toBeNull()
    expect(validateInput({ ...input, title: 'あ'.repeat(201) })).toBeNull()
    expect(validateInput({ ...input, title: '   ' })).toBeNull()
    expect(validateInput({ ...input, isbn: '1'.repeat(21) })).toBeNull()
    expect(validateInput(null)).toBeNull()
    expect(validateInput('x')).toBeNull()
  })
  it('ISBN などは空でもよい', () => {
    const { isbn: _, ...noIsbn } = input
    expect(validateInput({ ...noIsbn, isbn: '' })).toEqual(noIsbn)
  })
})

describe('matchesNdl', () => {
  it('国立国会図書館と同じ中身なら合う', () => {
    expect(matchesNdl(input, [ndl])).toBe(true)
  })
  it('表記の揺れ（全角英数字・空白・副題）は同じとみなす', () => {
    expect(matchesNdl({ ...input, title: '博士の本棚 ', author: '小川 洋子' }, [{ ...ndl, title: '博士の本棚 : 記録' }])).toBe(true)
  })
  it('ページ数だけ違う・ISBN がない・ISBN が違うなら合わない', () => {
    expect(matchesNdl({ ...input, totalPages: 254 }, [ndl])).toBe(false)
    const { isbn: _, ...noIsbn } = input
    expect(matchesNdl(noIsbn, [ndl])).toBe(false)
    expect(matchesNdl({ ...input, isbn: '9784101001234' }, [ndl])).toBe(false)
  })
})

describe('decideRegistration', () => {
  it('同じ本がなければ、確かめられたら承認済み、確かめられなければ承認待ちで入れる', () => {
    expect(decideRegistration(input, true, [], [ndl])).toEqual({ action: 'insert', status: 'approved' })
    expect(decideRegistration(input, false, [], [])).toEqual({ action: 'insert', status: 'pending' })
  })
  it('同じ本が承認済み・非表示なら何もしない', () => {
    expect(decideRegistration(input, true, [row({ status: 'approved' })], [ndl])).toEqual({ action: 'none' })
    expect(decideRegistration(input, true, [row({ status: 'hidden' })], [ndl])).toEqual({ action: 'none' })
  })
  it('同じ本が承認待ちで、その行の中身も合えば承認済みに上げ、違えば何もしない', () => {
    expect(decideRegistration(input, true, [row({ id: 'p1', status: 'pending' })], [ndl])).toEqual({ action: 'promote', id: 'p1' })
    expect(decideRegistration(input, true, [row({ id: 'p1', status: 'pending', total_pages: 999 })], [ndl])).toEqual({ action: 'none' })
  })
})
