# 読書メモで本と本をつなぐ 手順書

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** メモの `[[本の名前]]` を押すとその本の詳しい画面に移れ、指された本の画面に「この本に触れているメモ」を出す。

**Architecture:** メモの書式の読み方（`noteMarkdown.ts`）に `book` の種類を足し、表示（`NoteView`）・検索・共有・書き出しがそれを扱う。つながりの解決と逆向きの一覧は新しい `src/lib/bookLinks.ts` に置き、端末にある本とメモだけで作る。データベースは変えない。

**Tech Stack:** React + TypeScript、Vitest + React Testing Library

**Spec:** `docs/superpowers/specs/2026-12-16-book-links-design.md`

## Global Constraints

- 書き方は `[[本の名前]]`。名前の比べ方は前後の空白を除いてそのまま（大文字・小文字も区別）
- 同じ名前の本が 2 冊以上なら、本棚の並び（`books` 配列の順）で最初の本
- 本棚にない名前は薄い文字で、押せない（クラス `note-book-link missing`）
- 「この本に触れているメモ（件数）」: 新しい順（`createdAt` の降順）、自分の本のメモは数えない、0 件なら節ごと出さない、読む・編集のどちらでも出す
- 共有の画像・Notion 向けの書き出しは『名前』、Obsidian 向けは `[[名前]]`（`safeFileName(名前) !== 名前` なら `[[safeFileName(名前)|名前]]`）
- データベースは変えない。HTML は通さない（React の要素だけ）
- コミットは日本語。最後に `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` と `Claude-Session: https://claude.ai/code/session_019ueXVor3fz7mirZ6nUWf2M`

## Review Focus

- 閉じない `[[`・空の `[[]]`・`[[  ]]`・改行をまたぐ `[[a\nb]]` は、文字のまま出る（つながりにしない）
- 名前に `]]` や改行を含む本は、「本」のボタンの一覧に出さない（書き込むと壊れるため）
- 太字・マーカー・引用・箇条書きの中の `[[名前]]` も押せる
- 名前を直した本は、古い名前のつながりが薄い文字になり、新しい名前の本の「触れているメモ」にも数えない
- 本の詳しい画面で、触れているメモの元の本へ移ったとき、前の本の編集中の状態（`notebookEditing` など）が残らない（`key={openBook.id}` で作り直されること）

---

### Task 1: 書式の読み方に `book` を足す

**Files:**
- Modify: `src/lib/noteMarkdown.ts`
- Modify: `src/lib/noteSearch.ts`（`inlineText`）
- Test: `src/test/noteMarkdown.test.ts`、`src/test/noteSearch.test.ts`

**Interfaces:**
- Produces: `Inline` に `{ kind: 'book'; title: string }`（`title` は前後の空白を除いたもの）
- Produces: `export function noteBookLinks(body: string): string[]`（本文の中の本の名前。重複なし、出てきた順）
- Produces: `Format` に `{ book: string }`。`applyFormat(body, sel, { book: title })` は選んだ範囲を `[[title]]` に置き換え、カーソルを直後に置く
- Produces: `inlineText` は `book` を `『title』` にする

- [ ] **Step 1: 失敗するテストを書く**（`noteMarkdown.test.ts` に describe「本へのつながり（Issue #232）」）
  - `parseInline('→[[夜と霧]]と同じ')` が `[{text:'→'},{kind:'book',title:'夜と霧'},{text:'と同じ'}]`
  - `parseInline('[[ 夜と霧 ]]')` の `title` が `'夜と霧'`
  - `parseInline('**[[夜と霧]]**')` の太字の中に `book`
  - 文字のまま（`book` を作らない）: `'[[夜と霧'`・`'[[]]'`・`'[[  ]]'`・`'[[夜と\n霧]]'`
  - `noteBookLinks('[[A]] と [[B]]、また [[A]]')` が `['A','B']`。引用の中（`> [[A]]（p.3）`）・箇条書きの中も拾う
  - `applyFormat('ab', {start:1,end:1}, {book:'夜と霧'})` が `{ body: 'a[[夜と霧]]b', sel: {start:8,end:8} }`
  - `noteSearch.test.ts`: `notePlainText('→[[夜と霧]]')` が `'→『夜と霧』'`
- [ ] **Step 2: 失敗を確かめる** — Run: `npx vitest run src/test/noteMarkdown.test.ts src/test/noteSearch.test.ts` / Expected: 上のテストが FAIL
- [ ] **Step 3: 作る** — `parseInlineInner` で `[[` を見つけたら同じ行の中の `]]` を探し、中身を trim して空でなければ `book`。`noteBookLinks` は `parseNote` の木をたどって集める。`inlineText` に `case 'book'`。`NoteView`・`noteShare` の型エラーは Task 3 で直すので、ここでは `NoteView` の `renderInline` に `book` を `<span className="note-book-link">『{title}』</span>` で出す 1 行だけ足して型を通す
- [ ] **Step 4: 通るのを確かめる** — Run: 同じ / Expected: PASS。`npx tsc -b --noEmit` もエラーなし
- [ ] **Step 5: コミット**「メモの書式に本へのつながりを足す（#232）」

