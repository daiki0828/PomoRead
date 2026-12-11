import { useEffect, useState } from 'react'
import type { NdlBook } from '../../supabase/functions/_shared/ndlBook.ts'
import { fetchNdlBooks, NDL_DEBOUNCE_MS, NDL_MIN_CHARS } from '../lib/ndlClient'

export interface NdlSearchState { books: NdlBook[]; loading: boolean }

const EMPTY: NdlBook[] = []

/**
 * タイトルの入力が止まってから 0.8 秒後に、国立国会図書館サーチをたずねる（Issue #234）。
 * 入力が変わる・止める・画面を閉じると、待ちと問い合わせを取り消す。
 */
export function useNdlSearch(title: string, author: string, enabled: boolean): NdlSearchState {
  const t = title.trim()
  const a = author.trim()
  const active = enabled && t.length >= NDL_MIN_CHARS
  const key = active ? `${t}\n${a}` : ''
  const [result, setResult] = useState<{ key: string; books: NdlBook[] }>({ key: '', books: EMPTY })

  useEffect(() => {
    if (!key) return
    const ac = new AbortController()
    const timer = setTimeout(() => {
      void fetchNdlBooks({ title: t, author: a }, ac.signal).then(books => {
        if (!ac.signal.aborted) setResult({ key, books: books ?? EMPTY })
      })
    }, NDL_DEBOUNCE_MS)
    return () => {
      clearTimeout(timer)
      ac.abort()
    }
    // t・a は key に含まれる
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  if (!key) return { books: EMPTY, loading: false }
  if (result.key !== key) return { books: EMPTY, loading: true }
  return { books: result.books, loading: false }
}
