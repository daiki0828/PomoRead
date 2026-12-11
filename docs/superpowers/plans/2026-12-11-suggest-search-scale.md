# 本の候補を増やしても重くならない探し方 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 本の候補をサーバーで探す形にし、よく選ばれる本をアプリに残し、その人が選んだ本を端末に覚え、約 1000 冊のデータを入れる（Issue #253）。

**Architecture:** 表 `suggest_books` に、アプリの `normalize` と同じそろえ方の SQL 関数で作る生成列と pg_trgm の索引を足し、関数 `search_suggest_books` で上位 15 件を返す。アプリはタイトル・著者・出版社の欄で「端末に覚えた本 → アプリに入っている本 → サーバー → 国立国会図書館サーチ」の順に下へ足す。登録の関数が「選ばれた回数」を数え、毎月の GitHub Actions がアプリに入れる本の一覧を作り直す PR を出す。

**Tech Stack:** React + Vite + TypeScript、Vitest、Supabase（PostgreSQL 15 + pg_trgm、Edge Function は Deno）、GitHub Actions

**Spec:** `docs/superpowers/specs/2026-12-11-suggest-search-scale-design.md`

## Global Constraints

- 候補の上限は合わせて 15 件（`SUGGEST_TOTAL_LIMIT`）。名前の欄は今の上限（`SUGGEST_LIMIT` 6・`SUGGEST_BOOK_LIMIT` 5）のまま
- サーバーをたずねるのは入力が 0.3 秒止まってから（`SERVER_DEBOUNCE_MS = 300`）。国立国会図書館サーチは今の 0.8 秒のまま
- あとから届いた候補は下に足すだけで、上の行は動かさない
- 端末に覚える本は最大 30 冊（`RECENT_PICKS_MAX = 30`）、`localStorage` の `pr_recent_picks`
- アプリに入れる本は約 300 冊（`BUNDLED_LIMIT = 300`）、毎月 1 回作り直す
- 選ばれた回数（`pick_count`）は数だけ。だれが選んだかは残さない
- サーバーで探す関数は、ログインした人だけが使える。返すのは承認済みと、自分が登録した承認待ち
- マイグレーションには元に戻す手順を書く。使い捨ての PostgreSQL 16（`/usr/lib/postgresql/16/bin`）で、流す・2 回流す・戻すを試す
- コミットは日本語。push の前に `npx tsc -b --noEmit` → `npm run lint` → `npm test` → `npm run build`

## Review Focus

1. 打つのが速いと、古い問い合わせの答えがあとから届いて一覧を上書きする → 新しい入力の答えだけを使う（Task 3 のテスト「古い答えは捨てる」）
2. アプリの `normalize` と SQL の `pr_normalize` の結果が食い違い、ひらがな・半角カナ・全角英数で打つと見つからない → 同じ例で両方を確かめる（Task 1 のテスト）
3. 通信がない・サーバーが答えないときに、一覧が「探しています」のまま消えない／エラーになる → 端末の候補だけ出し、何も言わない（Task 3）
4. 端末に覚えた本と、アプリに入っている本とサーバーの本が同じ本で 2 回出る → `sameBook` で 1 度だけ（Task 4）
5. アプリに入っている本を登録しても回数が数えられない（今はアプリの本を関数に送っていない）→ 送るが、関数が使えないときに候補へ重ねて入れない（Task 5）

---

### Task 1: データベースで探すしくみ（マイグレーション）

**Files:**
- Create: `supabase/migrations/20261219000000_suggest_books_search.sql`
- Create: `src/test/fixtures/normalizeCases.json`
- Test: `src/test/normalizeCases.test.ts`
- Create: `scripts/check-normalize-sql.sh`（使い捨ての PostgreSQL で SQL 側を確かめる。CI では動かさない）

**Interfaces:**
- Produces: SQL 関数 `public.pr_normalize(text) RETURNS text IMMUTABLE`、列 `title_key`・`author_key`・`publisher_key`（生成列）、`pick_count INTEGER NOT NULL DEFAULT 0`、`featured BOOLEAN NOT NULL DEFAULT false`
- Produces: `public.search_suggest_books(q text, field text DEFAULT 'title', author_filter text DEFAULT '', publisher_filter text DEFAULT '', lim int DEFAULT 15) RETURNS SETOF public.suggest_books`（SECURITY INVOKER。RLS で見え方を決める。`anon` からは EXECUTE を外す）
- Produces: `public.bump_suggest_pick(p_id uuid) RETURNS void`（SECURITY DEFINER、`service_role` だけ実行できる）

