import type { SuggestBookDB } from './types'
import { getReading, buildReadingIndex } from './lib/japanese'
import { SUGGEST_READINGS } from './data/suggestReadings'
import { normalize, sameBook, type BookLike } from '../supabase/functions/_shared/ndlBook.ts'

/** 表記揺れ正規化（サーバーの関数と同じものを使う） */
export { normalize }

export interface SuggestBook {
  title: string
  author: string
  genre: string
  publisher: string
  totalPages: number
  isbn?: string
  ccode?: string
  catalogNumber?: string
  ndc?: string
  /** 読み（ひらがな）。データベースに保存されているもの */
  titleReading?: string
  authorReading?: string
  /** 国立国会図書館サーチから来た本、またはその情報で欄を埋めた本（ページ数も出す） */
  fromNdl?: boolean
}

/**
 * タイトルや著者の読み（ひらがな）を返す。
 * 1. データベースに保存された読み → 2. アプリに同梱した読み（scripts/build-suggest-readings.mjs で作る）
 * → 3. 辞書（kuromoji）で作った読み の順に使う。iPhone では 3 が使えないことがあるため、1・2 を先に見る（Issue #164）
 */
export function readingOf(text: string, stored?: string): string | undefined {
  return stored || SUGGEST_READINGS[text] || getReading(text)
}

