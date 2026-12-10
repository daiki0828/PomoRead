# 集中のあとにページとメモを聞く・読書ノート 実装計画

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 集中が終わったら「何ページまで」とメモを聞いて記録し、本ごとの詳しい画面の読書ノートで、回ごとのメモを書式つきで読み返せるようにする。

**Architecture:** 集中の記録（`sessions`）に `end_page`・`ended_at` 列を足し、メモは新しい表 `reading_notes`（1 回の集中に 1 行、集中と関係のないメモは何行でも）に入れる。ログインしていないときは、ほかの記録と同じく端末（`localStorage`）に置き、ログインしたら引き継ぐ。メモの書式は自前の小さな解析（`src/lib/noteMarkdown.ts`）で React の要素に組み立て、HTML をそのまま出さない。

**Tech Stack:** React 19 + TypeScript + Vite、Vitest + Testing Library、Supabase（RLS）、Capacitor 9

**Spec:** `docs/superpowers/specs/2026-12-10-after-focus-notes-design.md`（Issue #223）

## Global Constraints

- 返答・コメント・コミットは日本語。絵文字は使わない
- 「今日」「日付」は端末の日付（`toLocalDate()`）。`toISOString()` で日付を作らない
- `supabase.from()` は `await` するまで送られない。`void supabase...` と書かない
- いま出ている 1.0.1・1.1.0 のアプリがそのまま動くこと: `sessions` の新しい列は空を許し、既定値を入れない
- 新しい表は本人だけが読み書きできる（RLS）。管理者の読み取りは付けない（メモは本人のもの。設計者の判断）
- マイグレーションには、元に戻す手順をコメントで書く
- メモの表示で `dangerouslySetInnerHTML` を使わない。HTML のタグは文字のまま出す
- 画面から `@capacitor/...` を直接読み込まない（`src/lib/native.ts` を通す）
- 確認の画面は、いまの `ConfirmDialog`（本の削除と同じ）を使う
- push の前に `npx tsc -b --noEmit` → `npm run lint` → `npm test` → `npm run build`。`npm test` は「Test Files」の行も見る

## 計画で決めたこと（設計メモにないもの）

- `sessions` に `ended_at`（timestamptz、空を許す）も足す。いまの記録は日付だけで、読書ノートの見出しの「時刻」を出せないため。空の回（古い記録）は時刻を出さない
- `reading_notes.book_id`・`session_id` には外部キーを付けない。`books.id`・`sessions.id` は端末で作る文字列で、送れずに端末に残っている本・記録があるため。本を消したときは、アプリがその本のメモを消す。アカウントを消したときは `user_id` の `ON DELETE CASCADE` で消える
- 「記録していない集中」= その回の `endPage` が空。メモだけ書いても、保存すれば `endPage` にカードの値（はじめはいまのページ）が入る
- 書式の解析は外部の部品を入れずに自前で書く。使う書式が決まっていて少なく、独自のマーカーの書き方もあるため

## Review Focus

1. アプリが裏にいる間に集中と休憩が終わっていた（戻ったときにはもう次の集中）: カードは、戻ったときに、記録していない最後の集中について 1 枚だけ出る
2. 休憩中に読了になった本で、休憩が終わった: タイマーは止まり、次の集中は始まらず、読了の本に記録されない
3. メモの中の HTML や崩れた書式（`<script>`・閉じていない `**`・`=={"pink"}x==`・iPhone の “red”）: 落ちず、タグは文字のまま、崩れたものは文字か黄色のマーカーで出る
4. ログインしていないときに書いたメモと記録したページが、ログインしたあとも残り、二重にならない
5. 本を消すと、その本のメモも消え、読書ノートにも統計にも古いメモが残らない（集中の記録は残る）

---

### Task 1: データの形（マイグレーション・型・読み書き）

**Files:**
- Create: `supabase/migrations/20261213000000_reading_notes.sql`
- Modify: `src/types.ts`（`Session` に `endPage?: number; endedAt?: string`、新しい `ReadingNote`）
- Modify: `src/storage.ts`（`pr_reading_notes` の読み書き）
- Modify: `src/lib/db.ts`（`sessionToRow`/`sessionFromRow` に 2 列、メモの読み書き、本の削除でメモも消す、引き継ぎ）
- Test: `src/test/dbWrites.test.ts`、`src/test/storage.test.ts`（なければ作る）

