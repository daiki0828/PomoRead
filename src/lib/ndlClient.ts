// 国立国会図書館サーチ（NDL サーチ）への問い合わせ（Issue #234）
// 負担をかけないよう、同じ条件は覚えてたずね直さず、混んでいると断られたら 30 秒は休む。
// 失敗しても例外は外に出さず、結果の種類（見つかった・混んでいる・つながらない）を返す。
import { ndlSearchUrl, parseNdlRss, normalize, type NdlBook } from '../../supabase/functions/_shared/ndlBook.ts'

/** 入力が止まってから探すまでの時間 */
export const NDL_DEBOUNCE_MS = 800
/** 探し始める文字数 */
export const NDL_MIN_CHARS = 2
/** 429（混んでいる）のあとに休む時間 */
export const NDL_COOLDOWN_MS = 30_000
/** 返事を待つ長さ。これを過ぎたらあきらめる（「探しています…」が出たままにならないように） */
export const NDL_TIMEOUT_MS = 8_000
/** 混んでいると言われてから、たずね直すまでの時間 */
export const NDL_RETRY_MS = 3_000

/** 覚えておく結果の数。超えたら、いちばん長く使っていないものから忘れる（Issue #250） */
export const NDL_CACHE_LIMIT = 200
/** 混んでいて休んでいる間に、サーバーに貯めた答えだけを聞くまでの待ち（Issue #250。国立国会図書館にはたずねないので短くてよい） */
export const NDL_REST_DEBOUNCE_MS = 300

const cache = new Map<string, NdlBook[]>()
let cooldownUntil = 0

function remember(key: string, books: NdlBook[]): void {
  cache.delete(key)
  cache.set(key, books)
  while (cache.size > NDL_CACHE_LIMIT) cache.delete(cache.keys().next().value as string)
}

function recall(key: string): NdlBook[] | undefined {
  const hit = cache.get(key)
  if (hit) remember(key, hit)
  return hit
}

export interface NdlQuery { title: string; author: string }

function cacheKey(q: NdlQuery): string {
  return `${normalize(q.title)}|${normalize(q.author)}`
}

/** 前に探して覚えている結果。たずねずに、すぐ出すために使う（Issue #250）。使った印も付ける（画面に出ている言葉を忘れにくくする） */
export function peekNdlCache(q: NdlQuery): NdlBook[] | undefined {
  return recall(cacheKey(q))
}

/** 問い合わせの結果。ok: 見つかった本（0 冊もある）、busy: 混んでいて断られた、failed: つながらない・時間切れ・取り消し */
export type NdlResult = { status: 'ok'; books: NdlBook[] } | { status: 'busy' } | { status: 'failed' }

/** signal が取り消されるまで ms 待つ。取り消されたら false */
function wait(ms: number, signal?: AbortSignal): Promise<boolean> {
  return new Promise(resolve => {
    if (signal?.aborted) return resolve(false)
    const timer = setTimeout(() => { signal?.removeEventListener('abort', onAbort); resolve(true) }, ms)
    const onAbort = () => { clearTimeout(timer); resolve(false) }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

/** 1 回たずねる。429 なら 'busy' */
async function askOnce(q: NdlQuery, signal?: AbortSignal): Promise<NdlResult & { cacheable?: boolean }> {
  const ac = new AbortController()
  const timer = setTimeout(() => ac.abort(), NDL_TIMEOUT_MS)
  const onAbort = () => ac.abort()
  signal?.addEventListener('abort', onAbort)
  if (signal?.aborted) ac.abort()
  try {
    const res = await fetch(ndlSearchUrl({ title: q.title, author: q.author }), { signal: ac.signal })
    if (res.status === 429) return { status: 'busy' }
    if (!res.ok) return { status: 'failed' }
    const text = await res.text()
    // RSS でない返事（止まっているときの案内の画面など）は覚えない。次に同じ言葉で探したときに、たずね直す
    return { status: 'ok', books: parseNdlRss(text), cacheable: /<rss[\s>]/.test(text) }
  } catch {
    // つながらない・取り消された・時間切れ
    return { status: 'failed' }
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', onAbort)
  }
}

/** サーバーに貯めた答えで探す関数（Issue #256）。使えないときは null */
export type NdlServerSearch = (q: NdlQuery, signal?: AbortSignal, opts?: { cacheOnly: boolean }) => Promise<NdlResult | null>

/**
 * 国立国会図書館サーチで本を探す。例外は外に出さない。
 * server（ログインしているときだけ渡す）があれば先にそれを使う。「混んでいる」ならそのまま返し、直接はたずねない
 * （サーバーがもうたずね直しているため）。そのあと 30 秒は、サーバーにも貯めた答えだけを聞く（cacheOnly）。
 * 使えない・つながらないときは、直接たずねる形に戻る。
 * 直接たずねて混んでいる（429）と言われたら、少し待って 1 回だけたずね直す。それでもだめなら 30 秒は直接問い合わせずに 'busy' を返す
 * （国立国会図書館サーチは、全体の同時アクセス数が上限に達すると、だれの問い合わせも断る）
 */
export async function fetchNdlBooks(q: NdlQuery, signal?: AbortSignal, server?: NdlServerSearch): Promise<NdlResult> {
  const key = cacheKey(q)
  const hit = recall(key)
  if (hit) return { status: 'ok', books: hit }
  if (server) {
    const s = await server(q, signal, { cacheOnly: Date.now() < cooldownUntil })
    if (signal?.aborted) return { status: 'failed' }
    if (s?.status === 'ok') {
      remember(key, s.books)
      return s
    }
    if (s?.status === 'busy') {
      cooldownUntil = Math.max(cooldownUntil, Date.now() + NDL_COOLDOWN_MS)
      return s
    }
  }
  if (Date.now() < cooldownUntil) return { status: 'busy' }
  let r = await askOnce(q, signal)
  if (r.status === 'busy') {
    if (!(await wait(NDL_RETRY_MS, signal))) return { status: 'failed' }
    r = await askOnce(q, signal)
    if (r.status === 'busy') {
      cooldownUntil = Date.now() + NDL_COOLDOWN_MS
      return { status: 'busy' }
    }
  }
  if (r.status !== 'ok') return r
  if (r.cacheable) remember(key, r.books)
  return { status: 'ok', books: r.books }
}

/** 混んでいて、国立国会図書館に直接たずねるのを休んでいる間か（Issue #250） */
export function ndlResting(): boolean {
  return Date.now() < cooldownUntil
}

/** 覚えた結果と休みを消す（テスト用） */
export function resetNdlClientForTest(): void {
  cache.clear()
  cooldownUntil = 0
}
