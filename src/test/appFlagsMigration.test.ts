import { describe, it, expect } from 'vitest'
import sql from '../../supabase/migrations/20261210000000_app_flags.sql?raw'

// Supabase では、新しい表に anon・authenticated の全部の権限が最初から付く。
// GRANT は足すだけなので、先に全部外してから、読む・書き換えるだけを付ける
describe('app_flags の権限', () => {
  it('先に anon・authenticated の権限を全部外してから、必要なものだけ付ける', () => {
    const revoke = sql.search(/REVOKE ALL ON public\.app_flags FROM PUBLIC, anon, authenticated;/)
    const grant = sql.search(/GRANT SELECT ON public\.app_flags/)
    expect(revoke).toBeGreaterThan(-1)
    expect(revoke).toBeLessThan(grant)
  })
})
