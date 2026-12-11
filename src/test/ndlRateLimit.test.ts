import { describe, it, expect } from 'vitest'
import { createAskLimiter, NDL_USER_ASKS_PER_MINUTE, NDL_BUSY_PAUSE_MS } from '../../supabase/functions/_shared/ndlCache'

describe('createAskLimiter（Issue #256）', () => {
  it('1 人が 1 分に国立国会図書館までたずねられる回数を超えたら、貯めた答えだけにする', () => {
    const lim = createAskLimiter()
    const t = 1_000_000
    for (let i = 0; i < NDL_USER_ASKS_PER_MINUTE; i++) expect(lim.mayAsk('u1', t + i)).toBe(true)
    expect(lim.mayAsk('u1', t + 100)).toBe(false)
    expect(lim.mayAsk('u2', t + 100)).toBe(true)
    expect(lim.mayAsk('u1', t + 60_001)).toBe(true)
  })

  it('混んでいると分かったら、しばらくはだれも国立国会図書館にたずねない', () => {
    const lim = createAskLimiter()
    lim.markBusy(5_000)
    expect(lim.mayAsk('u1', 5_000 + NDL_BUSY_PAUSE_MS - 1)).toBe(false)
    expect(lim.mayAsk('u1', 5_000 + NDL_BUSY_PAUSE_MS)).toBe(true)
  })
})