export const SUGGEST_BOOKS: SuggestBook[] = [
  // 小説・文学（単巻で版が確定しているもの）
  { title: 'こころ', author: '夏目漱石', genre: '小説', publisher: '岩波書店', totalPages: 300, isbn: '9784007610042' },
  { title: '坊っちゃん', author: '夏目漱石', genre: '小説', publisher: '岩波書店', totalPages: 205, isbn: '9784001145540' },
  { title: '羅生門', author: '芥川龍之介', genre: '小説', publisher: '岩波書店', totalPages: 182, isbn: '9784003107010' },
  { title: '人間失格', author: '太宰治', genre: '小説', publisher: '新潮社', totalPages: 185, isbn: '9784101006055' },
  { title: '走れメロス', author: '太宰治', genre: '小説', publisher: '新潮社', totalPages: 92, isbn: '9784103482048' },
  { title: '斜陽', author: '太宰治', genre: '小説', publisher: '新潮社', totalPages: 244, isbn: '9784101006024' },
  { title: '雪国', author: '川端康成', genre: '小説', publisher: '新潮社', totalPages: 223, isbn: '9784101002446' },
  { title: '伊豆の踊子', author: '川端康成', genre: '小説', publisher: '新潮社', totalPages: 218, isbn: '9784101002453' },
  { title: 'キッチン', author: '吉本ばなな', genre: '小説', publisher: '角川書店', totalPages: 200, isbn: '9784041800089' },
  { title: '博士の愛した数式', author: '小川洋子', genre: '小説', publisher: '新潮社', totalPages: 291, isbn: '9784101215235' },
  { title: '容疑者Xの献身', author: '東野圭吾', genre: '小説', publisher: '文藝春秋', totalPages: 394, isbn: '9784167110123' },
  { title: '白夜行', author: '東野圭吾', genre: '小説', publisher: '集英社', totalPages: 860, isbn: '9784087474398' },
  { title: '秘密', author: '東野圭吾', genre: '小説', publisher: '文藝春秋', totalPages: 452, isbn: '9784167110062' },
  { title: 'ナミヤ雑貨店の奇蹟', author: '東野圭吾', genre: '小説', publisher: 'KADOKAWA', totalPages: 398, isbn: '9784046317445' },
  { title: '羊と鋼の森', author: '宮下奈都', genre: '小説', publisher: '文藝春秋', totalPages: 274, isbn: '9784167910105' },
  { title: 'コンビニ人間', author: '村田沙耶香', genre: '小説', publisher: '文藝春秋', totalPages: 168, isbn: '9784167911300' },
  { title: '阪急電車', author: '有川浩', genre: '小説', publisher: '幻冬舎', totalPages: 269, isbn: '9784344415133' },
  { title: '図書館戦争', author: '有川浩', genre: '小説', publisher: '角川書店', totalPages: 398, isbn: '9784043898053' },
  { title: '君の膵臓をたべたい', author: '住野よる', genre: '小説', publisher: '双葉社', totalPages: 331, isbn: '9784575241099' },
  { title: 'また、同じ夢を見ていた', author: '住野よる', genre: '小説', publisher: '双葉社', totalPages: 300, isbn: '9784575521252' },
  { title: '夜は短し歩けよ乙女', author: '森見登美彦', genre: '小説', publisher: 'KADOKAWA', totalPages: 317, isbn: '9784041169872' },
  { title: '精霊の守り人', author: '上橋菜穂子', genre: '小説', publisher: '新潮社', totalPages: 360, isbn: '9784101302720' },
  { title: '塩狩峠', author: '三浦綾子', genre: '小説', publisher: '新潮社', totalPages: 459, isbn: '9784101162010' },
  // 歴史
  { title: '武士道', author: '新渡戸稲造', genre: '歴史', publisher: '岩波書店', totalPages: 177, isbn: '9784007610318' },
  // ビジネス・経済
  { title: '7つの習慣', author: 'スティーブン・R・コヴィー', genre: 'ビジネス', publisher: 'キングベアー出版', totalPages: 675, isbn: '9784863940840' },
  { title: 'ゼロ・トゥ・ワン', author: 'ピーター・ティール', genre: 'ビジネス', publisher: 'NHK出版', totalPages: 253, isbn: '9784140816585' },
  { title: 'FACTFULNESS', author: 'ハンス・ロスリング', genre: 'ビジネス', publisher: '日経BP社', totalPages: 397, isbn: '9784822289607' },
  { title: 'ビジョナリーカンパニー', author: 'ジム・コリンズ', genre: 'ビジネス', publisher: '日経BP出版センター', totalPages: 469, isbn: '9784822740313' },
  { title: 'ゼロ秒思考', author: '赤羽雄二', genre: 'ビジネス', publisher: 'ダイヤモンド社', totalPages: 214, isbn: '9784478020999' },
  { title: 'エッセンシャル思考', author: 'グレッグ・マキューン', genre: 'ビジネス', publisher: 'かんき出版', totalPages: 307, isbn: '9784761270438' },
  { title: 'イノベーションのジレンマ', author: 'クレイトン・クリステンセン', genre: 'ビジネス', publisher: '翔泳社', totalPages: 327, isbn: '9784798100234' },
  // 自己啓発
  { title: '嫌われる勇気', author: '岸見一郎・古賀史健', genre: '自己啓発', publisher: 'ダイヤモンド社', totalPages: 294, isbn: '9784478025819' },
  { title: '幸せになる勇気', author: '岸見一郎・古賀史健', genre: '自己啓発', publisher: 'ダイヤモンド社', totalPages: 293, isbn: '9784478066119' },
  { title: '夢をかなえるゾウ', author: '水野敬也', genre: '自己啓発', publisher: '飛鳥新社', totalPages: 398, isbn: '9784864100823' },
  { title: 'メモの魔力', author: '前田裕二', genre: '自己啓発', publisher: '幻冬舎', totalPages: 254, isbn: '9784344034082' },
  { title: '学びを結果に変えるアウトプット大全', author: '樺沢紫苑', genre: '自己啓発', publisher: 'サンクチュアリ出版', totalPages: 269, isbn: '9784801400559' },
  { title: '学び効率が最大化するインプット大全', author: '樺沢紫苑', genre: '自己啓発', publisher: 'サンクチュアリ出版', totalPages: 269, isbn: '9784801400696' },
  { title: '限りある時間の使い方', author: 'オリバー・バークマン', genre: '自己啓発', publisher: 'かんき出版', totalPages: 291, isbn: '9784761276157' },
  { title: '反応しない練習', author: '草薙龍瞬', genre: '自己啓発', publisher: 'KADOKAWA', totalPages: 222, isbn: '9784041030400' },
  { title: 'DIE WITH ZERO', author: 'ビル・パーキンス', genre: '自己啓発', publisher: 'ダイヤモンド社', totalPages: 278, isbn: '9784478109687' },
  // 技術
  { title: 'リーダブルコード', author: 'ダスティン・ボズウェル', genre: '技術', publisher: 'オライリー・ジャパン', totalPages: 237, isbn: '9784873115658' },
  { title: 'Clean Code', author: 'Robert C. Martin', genre: '技術', publisher: 'アスキー・メディアワークス', totalPages: 527, isbn: '9784048676885' },
  { title: 'プログラマー脳', author: 'フェリエンヌ・ヘルマンス', genre: '技術', publisher: '秀和システム', totalPages: 269, isbn: '9784798068534' },
  { title: '達人プログラマー', author: 'David Thomas / Andrew Hunt', genre: '技術', publisher: 'オーム社', totalPages: 422, isbn: '9784274226298' },
  { title: 'ゼロから作るDeep Learning', author: '斎藤康毅', genre: '技術', publisher: 'オライリー・ジャパン', totalPages: 298, isbn: '9784873117584' },
  { title: '世界でもっとも強力な9のアルゴリズム', author: 'ジョン・マコーミック', genre: '技術', publisher: '日経BP社', totalPages: 318, isbn: '9784822284930' },
  // 小説・文学（多巻作品）
  { title: 'ノルウェイの森 上', author: '村上春樹', genre: '小説', publisher: '講談社', totalPages: 302, isbn: '9784062748681' },
  { title: 'ノルウェイの森 下', author: '村上春樹', genre: '小説', publisher: '講談社', totalPages: 293, isbn: '9784062748698' },
  { title: '海辺のカフカ 上巻', author: '村上春樹', genre: '小説', publisher: '新潮社', totalPages: 486, isbn: '9784101001548' },
  { title: '海辺のカフカ 下巻', author: '村上春樹', genre: '小説', publisher: '新潮社', totalPages: 528, isbn: '9784101001555' },
  { title: '1Q84 BOOK1', author: '村上春樹', genre: '小説', publisher: '新潮社', totalPages: 554, isbn: '9784103534228' },
  { title: '1Q84 BOOK2', author: '村上春樹', genre: '小説', publisher: '新潮社', totalPages: 501, isbn: '9784103534235' },
  { title: '1Q84 BOOK3', author: '村上春樹', genre: '小説', publisher: '新潮社', totalPages: 602, isbn: '9784103534259' },
  { title: '蜜蜂と遠雷 上', author: '恩田陸', genre: '小説', publisher: '幻冬舎', totalPages: 454, isbn: '9784344428522' },
  { title: '蜜蜂と遠雷 下', author: '恩田陸', genre: '小説', publisher: '幻冬舎', totalPages: 508, isbn: '9784344428539' },
  { title: '鹿の王 上', author: '上橋菜穂子', genre: '小説', publisher: 'KADOKAWA', totalPages: 432, isbn: '9784041118115' },
  { title: '鹿の王 下', author: '上橋菜穂子', genre: '小説', publisher: 'KADOKAWA', totalPages: 432, isbn: '9784041118122' },
  { title: '氷点 上', author: '三浦綾子', genre: '小説', publisher: '三浦綾子記念文化財団', totalPages: 436, isbn: '9784991232589' },
  { title: '氷点 下', author: '三浦綾子', genre: '小説', publisher: '三浦綾子記念文化財団', totalPages: 468, isbn: '9784991232596' },
  // 歴史（多巻作品）
  { title: '燃えよ剣 上巻', author: '司馬遼太郎', genre: '歴史', publisher: '新潮社', totalPages: 576, isbn: '9784101152080' },
  { title: '燃えよ剣 下巻', author: '司馬遼太郎', genre: '歴史', publisher: '新潮社', totalPages: 553, isbn: '9784101152097' },
  { title: '竜馬がゆく 1', author: '司馬遼太郎', genre: '歴史', publisher: '文藝春秋', totalPages: 352, isbn: '9784160901308' },
  { title: '竜馬がゆく 2', author: '司馬遼太郎', genre: '歴史', publisher: '文藝春秋', totalPages: 352, isbn: '9784160901407' },
  { title: '竜馬がゆく 3', author: '司馬遼太郎', genre: '歴史', publisher: '文藝春秋', totalPages: 352, isbn: '9784160901438' },
  { title: '竜馬がゆく 4', author: '司馬遼太郎', genre: '歴史', publisher: '文藝春秋', totalPages: 352, isbn: '9784160901452' },
  { title: '竜馬がゆく 5', author: '司馬遼太郎', genre: '歴史', publisher: '文藝春秋', totalPages: 352, isbn: '9784160901506' },
  { title: '竜馬がゆく 6', author: '司馬遼太郎', genre: '歴史', publisher: '文藝春秋', totalPages: 352, isbn: '9784160901544' },
  { title: '竜馬がゆく 7', author: '司馬遼太郎', genre: '歴史', publisher: '文藝春秋', totalPages: 352, isbn: '9784160901629' },
  { title: '竜馬がゆく 8', author: '司馬遼太郎', genre: '歴史', publisher: '文藝春秋', totalPages: 352, isbn: '9784160901711' },
  // ビジネス（追加）
  { title: 'マネジメント', author: 'ピーター・ドラッカー', genre: 'ビジネス', publisher: 'ダイヤモンド社', totalPages: 302, isbn: '9784478410233' },
  // 海外文学（多巻作品）
  { title: '罪と罰 上巻', author: 'ドストエフスキー', genre: '小説', publisher: '新潮社', totalPages: 488, isbn: '9784102010211' },
  { title: '罪と罰 下巻', author: 'ドストエフスキー', genre: '小説', publisher: '新潮社', totalPages: 502, isbn: '9784102010228' },
  { title: 'カラマーゾフの兄弟 上巻', author: 'ドストエフスキー', genre: '小説', publisher: '新潮社', totalPages: 667, isbn: '9784102010105' },
  { title: 'カラマーゾフの兄弟 中巻', author: 'ドストエフスキー', genre: '小説', publisher: '新潮社', totalPages: 615, isbn: '9784102010112' },
  { title: 'カラマーゾフの兄弟 下巻', author: 'ドストエフスキー', genre: '小説', publisher: '新潮社', totalPages: 682, isbn: '9784102010129' },
  { title: 'ダ・ヴィンチ・コード 上', author: 'ダン・ブラウン', genre: '小説', publisher: '角川書店', totalPages: 296, isbn: '9784042955030' },
  { title: 'ダ・ヴィンチ・コード 下', author: 'ダン・ブラウン', genre: '小説', publisher: '角川書店', totalPages: 278, isbn: '9784042955054' },
  // 海外文学（単巻）
  { title: '老人と海', author: 'アーネスト・ヘミングウェイ', genre: '小説', publisher: '新潮社', totalPages: 191, isbn: '9784102100189' },
  { title: '変身', author: 'フランツ・カフカ', genre: '小説', publisher: '新潮社', totalPages: 160 },
  { title: '星の王子さま', author: 'サン=テグジュペリ', genre: '小説', publisher: '岩波書店', totalPages: 220, isbn: '9784003751312' },
  { title: '百年の孤独', author: 'ガルシア・マルケス', genre: '小説', publisher: '新潮社', totalPages: 661, isbn: '9784102052129' },
  { title: '一九八四年', author: 'ジョージ・オーウェル', genre: '小説', publisher: '早川書房', totalPages: 511, isbn: '9784151200533' },
  { title: '新訳動物農場', author: 'ジョージ・オーウェル', genre: '小説', publisher: 'KADOKAWA', totalPages: 223, isbn: '9784041162705' },
  { title: '華氏451度', author: 'レイ・ブラッドベリ', genre: '小説', publisher: '早川書房', totalPages: 299, isbn: '9784150119553' },
  { title: 'ハリー・ポッターと賢者の石', author: 'J.K.ローリング', genre: '小説', publisher: '静山社', totalPages: 356, isbn: '9784863895669' },
  { title: 'アルケミスト', author: 'パウロ・コエーリョ', genre: '小説', publisher: 'KADOKAWA', totalPages: 255, isbn: '9784041023556' },
]

