# 国立国会図書館サーチの答えをサーバーに貯める Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 国立国会図書館サーチの答えをサーバーの表に 30 日貯め、ログインした利用者みんなで使い回す。

**Architecture:** 判断の部分は `_shared/ndlCache.ts` の純粋な関数にして Vitest で確かめる。Edge Function `ndl-search` は表と国立国会図書館をつなぐだけ。アプリは `fetchNdlBooks` に「サーバーで探す関数」を渡せるようにし、ログインしているときだけ渡す。

**Tech Stack:** React + Vite + Vitest、Supabase（PostgreSQL・Edge Functions / Deno）

**Spec:** docs/superpowers/specs/2026-12-11-ndl-server-cache-design.md

## Global Constraints
- 新しい答えとみなす長さ: 30 日。消す長さ: 90 日
- たずね直し: 429 のとき 2,000 ms あけて 3 回まで。全体 15,000 ms を過ぎるならたずね直さない。1 回の問い合わせは 6,000 ms で打ち切る
- タイトル 2〜100 文字（前後の空白を除く）、著者名 100 文字まで
- アプリが関数を待つ長さ: 18,000 ms
- 言葉の作り方はアプリの `cacheKey` と同じ `normalize(title)|normalize(author)`
- マイグレーションには元に戻す手順を書く

## Review Focus
- 関数が「混んでいる」と返したときに、アプリが直接もたずねて二重に負担をかけないこと（ndlClient のテスト）
- 古い答えしかないときに混んでいたら、古い答えを返すこと（ndlCache のテスト）
- RSS でない返事（止まっているときの案内の画面）を貯めないこと（ndlCache のテスト）
- 入力を速く変えたときに、取り消した問い合わせの答えで一覧が上書きされないこと（既存の useNdlSearch のテスト）
- ログインしていない利用者は、いままでどおり直接たずねること（useNdlSearch のテスト）

---

### Task 1: 表 `ndl_cache`
**Files:** Create `supabase/migrations/20261220000000_ndl_cache.sql`
- 列: `key text primary key`、`books jsonb not null`、`fetched_at timestamptz not null default now()`、`fetched_at` の索引
- RLS をオン、方針なし、`anon`・`authenticated` からすべての権限を外す
- 先頭のコメントに元に戻す手順（`drop table public.ndl_cache;`）
- 確かめ: 使い捨ての PostgreSQL で 2 回流して失敗しないこと、戻せること、authenticated で select が断られること

### Task 2: 判断の部分 `_shared/ndlCache.ts`
**Files:** Create `supabase/functions/_shared/ndlCache.ts`、Test `src/test/ndlCache.test.ts`
**Interfaces (Produces):**
- `validateNdlQuery(body: unknown): { title: string; author: string } | null`
- `ndlCacheKey(q): string`
- `isFresh(fetchedAt: string, now: number): boolean`
- `searchWithCache(q, deps: NdlCacheDeps): Promise<NdlServerResult>`
  - `NdlCacheDeps = { read(key): Promise<{ books: NdlBook[]; fetchedAt: string } | null>; write(key, books): Promise<void>; ask(q): Promise<{ status: number; text: string } | null>; sleep(ms): Promise<void>; now(): number }`
  - `NdlServerResult = { status: 'ok'; books: NdlBook[]; cached: boolean } | { status: 'busy' } | { status: 'failed' }`
- テスト: 新しい答えはたずねずに返す／ないときはたずねて貯める／RSS でない返事は貯めない／429 なら 2 秒あけて 3 回まで（合計 4 回）／15 秒を過ぎるならたずね直さない／混んでいて古い答えがあれば古い答え／つながらず古い答えもなければ failed／貯めるのに失敗しても答えは返す／入力の検証

### Task 3: Edge Function `ndl-search`
**Files:** Create `supabase/functions/ndl-search/index.ts`
- POST のみ。`Authorization` のトークンを `admin.auth.getUser` で確かめ、だめなら 401
- 入力は `validateNdlQuery`、だめなら 400
- `searchWithCache` に表の読み書き・`fetch(ndlSearchUrl(...), { signal: AbortSignal.timeout(6000) })` を渡す
- 2% の確率で 90 日より古い行を消す（失敗は無視）
- 確かめ: `deno check`

### Task 4: アプリから関数を使う
**Files:** Modify `src/lib/db.ts`、`src/lib/ndlClient.ts`、`src/hooks/useNdlSearch.ts`、`src/components/BookshelfTab.tsx`。Test `src/test/ndlClient.test.ts`、`src/test/useNdlSearch.test.tsx`、`src/test/dbWrites.test.ts`
**Interfaces:**
- `db.searchNdlViaServer(q: NdlQuery, signal?: AbortSignal): Promise<NdlResult | null>`（`invoke('ndl-search', { body, signal, timeout: 18000 })`。エラー・形の違う返事は null）
- `fetchNdlBooks(q, signal?, server?: (q, signal) => Promise<NdlResult | null>)`
  - server があれば、休み中でも先に server。ok は覚えて返す。busy はそのまま返す（直接はたずねない）。null・failed は直接たずねる形へ
- `useNdlSearch(title, author, enabled, viaServer = false)`: viaServer のときだけ `searchNdlViaServer` を渡す。key に viaServer を含める
- BookshelfTab は `loggedIn` を渡す

### Task 5: 仕上げ
- CLAUDE.md の国立国会図書館の段落に、サーバーの表と関数のことを書き足す
- CI と同じ確認（tsc → lint → test → build）と `deno check`
