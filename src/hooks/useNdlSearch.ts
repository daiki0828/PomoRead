import { useEffect, useState } from 'react'
import type { NdlBook } from '../../supabase/functions/_shared/ndlBook.ts'
import { fetchNdlBooks, peekNdlCache, ndlResting, NDL_DEBOUNCE_MS, NDL_MIN_CHARS, NDL_REST_DEBOUNCE_MS } from '../lib/ndlClient'
import { searchNdlViaServer } from '../lib/db'

/** idle: 探していない、loading: 探している、ok: 見つかった（0 冊もある）、busy: 混んでいて断られた、failed: つながらない */
export type NdlSearchStatus = 'idle' | 'loading' | 'ok' | 'busy' | 'failed'
export interface NdlSearchState { books: NdlBook[]; loading: boolean; status: NdlSearchStatus }

const EMPTY: NdlBook[] = []

/**
 * タイトルの入力が止まってから 0.8 秒後に、国立国会図書館サーチをたずねる（Issue #234）。
 * 入力が変わる・止める・画面を閉じると、待ちと問い合わせを取り消す。
 * viaServer（ログインしているとき）は、サーバーに貯めた答えを先に使う（Issue #256）。
 */
export function useNdlSearch(title: string, author: string, enabled: boolean, viaServer = false): NdlSearchState {
  const t = title.trim()
  const a = author.trim()
  const active = enabled && t.length >= NDL_MIN_CHARS
  const key = active ? `${t}\n${a}\n${viaServer ? 's' : ''}` : ''
  const [result, setResult] = useState<{ key: string; books: NdlBook[]; status: NdlSearchStatus }>({ key: '', books: EMPTY, status: 'idle' })
  // 混んでいて休んでいる間は、0.8 秒待たない（Issue #250）。ログインしていなければたずねる先がないので、すぐ「混んでいる」。
  // ログインしていれば、サーバーに貯めた答えだけを短い待ちで聞く
  const resting = key !== '' && ndlResting()

  useEffect(() => {
    if (!key) return
    // t・a・viaServer は key に含まれるので、key と一緒にしか変わらない
    const q = { title: t, author: a }
    // 前に探して覚えている言葉は、たずねない（下で、すぐ結果を返す。Issue #250）
    if (peekNdlCache(q)) return
    if (resting && !viaServer) return
    const ac = new AbortController()
    const timer = setTimeout(() => {
      void fetchNdlBooks(q, ac.signal, viaServer ? searchNdlViaServer : undefined).then(r => {
        if (!ac.signal.aborted) setResult({ key, books: r.status === 'ok' ? r.books : EMPTY, status: r.status })
      })
    }, resting ? NDL_REST_DEBOUNCE_MS : NDL_DEBOUNCE_MS)
    return () => {
      clearTimeout(timer)
      ac.abort()
    }
  }, [key, t, a, viaServer, resting])

  if (!key) return { books: EMPTY, loading: false, status: 'idle' }
  if (result.key !== key) {
    const cached = peekNdlCache({ title: t, author: a })
    if (cached) return { books: cached, loading: false, status: 'ok' }
    if (resting && !viaServer) return { books: EMPTY, loading: false, status: 'busy' }
    return { books: EMPTY, loading: true, status: 'loading' }
  }
  return { books: result.books, loading: false, status: result.status }
}
