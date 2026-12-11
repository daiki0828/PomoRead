import { describe, it, expect } from 'vitest'
import { normalize } from '../suggestBooks'
import cases from './fixtures/normalizeCases.json'

// アプリの normalize とデータベースの pr_normalize が同じ結果になるよう、同じ例を使う（Issue #253）。
// SQL 側は scripts/check-normalize-sql.sh で、使い捨ての PostgreSQL に同じ例を流して確かめる。
describe('normalize の例（SQL の pr_normalize と共通）', () => {
  it('例が 20 件以上ある', () => {
    expect(cases.length).toBeGreaterThanOrEqual(20)
  })
  it.each(cases)('$in → $out', ({ in: input, out }) => {
    expect(normalize(input)).toBe(out)
  })
})