const USER_SUGGEST_KEY = 'pr_user_suggestions'

let _adminBooks: SuggestBookDB[] = []

/**
 * 入力候補に使うサジェストだけを残す。
 * 公開中のものと、自分が登録した承認待ちのものを使う（非表示・他人の承認待ちは使わない）。
 * 管理者は全件を読めるので、ここで候補を絞る必要がある。
 */
export function candidateSuggestBooks(books: SuggestBookDB[], userId: string | null | undefined): SuggestBookDB[] {
  return books.filter(b =>
    (b.status ?? 'approved') === 'approved' ||
    (b.status === 'pending' && !!userId && b.createdBy === userId),
  )
}

export function setAdminBooksCache(books: SuggestBookDB[], userId?: string | null): void {
  _adminBooks = candidateSuggestBooks(books, userId)
  buildReadingIndex(_adminBooks.flatMap(b => [b.title, b.author]))
}

export function addToAdminBooksCache(book: SuggestBook): void {
  if (isDuplicate(book.title, book.author, book.publisher)) return
  _adminBooks = [..._adminBooks, { ...book, id: crypto.randomUUID() }]
  buildReadingIndex([book.title, book.author])
}


export function getUserSuggestions(): SuggestBook[] {
  try {
    return JSON.parse(localStorage.getItem(USER_SUGGEST_KEY) ?? '[]')
  } catch {
    return []
  }
}

