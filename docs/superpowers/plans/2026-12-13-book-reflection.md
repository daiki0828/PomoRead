# 読み終えたあとの感想の画面 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 読了の本で、読書ノートを章ごとに読み返しながら、本全体の感想（本のメモ）を書ける画面を作り、お祝いの画面と本の詳しい画面から開けるようにする。

**Architecture:** 並べ方と集計は純粋な関数 `src/lib/bookReflection.ts` にまとめ、画面は新しい部品 `src/components/BookReflection.tsx`（`ExportSheet` と同じ `createPortal` + `confirm-overlay` の作り）にする。保存は親が渡す `onSave(memo)` で行い、親は既存の本の書き換え（`onUpdate` / `handleUpdateBook`）を呼ぶ。データベースは変えない。

**Tech Stack:** React + TypeScript、Vitest + React Testing Library

**Spec:** `docs/superpowers/specs/2026-12-13-book-reflection-design.md`

## Global Constraints

- 感想は本のメモ（`Book.memo`）に書く。新しい欄・列は作らない
- 「感想を書く」ボタンは、読了のお祝いの画面と、`status === 'done'` の本の詳しい画面に置く。書かずに閉じても何も起きない
- 画面は上下に並べる: 上に本の名前・読んだ期間・集中した時間と回数、真ん中に読書ノート、下に感想の欄
- 読書ノートは章ごと（`groupByChapter`）。章は読んだ順、章の中は古い順、章のないメモは最後に「章なし」。章が 1 つもないときは見出しを出さない
- 章の見出しを押すと閉じたり開いたりできる。はじめは全部開く。閉じた見出しには中のメモの数を「（3）」の形で出す
- 「すべて｜★だけ」で絞れる。★だけでも章の分け方は残す
- メモは `NoteView` で出し、読むだけ（直す・消す・星・チェック・タグの押下はできない）
- メモが 1 つもない本は「この本の読書ノートはまだありません」
- 感想の欄には書式のボタンを付けない。見出しは「本全体の感想」
- 「保存する」で保存して閉じる。「閉じる」や外を押したときも、開いたときの中身から変わっていれば保存してから閉じる
- 画面の文字は日本語。絵文字は使わない

## Review Focus

- 画面を開いている間に、ほかで本のメモが書き換わった: 書き換えていないまま閉じたら保存しない（開いたときの中身と比べる）。Task 2 のテストで押さえる
- メモのない集中の回: 読書ノートに出さない（`buildNotebook` の `onlyWithNotes = true`）。Task 1 のテストで押さえる
- 「★だけ」で 1 つも合わない: 「★を付けたメモはありません」と出し、感想の欄は使える。Task 2 のテストで押さえる
- お祝いの画面から開いたが、その本がもう消されている: 感想の画面を出さない（`books.find` が見つからなければ何も出さない）。Task 3 で押さえる
- 読了でない本の詳しい画面: 「感想を書く」ボタンを出さない。Task 3 のテストで押さえる

---

### Task 1: 並べ方と集計の関数

**Files:**
- Create: `src/lib/bookReflection.ts`
- Test: `src/test/bookReflection.test.ts`

**Interfaces:**
- Consumes: `buildNotebook`・`filterNotebook`・`groupByChapter`・`NotebookEntry`（`src/lib/readingNotebook.ts`）
- Produces:
  - `export type ReflectionGroup = { chapter: string | null; entries: NotebookEntry[] }`
  - `export function reflectionGroups(bookId: string, sessions: Session[], notes: ReadingNote[], onlyStarred: boolean): ReflectionGroup[]`
  - `export function reflectionSummary(bookId: string, sessions: Session[]): { firstDate: string | null; lastDate: string | null; totalMin: number; count: number }`（日付は `Session.date` の `YYYY-MM-DD` のまま）

- [ ] **Step 1: 失敗するテストを書く**