### Task 2: つながりの解決と逆向きの一覧

**Files:**
- Create: `src/lib/bookLinks.ts`
- Test: `src/test/bookLinks.test.ts`

**Interfaces:**
- Consumes: `noteBookLinks`（Task 1）
- Produces: `export function resolveBook(books: Book[], title: string): Book | undefined`
- Produces: `export interface Backlink { note: ReadingNote; book: Book }`
- Produces: `export function backlinks(books: Book[], notes: ReadingNote[], target: Book): Backlink[]`
- Produces: `export function linkableBooks(books: Book[]): Book[]`（名前に `]]` も改行も含まず、空でない本）

- [ ] **Step 1: 失敗するテストを書く**
  - `resolveBook` は前後の空白を除いて同じ名前の本、2 冊あれば配列で先の本、ない名前は `undefined`、大文字・小文字は区別（`'abc'` と `'ABC'` は別）
  - `backlinks`: 本 A のメモ `[[B]]`、本 C のメモ `[[B]]`（新しい）、本 B 自身のメモ `[[B]]`、本 A のメモ `[[D]]` → B に対して `[C のメモ, A のメモ]`（新しい順、B 自身と D は入らない）
  - `backlinks`: メモの本が本棚にない（`bookId` が `books` にない）ものは入らない
  - `backlinks`: 本 B の名前を `B2` に直した `books` では、`[[B]]` のメモは B2 に数えない
  - `linkableBooks` は名前 `'a]]b'`・`'a\nb'`・`'  '` の本を除く
- [ ] **Step 2: 失敗を確かめる** — Run: `npx vitest run src/test/bookLinks.test.ts` / Expected: FAIL（ファイルがない）
- [ ] **Step 3: 作る**
- [ ] **Step 4: 通るのを確かめる** — Expected: PASS
- [ ] **Step 5: コミット**「本へのつながりと、触れているメモを集める（#232）」

### Task 3: 表示と移動（メモの表示・本の画面・本棚・すべてのメモ）

**Files:**
- Modify: `src/components/NoteView.tsx`、`src/components/BookDetail.tsx`、`src/components/BookshelfTab.tsx`、`src/components/AllNotes.tsx`、`src/index.css`
- Test: `src/test/NoteView.test.tsx`、`src/test/BookDetail.test.tsx`、`src/test/AllNotes.test.tsx`（なければ近い既存のテストに足す）

**Interfaces:**
- Consumes: `resolveBook`・`backlinks`（Task 2）
- Produces: `NoteView` の props に `bookLinks?: { books: Book[]; onOpen: (bookId: string) => void }`。渡したとき、解決できる名前は `<button type="button" className="note-book-link" aria-label={`本『${title}』を開く`}>『{title}』</button>`、できない名前は `<span className="note-book-link missing">『{title}』</span>`。渡さないときは `<span className="note-book-link">『{title}』</span>`
- Produces: `BookDetail` の props に `books: Book[]` と `onOpenBook: (bookId: string) => void`
- Produces: `AllNotes` の `NoteCard` の `NoteView` に `bookLinks`（`books` と `openBook`）

- [ ] **Step 1: 失敗するテストを書く**
  - NoteView: 本棚にある名前は「本『夜と霧』を開く」のボタンで、押すと `onOpen('b1')`。ない名前はボタンでなく、`missing` のクラス。`bookLinks` なしならボタンでない
  - BookDetail: 読書ノートの `[[B]]` を押すと `onOpenBook(B.id)`
  - BookDetail: 本 B の画面に「この本に触れているメモ（2）」が出て、行に元の本の名前・日付・メモのはじめの 1 行（`noteFirstLine`）があり、行を押すと `onOpenBook(元の本の id)`。編集にしても出ている。触れているメモが 0 件なら、その見出しが出ない
  - AllNotes: メモの `[[B]]` を押すと、`onOpenBook(B.id, …)` が呼ばれる
- [ ] **Step 2: 失敗を確かめる** — Run: `npx vitest run src/test/NoteView.test.tsx src/test/BookDetail.test.tsx src/test/AllNotes.test.tsx` / Expected: 新しいテストが FAIL
- [ ] **Step 3: 作る**
  - 触れているメモの節は、読書ノートの節のすぐ下に `<section aria-labelledby=…>` で置き、見出しは `この本に触れているメモ（{n}）`。日付は既存の日付の出し方（読書ノートの行と同じ関数）にそろえる
  - BookshelfTab: `books={books}`、`onOpenBook={id => { setOpenBookId(id); setEditingBookId(null) }}`（`key={openBook.id}` は今のまま）
  - CSS: `.note-book-link`（アクセントの色・下線）、`.note-book-link.missing`（薄い文字・下線なし）、触れているメモの行
