import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// Issue #202: 本物のタブバーを、新しいビルドを出さずに止められるようにするスイッチ
const maybeSingle = vi.fn()
const eq = vi.fn()
const select = vi.fn()
const from = vi.fn()
vi.mock('../lib/supabase', () => ({
  supabase: { from: (t: string) => from(t) },
}))

import { fetchNativeTabBarFlag } from '../lib/appFlags'

// 本物と同じく、then されるまで結果を返さない偽物
function thenable<T>(value: T | Promise<T>) {
  // oxlint-disable-next-line unicorn/no-thenable
  return { then: (ok: (v: T) => unknown, ng?: (e: unknown) => unknown) => Promise.resolve(value).then(ok, ng) }
}

describe('fetchNativeTabBarFlag', () => {
  beforeEach(() => {
    from.mockReturnValue({ select })
    select.mockReturnValue({ eq })
    eq.mockReturnValue({ maybeSingle })
  })
  afterEach(() => { vi.useRealTimers() })

  it('値が true なら true', async () => {
    maybeSingle.mockReturnValue(thenable({ data: { enabled: true }, error: null }))
    expect(await fetchNativeTabBarFlag()).toBe(true)
  })

  it('値が false なら false', async () => {
    maybeSingle.mockReturnValue(thenable({ data: { enabled: false }, error: null }))
    expect(await fetchNativeTabBarFlag()).toBe(false)
  })

  it('行がないなら false', async () => {
    maybeSingle.mockReturnValue(thenable({ data: null, error: null }))
    expect(await fetchNativeTabBarFlag()).toBe(false)
  })

  it('エラーなら false', async () => {
    maybeSingle.mockReturnValue(thenable({ data: null, error: { message: 'x' } }))
    expect(await fetchNativeTabBarFlag()).toBe(false)
  })

  it('3 秒たっても返らないなら false', async () => {
    vi.useFakeTimers()
    maybeSingle.mockReturnValue(thenable(new Promise(() => {})))
    const p = fetchNativeTabBarFlag()
    await vi.advanceTimersByTimeAsync(3000)
    expect(await p).toBe(false)
  })

  it('key に native_tab_bar を指定して app_flags から読む', async () => {
    maybeSingle.mockReturnValue(thenable({ data: { enabled: true }, error: null }))
    await fetchNativeTabBarFlag()
    expect(from).toHaveBeenCalledWith('app_flags')
    expect(eq).toHaveBeenCalledWith('key', 'native_tab_bar')
  })
})
