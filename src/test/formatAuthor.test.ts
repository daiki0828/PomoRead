import { describe, it, expect } from 'vitest'
import { formatAuthor } from '../lib/format'

describe('formatAuthor', () => {
  it('「姓, 名」を「姓・名」にする', () => {
    expect(formatAuthor('夏目, 漱石')).toBe('夏目・漱石')
  })

  it('複数の著者は 2 つずつ組にして、カンマでつなぐ', () => {
    expect(formatAuthor('Boswell, Dustin, Foucher, Trevor')).toBe('Boswell・Dustin, Foucher・Trevor')
  })

  it('組にならない最後の名前は、そのまま残す', () => {
    expect(formatAuthor('Boswell, Dustin, Foucher')).toBe('Boswell・Dustin, Foucher')
  })

  it('カンマがなければ、半角・全角の空白を・にする', () => {
    expect(formatAuthor('夏目 漱石')).toBe('夏目・漱石')
    expect(formatAuthor('夏目　漱石')).toBe('夏目・漱石')
    expect(formatAuthor('Dustin  Boswell')).toBe('Dustin・Boswell')
  })

  it('1 語ならそのまま', () => {
    expect(formatAuthor('村上春樹')).toBe('村上春樹')
  })
})
