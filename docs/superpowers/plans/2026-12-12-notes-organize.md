# 読書ノートを整理する Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 読書ノートに、ページ付きの引用・本文のタグ・メモごとの星と章を足し、本の詳しい画面で絞り込めるようにする（Issue #229）

**Architecture:** 引用とタグは本文の書式として `src/lib/noteMarkdown.ts` で読み、`NoteView` で札にする。星と章は表 `reading_notes` の列 `starred`・`chapter` と `ReadingNote` の項目にし、端末の保存・送り直しも通す。絞り込みは `src/lib/readingNotebook.ts` の純粋な関数でまとめ、`BookDetail` に帯を置く。

**Tech Stack:** React + TypeScript + Vitest + Testing Library、Supabase（PostgreSQL のマイグレーション）

**Spec:** `docs/superpowers/specs/2026-12-12-notes-organize-design.md`

## Global Constraints

- 返す文言・画面の言葉は日本語。絵文字は使わない
- 引用の形は `> 本の言葉（p.42）`。行の終わりの `（p.数字）` は小さな札にする
- タグは `#` のあとに空白がない書き方。空白・句読点・括弧・`#` の手前まで。数字だけ（`#1`）はタグにしない。見出し `# ` はタグにしない
- 列 `starred` は boolean・NOT NULL・はじめは false。列 `chapter` は text・空でよい・50 文字まで
- メモを消したとき（トリガーが `deleted_at` を入れるとき）は `starred = false`、`chapter = NULL`
- 古いアプリは新しい列を送らない。upsert で送らない列は変えない（送るときは必ず両方送る）
- マイグレーションには元に戻す手順を書く。名前は `20261223000000_reading_notes_organize.sql`
- push の前に `npx tsc -b --noEmit` → `npm run lint` → `npm test` → `npm run build`

## Review Focus

- 引用のページを聞いたとき、空のまま決めたらページなしの `> ` だけが入る（Task 3 のテスト）
- `#` が文の途中の `C#` や URL の `#` のように、前に文字が続くものはタグにしない（Task 1 のテスト）
- 章の欄に 50 文字を超えて打っても、保存は 50 文字で切る（Task 4 のテスト）
- 絞り込みで何も合わないときは「合うメモがありません」と出す（Task 5 のテスト）
- 消したメモの送り直しで、星・章がよみがえらない（Task 2 の使い捨て PostgreSQL の確認）

---

### Task 1: 本文のタグとページの札を読む

**Files:**
- Modify: `src/lib/noteMarkdown.ts`
- Test: `src/test/noteMarkdown.test.ts`

**Interfaces:**
- Produces: `Inline` に `{ kind: 'tag'; tag: string }` と `{ kind: 'page'; page: number }` を足す。`export function noteTags(body: string): string[]`（出てきた順、重なりなし、`#` は付けない）

- [ ] **Step 1: 失敗するテストを書く**

```ts
describe('タグ（Issue #229）', () => {
  it('#のあとに空白のない言葉をタグにする', () => {
    expect(parseInline('とても #名言 だ')).toEqual([
      { kind: 'text', text: 'とても ' }, { kind: 'tag', tag: '名言' }, { kind: 'text', text: ' だ' },
    ])
  })
  it('句読点・括弧・次の # の手前で切る', () => {
    expect(noteTags('#あとで調べる、#名言（大事）#a#b')).toEqual(['あとで調べる', '名言', 'a', 'b'])
  })
  it('数字だけ・前に文字が続く・見出しはタグにしない', () => {
    expect(noteTags('#1 と C#言語 と https://x.jp/#top')).toEqual([])
    expect(noteTags('# 見出し')).toEqual([])
  })
  it('重なりは 1 つにする', () => {
    expect(noteTags('#名言 #名言\n> #名言')).toEqual(['名言'])
  })
})
describe('引用のページ（Issue #229）', () => {
  it('行の終わりの（p.数字）を札にする', () => {
    expect(parseInline('本の言葉（p.42）')).toEqual([
      { kind: 'text', text: '本の言葉' }, { kind: 'page', page: 42 },
    ])
  })
  it('行の途中の（p.数字）は文字のまま', () => {
    expect(parseInline('（p.42）のあと')).toEqual([{ kind: 'text', text: '（p.42）のあと' }])
  })
})
```

- [ ] **Step 2: 失敗を確かめる**

Run: `npx vitest run src/test/noteMarkdown.test.ts`
Expected: FAIL（`noteTags` がない・`tag` の行がない）

- [ ] **Step 3: `parseInline` と `noteTags` を作る**

タグは「行の頭か、前が空白・句読点・括弧の `#`」で始め、`[\s、。,.!?！？「」『』()（）\[\]#]` の手前まで。ページの札は `parseInline` に渡された文字列の最後の `（p.数字）`・`(p.数字)` だけ。`noteTags` は `parseNote` の結果をたどって集める。

- [ ] **Step 4: 通ることを確かめる**

Run: `npx vitest run src/test/noteMarkdown.test.ts`
Expected: PASS

- [ ] **Step 5: コミット**（`git commit -m "読書ノートの本文のタグと引用のページを読む（#229）"`）

