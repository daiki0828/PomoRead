# 本の候補を国立国会図書館サーチからも出す Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 本棚のタイトルの欄で、国立国会図書館サーチ（NDL サーチ）の本も候補に出し、選んだ本を ISBN で照らし合わせて合えば承認なしで共有の候補に入れる。

**Architecture:** XML の読み方と「同じ本」の見分け方は、アプリとサーバーの関数の両方で使うので `supabase/functions/_shared/ndlBook.ts`（ブラウザでも Deno でも動く、外の部品を使わない作り）に置く。アプリは画面から直接 NDL サーチをたずね（CORS 可）、いまの候補の下に足す。登録時の照らし合わせは Edge Function `register-suggest-book` が行い、トリガーを service role のときだけ状態をそのまま通すように変える。

**Tech Stack:** React 19 + TypeScript、Vitest + Testing Library、Supabase（Postgres・Edge Functions / Deno）

**Spec:** `docs/superpowers/specs/2026-12-11-ndl-book-search-design.md`

## Global Constraints

- 問い合わせ先: `https://ndlsearch.ndl.go.jp/api/opensearch`、`dpid=iss-ndl-opac`・`mediatype=books`・`cnt=30`。著者名があれば `creator`
- タイトルの欄だけ。2 文字以上、入力が 0.8 秒止まったら 1 回。同時に 1 つだけ（前は取り消す）。同じ条件は覚えてたずね直さない。429・つながらないときは何も出さず、429 のあとは 30 秒たずねない
- 一覧: いまの候補が上、ネットの本が下。合わせて最大 15 件。見出しなし。ネットの本はページ数も出す。探している間はいちばん下に「探しています…」。ネットの本が出ているときはいちばん下に小さく「国立国会図書館サーチの情報を含みます」
- ネットの本: ISBN のないものは出さない。タイトルが入力と同じ → 入力で始まる → 含む、同じ順位は新しい本が先。タイトル・出版社・巻が同じなら新しい 1 冊だけ（版違いはまとめる）。巻があればタイトルのあとに半角空白で付ける（例「博士の愛した数式 2」）
- 同じ本の見分け方: 両方に ISBN があれば ISBN。なければ、副題（` : ` から後ろ）を除いたタイトル・整えた著者名・出版社（表記の揺れは `normalize` で消す）
- 足りない欄を埋めるのは ISBN・ページ数・タイトルの読みだけ。当たる版が 2 つ以上なら埋めない。データベースは直さない
- 欄に入れるタイトルは副題を除いた形。著者は `dc:creator` から生年などを除いた最初の人。ページ数は `dc:extent` の最初の数
- 登録時の照らし合わせはサーバーだけで行う。比べるのはタイトル（副題を除く）・著者・出版社・ページ数。ジャンルは `小説`・`ビジネス`・`自己啓発`・`技術`・`歴史`・`その他` のどれか
- 設定の画面の表示（そのまま）:「本の候補のメタデータの一部は、国立国会図書館サーチの API から取得した国立国会図書館蔵書（国立国会図書館が運営）に由来します。ライセンスはクリエイティブ・コモンズ 表示 4.0 国際です。」とライセンスへのリンク `https://creativecommons.org/licenses/by/4.0/deed.ja`
- マイグレーションには元に戻す手順を書く。`supabase.rpc()`・`.from()`・`functions.invoke()` は必ず `await` する
- 返答・コミット・コメントは日本語

## Review Focus

1. NDL サーチが 429・HTML のエラー・壊れた XML を返す → 例外を出さず、ネットの本を出さないだけ（いまの候補はそのまま）
2. 速く打つ・変換中（IME）・何度も消して打ち直す → 問い合わせは止まってから 1 回だけで、前のものは取り消される
3. 候補を選んだあと（タイトルが入った直後）や、欄からフォーカスが外れたあと → 新しく探さない
4. タイトルに `&amp;` などの文字参照や全角英数字、外国人の著者（`ロスリング, ハンス, 1948-2017`）→ 正しい文字・名前（`ハンス・ロスリング`）になる
5. サーバーの関数に、ISBN なし・中身を書き換えた・非表示の本と同じ本、を送る → 承認済みにならない（承認待ち、または何もしない）