**Interfaces:**
- Produces:
  - `interface ReadingNote { id: string; bookId: string; sessionId?: string; page?: number; body: string; createdAt: string; updatedAt: string }`（日時は ISO 文字列）
  - `Session.endPage?: number`、`Session.endedAt?: string`（ISO 文字列）
  - `db.getReadingNotes(): Promise<ReadingNote[]>`
  - `db.saveReadingNote(note: ReadingNote): Promise<void>`（upsert）
  - `db.deleteReadingNote(id: string): Promise<void>`
  - `db.saveSession(session)` は 2 列も送る（いまの関数をそのまま使う）
  - `db.deleteBook(id)` は、その本のメモも消す（サーバー・端末の両方）
  - `migrateLocalDataToSupabase` はメモも送る（`ignoreDuplicates: true`、送れた分だけ端末から消す）

- [ ] **Step 1: マイグレーションを書く**
  - `ALTER TABLE public.sessions ADD COLUMN IF NOT EXISTS end_page INTEGER CHECK (end_page IS NULL OR end_page >= 0)`、`ADD COLUMN IF NOT EXISTS ended_at TIMESTAMPTZ`（既定値なし）
  - `CREATE TABLE IF NOT EXISTS public.reading_notes (id TEXT PRIMARY KEY, user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE, book_id TEXT NOT NULL, session_id TEXT, page INTEGER CHECK (page IS NULL OR page >= 0), body TEXT NOT NULL DEFAULT '', created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`
  - 1 回の集中に 1 行: `CREATE UNIQUE INDEX IF NOT EXISTS reading_notes_session_unique ON public.reading_notes (user_id, session_id) WHERE session_id IS NOT NULL`
  - 本ごとに読む: `CREATE INDEX IF NOT EXISTS reading_notes_user_book ON public.reading_notes (user_id, book_id)`
  - RLS を有効にし、`user_settings` と同じ形で select/insert/update/delete の 4 つのポリシー（`user_id = (SELECT auth.uid())`）。`REVOKE ALL ... FROM PUBLIC, anon, authenticated` のあと `GRANT SELECT, INSERT, UPDATE, DELETE ON public.reading_notes TO authenticated`
  - 戻す手順: `DROP TABLE IF EXISTS public.reading_notes; ALTER TABLE public.sessions DROP COLUMN IF EXISTS end_page, DROP COLUMN IF EXISTS ended_at;`（この版のアプリは、列を消すと集中の記録の保存に失敗するので、アプリも前の版に戻すと書く）

- [ ] **Step 2: マイグレーションを使い捨ての PostgreSQL で確かめる**
  - Run: いままでと同じく、使い捨ての PostgreSQL 16 に `auth.users`・`auth.uid()` の代わりと `sessions` 表を用意して流す
  - Expected: 2 回流しても失敗しない／ほかの人の行が見えない・書けない／同じ集中に 2 行目を入れると失敗する／`end_page = -1` が失敗する／戻す手順で消える

- [ ] **Step 3: 読み書きの失敗するテストを書く**（`dbWrites.test.ts` に足す）
  - `it('集中の記録に、何ページまでと終わった時刻も送る')`: `saveSession({ ..., endPage: 120, endedAt: '2026-12-10T12:30:00.000Z' })` で、送る行に `end_page: 120, ended_at: '2026-12-10T12:30:00.000Z'` が入る。`endPage` がないときは `end_page: null`
  - `it('メモを保存すると、本人の行として upsert する')`: 行に `user_id`・`book_id`・`session_id`（なければ null）・`page`・`body`・`updated_at` が入る
  - `it('本を消すと、その本のメモも消す')`: `reading_notes` に `.delete().eq('book_id', id).eq('user_id', uid)` が送られる
  - `it('ログインしていないときは、メモを端末に保存する')`: `pr_reading_notes` に入る。同じ id は置きかえる
  - `it('ログインしたら、端末のメモを送って、送れた分だけ消す')`