- [ ] **Step 1: 例の表とテストを書く。** `normalizeCases.json` は `[{ "in": "...", "out": "..." }]` を 20 件以上（全角英数「ＡＢＣ１２３」→「abc123」、半角カナ濁点「ｶﾞｷﾞ」→「がぎ」、カタカナ→ひらがな、ヴァ→ば、括弧・中点・全角空白を除く、！？→!?、〜→~、大文字→小文字、「ノルウェイの森 上」→「のるうぇいのもりじょう」ではなく「のるうぇいのもり上」）。`normalizeCases.test.ts` は各例で `normalize(in) === out` を確かめる
- [ ] **Step 2:** `npx vitest run src/test/normalizeCases.test.ts` → 例の書き間違いだけ直し、PASS（JS 側は今のまま正しい前提。食い違えば例を直す）
- [ ] **Step 3: マイグレーションを書く。** `CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA extensions`。`pr_normalize` は `translate`（全角英数→半角、カタカナ→ひらがな、半角カナ→全角）・`replace`（濁点・半濁点の組、ヴ行）・`regexp_replace`（括弧・空白・中点を除く）・`lower` で、`src/suggestBooks.ts` の `normalize`（`supabase/functions/_shared/ndlBook.ts`）と同じ順で書く。生成列は `title_key = pr_normalize(title) || ' ' || pr_normalize(coalesce(title_reading,''))`、`author_key` も同様、`publisher_key = pr_normalize(publisher)`。3 つに `gin (… extensions.gin_trgm_ops)`。`search_suggest_books` は `pr_normalize(q)` を各 `*_key` に `LIKE '%'||q||'%'` で当て、`author_filter`・`publisher_filter` があればその列でもしぼる。並び順は「先頭一致（`title_key LIKE q||'%'`）→ `pick_count` 多い順 → `featured` → `length(title)` 短い順」、`LIMIT least(lim, 15)`。`q` が空なら空を返す。元に戻す手順（関数・列・索引を消す）をコメントで書く
- [ ] **Step 4: `scripts/check-normalize-sql.sh` を書き、使い捨ての PostgreSQL で流す。** 今のマイグレーションをすべて流してから、`normalizeCases.json` の全例で `pr_normalize(in) = out` を確かめ、`search_suggest_books('はかせ')` が「博士の愛した数式」を返すこと（読みあり）、2 回流しても失敗しないこと、戻す手順で元の列だけになることを確かめる
  Expected: 全例一致、検索・2 回・戻すがすべて成功
- [ ] **Step 5: コミット**

### Task 2: サーバーで探すアプリ側の関数

**Files:**
- Modify: `src/lib/db.ts`（`getSuggestBooks` の近く）
- Create: `src/lib/suggestServerClient.ts`
- Test: `src/test/suggestServerClient.test.ts`

**Interfaces:**
- Consumes: Task 1 の `search_suggest_books`
- Produces: `searchSuggestBooksServer(q: string, field: 'title' | 'author' | 'publisher', filter: BookFilter, signal?: AbortSignal): Promise<SuggestBookDB[]>`（`db.ts`。失敗は `[]`）
- Produces: `fetchServerSuggestions(q, field, filter, signal): Promise<SuggestBookDB[]>`（`suggestServerClient.ts`。同じ条件の答えをアプリを開いている間覚える。上限 200 件、古いものから捨てる）、`SERVER_DEBOUNCE_MS = 300`、`SERVER_MIN_CHARS = 1`、`resetServerClientForTest()`

- [ ] **Step 1: 失敗するテスト。** `supabase.rpc` の偽物で、(a) `search_suggest_books` に `{ q, field, author_filter, publisher_filter, lim: 15 }` を送る、(b) 行を `SuggestBookDB` に直す（`getSuggestBooks` と同じ形）、(c) エラーなら `[]`、(d) 同じ条件の 2 回目は rpc を呼ばない、(e) 201 種類たずねると最初の答えを忘れる、(f) 中断（`signal`）されたら覚えない
- [ ] **Step 2:** `npx vitest run src/test/suggestServerClient.test.ts` → FAIL（関数がない）
- [ ] **Step 3:** 実装。行の変換は `getSuggestBooks` と共通の `rowToSuggestBook(row)` に切り出す
- [ ] **Step 4:** テスト PASS、`src/test/dbWrites.test.ts` も PASS
- [ ] **Step 5: コミット**

### Task 3: サーバーで探すフック

**Files:**
- Create: `src/hooks/useServerSuggest.ts`
- Test: `src/test/useServerSuggest.test.tsx`

**Interfaces:**
- Consumes: Task 2 の `fetchServerSuggestions`・`SERVER_DEBOUNCE_MS`
- Produces: `useServerSuggest(q: string, field: 'title' | 'author' | 'publisher', filter: BookFilter, enabled: boolean): { books: SuggestBookDB[]; loading: boolean }`（`useNdlSearch` と同じ作り。条件ごとのキーで、古い答えは使わない）

