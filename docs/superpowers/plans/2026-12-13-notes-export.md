# 読書メモを書き出す Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 本の詳しい画面と本棚の「メモ」から、読書メモを Obsidian 向け・Notion 向けの Markdown でコピー・ファイル保存できるようにする（Issue #273）。

**Architecture:** 書き出す文章は画面と切り離した純粋な関数（`src/lib/noteExport.ts`）で作り、zip は圧縮しない形を自前で作る（`src/lib/zip.ts`）。共有は `src/lib/native.ts` の共有の呼び出しを広げて使う。画面は小さなシート `src/components/ExportSheet.tsx` を 2 か所から開く。

**Tech Stack:** React + TypeScript、Vitest + Testing Library。

**Spec:** `docs/superpowers/specs/2026-12-13-notes-export-design.md`

## Global Constraints

- データベース・Edge Function は変えない。新しい npm の部品・Capacitor の部品は入れない
- 形は `'obsidian' | 'notion'`。前に選んだ形は `localStorage` の `pr_export_format`（はじめは `'obsidian'`。読み書きは try/catch で包む）
- 文言: ボタン「書き出す」、シートの見出し「メモを書き出す」、件数「N 冊・M 件」、形「Obsidian」「Notion」、操作「コピー」「ファイルに保存」、成功「コピーしました」、失敗「コピーできませんでした。ファイルに保存を使ってください」、閉じる「閉じる」
- メモの 1 行目: 「2026年12月13日 21:05 ・ p.42 ・ ★ ・ 第3章」（端末の時刻。ないものは省く）
- 本の中のメモは古い順。全部の本のときの本の並びは、最後にメモを書いた時刻の新しい順
- 本文の見出しは段を下げる（Obsidian・Notion とも、本文の `#` に `###` を足す。6 段を超えたら 6 段）
- Obsidian のマーカーは `==…==`（色は捨てる）、Notion のマーカーは `**…**`
- ファイル名に使えない文字（`\ / : * ? " < > |` と改行）は `-` に置き換える
- 絵文字は使わない

## Review Focus

