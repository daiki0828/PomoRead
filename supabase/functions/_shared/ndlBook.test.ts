// @vitest-environment node
import { describe, it, expect } from 'vitest'
import { mainTitle, ndlAuthor, ndlAuthorReading, ndlPages, isbnKey, sameBook, parseNdlRss, ndlSearchUrl, normalize } from './ndlBook.ts'

const item = (fields: string) => `
    <item>
      <title>表示用のタイトル</title>
      <description><![CDATA[<p>説明<ul><li>タイトル：ちがう</li></ul>]]></description>
      ${fields}
    </item>`

export const SAMPLE_RSS = `<?xml version="1.0" encoding="UTF-8"?>
<rss xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcndl="http://ndl.go.jp/dcndl/terms/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" version="2.0">
  <channel>
    <title>検索結果</title>
    <openSearch:totalResults>2</openSearch:totalResults>
    ${item(`
      <dc:title>博士の愛した数式</dc:title>
      <dcndl:titleTranscription>ハカセ ノ アイシタ スウシキ</dcndl:titleTranscription>
      <dc:creator>小川, 洋子, 1962-</dc:creator>
      <dcndl:creatorTranscription>オガワ, ヨウコ, 1962-</dcndl:creatorTranscription>
      <dc:creator>だれか, 別の人</dc:creator>
      <dc:publisher>新潮社</dc:publisher>
      <dcterms:issued>2003.8</dcterms:issued>
      <dc:extent>253p</dc:extent>
      <dc:identifier xsi:type="dcndl:ISBN">4-10-401303-X</dc:identifier>
      <dc:identifier xsi:type="dcndl:NDLBibID">000004218139</dc:identifier>`)}
    ${item(`
      <dc:title>AT&amp;T の話 : 副題</dc:title>
      <dc:creator>ロスリング, ハンス, 1948-2017</dc:creator>
      <dcndl:creatorTranscription>ロスリング, ハンス, 1948-2017</dcndl:creatorTranscription>
      <dc:publisher>日経BP</dc:publisher>
      <dcterms:issued>[2019]</dcterms:issued>
      <dc:extent>400p ; 19cm</dc:extent>`)}
    ${item(`
      <dc:title>博士の愛した数式</dc:title>
      <dc:creator>小川, 洋子, 1962-</dc:creator>
      <dc:publisher>大活字</dc:publisher>
      <dcndl:volume>2</dcndl:volume>
      <dc:extent>345p</dc:extent>
      <dc:identifier xsi:type="dcndl:ISBN">4-86055-316-0</dc:identifier>`)}
  </channel>
</rss>`

describe('mainTitle', () => {
  it('副題を除く', () => {
    expect(mainTitle('嗚呼、青春の昭和プロ野球 : 心震えた名場面')).toBe('嗚呼、青春の昭和プロ野球')
    expect(mainTitle(' こころ ')).toBe('こころ')
  })
})

describe('ndlAuthor', () => {
  it('日本の人は姓名をつなげ、生年を除く', () => {
    expect(ndlAuthor('小川, 洋子, 1962-')).toBe('小川洋子')
  })
  it('カタカナの人は 名・姓 にする', () => {
    expect(ndlAuthor('ロスリング, ハンス, 1948-2017')).toBe('ハンス・ロスリング')
  })
  it('英字の人は 名 姓 にする', () => {
    expect(ndlAuthor('Ogawa, Yoko, 1962-')).toBe('Yoko Ogawa')
  })
  it('区切りがなければそのまま', () => {
    expect(ndlAuthor('宝島社')).toBe('宝島社')
  })
})

describe('ndlPages', () => {
  it('最初のページ数を読む', () => {
    expect(ndlPages('397,7p')).toBe(397)
    expect(ndlPages('253p')).toBe(253)
    expect(ndlPages('228 pages')).toBe(228)
    expect(ndlPages('400p ; 19cm')).toBe(400)
    expect(ndlPages('320ページ')).toBe(320)
  })
  it('ページ数でなければ undefined', () => {
    expect(ndlPages('DVD 1枚')).toBeUndefined()
    expect(ndlPages('')).toBeUndefined()
  })
})

describe('isbnKey', () => {
  it('10 桁と 13 桁を同じにそろえる', () => {
    expect(isbnKey('4-10-401303-X')).toBe('9784104013036')
    expect(isbnKey('978-4-10-401303-6')).toBe('9784104013036')
  })
  it('空や形の違うものは undefined', () => {
    expect(isbnKey('')).toBeUndefined()
    expect(isbnKey(undefined)).toBeUndefined()
    expect(isbnKey('12345')).toBeUndefined()
  })
})

