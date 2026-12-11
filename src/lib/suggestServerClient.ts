// 本の候補をサーバーにたずねる（Issue #253）。
// 同じ条件の答えはアプリを開いている間覚えて、たずね直さない（覚えるのは 200 件まで。古いものから捨てる）。
// 失敗や取り消しは覚えず、[] を返す（画面は端末にある候補だけを出す）。
import { searchSuggestBooksServer, type SuggestField } from './db'
import { normalize, type BookFilter } from '../suggestBooks'
import type { SuggestBookDB } from '../types'

/** 入力が止まってからサーバーにたずねるまでの時間 */
export const SERVER_DEBOUNCE_MS = 300
/** たずね始める文字数 */
export const SERVER_MIN_CHARS = 1
/** 覚えておく答えの数 */
const CACHE_MAX = 200

const cache = new Map<string, SuggestBookDB[]>()

function cacheKey(q: string, field: SuggestField, filter: BookFilter): string {
  return `${field}|${normalize(q)}|${normalize(filter.author ?? '')}|${normalize(filter.publisher ?? '')}`
}

export async function fetchServerSuggestions(
  q: string,
  field: SuggestField,
  filter: BookFilter,
  signal?: AbortSignal,
): Promise<SuggestBookDB[]> {
  // 言葉が空でも、ほかの欄の文字（しぼり込み）があればたずねる。欄に入っただけで、その著者・出版社の本を出すため
  const hasFilter = !!normalize(filter.author ?? '') || !!normalize(filter.publisher ?? '')
  if (normalize(q).length < SERVER_MIN_CHARS && !hasFilter) return []
  const key = cacheKey(q, field, filter)
  const hit = cache.get(key)
  if (hit) return hit
  let books: SuggestBookDB[] | null
  try {
    books = await searchSuggestBooksServer(q, field, filter, signal)
  } catch {
    books = null
  }
  if (!books || signal?.aborted) return []
  cache.set(key, books)
  if (cache.size > CACHE_MAX) {
    const oldest = cache.keys().next().value
    if (oldest !== undefined) cache.delete(oldest)
  }
  return books
}

/** テスト用: 覚えた答えを消す */
export function resetServerClientForTest(): void {
  cache.clear()
}