1. 本の名前に `/` や `:`、とても長い名前（ファイル名は 80 文字までに切る）、同じ名前の本が 2 冊（zip の中で `名前 (2).md` にする）
2. メモの本文に `---` だけの行や `==` のマーカーが閉じていない行があっても、プロパティ（`---` で囲む部分）や書式が壊れない
3. Obsidian のプロパティの値に `:` や `"` を含む本の名前・著者（値は `"` で囲み、`"` と `\` を逃がす）
4. コピーが許されない環境（`navigator.clipboard` がない・失敗する）で、失敗の文言が出て、アプリが止まらない
5. 絞り込みで 0 件になったとき、書き出すボタンが押せない

---

### Task 1: 書き出す文章を作る（`noteExport.ts`）

**Files:**
- Create: `src/lib/noteExport.ts`
- Test: `src/test/noteExport.test.ts`

**Interfaces:**
- Consumes: `Book`, `ReadingNote`, `Session`（`src/types.ts`）、`parseNote`/`Block`/`Inline`（`src/lib/noteMarkdown.ts`）
- Produces:
  - `export type ExportFormat = 'obsidian' | 'notion'`
  - `export interface ExportFile { name: string; text: string }`
  - `export function noteBodyToMarkdown(body: string, format: ExportFormat): string` — 本文を書き出し用に直す（見出しの段下げ・マーカーの置き換え）。それ以外の行はそのまま
  - `export function exportNotes(books: Book[], notes: ReadingNote[], sessions: Session[], format: ExportFormat, now: Date): { files: ExportFile[]; text: string; bookCount: number; noteCount: number }` — `files` は保存用（Obsidian は本ごと、Notion は 1 つ）、`text` はコピー用（1 つの文章）。本棚にない本のメモは入れない
  - `export function safeFileName(name: string): string`

- [ ] **Step 1: 失敗するテストを書く** — 次の名前と中身で:
  - 「メモの1行目に日付・ページ・★・章を付ける」: `{ createdAt: 2026-12-13 21:05（端末）, page: 42, starred: true, chapter: '第3章' }` → 本文の前に `2026年12月13日 21:05 ・ p.42 ・ ★ ・ 第3章` の行。ページがなく `sessionId` の回に `endPage: 88` があれば `p.88`
  - 「本の中は古い順、本は最後に書いた時刻の新しい順」
  - 「本文の見出しの段を下げ、6段で止める」: `# A` → `#### A`、`### C` → `###### C`
  - 「Obsidianはマーカーを==…==に、Notionは太字にする」: `=={"red"}赤==` と `==黄==` → Obsidian `==赤==`・`==黄==`、Notion `**赤**`・`**黄**`
  - 「Obsidianは本ごとのファイルで、頭にプロパティを付ける」: `files[0].name === '三四郎.md'`、`text` が `---\ntitle: "三四郎"\nauthor: "夏目漱石"\n` で始まり、`status: "読了"`・`pages: 300`・`tags: [PomoRead]`・`exported: 2026-12-13` を含み、2 つ目の `---` のあとに本文
  - 「プロパティの値の"と\を逃がす」: 著者 `A "B" \C` → `author: "A \"B\" \\C"`
  - 「Notionは1つのファイルで、本ごとに大見出しと著者の行」: `files` の長さ 1、名前 `pomoread-notes-2026-12-13.md`、`# 三四郎\n夏目漱石 ・ 新潮社` を含む
  - 「コピー用の文章は1つにまとめ、Obsidianでもプロパティを付けない」: Obsidian の `text` に `title:` を含まず、本の間に `\n\n---\n\n`
  - 「ファイル名に使えない文字を置き換え、80文字で切る」: `safeFileName('a/b:c*?')` → `'a-b-c--'`、200 文字 → 80 文字
  - 「同じ名前の本は (2) を付ける」: Obsidian で同名 2 冊 → `X.md`・`X (2).md`
  - 「件数を数え、本棚にない本のメモは入れない」
- [ ] **Step 2: 失敗を確かめる** — Run: `npx vitest run src/test/noteExport.test.ts` / Expected: FAIL（`noteExport` がない）
- [ ] **Step 3: 作る** — `noteBodyToMarkdown` は行ごとに見て、見出し（`^#{1,3} `）の段を下げ、マーカーは `parseNote` を使わず正規表現 `/==(?:\{"(?:yellow|red|blue|green)"\})?(.+?)==/g` で置き換える（閉じていない `==` はそのまま残す）。プロパティの値は `JSON.stringify` で囲む
- [ ] **Step 4: 通ることを確かめる** — Run: `npx vitest run src/test/noteExport.test.ts` / Expected: PASS
- [ ] **Step 5: コミット**

### Task 2: zip とファイルの共有（`zip.ts`・`native.ts`）

**Files:**
- Create: `src/lib/zip.ts`
- Modify: `src/lib/native.ts`
- Test: `src/test/zip.test.ts`、`src/test/native.test.ts`（既存があれば足す。なければ作る）

**Interfaces:**
- Produces:
  - `export function makeZip(files: { name: string; text: string }[], date: Date): Blob` — 圧縮しない zip（stored）。名前は UTF-8（汎用フラグの bit 11 を立てる）。CRC-32 を自前で計算
  - `native.ts`: `export async function shareFile(opts: { blob: Blob; fileName: string; text?: string }): Promise<'shared' | 'saved' | 'cancelled'>` — いまの `shareImage` の中身をこの名前で一般化し、`shareImage` はこれを呼ぶだけにする（`text` がないときは渡さない）
  - `native.ts`: `export async function copyText(text: string): Promise<boolean>` — `navigator.clipboard.writeText` が使えて成功したら true、ない・失敗したら false（投げない）