- [ ] **Step 1: 失敗するテスト。** 偽のタイマーで、(a) 0.3 秒たつまで問い合わせない、(b) 0.3 秒後に結果を返す、(c) 答えの前に入力が変わったら古い答えは捨てる（「古い答えは捨てる」）、(d) `enabled` が false・空文字なら問い合わせず `loading: false`、(e) 失敗（`[]`）なら `books: []`・`loading: false` で、エラーを投げない
- [ ] **Step 2:** FAIL を確かめる
- [ ] **Step 3:** 実装
- [ ] **Step 4:** PASS
- [ ] **Step 5: コミット**

### Task 4: 端末に覚える本と、端末の候補の並び

**Files:**
- Create: `src/lib/recentPicks.ts`
- Modify: `src/suggestBooks.ts`（`allSuggestBooks`、`setAdminBooksCache` の使い方）
- Modify: `src/lib/ndlSuggest.ts`（`mergeWithNdl` を、サーバーの本も足せる形に広げる）
- Test: `src/test/recentPicks.test.ts`、`src/test/searchSuggestions.test.ts`、`src/test/ndlSuggest.test.ts`

**Interfaces:**
- Produces: `getRecentPicks(): SuggestBook[]`、`rememberPick(book: SuggestBook): void`（先頭に入れ、`sameBook` で同じ本は前のものを消す、30 冊まで、`localStorage` が使えなければ何もしない）、`RECENT_PICKS_MAX = 30`
- Produces: `searchSuggestions` などの端末の候補は「端末に覚えた本 → アプリに入っている本 → 自分が登録した本（`pr_user_suggestions`）」の順
- Produces: `appendSuggestions(base: SuggestBook[], more: SuggestBook[], limit = SUGGEST_TOTAL_LIMIT): SuggestBook[]`（`ndlSuggest.ts`。`base` の順と中身はそのまま、`sameBook` で重ならない `more` を下に足す。`mergeWithNdl` は空欄を埋める今の動きのまま）

- [ ] **Step 1: 失敗するテスト。** `rememberPick` の順・重なり・30 冊・壊れた JSON；`searchSuggestions('こ')` で端末に覚えた本がアプリの本より先；`appendSuggestions` が上の行を動かさず重なりを除く
- [ ] **Step 2:** FAIL を確かめる
- [ ] **Step 3:** 実装。データベースの全件のキャッシュ（`_adminBooks`）は、管理の画面のためだけに残し、本棚の候補には使わない
- [ ] **Step 4:** PASS、ほかの候補のテストも PASS（変わった並びに合わせてテストの期待を直すときは、理由をコミットに書く）
- [ ] **Step 5: コミット**

### Task 5: 本棚の欄につなぐ・起動時の全件の読み込みをやめる・選ばれた回数

**Files:**
- Modify: `src/components/BookshelfTab.tsx`（`titleItems`・`authorItems`・`publisherItems`、`applySuggestion`、登録の処理）
- Modify: `src/App.tsx:146-152`（`getSuggestBooks()` を外す）
- Modify: `src/lib/db.ts`（`registerSuggestBook` の失敗時の扱い）
- Modify: `supabase/functions/_shared/suggestRegister.ts`、`supabase/functions/register-suggest-book/index.ts`
- Test: `src/test/bookshelfNdl.test.tsx`、`src/test/bookshelfRegister.test.tsx`、`supabase/functions/_shared/suggestRegister.test.ts`、新しく `src/test/bookshelfServerSuggest.test.tsx`

**Interfaces:**
- Consumes: Task 3 の `useServerSuggest`、Task 4 の `appendSuggestions`・`rememberPick`、Task 1 の `bump_suggest_pick`
- Produces: `decideRegistration` の `{ action: 'none' }` に、数える行の `pickedId?: string`（承認済みの同じ本があればその id）を足す

- [ ] **Step 1: 失敗するテスト。**
  - タイトルの欄: 端末の候補がすぐ出て、0.3 秒後にサーバーの本が下に足され、0.8 秒後に国立国会図書館サーチの本がさらに下に足される。上の行は動かない
  - 著者名・出版社の欄でも、サーバーの本が下に足される
  - サーバーが答えない（`[]`）ときは端末の候補だけで、「探しています」が残らない
  - 候補を選ぶと `rememberPick` され、次に同じ文字を打つといちばん上に出る
  - 本を登録すると `rememberPick` される。ログインしていれば、アプリに入っている本でも `registerSuggestBook` を呼ぶ。関数が使えないとき、アプリに入っている本は `addSuggestBook` で候補に入れない
  - アプリを開いたとき、`getSuggestBooks` を呼ばない（管理の画面を開いたときは呼ぶ）
  - `decideRegistration`: 承認済みの同じ本があれば `{ action: 'none', pickedId }`、承認待ち・非表示だけなら `pickedId` なし
