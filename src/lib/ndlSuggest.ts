// 国立国会図書館サーチの本の並べ方と、いまの候補へのまとめ方（Issue #234）
import { normalize, sameBook, type NdlBook } from '../../supabase/functions/_shared/ndlBook.ts'
import { SUGGEST_TOTAL_LIMIT, type SuggestBook } from '../suggestBooks'

/** 入力とタイトル（か読み）の合い方。小さいほどよく合う */
function matchRank(q: string, b: NdlBook): number {
  const rankOf = (text: string | undefined) => {
    if (!text) return 3
    const t = normalize(text)
    if (t === q) return 0
    if (t.startsWith(q)) return 1
    if (t.includes(q)) return 2
    return 3
  }
  return Math.min(rankOf(b.title), rankOf(b.titleReading))
}

/**
 * ISBN のない本を除き、ぴったり → 始まる → 含む の順、同じ順位は新しい本を先に並べる。
 * タイトル（巻を含む）と出版社が同じ本は、いちばん新しい 1 冊だけ残す
 */
export function rankNdlBooks(query: string, books: NdlBook[]): NdlBook[] {
  const q = normalize(query)
  const sorted = books
    .filter(b => !!b.isbn)
    .map(b => ({ b, r: matchRank(q, b) }))
    .sort((x, y) => x.r - y.r || (y.b.year ?? 0) - (x.b.year ?? 0))
    .map(x => x.b)
  const seen = new Set<string>()
  return sorted.filter(b => {
    const key = `${normalize(b.title)}|${normalize(b.publisher)}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

export function ndlToSuggest(b: NdlBook): SuggestBook {
  const s: SuggestBook = { title: b.title, author: b.author, publisher: b.publisher, genre: 'その他', totalPages: b.totalPages ?? 0, fromNdl: true }
  if (b.isbn) s.isbn = b.isbn
  if (b.titleReading) s.titleReading = b.titleReading
  return s
}

/**
 * いまの候補の順番は変えずに、同じ本が 1 冊だけ見つかった候補の空いている欄（ISBN・ページ数・読み）を埋める。
 * 埋めた本はネットの側から除き、残りのネットの本を合わせて limit 件まで後ろに足す
 */
export function mergeWithNdl(local: SuggestBook[], ndl: NdlBook[], limit = SUGGEST_TOTAL_LIMIT): SuggestBook[] {
  const used = new Set<NdlBook>()
  const merged = local.map(s => {
    const hits = ndl.filter(b => sameBook(s, b))
    if (hits.length !== 1) return s
    const b = hits[0]
    used.add(b)
    const filled: SuggestBook = { ...s }
    let changed = false
    if (!s.isbn && b.isbn) { filled.isbn = b.isbn; changed = true }
    if (!s.totalPages && b.totalPages) { filled.totalPages = b.totalPages; changed = true }
    if (!s.titleReading && b.titleReading) { filled.titleReading = b.titleReading; changed = true }
    if (changed) filled.fromNdl = true
    return filled
  })
  const rest = ndl.filter(b => !used.has(b)).map(ndlToSuggest)
  return [...merged, ...rest].slice(0, limit)
}

/**
 * 上の候補（base）の順と中身は変えずに、同じ本でないもの（more）を下に足して limit 件までにする（Issue #253）。
 * あとから届いた候補で、上の行が動いて押し間違えないようにするため
 */
export function appendSuggestions(base: SuggestBook[], more: SuggestBook[], limit = SUGGEST_TOTAL_LIMIT): SuggestBook[] {
  const out = [...base]
  for (const b of more) {
    if (out.length >= limit) break
    if (!out.some(o => sameBook(o, b))) out.push(b)
  }
  return out
}