`src/test/bookReflection.test.ts` に、次の名前と中身のテストを書く（集中の回とメモは、ほかのテスト `readingNotebook.test.ts` と同じ作り方で用意する）。
- 「メモを古い順に、章は読んだ順で、章なしは最後にまとめる」: 章「第二章」のメモ（12/5）、章「第一章」のメモ（12/3）、章なしのメモ（12/4）、別の「第一章」のメモ（12/6）→ 章の順が `['第一章', '第二章', null]`、「第一章」の中が 12/3 → 12/6 の順
- 「メモのない集中の回は出さない」: メモのない回を 1 つ含めても、どのまとまりにも入らない
- 「★だけでは、★のメモだけを章ごとに残す」: `onlyStarred = true` で ★のないメモが消え、★のメモの章は残る
- 「ほかの本のメモは入れない」
- 「集計: 最初と最後の日・合計の分・回数」: その本の回が 12/1（25 分）・12/13（30 分）、ほかの本の回 1 つ → `{ firstDate: '2026-12-01', lastDate: '2026-12-13', totalMin: 55, count: 2 }`。回がないときは `{ firstDate: null, lastDate: null, totalMin: 0, count: 0 }`

- [ ] **Step 2: 失敗を確かめる**

Run: `npx vitest run src/test/bookReflection.test.ts`
Expected: FAIL（`bookReflection` が見つからない）

- [ ] **Step 3: `src/lib/bookReflection.ts` を書く**

`reflectionGroups` は `buildNotebook(bookId, sessions, notes, true)` を逆順（古い順）にし、`onlyStarred` なら `filterNotebook(..., { kind: 'starred' })`、最後に `groupByChapter`。`reflectionSummary` はその本の回の `date` の最小・最大と `duration` の合計・数。

- [ ] **Step 4: 通ることを確かめる**

Run: `npx vitest run src/test/bookReflection.test.ts`
Expected: PASS

- [ ] **Step 5: コミット**

```bash
git add src/lib/bookReflection.ts src/test/bookReflection.test.ts
git commit -m "感想の画面の、読書ノートの並べ方と集計を足す"
```

### Task 2: 感想の画面

**Files:**
- Create: `src/components/BookReflection.tsx`
- Modify: `src/index.css`（画面の並び。`.reflection-*` のクラス）
- Test: `src/test/BookReflection.test.tsx`

**Interfaces:**
- Consumes: Task 1 の `reflectionGroups`・`reflectionSummary`、`NoteView`、`formatMinutes`（`src/lib/shareStats.ts`）
- Produces: `export default function BookReflection(props: { book: Book; sessions: Session[]; notes: ReadingNote[]; onSave: (memo: string) => void; onClose: () => void })`

- [ ] **Step 1: 失敗するテストを書く**

`src/test/BookReflection.test.tsx` に、次のテストを書く。
- 「本の名前・読んだ期間・集中した時間と回数が出る」: ダイアログ（`role="dialog"`、名前「『こころ』の感想」）に「こころ」「12/1〜12/13」「55分」「2回」が出る（期間は `M/D〜M/D`。最初と最後が同じ日なら 1 つだけ）
- 「章ごとに見出しが出て、押すと閉じ、閉じると数が出る」: 見出しのボタン「第一章」は `aria-expanded="true"`。押すと `false` になり、中のメモの文が消え、ボタンの名前に「（2）」が入る。もう一度押すと戻る
- 「章が 1 つもない本では見出しを出さない」: 見出しのボタンがなく、メモの文は出る
- 「★だけで絞れる。合わなければ『★を付けたメモはありません』」
- 「メモがない本は『この本の読書ノートはまだありません』」
- 「感想の欄には本のメモが入っていて、保存するで onSave(新しい文) と onClose」: ラベル「本全体の感想」の欄の値が `book.memo`
- 「変えずに閉じると onSave を呼ばない」: 閉じるボタンで `onClose` だけ
- 「変えてから閉じると保存してから閉じる」: 閉じるボタンで `onSave('新しい感想')` のあと `onClose`
- 「メモは読むだけ」: 「直す」「消す」のボタンがない

- [ ] **Step 2: 失敗を確かめる**