- [ ] **Step 4: 失敗を確かめる** Run: `npx vitest run src/test/dbWrites.test.ts` Expected: 新しいテストが FAIL
- [ ] **Step 5: 実装する**（いまの本・記録の関数と同じ形。読めないときは端末で代わりにし `fellBack = true`）
- [ ] **Step 6: 通るのを確かめる** Run: `npx vitest run src/test/dbWrites.test.ts` Expected: PASS
- [ ] **Step 7: コミット**（「読書メモの表と、集中の記録のページ・時刻を足す（#223）」）

### Task 2: メモの書式の解析（`noteMarkdown`）

**Files:**
- Create: `src/lib/noteMarkdown.ts`
- Test: `src/test/noteMarkdown.test.ts`

**Interfaces:**
- Produces:
  - `type MarkColor = 'yellow' | 'red' | 'blue' | 'green'`
  - `type Inline = { kind: 'text'; text: string } | { kind: 'bold'; children: Inline[] } | { kind: 'mark'; color: MarkColor; children: Inline[] }`
  - `type Block = { kind: 'heading'; level: 1 | 2 | 3; inline: Inline[] } | { kind: 'paragraph'; inline: Inline[] } | { kind: 'bullet'; items: Inline[][] } | { kind: 'ordered'; items: Inline[][] } | { kind: 'check'; items: { checked: boolean; line: number; inline: Inline[] }[] } | { kind: 'quote'; blocks: Block[] } | { kind: 'rule' }`
  - `parseNote(body: string): Block[]`
  - `toggleCheck(body: string, line: number): string`（その行の `[ ]` と `[x]` を入れかえる。line は 0 始まりの行番号）
  - `applyFormat(body: string, sel: { start: number; end: number }, fmt: 'bold' | 'heading' | 'bullet' | 'ordered' | 'check' | 'quote' | 'rule' | { mark: MarkColor }): { body: string; sel: { start: number; end: number } }`
    - 太字・マーカーは選んだ文字を囲む（選んでいなければ記号だけ入れて、間にカーソル）
    - 見出しは、その行の頭を `# `→`## `→`### `→なし の順に変える
    - 箇条書き・番号・チェック・引用は行の頭に記号を付ける。区切り線は新しい行に `---`
    - マーカーの色は `=={"red"}…==` の形（黄は `==…==`）。半角の `"` を入れる

- [ ] **Step 1: 失敗するテストを書く**
  - 見出し: `parseNote('# 大\n## 中\n### 小')` → level 1・2・3
  - 太字: `'**大事**'` → bold
  - マーカー: `'==a=='`→yellow、`'=={"red"}a=='`→red、`'=={"blue"}a=='`→blue、`'=={"green"}a=='`→green、`'=={“red”}a=='`（iPhone の向きのある “”）→red、`'=={"pink"}a=='`→yellow で、文字 `{"pink"}a` が残る、`'=={red}a=='`→yellow で `{red}a` が残る、`'==注意:ここ=='`→yellow で `注意:ここ`
  - 引用の中のマーカー: `'> 時間は ==使い方== だ'` → quote の中の paragraph に mark
  - 箇条書き `- a`、番号 `1. a`、チェック `- [ ] a`・`- [x] b`（checked と行番号）、区切り線 `---`
  - HTML は文字のまま: `'<script>x</script>'` → paragraph の text がそのまま
  - 崩れた書式で落ちない: `'**閉じてない'` → text `**閉じてない`、`'==閉じてない'` → text
  - 空行で段落を分ける。段落の中の改行は残す（text に `\n`）
  - `toggleCheck('- [ ] a\n- [x] b', 0)` → `'- [x] a\n- [x] b'`、`toggleCheck(..., 1)` → `'- [ ] a\n- [ ] b'`。チェックでない行なら変えない
  - `applyFormat` の各形（太字で囲む・見出しの順送り・マーカーの色・区切り線）
- [ ] **Step 2: 失敗を確かめる** Run: `npx vitest run src/test/noteMarkdown.test.ts` Expected: FAIL（モジュールがない）
- [ ] **Step 3: 実装する**（行ごとに見てブロックにまとめ、行の中は太字とマーカーだけを読む。正規表現で HTML を作らない）
- [ ] **Step 4: 通るのを確かめる** Expected: PASS
- [ ] **Step 5: コミット**（「メモの書式の読み取りを作る（#223）」）

