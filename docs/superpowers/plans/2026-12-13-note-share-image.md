# 読書メモを画像で共有する Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** メモの引用か自分の一言を、統計の共有と同じ見た目の画像（縦長・横長）にして共有できるようにする。

**Architecture:** 引用の取り出しと付く文は `src/lib/noteShare.ts`（純粋な関数）。字の大きさの決め方は `fitText`（測る関数を受け取る純粋な関数）として `src/lib/shareImage.ts` に置き、`drawNoteImage` がそれを使って描く。画面は新しい `NoteShareSheet`（統計の `ShareSheet` と同じシートの形）で、本の詳しい画面と本棚の「メモ」から開く。

**Tech Stack:** React + TypeScript、Canvas 2D、Vitest + Testing Library

**Spec:** `docs/superpowers/specs/2026-12-13-note-share-image-design.md`

## Global Constraints

- 字の大きさは 72・60・48・40 ピクセルの 4 段階。大きい順に試し、全部が収まるいちばん大きい字。40 でも入らなければ最後の行の終わりを「…」
- 一言は 60 文字まで（コードポイント単位）。空なら共有できない
- 付く文: 引用は `『{題}』{著者} より #PomoRead #読書 #読書記録 https://pomoread.com`、一言は「 より」なし。題は 60 文字まで（`ellipsize` と `TITLE_MAX` を使い回す）。著者が空なら `『{題}』` だけ。言葉そのものは入れない
- 画像の言葉は書式の記号を除いた文字（`notePlainText` と同じ読み方）。左寄せ
- データベースは変えない。絵文字は画面の文言に使わない
- 画面からは `@capacitor/...` を直接読み込まない（`src/lib/native.ts` の `shareImage` を使う）

## Review Focus

- 引用の中に複数の段落がある・空の引用（`> `だけ）: 空は候補にしない、段落は改行で保つ
- ページの札は引用の最後の（p.数字）だけをページとし、言葉からは除く。途中の（p.数字）は文字として残す
- 一言の欄で 60 文字を超えて貼り付けたとき: 60 文字で止める
- 改行だけ・空白だけの一言: 共有できない
- 横長と縦長を切り替えた直後に前の画像を出さない（`ShareSheet` と同じ扱い）

---

### Task 1: 引用の候補と付く文（`src/lib/noteShare.ts`）

**Files:**
- Create: `src/lib/noteShare.ts`
- Test: `src/test/noteShare.test.ts`

**Interfaces:**
- Produces:
  - `export interface NoteQuote { text: string; page?: number }`
  - `export const NOTE_WORDS_MAX = 60`
  - `export function noteQuotes(body: string): NoteQuote[]` — 引用ブロックごとに 1 つ。段落は `\n` でつなぐ。最後の段落の終わりのページの札をページにし、言葉から除く。空は除く
  - `export function noteFirstLine(body: string): string` — 引用以外で最初の空でない行の文字（見出し・段落・箇条書き・チェックの順に本文に出てきた順）を 60 文字まで
  - `export type NoteShareKind = 'quote' | 'words'`
  - `export function noteShareText(book: Pick<Book, 'title' | 'author'>, kind: NoteShareKind): string`

- [ ] **Step 1: 失敗するテストを書く**（`noteQuotes`: 2 つの引用、ページあり・なし、段落 2 つの引用、空の引用、太字やマーカーの記号が消える、途中の（p.3）は残る。`noteFirstLine`: 引用だけのメモは空、`# 見出し` は見出しの文字、70 字の行は 60 字。`noteShareText`: 引用・一言・著者なし・61 字の題）
- [ ] **Step 2: `npx vitest run src/test/noteShare.test.ts` で失敗を確かめる**（Expected: モジュールが見つからない）
- [ ] **Step 3: 実装する**。`parseNote` のブロックを読み、文字にするのは `noteSearch.ts` の `inlineText` と同じ規則（重複を避けるため `inlineText` を `noteSearch.ts` から export して使う。ページの札だけはここで別に扱う）
- [ ] **Step 4: テストが通ることを確かめる**
- [ ] **Step 5: コミット**

### Task 2: 字の大きさの決め方と画像（`src/lib/shareImage.ts`）

**Files:**
- Modify: `src/lib/shareImage.ts`
- Test: `src/test/noteShareImage.test.ts`

