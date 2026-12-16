import { describe, it, expect } from 'vitest'
import { isbnKey } from '../../supabase/functions/_shared/ndlBook'
import cases from './fixtures/isbnCases.json'

// アプリの isbnKey とデータベースの pr_isbn13 が同じ結果になるよう、同じ例を使う（Issue #250）。
// SQL 側は scripts/check-normalize-sql.sh で、使い捨ての PostgreSQL に同じ例を流して確かめる。
describe('isbnKey の例（SQL の pr_isbn13 と共通）', () => {
  it.each(cases)('$in → $out', ({ in: input, out }) => {
    expect(isbnKey(input) ?? null).toBe(out)
  })
})
