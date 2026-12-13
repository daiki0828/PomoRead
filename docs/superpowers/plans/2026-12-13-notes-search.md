# 読書メモを探す Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 本棚の画面に「本｜メモ」の切り替えを置き、全部の本のメモを日付ごとに読めて、言葉で探せるようにする（Issue #230）。

**Architecture:** 探す処理は画面と切り離した純粋な関数（`src/lib/noteSearch.ts`）にし、そろえた文字の下ごしらえはメモの id と更新時刻で覚えて使い回す。一覧の画面は新しい部品 `src/components/AllNotes.tsx` にし、表示は読書ノートの `NoteView` に「合った言葉の色付け」を足して使い回す。本棚の画面は切り替えを持つだけ。

**Tech Stack:** React + TypeScript、Vitest + Testing Library。

**Spec:** `docs/superpowers/specs/2026-12-13-notes-search-design.md`

## Global Constraints

- データベース・Edge Function は変えない。サーバーに問い合わせない
- 文字のそろえ方は `normalize`（`supabase/functions/_shared/ndlBook.ts`）をそのまま使う。変えない
- 探す場所: メモの本文（見えている文字）・本の名前・著者名・章の名前
- 空白（半角・全角）で区切った言葉は、全部を含むものだけ（かつ）
- `#` から始まる言葉は、そのタグの付いたメモだけ（タグの比べ方も `normalize` 同士）
- 1 回に出すのは 30 件。「もっと見る」で 30 件ずつ足す。言葉や絞り込みを変えたら 30 件に戻す
- 打つ手が 0.2 秒（200 ミリ秒）止まってから結果を変える。日本語の変換中は変えない
- 文言: 切り替え「本」「メモ」、件数「全部で N 件」、合わないとき「見つかりませんでした」、メモがないとき「まだメモがありません」、ボタン「もっと見る」、検索の欄の名前「メモを探す」
- 消した本（本棚にない本）のメモは出さない
- 絵文字は使わない

## Review Focus

1. 変換中（IME）の入力: 変換を確定する前に結果が変わらない。確定したら 0.2 秒後に変わる
2. 半角カナ・全角英字・大文字のメモを、ひらがな・半角英字・小文字で探しても見つかり、色も付く
3. 探す言葉が空白だけ／`#` だけ: すべてのメモを出す（空の条件として無視する）
4. メモを直したあと「メモ」に戻ると、新しい本文で見つかる（下ごしらえの使い回しで古い本文が残らない）
5. 31 件以上あるとき: 30 件と「もっと見る」が出て、押すと 60 件になり、言葉を変えると 30 件に戻る

---

### Task 1: 探す処理（`noteSearch.ts`）

**Files:**
- Create: `src/lib/noteSearch.ts`
- Test: `src/test/noteSearch.test.ts`

**Interfaces:**
- Consumes: `parseNote`, `noteTags`, `Block`, `Inline`（`src/lib/noteMarkdown.ts`）、`normalize`（`supabase/functions/_shared/ndlBook.ts`）、`Book`, `ReadingNote`（`src/types.ts`）
- Produces:
  - `export function notePlainText(body: string): string` — 画面に見えている文字（書式の記号を除く。タグは `#名言`、ページの札は `p.42` として含める。ブロックの間は改行）
  - `export interface NoteQuery { words: string[]; tags: string[] }` — どちらも `normalize` 済み
  - `export function parseQuery(q: string): NoteQuery` — 半角・全角の空白で区切る。`#` だけの語と空の語は捨てる
  - `export interface SearchItem { note: ReadingNote; book: Book; key: string; tags: string[] }`（`key` は本文の見えている文字・本の名前・著者名・章を改行でつないで `normalize` したもの、`tags` は `normalize` したタグ）
  - `export function createSearchIndex(): (notes: ReadingNote[], books: Book[]) => SearchItem[]` — 呼ぶたびに、id と `updatedAt` が同じメモは前に作った `SearchItem` を使い回す（本の名前・著者が変わったときは作り直す）。本棚にない本のメモは入れない。並びは新しい順（`createdAt` の降順、同じなら元の順）
  - `export function searchNotes(items: SearchItem[], query: NoteQuery, starredOnly: boolean, tag: string | null): SearchItem[]` — `tag` は絞り込みの帯のタグ（`#` なし、そろえる前）
  - `export function groupByDay(items: SearchItem[]): { day: string; items: SearchItem[] }[]` — `day` は端末の日付 `YYYY-MM-DD`（`toLocalDate` を使う）。並びは変えない
  - `export function allTags(items: SearchItem[]): string[]` — 使われている回数の多い順（`bookTags` と同じ考え方。表示用のそろえる前の名前）

