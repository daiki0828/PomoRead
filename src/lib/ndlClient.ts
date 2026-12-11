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
/** 返事を待つ長さ。これを過ぎたらあきらめる（「探しています…」が出たままにならないように） */
export const NDL_TIMEOUT_MS = 8_000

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
  const ac = new AbortController()
  const timer = setTimeout(() => ac.abort(), NDL_TIMEOUT_MS)
  const onAbort = () => ac.abort()
  signal?.addEventListener('abort', onAbort)
  if (signal?.aborted) ac.abort()
  try {
    const res = await fetch(ndlSearchUrl({ title: q.title, author: q.author }), { signal: ac.signal })
    if (res.status === 429) {
      cooldownUntil = Date.now() + NDL_COOLDOWN_MS
      return null
    }
    if (!res.ok) return null
    const text = await res.text()
    const books = parseNdlRss(text)
    // RSS でない返事（止まっているときの案内の画面など）は覚えない。次に同じ言葉で探したときに、たずね直す
    if (/<rss[\s>]/.test(text)) cache.set(key, books)
    return books
  } catch {
    // つながらない・取り消された・時間切れ → 何も出さない
    return null
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', onAbort)
  }
}

/** 覚えた結果と休みを消す（テスト用） */
export function resetNdlClientForTest(): void {
  cache.clear()
  cooldownUntil = 0
}
