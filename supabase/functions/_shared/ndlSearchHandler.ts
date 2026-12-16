// Edge Function ndl-search の入口（Issue #257）。利用者の確認と本文の確かめをここにまとめ、テストできるようにする。
// 表や国立国会図書館とのやり取りは、呼ぶ側（ndl-search/index.ts）が deps で渡す。
import { validateNdlQuery, type NdlCacheQuery, type NdlServerResult } from './ndlCache.ts'

export const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

export interface NdlSearchHandlerDeps {
  /** 利用者のトークンから id を取り出す。使えなければ null */
  getUserId(token: string): Promise<string | null>
  /** 確かめた本文で探す */
  search(q: NdlCacheQuery, userId: string, cacheOnly: boolean): Promise<NdlServerResult>
}

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

export async function handleNdlSearch(req: Request, deps: NdlSearchHandlerDeps): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)

  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
  if (!token) return json({ error: 'Unauthorized' }, 401)
  const userId = await deps.getUserId(token)
  if (!userId) return json({ error: 'Unauthorized' }, 401)

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return json({ error: 'Bad request' }, 400)
  }
  const q = validateNdlQuery(body)
  if (!q) return json({ error: 'Bad request' }, 400)
  const cacheOnly = (body as Record<string, unknown>).cacheOnly === true
  return json(await deps.search(q, userId, cacheOnly))
}