- [ ] **Step 4: 通るのを確かめる** — Expected: PASS
- [ ] **Step 5: コミット**「メモから本へ移れるようにし、触れているメモを出す（#232）」

### Task 4: 入力欄の「本」のボタン

**Files:**
- Modify: `src/components/NoteEditor.tsx`、`src/components/BookDetail.tsx`、`src/components/AfterFocusCard.tsx`、`src/components/TimerTab.tsx`、`src/index.css`
- Test: `src/test/NoteEditor.test.tsx`

**Interfaces:**
- Consumes: `linkableBooks`（Task 2）、`applyFormat` の `{ book }`（Task 1）
- Produces: `NoteEditor` の props に `bookTitles?: string[]`。渡したときだけツールバーに「本」（`IconBook`、名前「本へのつながり」）を出す。`AfterFocusCard` も `bookTitles?: string[]` を受け取り、そのまま渡す

- [ ] **Step 1: 失敗するテストを書く**
  - 「本へのつながり」を押すと、絞り込みの欄（ラベル「本の名前で絞る」）と本の名前のボタンが出る。「夜」と打つと『夜と霧』だけ残る。押すと値が `…[[夜と霧]]…`（カーソルの位置に入る）になり、一覧が閉じる
  - `bookTitles` を渡さないとき、「本へのつながり」のボタンはない
  - 本が 0 冊（`[]`）のとき、一覧に「本棚に本がありません」と出る
- [ ] **Step 2: 失敗を確かめる** — Run: `npx vitest run src/test/NoteEditor.test.tsx` / Expected: FAIL
- [ ] **Step 3: 作る** — 一覧は今のマーカーの一覧（`note-menu`）と同じ作り。押した時点の選択を覚えておき、選んだら `apply({ book: title }, 覚えた選択)`。絞り込みは `normalize` でそろえて部分一致。BookDetail は `linkableBooks(books).filter(b => b.id !== book.id).map(b => b.title)`、TimerTab は `linkableBooks(books).filter(b => b.id !== cardBook.id).map(b => b.title)` を渡す
- [ ] **Step 4: 通るのを確かめる** — Expected: PASS
- [ ] **Step 5: コミット**「メモの入力欄に本へのつながりのボタンを足す（#232）」

### Task 5: 書き出しと共有

**Files:**
- Modify: `src/lib/noteExport.ts`（`noteBodyToMarkdown`）
- Test: `src/test/noteExport.test.ts`、`src/test/noteShare.test.ts`

**Interfaces:**
- Consumes: `safeFileName`（同じファイル）、`inlineText`（Task 1）

- [ ] **Step 1: 失敗するテストを書く**
  - `noteBodyToMarkdown('→[[夜と霧]]', 'obsidian')` が `'→[[夜と霧]]'`
  - `noteBodyToMarkdown('[[A: B]]', 'obsidian')` が `'[[A- B|A: B]]'`
  - `noteBodyToMarkdown('→[[夜と霧]]', 'notion')` が `'→『夜と霧』'`
  - 閉じない `[[夜と霧` はどちらでもそのまま
  - noteShare: 一言（`noteFirstLine`）と引用の言葉で、`[[夜と霧]]` が `『夜と霧』` になる
- [ ] **Step 2: 失敗を確かめる** — Expected: FAIL（共有は Task 1 で通っていれば PASS でよい。そのときは台帳に書く）
- [ ] **Step 3: 作る** — `MARK` と同じく行ごとの置き換え。`/\[\[([^\[\]\n]*?)\]\]/g` で中身を trim し、空なら置き換えない
- [ ] **Step 4: 通るのを確かめる** — Expected: PASS
- [ ] **Step 5: コミット**「書き出しで本へのつながりを扱う（#232）」

### Task 6: 文書と全体の確認

**Files:**
- Modify: `CLAUDE.md`（「読書ノート」の箇条に 1 行）

- [ ] **Step 1:** CLAUDE.md に「本と本をつなぐ（Issue #232）: メモの `[[本の名前]]`。解決と逆向きの一覧は `src/lib/bookLinks.ts`、書式は `noteMarkdown.ts` の `book`。名前で指すので、本の名前を直すと古いつながりは切れる」を足す
- [ ] **Step 2:** Run: `npx tsc -b --noEmit && npm run lint && npm test && npm run build` / Expected: すべて成功
- [ ] **Step 3: コミット**「本と本をつなぐしくみを CLAUDE.md に書く（#232）」
