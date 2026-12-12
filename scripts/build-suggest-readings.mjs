// サジェストの本のタイトル・著者の「読み（ひらがな）」を前もって作り、src/data/suggestReadings.ts に書き出す。
// iPhone のアプリでは読み方の辞書（kuromoji、約 18MB）が使えないことがあるため（Issue #164）、
// よく使う本の読みはアプリに同梱しておき、辞書がなくてもひらがなで探せるようにする。
//
// 使い方: node scripts/build-suggest-readings.mjs
//   - アプリに入っている本（src/data/bundledBooks.json。Issue #253）
//   - scripts/suggest-reading-texts.json（データベースの suggest_books のタイトル・著者の控え）
//   の両方から読みを作る。管理画面で追加した本は、データベースの title_reading・author_reading に保存される
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import kuromoji from 'kuromoji'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const texts = new Set()
for (const b of JSON.parse(readFileSync(join(root, 'src/data/bundledBooks.json'), 'utf8'))) {
  texts.add(b.title); texts.add(b.author)
}
for (const t of JSON.parse(readFileSync(join(root, 'scripts/suggest-reading-texts.json'), 'utf8'))) texts.add(t)

// 辞書が読み間違える名前などは、ここで正しい読みに直す（部分の置き換え。見つけたら足していく）
const FIXES = [
  ['上橋', 'うえはし'], ['奈都', 'なつ'], ['康毅', 'こうき'], ['沙耶香', 'さやか'], ['東野', 'ひがしの'],
  ['登美彦', 'とみひこ'], ['敬也', 'けいや'], ['白夜行', 'びゃくやこう'], ['白鯨', 'はくげい'], ['守り人', 'もりびと'],
  ['罪と罰', 'つみとばつ'], ['龍瞬', 'りゅうしゅん'], ['有川浩', 'ありかわひろ'], ['史健', 'ふみたけ'], ['中巻', 'ちゅうかん'],
  ['(下)', '(げ)'],
  // 国立国会図書館の書き方の巻（「ノルウェイの森 上」「海辺のカフカ 上巻」）。Issue #249
  [' 上巻', ' じょうかん'], [' 下巻', ' げかん'], [' 上', ' じょう'], [' 中', ' ちゅう'], [' 下', ' げ'],
  // 数字・英字は、ひらがなで打ったときに見つかるよう読みにする
  ['1984年', 'せんきゅうひゃくはちじゅうよねん'], ['一九八四年', 'せんきゅうひゃくはちじゅうよねん'], ['1Q84', 'いちきゅうはちよん'], ['BOOK', 'ぶっく'],
  ['It ', 'いっと '],
  ['7つ', 'ななつ'], ['9の', 'きゅうの'], ['451', 'よんひゃくごじゅういち'], ['容疑者X', 'ようぎしゃえっくす'],
  ['IPUSIRON', 'いぷしろん'],
  ['J.K.', 'じぇー・けー・'], ['R・', 'あーる・'], ['Deep Learning', 'でぃーぷらーにんぐ'],
]

// カタカナ → ひらがな（ヴ はひらがなの ゔ にする。日本語の入力で「ゔ」と打ったときに見つかるように）
const toHiragana = s => s.replace(/[ァ-ン]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60)).replace(/ヴ/g, 'ゔ')

kuromoji.builder({ dicPath: join(root, 'node_modules/kuromoji/dict') }).build((err, tokenizer) => {
  if (err) throw err
  const entries = [...texts].sort().map(text => {
    // 直す部分を印に置き換えてから読みを作り、最後に正しい読みに戻す
    let work = text
    const marks = []
    for (const [from, to] of FIXES) {
      if (work.includes(from)) { marks.push(to); work = work.split(from).join(`\u0000${marks.length - 1}\u0000`) }
    }
    let reading = work.split(/\u0000(\d+)\u0000/).map((part, i) =>
      i % 2 === 1 ? marks[Number(part)] : toHiragana(tokenizer.tokenize(part).map(t => t.reading ?? t.surface_form).join(''))
    ).join('')
    return [text, reading]
  }).filter(([text, reading]) => reading !== text)
  const body = entries.map(([t, r]) => `  ${JSON.stringify(t)}: ${JSON.stringify(r)},`).join('\n')
  writeFileSync(join(root, 'src/data/suggestReadings.ts'),
    `// このファイルは scripts/build-suggest-readings.mjs で作る（手で書き換えない）\n` +
    `// タイトル・著者 → 読み（ひらがな）\n` +
    `export const SUGGEST_READINGS: Record<string, string> = {\n${body}\n}\n`)
  console.log(`${entries.length} 件の読みを書き出した`)
})