---

### Task 1: 同じ本の見分け方と NDL の返事の読み方（共有の部品）

**Files:**
- Create: `supabase/functions/_shared/ndlBook.ts`
- Create: `supabase/functions/_shared/ndlBook.test.ts`（先頭に `// @vitest-environment node`）
- Modify: `src/suggestBooks.ts`（`normalize` の本体を `ndlBook.ts` に移し、`export { normalize } from '../supabase/functions/_shared/ndlBook.ts'` で同じ名前のまま出す）

**Interfaces:**
- Produces（`ndlBook.ts`。`fetch` も DOM も使わない）:
  - `normalize(s: string): string` — いまの `src/suggestBooks.ts` の中身そのまま
  - `mainTitle(title: string): string` — ` : ` から後ろを除き、前後の空白を落とす
  - `ndlAuthor(creator: string): string` — 「姓, 名, 生年-」を整える。姓・名がどちらもカタカナか英字なら `名・姓`（英字は `名 姓`）、それ以外は `姓名`。名がなければ姓だけ
  - `ndlPages(extent: string): number | undefined` — 最初の数字の並び（`397,7p`→397、`DVD 1枚`→1 ではなく `p` か `ページ` か `pages` が付くときだけ）
  - `isbnKey(isbn: string | undefined): string | undefined` — 数字と X だけにし、10 桁なら 13 桁（978 を付けてチェック数字を計算し直す）にする
  - `interface BookLike { title: string; author: string; publisher?: string; isbn?: string }`
  - `bookKey(b: BookLike): string` — `normalize(mainTitle(title))|normalize(author)|normalize(publisher ?? '')`
  - `sameBook(a: BookLike, b: BookLike): boolean` — 両方に ISBN があれば `isbnKey` で、なければ `bookKey` で比べる
  - `interface NdlBook { title: string; titleReading?: string; author: string; publisher: string; totalPages?: number; isbn?: string; year?: number }`（`title` は副題を除いた形に、`dcndl:volume` があれば半角空白と巻を付けたもの。`titleReading` はひらがなで空白なし）
  - `parseNdlRss(xml: string): NdlBook[]` — `<item>` ごとに `title`・`dcndl:titleTranscription`・最初の `dc:creator`・最初の `dc:publisher`・`dc:extent`・`dc:identifier xsi:type="dcndl:ISBN"`・`dcterms:issued`（最初の 4 桁の年）・`dcndl:volume` を読む。文字参照（`&amp;` `&lt;` `&gt;` `&quot;` `&#39;` `&#数字;`）を戻す。`<error>` や読めない文字列なら `[]`
  - `NDL_OPENSEARCH = 'https://ndlsearch.ndl.go.jp/api/opensearch'`
  - `ndlSearchUrl(q: { title?: string; author?: string; isbn?: string }): string` — `dpid=iss-ndl-opac&mediatype=books&cnt=30` に、空でない項目だけ `title`・`creator`・`isbn` を付ける

