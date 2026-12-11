// 国立国会図書館サーチ（NDL サーチ）への問い合わせ（Issue #234）
// 負担をかけないよう、同じ条件は覚えてたずね直さず、混んでいると断られたら 30 秒は休む。
// 失敗しても例外は外に出さず null を返す（候補は、いまの候補だけで続ける）。
import { ndlSearchUrl, parseNdlRss, normalize, type NdlBook } from '../../supabase/functions/_shared/ndlBook.ts'

/** 入力が止まってから探すまでの時間 */
export const NDL_DEBOUNCE_MS = 800
/** 探し始める文字数 */
export const NDL_MIN_CHARS = 2
/** 429（混んでいる）のあとに休む時間 */
export const NDL_COOLDOWN_MS = 30_000

const cache = new Map<string, NdlBook[]>()
let cooldownUntil = 0

export interface NdlQuery { title: string; author: string }

function cacheKey(q: NdlQuery): string {
  return `${normalize(q.title)}|${normalize(q.author)}`
}

export async function fetchNdlBooks(q: NdlQuery, signal?: AbortSignal): Promise<NdlBook[] | null> {
  const key = cacheKey(q)
  const hit = cache.get(key)
  if (hit) return hit
  if (Date.now() < cooldownUntil) return null
  try {
    const res = await fetch(ndlSearchUrl({ title: q.title, author: q.author }), { signal })
    if (res.status === 429) {
      cooldownUntil = Date.now() + NDL_COOLDOWN_MS
      return null
    }
    if (!res.ok) return null
    const books = parseNdlRss(await res.text())
    cache.set(key, books)
    return books
  } catch {
    // つながらない・取り消された → 何も出さない
    return null
  }
}

/** 覚えた結果と休みを消す（テスト用） */
export function resetNdlClientForTest(): void {
  cache.clear()
  cooldownUntil = 0
}