### Task 3: メモの表示と入力の部品

**Files:**
- Create: `src/components/NoteView.tsx`（`parseNote` の結果を React の要素で出す）
- Create: `src/components/NoteEditor.tsx`（入力欄と書式のボタン、きっかけの問いかけ）
- Create: `src/lib/notePrompts.ts`（問いかけの文）
- Modify: `src/index.css`（マーカーの 4 色をライト・ダークで、引用の線、チェック）
- Test: `src/test/NoteView.test.tsx`、`src/test/NoteEditor.test.tsx`

**Interfaces:**
- Consumes: Task 2 の `parseNote`・`toggleCheck`・`applyFormat`・`MarkColor`
- Produces:
  - `<NoteView body: string onToggleCheck?: (nextBody: string) => void />`（チェックを押すと `toggleCheck` した文を渡す。渡さないときは押せない）
  - `<NoteEditor value: string onChange: (v: string) => void placeholder?: string autoFocus?: boolean />`
  - `pickNotePrompt(seed: number): string`

- [ ] **Step 1: 失敗するテストを書く**
  - NoteView: 見出しが `heading` の役割（`h3`〜`h5` を使う。ページの見出しとぶつけない）で出る／太字が `strong`／マーカーが `mark` で、色が class（`mark-red` など）で分かる／`<script>` の文字が画面にそのまま出て、`script` 要素はできない／チェックを押すと `onToggleCheck` に書きかえた文が渡る
  - NoteEditor: 6 つのボタン（名前は「太字」「見出し」「箇条書き」「チェックリスト」「マーカー」「引用」）と「その他の書式」がある／「太字」で選んだ文字が `**` で囲まれる／「マーカー」を押すと 4 色（「黄」「赤」「青」「緑」）が出て、「赤」で `=={"red"}…==` が入る／「その他の書式」に「番号つきの箇条書き」「区切り線」／空のときに問いかけがうすく出る（`placeholder`）
- [ ] **Step 2: 失敗を確かめる** Expected: FAIL
- [ ] **Step 3: 実装する**
  - 入力欄は `textarea`。書いた分だけ高くなる（はじめ 3 行）
  - 問いかけ（`notePrompts.ts`）: 「いちばん印象に残った一文は？」「どこで手が止まりましたか？」「次に気になっていることは？」「新しく知ったことは？」「誰かに話したくなったことは？」の 5 つ。開くたびに順に変える
  - マーカーの色はライト・ダークのどちらでも文字が読める薄い色（`:root` の変数で、ダークは暗めにする）
- [ ] **Step 4: 通るのを確かめる** Expected: PASS
- [ ] **Step 5: コミット**（「メモの表示と書式のボタンを作る（#223）」）

### Task 4: 記録の受け口（App の状態とページ・メモの保存）

**Files:**
- Modify: `src/App.tsx`（メモの状態、記録の関数を TimerTab・本の画面へ渡す）
- Create: `src/lib/noteDrafts.ts`（書きかけを本ごとに端末へ: `pr_note_drafts`）
- Create: `src/lib/progress.ts`（`autoStatus` を本棚から移して共有）
- Modify: `src/components/BookshelfTab.tsx`（`autoStatus` を `progress.ts` から読む）
- Test: `src/test/progress.test.ts`、`src/test/noteDrafts.test.ts`、`src/test/App.test.tsx`（記録の流れ）

**Interfaces:**
- Consumes: Task 1 の `ReadingNote`・`saveSession`・`saveReadingNote`・`deleteReadingNote`・`getReadingNotes`
- Produces:
  - `progress.autoStatus(page: number, total: number): BookStatus`（本棚のいまの決まりのまま移す）
  - `progress.applyProgress(book: Book, endPage: number): Book`（いまのページを置きかえる。総ページ数に届いたら `done`。それ以外は状態を変えない。読みたいへは戻さない）
  - `noteDrafts.getDraft(bookId): string`・`setDraft(bookId, body)`・`clearDraft(bookId)`
  - App から渡す: `onRecordProgress(sessionId: string, endPage: number, body: string): void`（その回の `endPage` を入れて保存し、本に `applyProgress`、`body` が空でなければその回のメモを作るか書き足す（1 回に 1 行）。読了になったら、いまと同じくお祝い（`bookChanged`）を呼ぶ）
  - `onSaveNote(note: ReadingNote): void`、`onDeleteNote(id: string): void`
  - `notes: ReadingNote[]`（起動時に `getReadingNotes()` で読む）
  - 集中の記録を作るとき、TimerTab は `endedAt`（終わった時刻の ISO）も入れる