- [ ] **Step 1: 失敗するテストを書く**（`ndlBook.test.ts`）
  - `mainTitle('嗚呼、青春の昭和プロ野球 : 心震えた名場面')` → `'嗚呼、青春の昭和プロ野球'`
  - `ndlAuthor('小川, 洋子, 1962-')` → `'小川洋子'`、`ndlAuthor('ロスリング, ハンス, 1948-2017')` → `'ハンス・ロスリング'`、`ndlAuthor('宝島社')` → `'宝島社'`
  - `ndlPages('397,7p')` → 397、`ndlPages('253p')` → 253、`ndlPages('228 pages')` → 228、`ndlPages('DVD 1枚')` → undefined
  - `isbnKey('4-10-401303-X')` と `isbnKey('9784104013035')` が等しい
  - `sameBook({title:'博士の愛した数式',author:'小川 洋子',publisher:'新潮社'}, {title:'博士の愛した数式 : 文庫',author:'小川洋子',publisher:'新潮社'})` → true。ISBN が両方あって違えば、タイトルが同じでも false
  - 巻 `<dcndl:volume>2</dcndl:volume>` の付いた「博士の愛した数式」（大活字）は `title: '博士の愛した数式 2'`
  - `parseNdlRss` に、試した結果の 2 冊分の RSS（`博士の愛した数式`／`小川, 洋子, 1962-`／`新潮社`／`253p`／`4-10-401303-X`／`2003.8`、`AT&amp;T の話`）を渡し、`{ title:'博士の愛した数式', titleReading:'はかせのあいしたすうしき', author:'小川洋子', publisher:'新潮社', totalPages:253, isbn:'4-10-401303-X', year:2003 }` と `title:'AT&T の話'` を返す
  - `parseNdlRss('<?xml version="1.0"?><error><code>429</code></error>')` → `[]`、`parseNdlRss('not xml')` → `[]`
  - `ndlSearchUrl({ title:'こころ', author:'' })` に `creator` が付かず、`title=%E3%81%93%E3%81%93%E3%82%8D` と `dpid=iss-ndl-opac` が付く
  - いまの `normalize` のテスト（`src/test/searchSuggestions.test.ts` など）がそのまま通る

- [ ] **Step 2: 失敗を確かめる** Run: `npx vitest run supabase/functions/_shared/ndlBook.test.ts` Expected: FAIL（モジュールがない）
- [ ] **Step 3: `ndlBook.ts` を作り、`normalize` を移す**（正規表現で読む。Deno に DOMParser がないため）
- [ ] **Step 4: 通ることを確かめる** Run: `npx vitest run supabase/functions/_shared/ndlBook.test.ts src/test/searchSuggestions.test.ts` Expected: PASS
- [ ] **Step 5: コミット** `git commit -m "国立国会図書館サーチの返事の読み方と、同じ本の見分け方を作る（#234）"`

### Task 2: ネットの本の並べ方と、いまの候補へのまとめ方

**Files:**
- Modify: `src/suggestBooks.ts`（`SuggestBook` に `fromNdl?: boolean` を足す。`SUGGEST_TOTAL_LIMIT = 15` を足す）
- Create: `src/lib/ndlSuggest.ts`
- Test: `src/test/ndlSuggest.test.ts`

**Interfaces:**
- Consumes: Task 1 の `NdlBook`・`sameBook`・`normalize`・`isbnKey`
- Produces:
  - `rankNdlBooks(query: string, books: NdlBook[]): NdlBook[]` — ISBN なしを除く。`normalize(title)` が `normalize(query)` と同じ=0・で始まる=1・含む=2・それ以外=3（読みでも判定）の順、同じ順位は `year` の大きい順。`title`（巻を含む）・`publisher` が同じものは最初の 1 冊（いちばん新しい本）だけ
  - `ndlToSuggest(b: NdlBook): SuggestBook` — `genre: 'その他'`、`fromNdl: true`、`totalPages: b.totalPages ?? 0`
  - `mergeWithNdl(local: SuggestBook[], ndl: NdlBook[], limit = SUGGEST_TOTAL_LIMIT): SuggestBook[]` — `local` の順番は変えない。各 `local` に `sameBook` で当たる `ndl` がちょうど 1 冊なら、空の `isbn`・`totalPages`（0 か undefined）・`titleReading` だけを埋め、何か埋めたら `fromNdl: true`。その 1 冊はネットの側から除く。2 冊以上当たれば埋めず、除かない。残りのネットの本を `limit` まで後ろに足す