/** タイトル＋著者＋出版社が同じ（正規化後）なら同一本と判定 */
export function isDuplicate(title: string, author: string, publisher?: string): boolean {
  const nt = normalize(title)
  const na = normalize(author)
  const np = normalize(publisher ?? '')
  const allBooks = [...SUGGEST_BOOKS, ...getUserSuggestions(), ..._adminBooks]
  return allBooks.some(b =>
    normalize(b.title) === nt &&
    normalize(b.author) === na &&
    normalize(b.publisher ?? '') === np
  )
}

export function addUserSuggestion(book: SuggestBook): void {
  if (isDuplicate(book.title, book.author, book.publisher)) return
  const current = getUserSuggestions()
  localStorage.setItem(USER_SUGGEST_KEY, JSON.stringify([...current, book]))
  buildReadingIndex([book.title, book.author])
}

/** 1 つの入力欄に出すサジェストの件数の上限 */
/** アプリに入っている本（SUGGEST_BOOKS）と同じ本か。同じならサーバーの候補に送らない（Issue #234） */
export function isBuiltinBook(b: BookLike): boolean {
  return SUGGEST_BOOKS.some(s => sameBook(s, b))
}

export const SUGGEST_LIMIT = 6

/** タイトルの欄で、いまの候補と国立国会図書館サーチの本を合わせた件数の上限 */
export const SUGGEST_TOTAL_LIMIT = 15