- [ ] **Step 1: 失敗するテストを書く**
  - `applyProgress`: 総ページ 300 で 120 → `reading` のまま 120／300 → `done`／`want` の本で 0 を入れても `want` のまま（読みたいへ戻さない、を確かめるため `reading` の本で 0 → `reading`）／総ページ 0 の本はページだけ変える
  - 書きかけ: 本ごとに分かれる／`clearDraft` で消える／壊れた保存でも空を返す
  - App: `onRecordProgress` で、その回の記録に `endPage` が入り、本のいまのページが変わり、メモが 1 行できる。同じ回にもう一度呼ぶと、メモは 2 行にならず置きかわる。総ページに届くと本が読了になる
- [ ] **Step 2: 失敗を確かめる** Expected: FAIL
- [ ] **Step 3: 実装する**（保存は `withSync` で、いまの本・記録と同じ流れ）
- [ ] **Step 4: 通るのを確かめる** Expected: PASS（本棚のテストも通る）
- [ ] **Step 5: コミット**（「ページとメモを記録する受け口を作る（#223）」）

### Task 5: タイマーのカード（休憩中・停止したとき・読了したとき）

**Files:**
- Create: `src/components/AfterFocusCard.tsx`
- Modify: `src/components/TimerTab.tsx`
- Test: `src/test/AfterFocusCard.test.tsx`、`src/test/TimerTab.test.tsx`

**Interfaces:**
- Consumes: Task 3 の `NoteEditor`、Task 4 の `onRecordProgress`・`noteDrafts`・`applyProgress`
- Produces:
  - `<AfterFocusCard book: Book sessionMinutes: number initialPage: number onSave: (endPage: number, body: string) => void onLater: () => void />`
  - TimerTab の props に `onRecordProgress` を足す

- [ ] **Step 1: 失敗するテストを書く**
  - カード: 「何ページまで」の入力のはじめはいまのページ／総ページ数より大きい数は「記録」を押せない（理由の文を出す）／いまより小さい数は入れられる／メモは `NoteEditor`／「あとで」で閉じる／書いたメモは書きかけとして本ごとに残り、次に開くと出る。「記録」で書きかけを消す
  - タイマー: 集中が終わって休憩に入ると、カードが出て休憩の時間は進み続ける／休憩が終わるとカードが閉じる／「記録」で `onRecordProgress(その回の id, ページ, メモ)` が呼ばれる
  - 停止: 休憩中に「あとで」を押した回があって停止すると、カードが 1 枚出て、記録はいちばん最後の回に付く／記録していない回がなければ出ない／集中の途中で停止したら出ない
  - 裏から戻る: 裏にいる間に集中と休憩が終わっていたら、戻ったときにカードが 1 枚出る（Review Focus 1）
  - 読了: カードで総ページ数まで入れて記録すると、休憩の終わりでタイマーが止まり、次の集中が始まらない。本の選択が空になる（Review Focus 2）
- [ ] **Step 2: 失敗を確かめる** Expected: FAIL
- [ ] **Step 3: 実装する**
  - 今回の動きの中で作った集中の id を覚えておき（`runSessionIdsRef`）、`endPage` のないものを「記録していない」とみなす
  - 読了したかは、休憩の終わり（`finishPhase` の break → focus のところ）で選んだ本の状態を見て、`done` ならそこで止める（`handleStop` と同じ片付けをして、カードは出さない）
- [ ] **Step 4: 通るのを確かめる** Expected: PASS
- [ ] **Step 5: コミット**（「集中のあとにページとメモを聞くカードを出す（#223）」）

### Task 6: 本の詳しい画面と読書ノート、本棚のカードの整理

