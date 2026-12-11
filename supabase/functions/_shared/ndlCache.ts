// 国立国会図書館サーチの答えをサーバーに貯めて使い回すときの判断（Issue #256）。
// 表の読み書きと国立国会図書館への問い合わせは deps で受け取るので、Vitest でも Deno でも動く。
import { normalize, parseNdlRss, type NdlBook } from './ndlBook.ts'

/** 新しい答えとみなす長さ */
export const NDL_CACHE_FRESH_MS = 30 * 24 * 60 * 60 * 1000
/** 混んでいると言われてから、たずね直すまでの時間 */
export const NDL_SERVER_RETRY_MS = 2_000
/** たずね直す回数 */
export const NDL_SERVER_RETRIES = 3
/** 全体でこれを過ぎるなら、たずね直さない */
export const NDL_SERVER_DEADLINE_MS = 15_000

const TITLE_MIN = 2
const TEXT_MAX = 100

export interface NdlCacheQuery { title: string; author: string }

export type NdlServerResult =
  | { status: 'ok'; books: NdlBook[]; cached: boolean }
  | { status: 'busy' }
  | { status: 'failed' }

export interface NdlCacheDeps {
  /** 貯めた答え。なければ null */
  read(key: string): Promise<{ books: NdlBook[]; fetchedAt: string } | null>
  write(key: string, books: NdlBook[]): Promise<void>
  /** 国立国会図書館サーチに 1 回たずねる。つながらなければ null */
  ask(q: NdlCacheQuery): Promise<{ status: number; text: string } | null>
  sleep(ms: number): Promise<void>
  now(): number
}

/** 関数に送られた本文を確かめる。おかしければ null */
export function validateNdlQuery(body: unknown): NdlCacheQuery | null {
  if (!body || typeof body !== 'object') return null
  const { title, author } = body as Record<string, unknown>
  if (typeof title !== 'string') return null
  if (author !== undefined && typeof author !== 'string') return null
  const t = title.trim()
  const a = (author ?? '').trim()
  if (t.length < TITLE_MIN || t.length > TEXT_MAX || a.length > TEXT_MAX) return null
  return { title: t, author: a }
}

/** アプリの ndlClient の cacheKey と同じそろえ方 */
export function ndlCacheKey(q: NdlCacheQuery): string {
  return `${normalize(q.title)}|${normalize(q.author)}`
}

export function isFresh(fetchedAt: string, now: number): boolean {
  const t = Date.parse(fetchedAt)
  return Number.isFinite(t) && now - t < NDL_CACHE_FRESH_MS
}

/**
 * 貯めた新しい答えがあれば返す。なければ国立国会図書館にたずねて、取れた答え（RSS の返事）を貯めて返す。
 * 429 なら 2 秒あけて 3 回までたずね直す。だめなら古い答えを、それもなければ busy / failed を返す。
 */
export async function searchWithCache(q: NdlCacheQuery, deps: NdlCacheDeps): Promise<NdlServerResult> {
  const key = ndlCacheKey(q)
  const start = deps.now()
  const saved = await deps.read(key).catch(() => null)
  if (saved && isFresh(saved.fetchedAt, start)) return { status: 'ok', books: saved.books, cached: true }

  let outcome: 'busy' | 'failed' = 'failed'
  for (let attempt = 0; attempt <= NDL_SERVER_RETRIES; attempt++) {
    if (attempt > 0) {
      if (deps.now() + NDL_SERVER_RETRY_MS - start > NDL_SERVER_DEADLINE_MS) break
      await deps.sleep(NDL_SERVER_RETRY_MS)
    }
    const res = await deps.ask(q)
    if (res && res.status === 200) {
      const books = parseNdlRss(res.text)
      if (/<rss[\s>]/.test(res.text)) await deps.write(key, books).catch(() => {})
      return { status: 'ok', books, cached: false }
    }
    if (res?.status !== 429) {
      outcome = 'failed'
      break
    }
    outcome = 'busy'
  }
  if (saved) return { status: 'ok', books: saved.books, cached: true }
  return { status: outcome }
}