const allSuggestBooks = (): SuggestBook[] => [...SUGGEST_BOOKS, ...getUserSuggestions(), ..._adminBooks]

const hits = (text: string, reading: string | undefined, q: string) =>
  normalize(text).includes(q) || (reading !== undefined && normalize(reading).includes(q))

/** ほかの欄に入力済みの著者名・出版社。本の候補をこれでしぼる（空の項目ではしぼらない） */
export interface BookFilter { author?: string; publisher?: string }

const matchesFilter = (b: SuggestBook, f: BookFilter): boolean => {
  const author = normalize(f.author ?? '')
  if (author && !hits(b.author, readingOf(b.author, b.authorReading), author)) return false
  const publisher = normalize(f.publisher ?? '')
  if (publisher && !(b.publisher && hits(b.publisher, undefined, publisher))) return false
  return true
}

/** しぼり込みの条件が 1 つでも入っているか */
const hasFilter = (f: BookFilter) => !!normalize(f.author ?? '') || !!normalize(f.publisher ?? '')

/** タイトルの欄: タイトル（とその読み）で本を探す。文字が空でも、しぼり込みの条件があればその本を出す */
export function searchSuggestions(query: string, filter: BookFilter = {}): SuggestBook[] {
  if (!query.trim() && !hasFilter(filter)) return []
  const q = normalize(query)
  const seen = new Set<string>()
  const results: SuggestBook[] = []
  for (const b of allSuggestBooks()) {
    const key = `${normalize(b.title)}|${normalize(b.author)}|${normalize(b.publisher ?? '')}`
    if (seen.has(key)) continue
    if (hits(b.title, readingOf(b.title, b.titleReading), q) && matchesFilter(b, filter)) { seen.add(key); results.push(b) }
    if (results.length === SUGGEST_LIMIT) break
  }
  return results
}