- [ ] **Step 1: 失敗するテストを書く**
  - 「zipの頭と終わりの印が正しく、ファイルの数と名前が入る」: 2 ファイルで作り、`PK\x03\x04` で始まり、終わりの記録（`PK\x05\x06`）のファイル数が 2、UTF-8 の名前 `三四郎.md` のバイトを含む
  - 「CRC-32が正しい」: `'hello'` の CRC が `0x3610a686`（ローカルヘッダーの 14 バイト目から読む）
  - 「コピーできたらtrue、clipboardがない・失敗するとfalse」
  - 「shareImageはshareFileと同じ動きをする」（Web で `navigator.share` がないとき、`a.download` に名前が入る）
- [ ] **Step 2: 失敗を確かめる** — Run: `npx vitest run src/test/zip.test.ts src/test/native.test.ts` / Expected: 新しいテストが FAIL
- [ ] **Step 3: 作る**
- [ ] **Step 4: 通ることを確かめる** — 同じコマンド / Expected: PASS
- [ ] **Step 5: コミット**

### Task 3: 書き出しのシートと、2 か所のボタン

**Files:**
- Create: `src/components/ExportSheet.tsx`
- Modify: `src/components/BookDetail.tsx`、`src/components/AllNotes.tsx`、`src/index.css`、`CLAUDE.md`
- Test: `src/test/ExportSheet.test.tsx`

**Interfaces:**
- Consumes: Task 1 の `exportNotes`・`ExportFormat`、Task 2 の `makeZip`・`shareFile`・`copyText`
- Produces: `export default function ExportSheet(props: { books: Book[]; notes: ReadingNote[]; sessions: Session[]; onClose: () => void })`

シート: `role="dialog"`・`aria-label="メモを書き出す"`。件数「N 冊・M 件」。形のボタン 2 つ（`aria-pressed`）。「コピー」「ファイルに保存」「閉じる」。保存は Obsidian で本が 2 冊以上なら `makeZip` で `pomoread-notes-<日付>.zip`、1 冊なら `.md` 1 つ。Notion は `.md` 1 つ。

置き場所:
- 本の詳しい画面: 読書ノートの絞り込みの帯の上に「書き出す」。その本の、いま帯で絞った分のメモを渡す
- 本棚の「メモ」: 検索の欄の下に「書き出す」。いま出ている結果（絞り込み・検索のあと、「もっと見る」の数に関係なく全部）のメモを渡す
- 渡すメモが 0 件なら、ボタンは押せない（`disabled`）

- [ ] **Step 1: 失敗するテストを書く**
  - 「前に選んだ形で開き、選んだ形を覚える」: `localStorage` に `pr_export_format=notion` があると Notion が押された状態。Obsidian を押すと `pr_export_format` が `obsidian` になる
  - 「件数を出す」: 2 冊・3 件
  - 「コピーできたら『コピーしました』、できなければ失敗の文言」（`copyText` を偽物にする）
  - 「Obsidianで2冊以上はzip、1冊はmd、Notionはmdで保存する」（`shareFile` を偽物にして、渡したファイル名を確かめる）
  - 「本の詳しい画面とメモの画面に書き出すボタンがあり、0件なら押せない」
- [ ] **Step 2: 失敗を確かめる** — Run: `npx vitest run src/test/ExportSheet.test.tsx` / Expected: FAIL
- [ ] **Step 3: 作る**。CLAUDE.md の「読書ノート」に 1 行足す（書き出し: `src/lib/noteExport.ts`、形は `pr_export_format`、zip は `src/lib/zip.ts`）
- [ ] **Step 4: 通ることを確かめる** — Run: `npx vitest run src/test/ExportSheet.test.tsx` / Expected: PASS
- [ ] **Step 5: CI と同じ確認** — Run: `npx tsc -b --noEmit && npm run lint && npm test && npm run build` / Expected: すべて成功
- [ ] **Step 6: コミット**