describe('sameBook', () => {
  it('ISBN がなければ、副題を除いたタイトル・著者・出版社で比べる', () => {
    expect(sameBook(
      { title: '博士の愛した数式', author: '小川 洋子', publisher: '新潮社' },
      { title: '博士の愛した数式 : 文庫', author: '小川洋子', publisher: '新潮社' },
    )).toBe(true)
    expect(sameBook(
      { title: '博士の愛した数式', author: '小川洋子', publisher: '新潮社' },
      { title: '博士の愛した数式', author: '小川洋子', publisher: '大活字' },
    )).toBe(false)
  })
  it('両方に ISBN があれば ISBN で比べる', () => {
    expect(sameBook(
      { title: '博士の愛した数式', author: '小川洋子', publisher: '新潮社', isbn: '4-10-401303-X' },
      { title: '博士の愛した数式', author: '小川洋子', publisher: '新潮社', isbn: '4-10-121523-5' },
    )).toBe(false)
    expect(sameBook(
      { title: 'ちがう書き方', author: 'x', publisher: 'y', isbn: '4-10-401303-X' },
      { title: '博士の愛した数式', author: '小川洋子', publisher: '新潮社', isbn: '9784104013036' },
    )).toBe(true)
  })
})

describe('parseNdlRss', () => {
  it('本ごとに読む', () => {
    const books = parseNdlRss(SAMPLE_RSS)
    expect(books).toHaveLength(3)
    expect(books[0]).toEqual({
      title: '博士の愛した数式',
      titleReading: 'はかせのあいしたすうしき',
      author: '小川洋子',
      authorReading: 'おがわようこ',
      publisher: '新潮社',
      totalPages: 253,
      isbn: '4-10-401303-X',
      year: 2003,
    })
  })
  it('文字参照を戻し、副題を除く。ISBN がなければ入れない', () => {
    const b = parseNdlRss(SAMPLE_RSS)[1]
    expect(b.title).toBe('AT&T の話')
    expect(b.author).toBe('ハンス・ロスリング')
    expect(b.isbn).toBeUndefined()
    expect(b.year).toBe(2019)
    expect(b.totalPages).toBe(400)
  })
  it('巻があればタイトルのあとに付ける', () => {
    expect(parseNdlRss(SAMPLE_RSS)[2].title).toBe('博士の愛した数式 2')
  })
  it('エラーや読めない文字列なら空', () => {
    expect(parseNdlRss('<?xml version="1.0"?><error><code>429</code></error>')).toEqual([])
    expect(parseNdlRss('not xml')).toEqual([])
    expect(parseNdlRss('')).toEqual([])
  })
})

describe('ndlSearchUrl', () => {
  it('空でない項目だけ付ける', () => {
    const url = new URL(ndlSearchUrl({ title: 'こころ', author: '' }))
    expect(url.origin + url.pathname).toBe('https://ndlsearch.ndl.go.jp/api/opensearch')
    expect(url.searchParams.get('dpid')).toBe('iss-ndl-opac')
    expect(url.searchParams.get('mediatype')).toBe('books')
    expect(url.searchParams.get('cnt')).toBe('30')
    expect(url.searchParams.get('title')).toBe('こころ')
    expect(url.searchParams.has('creator')).toBe(false)
    expect(url.searchParams.has('isbn')).toBe(false)
  })
  it('著者名と ISBN も付ける', () => {
    const url = new URL(ndlSearchUrl({ title: 'こころ', author: '夏目漱石', isbn: '4-10-401303-X' }))
    expect(url.searchParams.get('creator')).toBe('夏目漱石')
    expect(url.searchParams.get('isbn')).toBe('4-10-401303-X')
  })
})

describe('normalize', () => {
  it('アプリと同じ揺れの消し方', () => {
    expect(normalize('ＡＢＣ　ハカセ・の')).toBe('abcはかせの')
  })
})

describe('著者名の読み（Issue #261）', () => {
  it('日本の人は姓・名の順で、ひらがなにして生年を除く', () => {
    expect(ndlAuthorReading('オガワ, ヨウコ, 1962-', '小川, 洋子, 1962-')).toBe('おがわようこ')
  })
  it('カタカナの名前は、表示と同じく名・姓の順にする', () => {
    expect(ndlAuthorReading('ロスリング, ハンス, 1948-2017', 'ロスリング, ハンス, 1948-2017')).toBe('はんすろすりんぐ')
  })
  it('名がなければ姓だけ。読みが空なら undefined', () => {
    expect(ndlAuthorReading('シンチョウシャ', '新潮社')).toBe('しんちょうしゃ')
    expect(ndlAuthorReading('', '小川, 洋子')).toBeUndefined()
  })
  it('返事の本に、最初の著者の読みを入れる。読みがない本には入れない', () => {
    const books = parseNdlRss(SAMPLE_RSS)
    expect(books[1].authorReading).toBe('はんすろすりんぐ')
    expect(books[2].authorReading).toBeUndefined()
  })
})