- [ ] **Step 1: 失敗するテストを書く**
  - `rankNdlBooks('博士の愛した数式', [含むだけの本(2020), 同じ(2003), 同じ(2005), ISBNなし])` → 同じ(2005)・同じ(2003)・含む の順で、ISBN なしは入らない
  - 新潮社の「博士の愛した数式」253 ページ（2003）と 291 ページ（2005）は、2005 年の 1 冊だけ残る
  - 大活字の「博士の愛した数式 1」「博士の愛した数式 2」は 2 冊とも残る
  - `mergeWithNdl([{こころ/夏目漱石/岩波書店, totalPages:0}], [岩波書店 438p ISBN付き 1 冊])` → 1 件目のページ数 438・ISBN 付き・`fromNdl: true`、ネットの側の同じ本は足されない
  - 入っているページ数（256）は 438 で書き換えない
  - 当たる版が 2 冊なら埋めず、2 冊ともあとに足される
  - `local` 6 件・ネット 20 件 → 合わせて 15 件、先頭 6 件は `local` のまま
- [ ] **Step 2: 失敗を確かめる** Run: `npx vitest run src/test/ndlSuggest.test.ts` Expected: FAIL
- [ ] **Step 3: 実装する**
- [ ] **Step 4: 通ることを確かめる** Run: `npx vitest run src/test/ndlSuggest.test.ts` Expected: PASS
- [ ] **Step 5: コミット** `git commit -m "国立国会図書館サーチの本の並べ方と、いまの候補へのまとめ方を作る（#234）"`

### Task 3: 問い合わせと、入力が止まったら探す仕組み

**Files:**
- Create: `src/lib/ndlClient.ts`、`src/hooks/useNdlSearch.ts`
- Test: `src/test/ndlClient.test.ts`、`src/test/useNdlSearch.test.tsx`

**Interfaces:**
- Consumes: Task 1 の `ndlSearchUrl`・`parseNdlRss`
- Produces:
  - `fetchNdlBooks(q: { title: string; author: string }, signal?: AbortSignal): Promise<NdlBook[] | null>` — 結果はモジュールの `Map`（キー `normalize(title)|normalize(author)`）に覚える。429 なら 30 秒は問い合わせずに `null`。ほかの失敗（つながらない・200 以外）も `null`。取り消されたら `null`。例外は外に出さない
  - `resetNdlClientForTest(): void` — 覚えた結果と休みを消す（テスト用）
  - `NDL_DEBOUNCE_MS = 800`、`NDL_MIN_CHARS = 2`、`NDL_COOLDOWN_MS = 30_000`
  - `useNdlSearch(title: string, author: string, enabled: boolean): { books: NdlBook[]; loading: boolean }` — `enabled` で、`title.trim()` が 2 文字以上のときだけ、最後の変更から 800ms 後に 1 回たずねる。新しい入力・`enabled` が false・画面を閉じたら、待ちと問い合わせを取り消す（`AbortController`）。条件が変わったら前の `books` は空にする

- [ ] **Step 1: 失敗するテストを書く**（`fetch` は `vi.stubGlobal` で偽物にする。偽物の RSS は Task 1 のものを使う）
  - `fetchNdlBooks` を同じ条件で 2 回呼ぶと `fetch` は 1 回
  - 429 のあとは、30 秒たつまで別の条件でも `fetch` しない（偽の時計）
  - `fetch` が投げる・500・壊れた XML → `null` か `[]` で、例外にならない
  - `useNdlSearch`: 「は」→「はか」→「はかせ」と 100ms ずつ打つと、最後から 800ms 後に `fetch` が 1 回だけ、`title=はかせ` で呼ばれる
  - 1 文字・空白だけ・`enabled: false` では `fetch` しない
  - 問い合わせ中に入力が変わると、前の `signal` が取り消される
  - 待っている間 `loading` が true、届いたら false で `books` に入る
- [ ] **Step 2: 失敗を確かめる** Run: `npx vitest run src/test/ndlClient.test.ts src/test/useNdlSearch.test.tsx` Expected: FAIL
- [ ] **Step 3: 実装する**
- [ ] **Step 4: 通ることを確かめる** 同じコマンド Expected: PASS
- [ ] **Step 5: コミット** `git commit -m "入力が止まったら国立国会図書館サーチをたずねる仕組みを作る（#234）"`

