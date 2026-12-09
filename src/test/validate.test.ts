import { describe, it, expect } from 'vitest'
import { validateBookFields, hasErrors, formatCcode } from '../lib/validate'

describe('validateBookFields: ISBN', () => {
  it('正しい ISBN-13 はエラーなし（ハイフンと空白は無視する）', () => {
    expect(validateBookFields({ isbn: '978-4-87311-565-8' })).toEqual({})
    expect(validateBookFields({ isbn: '978 4873115658' })).toEqual({})
  })

  it('正しい ISBN-10 はエラーなし（末尾の X も通す）', () => {
    expect(validateBookFields({ isbn: '0-439-42089-X' }).isbn).toBeUndefined()
    expect(validateBookFields({ isbn: '0306406152' })).toEqual({})
  })

  it('ISBN-13 のチェックディジットが違えばエラー', () => {
    expect(validateBookFields({ isbn: '9784873115659' }).isbn).toBe('ISBNのチェックディジットが正しくありません')
  })

  it('ISBN-10 のチェックディジットが違えばエラー', () => {
    expect(validateBookFields({ isbn: '0306406153' }).isbn).toBe('ISBNのチェックディジットが正しくありません')
  })

  it('978・979 で始まらない 13 桁はエラー', () => {
    expect(validateBookFields({ isbn: '9771234567890' }).isbn).toBe('ISBN-13は978または979から始まります')
  })

  it('13 桁に数字以外が入っていればエラー', () => {
    expect(validateBookFields({ isbn: '978487311565A' }).isbn).toBe('ISBN-13は13桁の数字です')
  })

  it('10 桁の途中に X があればエラー', () => {
    expect(validateBookFields({ isbn: '03064X6152' }).isbn).toBe('ISBN-10は数字9桁＋数字orXの形式です')
  })

  it('10 桁でも 13 桁でもなければエラー', () => {
    expect(validateBookFields({ isbn: '12345' }).isbn).toBe('ISBNは10桁または13桁（ハイフン可）で入力してください')
  })

  it('空・空白だけなら確かめない', () => {
    expect(validateBookFields({ isbn: '' })).toEqual({})
    expect(validateBookFields({ isbn: '   ' })).toEqual({})
  })
})

describe('validateBookFields: Cコード・NDC・整理番号', () => {
  it('Cコードは C と 4 桁の数字', () => {
    expect(validateBookFields({ ccode: 'C0093' })).toEqual({})
    expect(validateBookFields({ ccode: '0093' }).ccode).toBe('Cコードは4桁数字で入力してください（例：0093）')
    expect(validateBookFields({ ccode: 'C093' }).ccode).toBeDefined()
  })

  it('NDC は 3 桁の数字と、任意の小数', () => {
    expect(validateBookFields({ ndc: '913' })).toEqual({})
    expect(validateBookFields({ ndc: '913.6' })).toEqual({})
    expect(validateBookFields({ ndc: '91' }).ndc).toBe('NDCは3桁数字（小数点以下任意）の形式です（例：913.6）')
    expect(validateBookFields({ ndc: '913.' }).ndc).toBeDefined()
  })

  it('整理番号は英数字・ハイフン・下線・ひらがな・カタカナ・漢字なら通す', () => {
    expect(validateBookFields({ catalogNumber: 'A-12_あイ漢々' })).toEqual({})
  })

  it('整理番号に空白や記号があればエラー', () => {
    expect(validateBookFields({ catalogNumber: 'A 12' }).catalogNumber).toBe('整理番号に使用できない文字が含まれています')
    expect(validateBookFields({ catalogNumber: 'A/12' }).catalogNumber).toBeDefined()
  })

  it('複数の項目のエラーをまとめて返す', () => {
    const errors = validateBookFields({ isbn: '1', ccode: 'X', ndc: 'Y', catalogNumber: '!' })
    expect(Object.keys(errors).sort()).toEqual(['catalogNumber', 'ccode', 'isbn', 'ndc'])
  })
})

describe('hasErrors', () => {
  it('エラーがなければ false、1 つでもあれば true', () => {
    expect(hasErrors({})).toBe(false)
    expect(hasErrors({ ndc: 'x' })).toBe(true)
  })
})

describe('formatCcode', () => {
  it('先頭の C を付け直し、数字以外を取り除く', () => {
    expect(formatCcode('0093')).toBe('C0093')
    expect(formatCcode('c0093')).toBe('C0093')
    expect(formatCcode('C00-93')).toBe('C0093')
  })

  it('数字がなければ空', () => {
    expect(formatCcode('')).toBe('')
    expect(formatCcode('C')).toBe('')
  })
})
