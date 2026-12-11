// 国立国会図書館サーチの答えをサーバーに貯めて、ログインした利用者みんなで使い回す（Issue #256）。
// 貯めた 30 日より新しい答えがあれば、国立国会図書館にはたずねずに返す。
// 判断は _shared/ndlCache.ts。この関数は表（ndl_cache）と国立国会図書館をつなぐだけ。
//
// 呼び方: POST、Authorization: Bearer <利用者のトークン>、本文は { title, author }
// 本文の cacheOnly が true なら、国立国会図書館にはたずねず貯めた答えだけを返す（アプリが混んでいると知っているとき）
// 返す値: { status: 'ok', books, cached } | { status: 'busy' } | { status: 'failed' }
// deploy.yml は --no-verify-jwt で反映するので、利用者の確認はこの関数の中で行う。
import { createClient } from 'npm:@supabase/supabase-js@2'
import { ndlSearchUrl, type NdlBook } from '../_shared/ndlBook.ts'
import { createAskLimiter, NDL_SERVER_ASK_TIMEOUT_MS, searchWithCache, validateNdlQuery } from '../_shared/ndlCache.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

/** これより古い行は消す */
const PURGE_AFTER_DAYS = 90
/** 古い行を消しにいく割合 */
const PURGE_RATE = 0.02

// 1 人あたりの回数と、混んでいるときの休み（この実行環境の中だけで数える）
const limiter = createAskLimiter()

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

// RLS を通さずに読み書きするためのキー。新しい形式（SUPABASE_SECRET_KEYS）と従来の形式の両方に対応する
function adminKey(): string | undefined {
  const keys = Deno.env.get('SUPABASE_SECRET_KEYS')
  if (keys) {
    try {
      const parsed = JSON.parse(keys) as Record<string, string>
      const key = parsed.default ?? Object.values(parsed)[0]
      if (key) return key
    } catch {
      // 従来のキーを使う
    }
  }
  return Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)

  const serviceKey = adminKey()
  if (!serviceKey) return json({ error: 'Server not configured' }, 500)
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, serviceKey, { auth: { persistSession: false } })

  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
  if (!token) return json({ error: 'Unauthorized' }, 401)
  const { data: userData, error: userError } = await admin.auth.getUser(token)
  const userId = userData?.user?.id
  if (userError || !userId) return json({ error: 'Unauthorized' }, 401)

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return json({ error: 'Bad request' }, 400)
  }
  const q = validateNdlQuery(body)
  if (!q) return json({ error: 'Bad request' }, 400)
  const cacheOnly = (body as Record<string, unknown>).cacheOnly === true

  const result = await searchWithCache(q, {
    async read(key) {
      const { data, error } = await admin.from('ndl_cache').select('books, fetched_at').eq('key', key).maybeSingle()
      if (error || !data || !Array.isArray(data.books)) return null
      return { books: data.books as NdlBook[], fetchedAt: data.fetched_at as string }
    },
    async write(key, books) {
      const { error } = await admin.from('ndl_cache').upsert({ key, books, fetched_at: new Date().toISOString() })
      if (error) console.error('ndl_cache write failed', error.message)
    },
    async ask(query) {
      try {
        const res = await fetch(ndlSearchUrl({ title: query.title, author: query.author }), { signal: AbortSignal.timeout(NDL_SERVER_ASK_TIMEOUT_MS) })
        return { status: res.status, text: res.status === 200 ? await res.text() : '' }
      } catch {
        return null
      }
    },
    sleep: ms => new Promise(resolve => setTimeout(resolve, ms)),
    now: () => Date.now(),
    allowAsk: () => limiter.mayAsk(userId, Date.now()),
    onBusy: () => limiter.markBusy(Date.now()),
  }, { cacheOnly })

  if (Math.random() < PURGE_RATE) {
    const before = new Date(Date.now() - PURGE_AFTER_DAYS * 24 * 60 * 60 * 1000).toISOString()
    const purge = (async () => {
      const { error } = await admin.from('ndl_cache').delete().lt('fetched_at', before)
      if (error) console.error('ndl_cache purge failed', error.message)
    })()
    // 古い行を消すのは返事のあとに回す（その回の返事が遅れないように。Issue #257）。使えない環境では待ってから返す
    const runtime = (globalThis as { EdgeRuntime?: { waitUntil(p: Promise<unknown>): void } }).EdgeRuntime
    if (runtime) runtime.waitUntil(purge)
    else await purge
  }

  return json(result)
})