### Task 4: 本棚のタイトルの欄に出す

**Files:**
- Modify: `src/components/SuggestList.tsx`（`useSuggest` に `replace(list: T[])` を足す。選んでいる行は、同じ位置に行があれば残す。`SuggestList` に `footer?: ReactNode` を足し、`items` が空でも `footer` があれば出す。`footer` は `<li className="suggest-footer" role="presentation">`）
- Modify: `src/components/BookshelfTab.tsx`（タイトルの欄。`renderBook` は `fromNdl` かつ `totalPages > 0` のときページ数を ` / 253 ページ` と書き足す）
- Modify: `src/index.css`（`.suggest-list` に `max-height` と `overflow-y: auto`、`.suggest-footer` を小さく薄い文字に。ライト・ダーク両方）
- Test: `src/test/bookshelfNdl.test.tsx`

**Interfaces:**
- Consumes: Task 2 の `mergeWithNdl`・`SuggestBook.fromNdl`、Task 3 の `useNdlSearch`
- Produces: なし（画面）

- やること
  - タイトルの欄にフォーカスがある間だけ `enabled`。候補を選んだ直後（入ったタイトルが選んだ本のタイトルと同じ間）は `enabled: false`
  - `useNdlSearch(quickTitle, details.author, enabled)` の `books` が変わったら、`titleSuggest.replace(mergeWithNdl(いまの候補, rankNdlBooks(quickTitle, books)))`
  - `footer`: `loading` なら「探しています…」、そうでなく `fromNdl` の行があれば「国立国会図書館サーチの情報を含みます」、どちらでもなければなし
  - 選んだときは、いまの `applySuggestion` のまま（タイトルは `SuggestBook.title`＝副題を除いた形）

- [ ] **Step 1: 失敗するテストを書く**（`fetch` を偽物にし、偽の時計を使う）
  - 「博士の」と打って 800ms 待つと、いまの候補の下にネットの本が出て、ページ数「253 ページ」と注記「国立国会図書館サーチの情報を含みます」が出る
  - 待っている間は「探しています…」が出る
  - ネットの本を選ぶと、タイトル「博士の愛した数式」・著者「小川洋子」・出版社「新潮社」・ページ数 253・ISBN が欄に入り、そのあと `fetch` は増えない
  - `fetch` が 429 を返しても、いまの候補はそのまま出ていて、注記は出ない
  - ネットの本が届いても、上の行（いまの候補）の並びと、矢印キーで選んでいた行は変わらない
- [ ] **Step 2: 失敗を確かめる** Run: `npx vitest run src/test/bookshelfNdl.test.tsx` Expected: FAIL
- [ ] **Step 3: 実装する**
- [ ] **Step 4: 通ることを確かめる** Run: `npx vitest run src/test/bookshelfNdl.test.tsx src/test/bookshelfSuggest.test.tsx src/test/suggestFocus.test.tsx src/test/suggestFilter.test.tsx` Expected: PASS
- [ ] **Step 5: 画面を撮って確かめる**（手元のサーバー＋Playwright、`page.route` で NDL の返事を偽物にする。ライト・ダーク、幅 390px）
- [ ] **Step 6: コミット** `git commit -m "本棚のタイトルの欄に、国立国会図書館サーチの本も出す（#234）"`

### Task 5: 照らし合わせて承認するサーバーの関数とトリガー

**Files:**
- Create: `supabase/migrations/20261217000000_suggest_books_service_insert.sql`
- Create: `supabase/functions/_shared/suggestRegister.ts`、`supabase/functions/_shared/suggestRegister.test.ts`（`// @vitest-environment node`）
- Create: `supabase/functions/register-suggest-book/index.ts`