### Task 2: 星と章の列（データベースと保存）

**Files:**
- Create: `supabase/migrations/20261223000000_reading_notes_organize.sql`
- Modify: `src/types.ts`、`src/lib/db.ts`、`scripts/check-normalize-sql.sh` は触らず、確かめは使い捨ての PostgreSQL で手で流す（下の Step 5）
- Test: `src/test/dbWrites.test.ts`

**Interfaces:**
- Produces: `ReadingNote` に `starred?: boolean`、`chapter?: string`。`export const NOTE_CHAPTER_MAX = 50`（`src/lib/db.ts`）。`noteToRow` は `starred: n.starred ?? false`、`chapter: n.chapter?.trim().slice(0, 50) || null` を送る。`noteFromRow` は `starred` が true のときだけ、`chapter` が空でないときだけ項目を入れる

- [ ] **Step 1: 失敗するテストを書く**（`dbWrites.test.ts` の、メモを保存するテストのならびに足す）

```ts
it('メモの星と章を送る（章は 50 文字まで・空なら null）', async () => {
  await saveReadingNote({ ...baseNote, starred: true, chapter: 'あ'.repeat(60) })
  expect(lastUpsert('reading_notes')).toMatchObject({ starred: true, chapter: 'あ'.repeat(50) })
  await saveReadingNote({ ...baseNote, chapter: '  ' })
  expect(lastUpsert('reading_notes')).toMatchObject({ starred: false, chapter: null })
})
it('読み込んだ行の星と章をメモにする', async () => { /* starred: true, chapter: '第3章' の行 → note.starred === true, note.chapter === '第3章' */ })
```

（`baseNote`・`lastUpsert` はこのファイルの今の書き方に合わせる。なければこのテストの中で作る）

- [ ] **Step 2: 失敗を確かめる** — `npx vitest run src/test/dbWrites.test.ts`、Expected: FAIL

- [ ] **Step 3: 型・変換・マイグレーションを書く**

マイグレーション: `ADD COLUMN IF NOT EXISTS starred boolean NOT NULL DEFAULT false`、`ADD COLUMN IF NOT EXISTS chapter text`、`CHECK (chapter IS NULL OR char_length(chapter) <= 50)`（名前 `reading_notes_chapter_len`、あれば作らない）。`reading_notes_set_timestamps()` を今の形（`20261215000000_reading_notes_tombstone.sql`）のまま写し、消すところに `NEW.starred := false; NEW.chapter := NULL;` を足す。冒頭に元に戻す手順（関数を前の形に戻す・制約と列を消す）を書く。

- [ ] **Step 4: 通ることを確かめる** — `npx vitest run src/test/dbWrites.test.ts`、Expected: PASS

- [ ] **Step 5: 使い捨ての PostgreSQL で確かめる**

`scripts/check-normalize-sql.sh` と同じやり方（`/usr/lib/postgresql/16/bin`）で、`reading_notes` に関わるマイグレーションを順に流し、次を確かめる: 星と章を入れた行を消すと `starred=false, chapter IS NULL`／消した時刻より古い送り直しで星がよみがえらない／51 文字の章は入らない／2 回流しても失敗しない／元に戻す手順で列がなくなる。手順と結果は PR の説明に書く

- [ ] **Step 6: コミット**（`git commit -m "読書ノートに星と章の列を足す（#229）"`）

### Task 3: 引用のページを聞くボタンと、タグ・ページの札の表示

**Files:**
- Modify: `src/lib/noteMarkdown.ts`（`applyFormat` に引用のページ）、`src/components/NoteEditor.tsx`、`src/components/NoteView.tsx`、`src/index.css`
- Test: `src/test/noteMarkdown.test.ts`、`src/test/NoteView.test.tsx`、`src/test/NoteEditor.test.tsx`（なければ作る）

**Interfaces:**
- Consumes: Task 1 の `Inline` の `tag`・`page`
- Produces: `Format` の `'quote'` を `{ quote: number | null }` にも広げる（`'quote'` は今までどおりページなし）。`NoteView` の Props に `onTagClick?: (tag: string) => void`

- [ ] **Step 1: 失敗するテストを書く**

```ts
it('引用にページを付ける', () => {
  expect(applyFormat('本の言葉', { start: 0, end: 4 }, { quote: 42 }).body).toBe('> 本の言葉（p.42）')
  expect(applyFormat('本の言葉', { start: 0, end: 4 }, { quote: null }).body).toBe('> 本の言葉')
})
```

`NoteView.test.tsx`: `#名言` が `button`（名前「タグ 名言」）で出て、押すと `onTagClick('名言')`。`（p.42）` が「42ページ」と読める札（`aria-label`）で出る。
`NoteEditor.test.tsx`: 「引用」を押すとページの欄（「ページ（空でもよい）」）が出て、42 を入れて「入れる」で本文が `> …（p.42）` になる。空のまま「入れる」で `> …` になる。

- [ ] **Step 2: 失敗を確かめる** — `npx vitest run src/test/noteMarkdown.test.ts src/test/NoteView.test.tsx src/test/NoteEditor.test.tsx`、Expected: FAIL

