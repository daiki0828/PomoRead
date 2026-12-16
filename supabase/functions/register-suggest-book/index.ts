// 利用者が本棚に登録した本を、本の候補（suggest_books）に残す（Issue #234）。
// ISBN で国立国会図書館サーチの情報と照らし合わせ、タイトル・著者・出版社・ページ数が同じなら
// 承認済み（全員の候補に出る）で入れる。違う・ISBN がない・つながらないときは、いままでと同じ承認待ち。
// 同じ本がもう候補にあれば入れない（承認待ちの行の中身が国立国会図書館と同じなら、承認済みに上げる）。
//
// 呼び方: POST、Authorization: Bearer <利用者のトークン>、本文は RegisterInput（_shared/suggestRegister.ts）
// 返す値: { result: 'approved' | 'pending' | 'promoted' | 'exists' }
// deploy.yml は --no-verify-jwt で反映するので、利用者の確認はこの関数の中で行う。
import { createClient } from 'npm:@supabase/supabase-js@2'
import { isbnKey, ndlSearchUrl, parseNdlRss, type NdlBook } from '../_shared/ndlBook.ts'
import { buildInsertRow, buildPromoteUpdate, decideRegistration, isIsbnConflict, matchingRecord, titleKeyPrefix, validateInput, type ExistingRow } from '../_shared/suggestRegister.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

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

/** ISBN で国立国会図書館サーチを 1 回だけたずねる。失敗したら空（未確認として扱う） */
async function lookupByIsbn(isbn: string): Promise<NdlBook[]> {
  try {
    const res = await fetch(ndlSearchUrl({ isbn }), { signal: AbortSignal.timeout(8000) })
    if (!res.ok) return []
    return parseNdlRss(await res.text())
  } catch {
    return []
  }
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
  const user = userData?.user
  if (userError || !user) return json({ error: 'Unauthorized' }, 401)

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return json({ error: 'Bad request' }, 400)
  }
  const input = validateInput(body)
  if (!input) return json({ error: 'Bad request' }, 400)

  const records = input.isbn && isbnKey(input.isbn) ? await lookupByIsbn(input.isbn) : []
  const record = matchingRecord(input, records)
  const verified = record !== undefined

  // 管理者が登録した本は、これまでどおり承認済みで入れる
  const { data: profile } = await admin.from('profiles').select('role').eq('id', user.id).maybeSingle()
  const isAdmin = profile?.role === 'admin'

  const columns = 'id, title, author, publisher, total_pages, isbn, status'
  // 同じ本は、そろえたタイトル（副題を除く）の前方一致と、13 桁にそろえた ISBN で探す（Issue #250）
  const prefix = titleKeyPrefix(input.title)
  const key = isbnKey(input.isbn)
  const none = Promise.resolve({ data: [], error: null })
  const [byTitle, byIsbn] = await Promise.all([
    prefix ? admin.from('suggest_books').select(columns).like('title_key', `${prefix}%`).order('created_at').limit(200) : none,
    key ? admin.from('suggest_books').select(columns).eq('isbn_key', key).limit(1) : none,
  ])
  if (byTitle.error || byIsbn.error) return json({ error: 'Lookup failed' }, 500)
  const existing = [...(byTitle.data ?? []), ...(byIsbn.data ?? [])] as ExistingRow[]

  // 選ばれた回数を数える。同じ人は 1 冊につき 1 回だけ（Issue #254）。失敗しても登録の結果は変えない
  const countPick = async (bookId: string) => {
    const { error } = await admin.rpc('bump_suggest_pick', { p_id: bookId, p_user: user.id })
    if (error) console.error('bump_suggest_pick failed', error.message)
  }

  const decision = decideRegistration(input, verified, existing, records, isAdmin)
  if (decision.action === 'none') {
    // 承認済みの同じ本が選ばれたら、回数を数える（Issue #253）
    if (decision.pickedId) await countPick(decision.pickedId)
    return json({ result: 'exists' })
  }
  if (decision.action === 'promote') {
    const row = existing.find(r => r.id === decision.id)!
    const rowRecord = matchingRecord({ title: row.title, author: row.author, publisher: row.publisher ?? '', totalPages: row.total_pages ?? 0, isbn: row.isbn ?? undefined }, records)!
    const { error } = await admin.from('suggest_books').update(buildPromoteUpdate(rowRecord)).eq('id', decision.id).eq('status', 'pending')
    // ISBN のなかった行に、ほかの行と同じ ISBN を入れようとした: 同じ本はもうあるので「ある」と返す（Issue #250）
    if (isIsbnConflict(error)) return json({ result: 'exists' })
    if (error) return json({ error: 'Update failed' }, 500)
    // 承認に上げた人も、選んだ 1 人として数える（登録した人と同じ人なら増えない）
    await countPick(decision.id)
    return json({ result: 'promoted' })
  }

  const { data: inserted, error } = await admin.from('suggest_books')
    .insert(buildInsertRow(input, verified ? record : undefined, decision.status, user.id))
    .select('id').single()
  // 同じ ISBN の本がもうある（一意の決まりに当たった。書き方の違う同じ本など）: 入れずに「ある」と返す（Issue #250）
  if (isIsbnConflict(error)) return json({ result: 'exists' })
  if (error || !inserted) return json({ error: 'Insert failed' }, 500)
  // 初めて登録した人を 1 回に数える（新しい本は 1 から始まる。Issue #254）
  await countPick(inserted.id)
  return json({ result: decision.status })
})