/** 著者名・出版社の欄に、名前の候補と一緒に出す本の件数の上限 */
export const SUGGEST_BOOK_LIMIT = 5

/** 著者名・出版社の欄: その項目で本を探す（著者名は読みでも当たる）。文字が空でも、しぼり込みの条件があればその本を出す */
export function searchBooksBy(field: 'author' | 'publisher', query: string, filter: BookFilter = {}): SuggestBook[] {
  if (!query.trim() && !hasFilter(filter)) return []
  const q = normalize(query)
  const seen = new Set<string>()
  const results: SuggestBook[] = []
  for (const b of allSuggestBooks()) {
    const key = `${normalize(b.title)}|${normalize(b.author)}|${normalize(b.publisher ?? '')}`
    if (seen.has(key)) continue
    const hit = field === 'author'
      ? hits(b.author, readingOf(b.author, b.authorReading), q)
      : !!b.publisher && hits(b.publisher, undefined, q)
    if (hit && matchesFilter(b, filter)) { seen.add(key); results.push(b) }
    if (results.length === SUGGEST_BOOK_LIMIT) break
  }
  return results
}

/** 名前の一覧から、重ねずに当たるものを返す */
function searchNames(query: string, pick: (b: SuggestBook) => { name: string; reading?: string } | null): string[] {
  if (!query.trim()) return []
  const q = normalize(query)
  const seen = new Set<string>()
  const results: string[] = []
  for (const b of allSuggestBooks()) {
    const p = pick(b)
    if (!p || !p.name.trim()) continue
    const key = normalize(p.name)
    if (seen.has(key)) continue
    seen.add(key)
    if (hits(p.name, p.reading, q)) results.push(p.name)
    if (results.length === SUGGEST_LIMIT) break
  }
  return results
}

/** 著者名の欄: 著者名（とその読み）で著者を探す */
export function searchAuthors(query: string): string[] {
  return searchNames(query, b => ({ name: b.author, reading: readingOf(b.author, b.authorReading) }))
}

/** 出版社の欄: 出版社名で出版社を探す（出版社には読みのデータがない） */
export function searchPublishers(query: string): string[] {
  return searchNames(query, b => (b.publisher ? { name: b.publisher } : null))
}