- [ ] **Step 2:** FAIL を確かめる
- [ ] **Step 3:** 実装。関数は `pickedId` があれば `admin.rpc('bump_suggest_pick', { p_id })` を呼ぶ（失敗しても登録の結果は変えない）。`npx -y deno@2 check supabase/functions/register-suggest-book/index.ts`（`DENO_CERT=/root/.ccr/ca-bundle.crt`）が通る
- [ ] **Step 4:** PASS。390px の画面で、タイトルを打って端末→サーバー→国立国会図書館の順に足されるところを撮る（ライト・ダーク）
- [ ] **Step 5: コミット**

### Task 6: アプリに入れる本の一覧と、毎月の作り直し

**Files:**
- Create: `src/data/bundledBooks.json`（今の `SUGGEST_BOOKS` をそのまま移す）
- Modify: `src/suggestBooks.ts`（`SUGGEST_BOOKS` を JSON から作る）
- Modify: `scripts/build-suggest-readings.mjs`（`src/suggestBooks.ts` の正規表現ではなく JSON から読む）
- Create: `scripts/build-bundled-books.mjs`（入力: 管理 API の答えの JSON。出力: `bundledBooks.json`）
- Create: `.github/workflows/bundled-books.yml`
- Modify: `.github/workflows/ci.yml`・`pr-checks.yml`（`workflow_dispatch` を足す）
- Test: `src/test/buildBundledBooks.test.ts`

**Interfaces:**
- Produces: `buildBundledBooks(rows: Row[], limit = 300): BundledBook[]`（`scripts/build-bundled-books.mjs` から export。`pick_count` 多い順 → `featured` → 古い順。`status = 'approved'` だけ。ISBN・読みを残す）
- Produces: ワークフロー: 毎月 1 日（`CRON_TZ` なしの UTC で `17 3 1 * *`）と手動。管理 API（`supabase-keepalive.yml` と同じ `SUPABASE_ACCESS_TOKEN`・`PROJECT_REF`）で承認済みの行を取り、`build-bundled-books.mjs` → `build-suggest-readings.mjs` → 差分があればブランチ `bot/bundled-books-<年月>` に push してドラフトの PR（ラベル `setup`・マイルストーン 3）。`GITHUB_TOKEN` で作った PR では CI が自動で動かないので、同じワークフローから `gh workflow run ci.yml --ref <ブランチ>` と `pr-checks.yml` を起こす

- [ ] **Step 1: 失敗するテスト。** `buildBundledBooks` の並び・上限・承認待ちを除く・回数が同じなら `featured` が先
- [ ] **Step 2:** FAIL を確かめる
- [ ] **Step 3:** 実装。`SUGGEST_BOOKS` を JSON に移しても、`npm test` の候補のテストがすべてそのまま通ること
- [ ] **Step 4:** PASS。`node scripts/build-suggest-readings.mjs` で `src/data/suggestReadings.ts` が変わらないこと
- [ ] **Step 5: コミット**

### Task 7: 約 1000 冊を入れる（利用者が一覧を確かめてから）

**Files:**
- Create: `supabase/migrations/20261219010000_suggest_books_add_1000.sql`
- Modify: `src/data/bundledBooks.json`（約 300 冊にする）
- Modify: `scripts/suggest-reading-texts.json`、`src/data/suggestReadings.ts`（作り直し）

**Interfaces:**
- Consumes: Task 1 の `featured`、Task 6 の `bundledBooks.json`

- [ ] **Step 1:** 照らし合わせの結果（スクラッチの `books1000`）を #249 と同じ形の一覧ページにして、利用者に見てもらう。決めてもらうまで次に進まない
- [ ] **Step 2:** 決まった本の行を作る。読みはタイトルを国立国会図書館の読み、著者を辞書で作る。`featured` は、今の 89 冊と、利用者と決めた約 210 冊
- [ ] **Step 3:** マイグレーションを書く（`INSERT … ON CONFLICT DO NOTHING` 相当に、同じタイトル・著者・出版社の行は入れない。入れた行の id を印の列か別表に残し、元に戻す手順で消せるようにする）。使い捨ての PostgreSQL で、流す・2 回・戻すを試す
- [ ] **Step 4:** `bundledBooks.json` を `featured` の約 300 冊にし、読みの表を作り直す。`npm test` PASS
- [ ] **Step 5: コミット**

### Task 8: 仕上げ

**Files:**
- Modify: `CLAUDE.md`（「本の候補」の項目に、サーバーで探すこと、`pick_count`・`featured`、毎月の作り直しの PR、`pr_recent_picks` を書く）

- [ ] **Step 1:** CLAUDE.md を書く
- [ ] **Step 2:** `npx tsc -b --noEmit` → `npm run lint` → `npm test` → `npm run build` がすべて通る
- [ ] **Step 3: コミット**