**Interfaces:**
- Consumes: `NoteQuote`, `NoteShareKind`（Task 1）
- Produces:
  - `export const NOTE_SIZES = [72, 60, 48, 40] as const`
  - `export function fitText(text: string, maxW: number, maxH: number, measure: (s: string, size: number) => number): { size: number; lines: string[] }` — 行の高さは字の 1.5 倍。`\n` で段落を分け、それぞれを `maxW` で折り返す（閉じかっこ・句読点を行頭にしないのは `wrapLines` と同じ）。どの大きさでも入らなければ 40 で入る行数まで残し、最後の行を `ellipsize` で「…」
  - `export interface NoteCard { kind: NoteShareKind; text: string; page?: number; title: string; author: string }`
  - `export async function drawNoteImage(card: NoteCard, shape: ImageShape): Promise<Blob>` — 縦長 1080 × 1350、横長 1600 × 900。上にマーク、紫のカードに言葉（引用は「」で囲む、一言はカード上に小さく「ひとこと」）、カードの下にページ（あれば `p.42`）・題・著者、下に `#PomoRead  ·  pomoread.com`

- [ ] **Step 1: `fitText` の失敗するテストを書く**（測る関数は `Array.from(s).length * size`。短い言葉は 72、`maxW=840,maxH=700` で 100 字は 60、230 字を超えると size 40 で最後が「…」、`\n` は行を分ける、「。」が行頭に来ない）
- [ ] **Step 2: 失敗を確かめる**
- [ ] **Step 3: `fitText` と `drawNoteImage` を実装する**（描く部分はテストしない。jsdom に Canvas がないため。目で確かめるのは Task 3 の最後）
- [ ] **Step 4: テストが通ることを確かめる**
- [ ] **Step 5: コミット**

### Task 3: 共有の画面と 2 か所のボタン

**Files:**
- Create: `src/components/NoteShareSheet.tsx`
- Modify: `src/components/BookDetail.tsx`（`book-note-actions` に「共有」）、`src/components/AllNotes.tsx`（`NoteCard` の `all-note-head` に共有のアイコンボタン `aria-label="共有"`）、`src/index.css`、`CLAUDE.md`（読書ノートの項目に 1 行）
- Test: `src/test/NoteShareSheet.test.tsx`、`src/test/BookDetail.test.tsx`、`src/test/AllNotes.test.tsx`

**Interfaces:**
- Consumes: Task 1 と Task 2 のすべて、`shareImage`（`src/lib/native.ts`）
- Produces: `export default function NoteShareSheet(props: { note: ReadingNote; book: Book; onClose: () => void })`

- 画面: `role="dialog"`・`aria-label="メモを共有"`。「載せるもの」は radio（引用ごとに「「…」p.42」、最後に「一言」）。一言の入力欄は `maxLength` に頼らず、入力をコードポイントで 60 文字に切る。形は「縦長」「横長」の `aria-pressed` ボタン。見本の画像（`alt="共有する画像の見本"`）。「共有する」は、一言が空白だけのとき押せない
- 画像は選んだもの・形・一言が変わるたびに作り直す（一言は 0.3 秒止まってから）。前の画像の URL は取り消す（`ShareSheet` と同じ）
- 共有: `shareImage({ blob, text: noteShareText(book, kind), fileName: 'pomoread-note.png' })`（横長は `pomoread-note-wide.png`）。失敗したら「共有できませんでした。もう一度お試しください」

- [ ] **Step 1: 失敗するテストを書く**（引用があると最初の引用が選ばれている／引用がないと一言が選ばれ、欄に最初の行／一言を空にすると「共有する」が押せない／70 字を貼ると 60 字／共有で `shareImage` に引用の付く文（「より」あり）が渡る／一言では「より」なし／横長で `drawNoteImage` が `landscape` で呼ばれる／Escape で閉じる。BookDetail と AllNotes は「共有」を押すとダイアログが開く）
- [ ] **Step 2: 失敗を確かめる**
- [ ] **Step 3: 実装する**
- [ ] **Step 4: テストが通ることを確かめる**
- [ ] **Step 5: 画像を目で確かめる**: Playwright で手元の画面を開き、短い引用・長い引用（250 字）・一言の 3 つを縦長と横長で作り、字がはみ出さないことを確かめる
- [ ] **Step 6: コミット**

## 最後の確認

Run: `npx tsc -b --noEmit && npm run lint && npm test && npm run build`
Expected: すべて成功
