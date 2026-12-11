// アプリに入れる本の一覧 src/data/bundledBooks.json を、候補の表の行から作り直す（Issue #253）。
// 使い方: node scripts/build-bundled-books.ts <行の JSON>
//   行の JSON は、Supabase の管理 API（database/query）で suggest_books を読んだ答え（.github/workflows/bundled-books.yml が作る）。
//   作り直したら node scripts/build-suggest-readings.mjs で読みの表も作り直す。
// Node 23.6 より古いときは node --experimental-strip-types で動かす。
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { buildBundledBooks, formatBundledBooks, type BundledRow } from './bundledBooks.ts'

const input = process.argv[2]
if (!input) {
  console.error('使い方: node scripts/build-bundled-books.ts <行の JSON>')
  process.exit(1)
}
const rows: unknown = JSON.parse(readFileSync(input, 'utf8'))
if (!Array.isArray(rows)) {
  console.error('行の JSON が配列ではありません')
  process.exit(1)
}
const books = buildBundledBooks(rows as BundledRow[])
// 読み込みに失敗して空になったときに、アプリの本を消してしまわないようにする
if (books.length < 50) {
  console.error(`承認済みの本が ${books.length} 冊しかありません。作り直しをやめます`)
  process.exit(1)
}
const root = join(dirname(fileURLToPath(import.meta.url)), '..')
writeFileSync(join(root, 'src/data/bundledBooks.json'), formatBundledBooks(books))
console.log(`src/data/bundledBooks.json に ${books.length} 冊を書きました`)
