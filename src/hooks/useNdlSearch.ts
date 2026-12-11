import { useEffect, useState } from 'react'
import type { NdlBook } from '../../supabase/functions/_shared/ndlBook.ts'
import { fetchNdlBooks, NDL_DEBOUNCE_MS, NDL_MIN_CHARS } from '../lib/ndlClient'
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

  useEffect(() => {
    if (!key) return
    const ac = new AbortController()
    const timer = setTimeout(() => {
      void fetchNdlBooks({ title: t, author: a }, ac.signal, viaServer ? searchNdlViaServer : undefined).then(r => {
        if (!ac.signal.aborted) setResult({ key, books: r.status === 'ok' ? r.books : EMPTY, status: r.status })
      })
    }, NDL_DEBOUNCE_MS)
    return () => {
      clearTimeout(timer)
      ac.abort()
    }
    // t・a・viaServer は key に含まれる
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  if (!key) return { books: EMPTY, loading: false, status: 'idle' }
  if (result.key !== key) return { books: EMPTY, loading: true, status: 'loading' }
  return { books: result.books, loading: false, status: result.status }
}
