import { useEffect, useState } from 'react'
import type { SuggestBookDB } from '../types'
import type { BookFilter } from '../suggestBooks'
import type { SuggestField } from '../lib/db'
import { fetchServerSuggestions, SERVER_DEBOUNCE_MS, SERVER_MIN_CHARS } from '../lib/suggestServerClient'

export interface ServerSuggestState { books: SuggestBookDB[]; loading: boolean }

const EMPTY: SuggestBookDB[] = []

/**
 * 入力が止まってから 0.3 秒後に、本の候補をサーバーにたずねる（Issue #253）。
 * 入力が変わる・止める・画面を閉じると、待ちと問い合わせを取り消し、古い答えは使わない。
 * つながらないときは何も出さない（画面は端末にある候補だけになる）。
 */
export function useServerSuggest(q: string, field: SuggestField, filter: BookFilter, enabled: boolean): ServerSuggestState {
  const text = q.trim()
  const author = (filter.author ?? '').trim()
  const publisher = (filter.publisher ?? '').trim()
  // 言葉が空でも、しぼり込みがあればたずねる（欄に入っただけで、その著者・出版社の本を出すため）
  const active = enabled && (text.length >= SERVER_MIN_CHARS || !!author || !!publisher)
  const key = active ? [field, text, author, publisher].join('\n') : ''
  const [result, setResult] = useState<{ key: string; books: SuggestBookDB[] }>({ key: '', books: EMPTY })
  // 止めたら前の答えを消す（同じ言葉でまた探したとき、古い答えを一瞬出さないように。Issue #254）
  if (!key && result.key) setResult({ key: '', books: EMPTY })

  useEffect(() => {
    if (!key) return
    const ac = new AbortController()
    const timer = setTimeout(() => {
      // 失敗したら何も出さない（いまの作りでは投げないが、念のため。Issue #254）
      void fetchServerSuggestions(text, field, { author, publisher }, ac.signal)
        .catch(() => EMPTY)
        .then(books => {
          if (!ac.signal.aborted) setResult({ key, books })
        })
    }, SERVER_DEBOUNCE_MS)
    return () => {
      clearTimeout(timer)
      ac.abort()
    }
  }, [key, text, field, author, publisher])

  if (!key) return { books: EMPTY, loading: false }
  if (result.key !== key) return { books: EMPTY, loading: true }
  return { books: result.books, loading: false }
}
