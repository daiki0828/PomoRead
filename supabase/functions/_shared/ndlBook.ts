// 国立国会図書館サーチ（NDL サーチ）の返事の読み方と、「同じ本」の見分け方（Issue #234）。
// アプリ（ブラウザ）とサーバーの関数（Deno）の両方で使うので、fetch や DOM などの外の部品は使わない。

/** 表記揺れ正規化（アプリの候補の検索と同じもの） */
export function normalize(s: string): string {
  return s
    // 全角英数字 → 半角
    .replace(/[Ａ-Ｚａ-ｚ０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    // 半角カタカナ（濁点結合）→ 全角カタカナ
    .replace(/ｶﾞ/g,'ガ').replace(/ｷﾞ/g,'ギ').replace(/ｸﾞ/g,'グ').replace(/ｹﾞ/g,'ゲ').replace(/ｺﾞ/g,'ゴ')
    .replace(/ｻﾞ/g,'ザ').replace(/ｼﾞ/g,'ジ').replace(/ｽﾞ/g,'ズ').replace(/ｾﾞ/g,'ゼ').replace(/ｿﾞ/g,'ゾ')
    .replace(/ﾀﾞ/g,'ダ').replace(/ﾁﾞ/g,'ヂ').replace(/ﾂﾞ/g,'ヅ').replace(/ﾃﾞ/g,'デ').replace(/ﾄﾞ/g,'ド')
    .replace(/ﾊﾞ/g,'バ').replace(/ﾋﾞ/g,'ビ').replace(/ﾌﾞ/g,'ブ').replace(/ﾍﾞ/g,'ベ').replace(/ﾎﾞ/g,'ボ')
    .replace(/ﾊﾟ/g,'パ').replace(/ﾋﾟ/g,'ピ').replace(/ﾌﾟ/g,'プ').replace(/ﾍﾟ/g,'ペ').replace(/ﾎﾟ/g,'ポ')
    .replace(/ｳﾞ/g,'ヴ')
    .replace(/[ｦ-ﾟ]/g, c => {
      const map = 'ヲァィゥェォャュョッーアイウエオカキクケコサシスセソタチツテトナニヌネノハヒフヘホマミムメモヤユヨラリルレロワンﾞﾟ'
      const i = c.charCodeAt(0) - 0xFF66
      return i >= 0 && i < map.length ? map[i] : c
    })
    // ヴ → ブ行（カタカナ→ひらがな変換の前に処理）
    .replace(/ヴァ/g,'バ').replace(/ヴィ/g,'ビ').replace(/ヴェ/g,'ベ').replace(/ヴォ/g,'ボ').replace(/ヴ/g,'ブ')
    // カタカナ → ひらがな（ひらがな・カタカナ混在での検索を統一）
    .replace(/[ァ-ン]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60))
    // 括弧類を除去（全角・半角・各種ブラケット）
    .replace(/[（）()「」『』【】〔〕[\]{}｛｝]/g, '')
    // 全角感嘆符・疑問符 → 半角
    .replace(/[！]/g, '!').replace(/[？]/g, '?')
    // 波ダッシュ・チルダ統一
    .replace(/[～〜]/g, '~')
    // スペース・中点除去
    .replace(/[\s　・･]/g, '')
    .toLowerCase()
}

/** 副題（` : ` から後ろ）を除く */
export function mainTitle(title: string): string {
  return title.split(' : ')[0].trim()
}

const isKatakanaName = (s: string) => /^[゠-ヿ\s]+$/.test(s)
const isLatinName = (s: string) => /^[A-Za-z.'\-\s]+$/.test(s)

/** 「姓, 名, 生年-」を整える。カタカナの人は「名・姓」、英字の人は「名 姓」、それ以外は「姓名」 */
export function ndlAuthor(creator: string): string {
  const parts = creator.split(',').map(p => p.trim()).filter(Boolean)
  if (parts.length === 0) return ''
  const last = parts[0]
  const first = parts[1] && !/^\[?\d/.test(parts[1]) ? parts[1] : ''
  if (!first) return last
  if (isKatakanaName(last) && isKatakanaName(first)) return `${first}・${last}`
  if (isLatinName(last) && isLatinName(first)) return `${first} ${last}`
  return `${last}${first}`
}

/**
 * 著者名の読み（Issue #261）。国立国会図書館の「オガワ, ヨウコ, 1962-」を、ひらがなで空白なしにする。
 * 生年などの数字は除く。カタカナの名前は ndlAuthor と同じく名・姓の順にする。読みが空なら undefined
 */
export function ndlAuthorReading(transcription: string, creator: string): string | undefined {
  const parts = transcription.split(',').map(p => p.trim()).filter(p => p && !/^\[?\d/.test(p))
  if (parts.length === 0) return undefined
  const [last, first = ''] = parts
  const names = creator.split(',').map(p => p.trim())
  const reversed = !!first && isKatakanaName(names[0] ?? '') && isKatakanaName(names[1] ?? '')
  const reading = toHiragana(reversed ? first + last : last + first).replace(/[\s・=＝]/g, '')
  return reading || undefined
}

/** 「397,7p」「228 pages」などから最初のページ数を読む。ページ数でなければ undefined */
export function ndlPages(extent: string): number | undefined {
  const m = extent.match(/(\d+)(?:\s*,\s*\d+)*\s*(?:pages?|p|ページ)(?![a-z])/i)
  if (!m) return undefined
  const n = Number(m[1])
  return n > 0 ? n : undefined
}

/** ISBN を数字だけの 13 桁にそろえる。形が違えば undefined */
export function isbnKey(isbn: string | undefined): string | undefined {
  if (!isbn) return undefined
  const s = isbn.replace(/[^0-9Xx]/g, '').toUpperCase()
  if (/^\d{13}$/.test(s)) return s
  if (!/^\d{9}[\dX]$/.test(s)) return undefined
  const body = `978${s.slice(0, 9)}`
  const sum = [...body].reduce((acc, c, i) => acc + Number(c) * (i % 2 === 0 ? 1 : 3), 0)
  return `${body}${(10 - (sum % 10)) % 10}`
}

export interface BookLike { title: string; author: string; publisher?: string; isbn?: string }

/** ISBN がないときに使う、同じ本の見分けの鍵 */
export function bookKey(b: BookLike): string {
  return `${normalize(mainTitle(b.title))}|${normalize(b.author)}|${normalize(b.publisher ?? '')}`
}

/** 両方に ISBN があれば ISBN で、なければ副題を除いたタイトル・著者・出版社で比べる */
export function sameBook(a: BookLike, b: BookLike): boolean {
  const ka = isbnKey(a.isbn)
  const kb = isbnKey(b.isbn)
  if (ka && kb) return ka === kb
  return bookKey(a) === bookKey(b)
}

export interface NdlBook {
  /** 副題を除いたタイトル。巻があれば半角空白と巻を付ける */
  title: string
  /** タイトルの読み（ひらがな、空白なし） */
  titleReading?: string
  author: string
  /** 最初の著者の読み（ひらがな、空白なし。Issue #261） */
  authorReading?: string
  publisher: string
  totalPages?: number
  isbn?: string
  year?: number
}

function decode(s: string): string {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .trim()
}

function firstTag(xml: string, tag: string): string | undefined {
  const m = xml.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`))
  return m ? decode(m[1]) : undefined
}

const toHiragana = (s: string) => s.replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60))

/** OpenSearch の返事（RSS）を本の一覧にする。エラーや読めない文字列なら空 */
export function parseNdlRss(xml: string): NdlBook[] {
  if (!xml.includes('<rss')) return []
  const books: NdlBook[] = []
  for (const m of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const it = m[1].replace(/<description>[\s\S]*?<\/description>/g, '')
    const rawTitle = firstTag(it, 'dc:title') ?? firstTag(it, 'title')
    if (!rawTitle) continue
    const volume = firstTag(it, 'dcndl:volume')
    const title = volume ? `${mainTitle(rawTitle)} ${volume}` : mainTitle(rawTitle)
    const reading = firstTag(it, 'dcndl:titleTranscription')
    const isbn = it.match(/<dc:identifier[^>]*xsi:type="dcndl:ISBN"[^>]*>([\s\S]*?)<\/dc:identifier>/)
    const year = firstTag(it, 'dcterms:issued')?.match(/\d{4}/)
    const extent = firstTag(it, 'dc:extent')
    const book: NdlBook = {
      title,
      author: ndlAuthor(firstTag(it, 'dc:creator') ?? ''),
      publisher: firstTag(it, 'dc:publisher') ?? '',
    }
    if (reading) book.titleReading = toHiragana(mainTitle(reading)).replace(/\s/g, '')
    const creatorReading = firstTag(it, 'dcndl:creatorTranscription')
    const authorReading = creatorReading ? ndlAuthorReading(creatorReading, firstTag(it, 'dc:creator') ?? '') : undefined
    if (authorReading) book.authorReading = authorReading
    const pages = extent ? ndlPages(extent) : undefined
    if (pages) book.totalPages = pages
    if (isbn) book.isbn = decode(isbn[1])
    if (year) book.year = Number(year[0])
    books.push(book)
  }
  return books
}

export const NDL_OPENSEARCH = 'https://ndlsearch.ndl.go.jp/api/opensearch'

/** 国立国会図書館蔵書の「図書」を探す URL。空でない項目だけ付ける */
export function ndlSearchUrl(q: { title?: string; author?: string; isbn?: string }): string {
  const p = new URLSearchParams({ dpid: 'iss-ndl-opac', mediatype: 'books', cnt: '30' })
  if (q.title?.trim()) p.set('title', q.title.trim())
  if (q.author?.trim()) p.set('creator', q.author.trim())
  if (q.isbn?.trim()) p.set('isbn', q.isbn.trim())
  return `${NDL_OPENSEARCH}?${p.toString()}`
}