**Interfaces:**
- Consumes: Task 1 の `parseNdlRss`・`ndlSearchUrl`・`sameBook`・`mainTitle`・`normalize`・`isbnKey`
- Produces:
  - マイグレーション: `public.suggest_books_before_insert()` を、`current_user = 'service_role'` のときは `NEW.created_by` と `NEW.status` を送られた値のまま使う（ただし `created_by` が空なら入れない）、それ以外はいまと同じ、に置きかえる。元に戻す手順（いまの関数の定義）をコメントに書く
  - `GENRES = ['小説','ビジネス','自己啓発','技術','歴史','その他'] as const`
  - `interface RegisterInput { title: string; author: string; publisher: string; totalPages: number; genre: string; isbn?: string; ccode?: string; catalogNumber?: string; ndc?: string }`
  - `validateInput(x: unknown): RegisterInput | null` — 文字は前後の空白を落として 1〜200 文字（ISBN は 20 文字まで）、ページ数は 1〜100000 の整数、ジャンルは `GENRES` のどれか
  - `matchesNdl(input: RegisterInput, records: NdlBook[]): boolean` — `isbnKey` が同じ記録のうち、`normalize(mainTitle)`・`normalize(author)`・`normalize(publisher)`・`totalPages` がすべて同じものがあれば true。`input.isbn` がなければ false
  - `interface ExistingRow { id: string; title: string; author: string; publisher: string | null; total_pages: number | null; isbn: string | null; status: 'approved' | 'pending' | 'hidden' }`
  - `decideRegistration(input: RegisterInput, verified: boolean, existing: ExistingRow[], records: NdlBook[]): { action: 'insert'; status: 'approved' | 'pending' } | { action: 'promote'; id: string } | { action: 'none' }` — `sameBook` で当たる行があれば: 承認済み・非表示 → none、承認待ち → その行の中身でも `matchesNdl` が true なら promote、違えば none。当たる行がなければ insert（`verified` なら approved、でなければ pending）
  - Edge Function `register-suggest-book`（POST、`Authorization: Bearer <利用者のトークン>`）: `admin.auth.getUser(token)` で利用者を確かめる（いなければ 401）→ `validateInput`（だめなら 400）→ ISBN があれば `ndlSearchUrl({ isbn })` を 1 回だけたずねる（失敗は未確認として扱う）→ 同じ本の候補を `title ilike 副題を除いたタイトル%`（`%` `_` を逃がす）と ISBN の 2 通りで読む → `decideRegistration` のとおり insert（`created_by` に利用者の id）・update・何もしない → `{ result: 'approved' | 'pending' | 'promoted' | 'exists' }`。CORS とキーの読み方は `notify-feedback` と同じ

- [ ] **Step 1: 失敗するテストを書く**（`suggestRegister.test.ts`）
  - `validateInput`: ジャンル `'まんが'`・ページ数 0・タイトル 201 文字 → null。前後の空白は落ちる
  - `matchesNdl`: NDL と同じ中身 → true。ページ数だけ違う・ISBN なし・ISBN 違い → false。表記の揺れ（全角英数字・空白・副題）は同じとみなす
  - `decideRegistration`: 同じ本がない＋確認済み → insert approved、未確認 → insert pending。同じ本が承認済み → none、非表示 → none（確認済みでも）、承認待ちで中身も合う → promote、承認待ちで中身が違う → none
- [ ] **Step 2: 失敗を確かめる** Run: `npx vitest run supabase/functions/_shared/suggestRegister.test.ts` Expected: FAIL
- [ ] **Step 3: `suggestRegister.ts` と関数とマイグレーションを作る**
- [ ] **Step 4: 通ることを確かめる** 同じコマンド Expected: PASS
- [ ] **Step 5: 使い捨ての PostgreSQL でトリガーを試す**（前と同じ手順。`authenticated` の役で入れると pending で `created_by` が自分、`service_role` の役で `status='approved', created_by=<id>` を入れるとそのまま、管理者は approved。元に戻す手順で戻ること、2 回流しても失敗しないこと）
- [ ] **Step 6: コミット** `git commit -m "国立国会図書館の情報と照らし合わせて候補を承認するサーバーの関数を作る（#234）"`

### Task 6: 本を登録したときに関数を呼ぶ