**Files:**
- Create: `src/components/BookDetail.tsx`（本の情報・進み具合・本のメモ・読書ノート・編集・削除）
- Create: `src/lib/readingNotebook.ts`（並べ方を決める純粋な関数）
- Modify: `src/components/BookshelfTab.tsx`（カードにはページの操作だけを残し、押すと詳しい画面。メモ・編集・削除は詳しい画面へ。使い方の説明の文も直す）
- Modify: `src/App.tsx`（本棚に `notes`・`sessions`・`onSaveNote`・`onDeleteNote` を渡す）
- Test: `src/test/readingNotebook.test.ts`、`src/test/BookDetail.test.tsx`、`src/test/BookshelfTab.test.tsx`（直す）

**Interfaces:**
- Consumes: Task 1 の型、Task 3 の `NoteView`・`NoteEditor`、Task 4 の `onSaveNote`・`onDeleteNote`
- Produces:
  - `buildNotebook(bookId: string, sessions: Session[], notes: ReadingNote[], onlyWithNotes: boolean): NotebookEntry[]`
  - `type NotebookEntry = { kind: 'session'; session: Session; note?: ReadingNote; fromPage?: number; pagesRead?: number } | { kind: 'note'; note: ReadingNote }`
    - 並びは新しい順。集中は `endedAt`（なければその日の終わり）、メモだけのものは `createdAt` で比べる。同じ時刻なら記録の順
    - `fromPage` は同じ本の 1 つ前の回の `endPage`（なければ出さない）。`pagesRead = endPage - fromPage` が 0 より大きいときだけ入れる
  - `<BookDetail book sessions notes onBack onUpdate onDelete onSaveNote onDeleteNote />`

- [ ] **Step 1: 失敗するテストを書く**
  - `buildNotebook`: 新しい順／メモのない回も入る／`onlyWithNotes` でメモのある回とメモだけのものに絞る／集中と関係のないメモが日時の位置に混ざる／ページが減った回と同じ回は `pagesRead` なし／`endPage` のない回は `fromPage` も `pagesRead` もなし／ほかの本の回は入らない
  - BookDetail: 見出しに日付・時刻（`endedAt` があるときだけ）・分数・「p.80 → 120（40ページ）」／メモの「直す」で `NoteEditor` が開き保存で `onSaveNote`／「消す」は確認の画面のあとで `onDeleteNote`／メモのない回の「メモを足す」でその回のメモを作る（`page` はその回の `endPage`）／「この本のメモを足す」で集中と関係のないメモ（`sessionId` なし）／チェックを押すと書きかえて保存／「メモのある回だけ」で絞れる／本のメモ（1 つの長い文章）が読書ノートの上にある／集中の記録は消すボタンがない
  - 本棚: カードにページのスライダーと数字の入力がある／カードのそれ以外を押すと詳しい画面が開く／カードに本のメモ・編集・削除のボタンがない／詳しい画面の「削除」で、いまと同じ確認のあとに本が消える（Review Focus 5 は Task 1 のテストとあわせて確かめる）
- [ ] **Step 2: 失敗を確かめる** Expected: FAIL
- [ ] **Step 3: 実装する**
  - 詳しい画面は本棚の中で開く画面（タブはそのまま。「‹ 本棚」で戻る）。開き方は設計者に任されているので、いまの画面に合う形にする
  - カードを押して開く部分は `button`（キーボードでも開ける）。ページの操作を押したときは開かない
- [ ] **Step 4: 通るのを確かめる** Expected: PASS
- [ ] **Step 5: コミット**（「本の詳しい画面と読書ノートを作る（#223）」）

### Task 7: 仕上げ

**Files:**
- Modify: `CLAUDE.md`（「気をつけること」に、読書ノートの表・1 回に 1 行・自前の書式の解析・カードの出し方を短く書く）
- Modify: 使い方の説明（タイマー・本棚の `HelpModal` の文）

- [ ] **Step 1: 全体の確認** Run: `npx tsc -b --noEmit && npm run lint && npm test && npm run build` Expected: すべて成功。「Test Files」に失敗なし
- [ ] **Step 2: 見た目を確かめる**（手元のサーバーで、ライト・ダークのカード・詳しい画面・マーカー 4 色を撮って見る）
- [ ] **Step 3: コミットして push、ドラフトの PR を作る**（`Closes #223`、ラベル `feature`・`screen`、マイルストーン 3。マイグレーションを含むこと、承認するまでプレビューでは記録の保存が失敗することを書く）
