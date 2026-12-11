// アプリに入れる本の一覧（src/data/bundledBooks.json）を、候補の表（suggest_books）から作る（Issue #253）。
// よく選ばれる本ほど、通信なしですぐ候補に出せるようにするため、毎月 1 回作り直す（.github/workflows/bundled-books.yml）。
// テスト（Vitest）と Node の両方から読むので、外の部品に頼らない。

/** アプリに入れる本の数 */
export const BUNDLED_LIMIT = 300

/** 候補の表の 1 行（管理 API の答え） */
export interface BundledRow {
  title: string
  author: string
  genre: string
  publisher: string | null
  total_pages: number | null
  isbn: string | null
  title_reading: string | null
  author_reading: string | null
  status: string
  pick_count: number | null
  featured: boolean | null
  created_at: string | null
}

/** アプリに入れる本の形（src/suggestBooks.ts の SuggestBook と同じ項目） */
export interface BundledBook {
  title: string
  author: string
  genre: string
  publisher: string
  totalPages: number
  isbn?: string
  titleReading?: string
  authorReading?: string
}

/** 承認済みの本を、選ばれた回数が多い順 → 有名な本の印 → 古い順に並べ、limit 冊まで返す */
export function buildBundledBooks(rows: BundledRow[], limit = BUNDLED_LIMIT): BundledBook[] {
  return rows
    .filter(r => r.status === 'approved')
    .slice()
    .sort((a, b) =>
      (b.pick_count ?? 0) - (a.pick_count ?? 0) ||
      Number(!!b.featured) - Number(!!a.featured) ||
      (a.created_at ?? '').localeCompare(b.created_at ?? '') ||
      a.title.localeCompare(b.title))
    .slice(0, limit)
    .map(r => {
      const book: BundledBook = { title: r.title, author: r.author, genre: r.genre, publisher: r.publisher ?? '', totalPages: r.total_pages ?? 0 }
      if (r.isbn) book.isbn = r.isbn
      if (r.title_reading) book.titleReading = r.title_reading
      if (r.author_reading) book.authorReading = r.author_reading
      return book
    })
}

/** 1 冊 1 行の JSON にする（作り直したときの差分を読みやすくするため） */
export function formatBundledBooks(books: BundledBook[]): string {
  return `[\n${books.map(b => `  ${JSON.stringify(b)}`).join(',\n')}\n]\n`
}