- [ ] **Step 3: 作る**

`NoteEditor` の「引用」ボタンは、マーカーと同じく小さな欄を開く（`menu === 'quote'`、数字の欄と「入れる」）。ページは 1 以上の整数か空。`NoteView` はタグを `<button className="note-tag">#名言</button>`、ページを `<span className="note-page" aria-label="42ページ">p.42</span>` で出す。`onTagClick` がないときタグはただの `span`。

- [ ] **Step 4: 通ることを確かめる** — 同じコマンド、Expected: PASS

- [ ] **Step 5: コミット**（`git commit -m "読書ノートの引用にページを付け、タグとページを札で出す（#229）"`）

### Task 4: メモの星と章を付ける

**Files:**
- Modify: `src/components/BookDetail.tsx`、`src/index.css`
- Test: `src/test/BookDetail.test.tsx`

**Interfaces:**
- Consumes: Task 2 の `starred`・`chapter`・`NOTE_CHAPTER_MAX`

- [ ] **Step 1: 失敗するテストを書く**

- メモの右上に「お気に入りにする」ボタン（`aria-pressed`）。押すと `onSaveNote` に `starred: true` と新しい `updatedAt` で渡る。もう一度で false
- メモの見出しの横に章の欄（ラベル「章」）。その本の別のメモの章（重なりなし）が候補（`datalist`）に出る。入れて欄を離れると `onSaveNote` に `chapter: '第3章'`。60 文字打つと 50 文字で渡る。前と同じなら呼ばない
- メモのない回には星も章もない

- [ ] **Step 2: 失敗を確かめる** — `npx vitest run src/test/BookDetail.test.tsx`、Expected: FAIL

- [ ] **Step 3: 作る**（`noteBlock` の上に、星のボタンと章の欄を並べる帯を足す。章は入力中は手元の値、離れたら保存）

- [ ] **Step 4: 通ることを確かめる** — 同じコマンド、Expected: PASS

- [ ] **Step 5: コミット**（`git commit -m "読書ノートのメモに星と章を付けられるようにする（#229）"`）

### Task 5: 絞り込みの帯と章ごとのまとまり

**Files:**
- Modify: `src/lib/readingNotebook.ts`、`src/components/BookDetail.tsx`、`src/index.css`
- Test: `src/test/readingNotebook.test.ts`、`src/test/BookDetail.test.tsx`

**Interfaces:**
- Consumes: Task 1 の `noteTags`、Task 2 の `starred`・`chapter`
- Produces:
  - `export type NotebookFilter = { kind: 'all' } | { kind: 'starred' } | { kind: 'tag'; tag: string }`
  - `export function filterNotebook(entries: NotebookEntry[], f: NotebookFilter): NotebookEntry[]`（`all` はそのまま。ほかはメモが合うものだけ）
  - `export function bookTags(notes: ReadingNote[], bookId: string): string[]`（その本のタグを使った数の多い順、同じ数は最初に出た順）
  - `export function groupByChapter(entries: NotebookEntry[]): { chapter: string | null; entries: NotebookEntry[] }[]`（章の出てきた順、章なし（null）は最後。中の順は変えない）

- [ ] **Step 1: 失敗するテストを書く**

```ts
it('★だけ・タグで絞る', () => {
  // starred のメモ 1 つ・#名言 のメモ 1 つ・メモのない回 1 つ
  expect(filterNotebook(entries, { kind: 'starred' }).map(id)).toEqual(['n1'])
  expect(filterNotebook(entries, { kind: 'tag', tag: '名言' }).map(id)).toEqual(['n2'])
})
it('タグは使った数の多い順', () => { expect(bookTags(notes, 'b1')).toEqual(['名言', 'あとで調べる']) })
it('章ごとにまとめ、章なしは最後', () => {
  expect(groupByChapter(entries).map(g => g.chapter)).toEqual(['第1章', '第2章', null])
})
```

`BookDetail.test.tsx`: 帯に「すべて」「★だけ」「章ごと」とタグのボタン（`aria-pressed`）。「★だけ」で星のメモだけ出る。タグの札（Task 3）を押すとそのタグで絞られる。合うものがないと「合うメモがありません」。「章ごと」で章の見出し（`h4`）の下にまとまる。「メモのある回だけ」と一緒に効く。

- [ ] **Step 2: 失敗を確かめる** — `npx vitest run src/test/readingNotebook.test.ts src/test/BookDetail.test.tsx`、Expected: FAIL

- [ ] **Step 3: 作る**（「章ごと」は絞り込みとは別の切りかえ。★だけ・タグと一緒に使える）

- [ ] **Step 4: 通ることを確かめる** — 同じコマンド、Expected: PASS

- [ ] **Step 5: 全体の確認とメモ**

CLAUDE.md の「読書ノート」の項目に、引用のページ・タグ・`starred`・`chapter`・絞り込みを書く。
Run: `npx tsc -b --noEmit && npm run lint && npm test && npm run build`、Expected: すべて通る

- [ ] **Step 6: コミット**（`git commit -m "読書ノートを星・タグで絞り込み、章ごとにまとめる（#229）"`）