**Files:**
- Modify: `src/lib/db.ts`（`registerSuggestBook` を足す）
- Modify: `src/suggestBooks.ts`（`isBuiltinBook(b: BookLike): boolean` を足す。`SUGGEST_BOOKS` と `sameBook` で比べる）
- Modify: `src/components/BookshelfTab.tsx:272-280`（ログインしているときの候補への残し方）
- Test: `src/test/dbWrites.test.ts`、`src/test/bookshelfSuggest.test.tsx`

**Interfaces:**
- Consumes: Task 5 の関数の名前と返事、Task 1 の `sameBook`
- Produces: `registerSuggestBook(book: Omit<SuggestBookDB, 'id'>): Promise<void>` — `await supabase.functions.invoke('register-suggest-book', { body })`。エラー（関数がない・つながらない・400 以外の失敗）なら `addSuggestBook(book)` に切りかえる（プレビューで関数がまだないときのため）。400 なら何もしない

- やること: ログインしているときは、`isBuiltinBook` なら何もしない。そうでなければ `addToAdminBooksCache` のあと `registerSuggestBook(...).catch(() => {})`。ログインしていないときはいまのまま

- [ ] **Step 1: 失敗するテストを書く**
  - `registerSuggestBook` が `functions.invoke('register-suggest-book', { body: { title, author, publisher, totalPages, genre, isbn } })` を呼ぶ
  - `invoke` がエラーを返すと、`suggest_books` への insert（いまの `addSuggestBook`）に切りかわる
  - 本棚で、アプリの 86 冊と同じ本（「こころ」「夏目漱石」「岩波書店」）を登録しても `invoke` しない
- [ ] **Step 2: 失敗を確かめる** Run: `npx vitest run src/test/dbWrites.test.ts src/test/bookshelfSuggest.test.tsx` Expected: FAIL
- [ ] **Step 3: 実装する**
- [ ] **Step 4: 通ることを確かめる** 同じコマンド Expected: PASS
- [ ] **Step 5: コミット** `git commit -m "本を登録したとき、照らし合わせる関数を通して候補に残す（#234）"`

### Task 7: 表示・プライバシーポリシー・メモ

**Files:**
- Modify: `src/components/SettingsTab.tsx`（「法的情報」の中、プライバシーポリシーの下に、Global Constraints の文とライセンスへのリンク）
- Modify: `public/privacy.html`（第三者サービスに「国立国会図書館サーチ（本の候補を探すとき・本を登録したとき。タイトルの欄に入れた文字と著者名、登録する本の ISBN を送る）」と `https://ndlsearch.ndl.go.jp/help/api` を足す。「ゲストのデータは外に送らない」の文に、本の候補を探すときに入力した文字は国立国会図書館サーチへ送ることを書き足す。最終更新日を直す）
- Modify: `src/components/BookshelfTab.tsx` の `BOOKSHELF_HELP`（タイトルを入れると国立国会図書館サーチの本も出る、と 1 文）
- Modify: `CLAUDE.md`（「気をつけること」に 1 項目: 本の候補は NDL サーチも使う。問い合わせの決まり、関数 `register-suggest-book`、トリガーの service role の扱い、利用条件の表示の場所）
- Test: `src/test/SettingsTab.test.tsx`

- [ ] **Step 1: 失敗するテストを書く**: 設定の画面に「国立国会図書館サーチの API から取得した国立国会図書館蔵書」の文と、`https://creativecommons.org/licenses/by/4.0/deed.ja` へのリンクがある
- [ ] **Step 2: 失敗を確かめる** Run: `npx vitest run src/test/SettingsTab.test.tsx` Expected: FAIL
- [ ] **Step 3: 実装し、プライバシーポリシーと CLAUDE.md を直す**
- [ ] **Step 4: CI と同じ確認** Run: `npx tsc -b --noEmit && npm run lint && npm test && npm run build` Expected: すべて成功
- [ ] **Step 5: コミット** `git commit -m "国立国会図書館サーチの出どころの表示と、プライバシーポリシーを直す（#234）"`