- [ ] **Step 1: 失敗するテストを書く** — 次の名前と中身で:
  - 「書式の記号を除いた、見えている文字にする」: `notePlainText('# 見出し\n**太字**と=={"red"}赤==\n> 言葉（p.42）')` が `'見出し'`・`'太字と赤'`・`'言葉'`・`'p.42'` を含み、`'**'`・`'=='`・`'#'`（見出しの印）・`'>'` を含まない
  - 「空白で区切った言葉と、#のタグに分ける」: `parseQuery('漱石　友情 #名言 # ')` が `{ words: [normalize('漱石'), normalize('友情')], tags: [normalize('名言')] }`
  - 「全部の言葉を含むメモだけを出す」: 本文「漱石の友情」「友情だけ」のメモで `漱石 友情` → 1 件目だけ
  - 「本の名前・著者名・章でも見つかる」: 本文に言葉がなく、本の名前／著者名／章にあるメモが、それぞれ見つかる
  - 「ひらがなとカタカナ、全角と半角、大文字と小文字の違いを気にしない」: 本文「ｶﾀｶﾅとＡＢＣ」が `かたかな abc` で見つかる
  - 「書式の記号では見つからない」: 本文 `**太字**` が `**` では見つからない
  - 「#から始めるとタグで絞る」: `#名言` の付いたメモだけ。本文に「名言」の文字だけがあるメモは出ない
  - 「★だけと、帯のタグで絞る」: `starredOnly` と `tag` が効く
  - 「空白だけ・#だけのときは、すべて出す」
  - 「本棚にない本のメモは出さない」
  - 「新しい順に並べ、日付ごとにまとめる」: `groupByDay` が日付の新しい順、同じ日は元の順
  - 「同じメモは下ごしらえを使い回し、直したメモだけ作り直す」: 同じ `createSearchIndex()` で 2 回呼ぶと、変わらないメモは同じオブジェクト（`toBe`）、`updatedAt` を変えたメモは新しい本文で見つかる
  - 「タグは使われている回数の多い順」

- [ ] **Step 2: 失敗を確かめる** — Run: `npx vitest run src/test/noteSearch.test.ts` / Expected: FAIL（`noteSearch` がない）

- [ ] **Step 3: `src/lib/noteSearch.ts` を作る** — `notePlainText` は `parseNote` の結果をたどって文字をつなぐ。`createSearchIndex` は `Map<id, { updatedAt, title, author, item }>` を閉じ込めて覚える

- [ ] **Step 4: 通ることを確かめる** — Run: `npx vitest run src/test/noteSearch.test.ts` / Expected: PASS

- [ ] **Step 5: コミット**

### Task 2: 合った言葉の色付け（`NoteView`）

**Files:**
- Modify: `src/components/NoteView.tsx`、`src/index.css`
- Test: `src/test/NoteView.test.tsx`

**Interfaces:**
- Consumes: `normalize`
- Produces: `NoteView` の新しい props `highlight?: string[]`（`normalize` 済みの言葉）。文字の部分（text・太字・マーカーの中）で合ったところを `<mark className="note-hit">` で包む。タグやページの札は包まない

- [ ] **Step 1: 失敗するテストを書く**
  - 「合った言葉に色を付ける」: `highlight={[normalize('友情')]}`、本文「漱石の友情の話」→ `container.querySelector('mark.note-hit')?.textContent === '友情'`
  - 「カタカナのメモをひらがなで探しても、元の文字に色が付く」: 本文「カタカナ」、`highlight=[normalize('かたかな')]` → mark の文字が `'カタカナ'`
  - 「太字やマーカーの中でも色が付く」
  - 「highlight がないときは mark.note-hit を出さない」
- [ ] **Step 2: 失敗を確かめる** — Run: `npx vitest run src/test/NoteView.test.tsx` / Expected: 新しい 3 件が FAIL
- [ ] **Step 3: 作る** — 1 文字ずつ `normalize` して、そろえた文字の位置から元の文字の位置へ戻す表を作り、合った範囲を包む（2 文字が 1 文字になる半角の濁点などは、その 2 文字ごと包む）。`.note-hit` はマーカーの黄色より控えめな下線つきの色にする
- [ ] **Step 4: 通ることを確かめる** — Run: `npx vitest run src/test/NoteView.test.tsx` / Expected: PASS
- [ ] **Step 5: コミット**

### Task 3: すべてのメモの画面（`AllNotes.tsx`）

