// @vitest-environment node
import { describe, it, expect } from 'vitest'
import { validateInput, titleKeyPrefix, isIsbnConflict, matchesNdl, decideRegistration, buildInsertRow, buildPromoteUpdate, type RegisterInput, type ExistingRow } from './suggestRegister.ts'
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
  it('13 桁や 10 桁に読めない ISBN は、捨てて受け取る（Issue #250）', () => {
    expect(validateInput({ ...input, isbn: 'abc' })).toEqual((({ isbn: _, ...rest }) => rest)(input))
    expect(validateInput({ ...input, isbn: '978-4-10-401305' })?.isbn).toBeUndefined()
    expect(validateInput({ ...input, isbn: '4-10-401305-X' })?.isbn).toBe('4-10-401305-X')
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
  it('同じ本が承認済み・非表示なら何もしない。承認済みなら、選ばれた回数を数える行を返す（Issue #253）', () => {
    expect(decideRegistration(input, true, [row({ id: 'a1', status: 'approved' })], [ndl])).toEqual({ action: 'none', pickedId: 'a1' })
    expect(decideRegistration(input, true, [row({ status: 'hidden' })], [ndl])).toEqual({ action: 'none' })
  })
  it('承認待ち・非表示しかなければ、回数は数えない（Issue #253）', () => {
    expect(decideRegistration(input, true, [row({ id: 'p1', status: 'pending', total_pages: 999 })], [ndl])).toEqual({ action: 'none' })
    expect(decideRegistration(input, true, [row({ id: 'h1', status: 'hidden' }), row({ id: 'a2', status: 'approved' })], [ndl])).toEqual({ action: 'none', pickedId: 'a2' })
  })
  it('同じ本が承認待ちで、その行の中身も合えば承認済みに上げ、違えば何もしない', () => {
    expect(decideRegistration(input, true, [row({ id: 'p1', status: 'pending' })], [ndl])).toEqual({ action: 'promote', id: 'p1' })
    expect(decideRegistration(input, true, [row({ id: 'p1', status: 'pending', total_pages: 999 })], [ndl])).toEqual({ action: 'none' })
  })
})

describe('最終レビューの指摘（Issue #234）', () => {
  it('同じ本が承認待ちと非表示の両方にあれば、承認済みに上げない', () => {
    const existing = [row({ id: 'p1', status: 'pending' }), row({ id: 'h1', status: 'hidden' })]
    expect(decideRegistration(input, true, existing, [ndl])).toEqual({ action: 'none' })
  })

  it('同じ本の承認待ちが複数あれば、中身が合う行を上げる', () => {
    const existing = [row({ id: 'p1', status: 'pending', total_pages: 999 }), row({ id: 'p2', status: 'pending' })]
    expect(decideRegistration(input, true, existing, [ndl])).toEqual({ action: 'promote', id: 'p2' })
  })

  it('管理者が登録した本は、確かめられなくても承認済みで入れる', () => {
    expect(decideRegistration(input, false, [], [], true)).toEqual({ action: 'insert', status: 'approved' })
  })

  it('承認済みで入れるときは、国立国会図書館の書き方で保存し、確かめていない項目は入れない', () => {
    const r = buildInsertRow({ ...input, title: '博士の本棚 : 宣伝の文', ccode: '0193', ndc: '913', titleReading: 'はかせ', authorReading: 'おがわようこ' }, ndl, 'approved', 'u1')
    expect(r).toMatchObject({ title: '博士の本棚', author: '小川洋子', publisher: '新潮社', total_pages: 253, isbn: '9784104013050', ccode: null, ndc: null, catalog_number: null, title_reading: 'はかせのほんだな', author_reading: 'おがわようこ', status: 'approved', created_by: 'u1' })
  })

  it('承認待ちで入れるときは、送られた中身と読みをそのまま保存する', () => {
    const r = buildInsertRow({ ...input, ccode: '0193', titleReading: 'はかせのほんだな', authorReading: 'おがわようこ' }, undefined, 'pending', 'u1')
    expect(r).toMatchObject({ title: '博士の本棚', isbn: '9784104013050', ccode: '0193', title_reading: 'はかせのほんだな', author_reading: 'おがわようこ', status: 'pending' })
  })

  it('承認済みに上げるときも、国立国会図書館の書き方に直し、確かめていない項目を消す', () => {
    expect(buildPromoteUpdate(ndl)).toEqual({ status: 'approved', title: '博士の本棚', author: '小川洋子', publisher: '新潮社', total_pages: 253, isbn: '9784104013050', ccode: null, catalog_number: null, ndc: null, title_reading: 'はかせのほんだな' })
  })

  it('読みは 200 文字まで受け取る', () => {
    expect(validateInput({ ...input, titleReading: 'あ'.repeat(201) })).toBeNull()
    expect(validateInput({ ...input, titleReading: 'はかせ', authorReading: 'おがわ' })).toMatchObject({ titleReading: 'はかせ', authorReading: 'おがわ' })
  })
})

describe('著者名の読み（Issue #261）', () => {
  it('アプリが読みを送れなかったら、国立国会図書館の読みを入れる', () => {
    const r = buildInsertRow({ ...input, titleReading: undefined, authorReading: undefined }, { ...ndl, authorReading: 'おがわようこ' }, 'approved', 'u1')
    expect(r).toMatchObject({ title_reading: 'はかせのほんだな', author_reading: 'おがわようこ' })
  })
  it('アプリの読みがあれば、著者名はそちらを使う', () => {
    const r = buildInsertRow({ ...input, authorReading: 'おがわ ようこ' }, { ...ndl, authorReading: 'おがわようこ' }, 'approved', 'u1')
    expect(r.author_reading).toBe('おがわ ようこ')
  })
  it('承認待ちから上げるとき、国立国会図書館の読みがあれば入れる', () => {
    expect(buildPromoteUpdate({ ...ndl, authorReading: 'おがわようこ' })).toMatchObject({ title_reading: 'はかせのほんだな', author_reading: 'おがわようこ' })
  })
  it('承認待ちから上げるとき、読みがなければ読みの列は変えない', () => {
    const u = buildPromoteUpdate({ ...ndl, titleReading: undefined })
    expect('title_reading' in u).toBe(false)
    expect('author_reading' in u).toBe(false)
  })
})

describe('titleKeyPrefix（Issue #250）', () => {
  it('副題を除いてそろえたタイトルを、前方一致の形で返す', () => {
    expect(titleKeyPrefix('ハカセの本棚 : 新装版')).toBe('はかせの本棚')
  })
  it('% と _ と \\ は文字として扱う', () => {
    expect(titleKeyPrefix('100%_本\\')).toBe('100\\%\\_本\\\\')
  })
  it('* より後ろは使わない（PostgREST では何にでも合う印のため）', () => {
    expect(titleKeyPrefix('ア*イ')).toBe('あ')
  })
  it('何も残らなければ null', () => {
    expect(titleKeyPrefix('*')).toBeNull()
    expect(titleKeyPrefix('   ')).toBeNull()
  })
})

describe('isIsbnConflict（Issue #250）', () => {
  it('ISBN の一意の決まりに当たったときだけ true', () => {
    expect(isIsbnConflict({ code: '23505', message: 'duplicate key value violates unique constraint "suggest_books_isbn_key_unique"' })).toBe(true)
    expect(isIsbnConflict({ code: '23505', message: 'duplicate key value violates unique constraint "suggest_books_pkey"' })).toBe(false)
    expect(isIsbnConflict({ code: '42501', message: 'suggest_books_isbn_key_unique' })).toBe(false)
    expect(isIsbnConflict(null)).toBe(false)
  })
})
