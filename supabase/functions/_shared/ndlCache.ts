// 国立国会図書館サーチの答えをサーバーに貯めて使い回すときの判断（Issue #256）。
// 表の読み書きと国立国会図書館への問い合わせは deps で受け取るので、Vitest でも Deno でも動く。
import { normalize, parseNdlRss, type NdlBook } from './ndlBook.ts'

/** 新しい答えとみなす長さ */
export const NDL_CACHE_FRESH_MS = 30 * 24 * 60 * 60 * 1000
/** 混んでいると言われてから、たずね直すまでの時間 */
export const NDL_SERVER_RETRY_MS = 2_000
/** 1 つの言葉で貯めて返す本の数（問い合わせの件数と同じ。表の 1 行が大きくなりすぎないように。Issue #257） */
// 表 ndl_cache の決まり（20261226000000_ndl_cache_books_check.sql）も 30 冊まで。上げるときは決まりも上げるマイグレーションを足す
export const NDL_CACHE_MAX_BOOKS = 30
/** たずね直す回数 */
export const NDL_SERVER_RETRIES = 3
/** 全体でこれを過ぎるなら、たずね直さない */
export const NDL_SERVER_DEADLINE_MS = 15_000
/** 1 回の問い合わせを打ち切る長さ（たずね直すかどうかの見積もりにも使う） */
export const NDL_SERVER_ASK_TIMEOUT_MS = 6_000
/** 1 人が 1 分に国立国会図書館までたずねられる回数。超えたら貯めた答えだけを返す */
export const NDL_USER_ASKS_PER_MINUTE = 20
/** 混んでいると分かってから、だれも国立国会図書館にたずねない長さ */
export const NDL_BUSY_PAUSE_MS = 30_000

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
  /** 国立国会図書館にたずねてよいか（1 人あたりの回数・混んでいるときの休み）。なければいつでもよい */
  allowAsk?(): boolean
  /** たずね直しても混んでいたとき */
  onBusy?(): void
}

export interface NdlCacheOptions {
  /** 国立国会図書館にはたずねず、貯めた答え（古くても）だけを返す */
  cacheOnly?: boolean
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

/**
 * 表から読んだ本の一覧を確かめる（Issue #257）。配列でなければ null。
 * タイトル・著者・出版社が文字でない本は除き、任意の項目は型が合うものだけ残す。多くても NDL_CACHE_MAX_BOOKS 冊
 */
export function parseCachedBooks(x: unknown): NdlBook[] | null {
  if (!Array.isArray(x)) return null
  const books: NdlBook[] = []
  for (const item of x) {
    if (books.length >= NDL_CACHE_MAX_BOOKS) break
    if (!item || typeof item !== 'object') continue
    const o = item as Record<string, unknown>
    if (typeof o.title !== 'string' || typeof o.author !== 'string' || typeof o.publisher !== 'string') continue
    const b: NdlBook = { title: o.title, author: o.author, publisher: o.publisher }
    if (typeof o.titleReading === 'string') b.titleReading = o.titleReading
    if (typeof o.authorReading === 'string') b.authorReading = o.authorReading
    if (typeof o.totalPages === 'number' && Number.isFinite(o.totalPages)) b.totalPages = o.totalPages
    if (typeof o.isbn === 'string') b.isbn = o.isbn
    if (typeof o.year === 'number' && Number.isFinite(o.year)) b.year = o.year
    books.push(b)
  }
  return books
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
 * 429 なら 2 秒あけて 3 回までたずね直す（返事を待つ長さまで含めて全体 15 秒まで）。
 * RSS でない返事（止まっているときの案内の画面など）は、つながらなかったのと同じ扱いにする。
 * だめなら古い答えを、それもなければ busy / failed を返す。
 * cacheOnly のとき・allowAsk が false のときは、たずねずに貯めた答え（古くても）か busy を返す。
 */
export async function searchWithCache(q: NdlCacheQuery, deps: NdlCacheDeps, opts: NdlCacheOptions = {}): Promise<NdlServerResult> {
  const key = ndlCacheKey(q)
  const start = deps.now()
  const saved = await deps.read(key).catch(() => null)
  if (saved && isFresh(saved.fetchedAt, start)) return { status: 'ok', books: saved.books, cached: true }
  if (opts.cacheOnly || (deps.allowAsk && !deps.allowAsk())) {
    return saved ? { status: 'ok', books: saved.books, cached: true } : { status: 'busy' }
  }

  let outcome: 'busy' | 'failed' = 'failed'
  for (let attempt = 0; attempt <= NDL_SERVER_RETRIES; attempt++) {
    if (attempt > 0) {
      if (deps.now() + NDL_SERVER_RETRY_MS + NDL_SERVER_ASK_TIMEOUT_MS - start > NDL_SERVER_DEADLINE_MS) break
      await deps.sleep(NDL_SERVER_RETRY_MS)
    }
    const res = await deps.ask(q)
    if (res && res.status === 200 && /<rss[\s>]/.test(res.text)) {
      const books = parseNdlRss(res.text).slice(0, NDL_CACHE_MAX_BOOKS)
      await deps.write(key, books).catch(() => {})
      return { status: 'ok', books, cached: false }
    }
    if (res?.status !== 429) {
      outcome = 'failed'
      break
    }
    outcome = 'busy'
  }
  if (outcome === 'busy') deps.onBusy?.()
  if (saved) return { status: 'ok', books: saved.books, cached: true }
  return { status: outcome }
}

/**
 * 国立国会図書館までたずねてよいかを決める（関数の 1 つの実行環境の中だけで数える）。
 * 1 人が 1 分に NDL_USER_ASKS_PER_MINUTE 回まで。混んでいると分かったら NDL_BUSY_PAUSE_MS はだれもたずねない。
 */
export function createAskLimiter() {
  const asks = new Map<string, number[]>()
  let busyUntil = 0
  return {
    mayAsk(userId: string, now: number): boolean {
      if (now < busyUntil) return false
      const recent = (asks.get(userId) ?? []).filter(t => now - t < 60_000)
      if (recent.length >= NDL_USER_ASKS_PER_MINUTE) {
        asks.set(userId, recent)
        return false
      }
      recent.push(now)
      asks.set(userId, recent)
      if (asks.size > 1000) {
        for (const [id, ts] of asks) if (ts.every(t => now - t >= 60_000)) asks.delete(id)
      }
      return true
    },
    markBusy(now: number): void {
      busyUntil = now + NDL_BUSY_PAUSE_MS
    },
  }
}