**Files:**
- Create: `src/components/AllNotes.tsx`
- Modify: `src/index.css`
- Test: `src/test/AllNotes.test.tsx`

**Interfaces:**
- Consumes: Task 1 のすべて、Task 2 の `highlight`
- Produces: `export default function AllNotes(props: { books: Book[]; notes: ReadingNote[]; sessions: Session[]; onOpenBook: (bookId: string) => void })`

画面の中身（上から）: 検索の欄（`type="search"`、`aria-label="メモを探す"`）／絞り込みの帯（`role="group"`、`aria-label="メモの絞り込み"`、「すべて」「★だけ」「#タグ」、`aria-pressed`。タグは `allTags` の順。絞っていたタグが消えたら「すべて」扱い）／件数「全部で N 件」／日付の見出し（`<h3>`、「12月13日」の形。年が今年でなければ「2025年12月13日」）／メモのカード（本の名前のボタン＋日付と時刻＋ページ「p.N」＋ `NoteView`。ページは `note.page`、なければ同じ `sessionId` の回の `endPage`）／「もっと見る」。

- [ ] **Step 1: 失敗するテストを書く**（`vi.useFakeTimers()` で 200 ミリ秒を進める）
  - 「全部の本のメモを新しい順に、日付の見出しつきで出す」
  - 「メモがないときは『まだメモがありません』」
  - 「打って0.2秒たつと結果が変わり、件数と色付けが出る」: 0.1 秒では変わらず、0.2 秒で変わる
  - 「変換中は結果を変えない」: `compositionStart` のあと入力しても変わらず、`compositionEnd` のあと 0.2 秒で変わる
  - 「合わないときは『見つかりませんでした』」
  - 「★だけ・タグで絞れる」
  - 「31件以上は30件ずつ出し、もっと見るで足し、言葉を変えると30件に戻る」: 35 件 → カード 30・ボタンあり → 押して 35・ボタンなし → 言葉を変えて（すべてに合う言葉）30
  - 「本の名前を押すと onOpenBook にその本の id を渡す」
  - 「ページは、メモのページか、その回の読み終えたページを出す」
- [ ] **Step 2: 失敗を確かめる** — Run: `npx vitest run src/test/AllNotes.test.tsx` / Expected: FAIL（部品がない）
- [ ] **Step 3: 作る** — `createSearchIndex` は `useState(() => createSearchIndex())[0]` で 1 回だけ作り、`useMemo` で `notes`・`books` が変わったときに呼ぶ。打った文字と確定した探す文字を分けて持ち、200 ミリ秒のタイマーで確定する
- [ ] **Step 4: 通ることを確かめる** — Run: `npx vitest run src/test/AllNotes.test.tsx` / Expected: PASS
- [ ] **Step 5: コミット**

### Task 4: 本棚の画面の「本｜メモ」の切り替え

**Files:**
- Modify: `src/components/BookshelfTab.tsx`、`src/index.css`、`CLAUDE.md`
- Test: `src/test/bookshelfAllNotes.test.tsx`

**Interfaces:**
- Consumes: Task 3 の `AllNotes`
- Produces: なし（本棚の画面の中だけ）

本棚の画面（本の詳しい画面を開いていないとき）のいちばん上に、切り替え（`role="group"`、`aria-label="表示の切り替え"`、ボタン「本」「メモ」、`aria-pressed`）を置く。はじめは「本」。「メモ」のときは本の登録や一覧の代わりに `AllNotes` を出す。`onOpenBook` で本の詳しい画面を開き、詳しい画面から戻ると「メモ」のままにする。

- [ ] **Step 1: 失敗するテストを書く**
  - 「はじめは本の一覧で、メモを押すとすべてのメモが出る」
  - 「メモの本の名前を押すと本の詳しい画面が開き、戻るとメモの一覧に戻る」
- [ ] **Step 2: 失敗を確かめる** — Run: `npx vitest run src/test/bookshelfAllNotes.test.tsx` / Expected: FAIL
- [ ] **Step 3: 作る**。CLAUDE.md の「読書ノート」に 1 行足す（すべてのメモ・検索は本棚の「メモ」。探す処理は `src/lib/noteSearch.ts`、30 件ずつ・0.2 秒待つ）
- [ ] **Step 4: 通ることを確かめる** — Run: `npx vitest run src/test/bookshelfAllNotes.test.tsx` / Expected: PASS
- [ ] **Step 5: CI と同じ確認** — Run: `npx tsc -b --noEmit && npm run lint && npm test && npm run build` / Expected: すべて成功
- [ ] **Step 6: コミット**