Run: `npx vitest run src/test/BookReflection.test.tsx`
Expected: FAIL（部品が見つからない）

- [ ] **Step 3: `src/components/BookReflection.tsx` と CSS を書く**

`ExportSheet` と同じく `createPortal(<div className="confirm-overlay" onClick={close}>...)`。閉じた章は `Set<string>`（章なしは空文字のキー）で覚える。保存の判定は、開いたときの `book.memo ?? ''` と今の欄の値を比べる。各メモの上に日付（その回の `session.date` か、メモの `createdAt` を `M/D`）を出す。CSS は、ダイアログを画面の高さいっぱい（`max-height: 90dvh`）の縦の並びにし、読書ノートの所だけ上下に動かせる（`overflow-y: auto; flex: 1`）、感想の欄は下に固定の高さ（4〜6 行）にする。

- [ ] **Step 4: 通ることを確かめる**

Run: `npx vitest run src/test/BookReflection.test.tsx`
Expected: PASS

- [ ] **Step 5: コミット**

```bash
git add src/components/BookReflection.tsx src/index.css src/test/BookReflection.test.tsx
git commit -m "読み終えたあとの感想の画面を足す"
```

### Task 3: お祝いの画面と本の詳しい画面から開く

**Files:**
- Modify: `src/components/BookDetail.tsx`（読了の本に「感想を書く」ボタン）
- Modify: `src/components/CelebrationModal.tsx`（任意の `onWriteReflection?: () => void`。読了のお祝いでだけ「感想を書く」ボタン）
- Modify: `src/App.tsx`（お祝いのボタンから感想の画面を開く）
- Test: `src/test/BookDetail.test.tsx`、`src/test/CelebrationModal.test.tsx`

**Interfaces:**
- Consumes: Task 2 の `BookReflection`
- Produces: `CelebrationModal` の Props に `onWriteReflection?: () => void`

- [ ] **Step 1: 失敗するテストを書く**

- `BookDetail.test.tsx`: 「読了の本では『感想を書く』で感想の画面が開き、保存すると onUpdate に新しい memo が渡る」・「読了でない本には『感想を書く』がない」
- `CelebrationModal.test.tsx`: 「読了のお祝いで『感想を書く』を押すと onWriteReflection が呼ばれる」・「連続日数のお祝いには『感想を書く』がない」・「onWriteReflection を渡さなければボタンは出ない」

- [ ] **Step 2: 失敗を確かめる**

Run: `npx vitest run src/test/BookDetail.test.tsx src/test/CelebrationModal.test.tsx`
Expected: FAIL（ボタンが見つからない）

- [ ] **Step 3: 書く**

- `BookDetail`: 本のメモの欄の近くに、`book.status === 'done'` のときだけ「感想を書く」ボタン。押すと `BookReflection` を開き、`onSave` で `onUpdate({ ...book, memo })`
- `CelebrationModal`: `c.kind === 'book' && onWriteReflection` のときだけ、閉じるボタンの隣に「感想を書く」
- `App`: `reflectionBookId` を状態に持つ。お祝いの「感想を書く」で、お祝いを閉じて（`dismissCelebration`）その本の id を入れる。`books.find` で見つかったときだけ `BookReflection` を出し、`onSave` は `handleUpdateBook({ ...book, memo })`

- [ ] **Step 4: 通ることと、全体の確認**

Run: `npx tsc -b --noEmit && npm run lint && npm test && npm run build`
Expected: どれも成功

- [ ] **Step 5: コミット**

```bash
git add src/components/BookDetail.tsx src/components/CelebrationModal.tsx src/App.tsx src/test/BookDetail.test.tsx src/test/CelebrationModal.test.tsx
git commit -m "お祝いの画面と本の詳しい画面から、感想の画面を開けるようにする"
```

## 最後に

- CLAUDE.md の「読書ノート」の項に、感想の画面（`src/components/BookReflection.tsx`、並べ方は `src/lib/bookReflection.ts`、本のメモに書く）を 1 行書き足す
- 画面の見た目は、手元で開いて（Playwright でスマホの幅）撮って確かめる
