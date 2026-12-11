# 消した読書メモが戻ってこないようにする 手順書

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 読書メモを消すときは消した印を残し、送り直しで消したメモが戻らないようにする（Issue #242）

**Architecture:** `reading_notes` に `deleted_at` を足し、トリガーで「送り直し」は時刻を比べ、「つながっているときの保存」はいつも書き込む。アプリは消すときに印を入れ、読むときに印のある行を出さない。

**Tech Stack:** Supabase（PostgreSQL 16）、TypeScript、Vitest

**Spec:** `docs/superpowers/specs/2026-12-11-note-tombstone-design.md`

## Global Constraints
- マイグレーションは何度反映しても失敗しない形にし、元に戻す手順を書く
- 関数は `SET search_path = ''`、権限は `REVOKE ALL ... FROM PUBLIC, anon, authenticated`
- アカウント削除（`delete_user_account`）は行ごと消すまま変えない
- 本文の上限（20000 文字）・ページの上限（100000）はいままでどおり

## Review Focus
- 消した行に、つながっているときの保存（書いた時刻が空）で書き込むと、印が外れて本文が入る
- 送り直しで、端末で書いた時刻が消した時刻と同じときは書き込まない（消したまま）
- 消した行を、もう一度消しても `deleted_at` は最初の時刻のまま
- 送り直しで `deleted_at` を送らないと印が残ったままになるので、`noteToRow` は必ず `deleted_at: null` を送る
- 本を消すとき、その本のメモに印を入れ、本は行ごと消す（メモに印が入れられなければ本も消さない）

---

### Task 1: マイグレーション

**Files:**
- Create: `supabase/migrations/20261215000000_reading_notes_tombstone.sql`

**Interfaces:**
- Produces: 列 `reading_notes.deleted_at timestamptz`（空なら消していない）。行への書き込みのきまり:
  - 書いた時刻（`updated_at`）を空で送る → つながっているときの保存。いつも書き込み、消した印を外す
  - 書いた時刻を入れて送る → 送り直し。消した行には、書いた時刻 > `deleted_at` のときだけ書き込む。そうでなければ書き込まない
  - `deleted_at` に値を入れて送る（消していない行へ） → サーバーの時刻を入れ、本文を空・ページを空にする
  - 消した行に `deleted_at` を入れて送る → 何も変えない（最初の時刻のまま）

- [ ] **Step 1**: `reading_notes_set_timestamps()` を、上のきまりに合わせて書きかえる（比べるのは時刻を上書きする前）。`ADD COLUMN IF NOT EXISTS deleted_at` と、消していない行だけを引く `(user_id, book_id) WHERE deleted_at IS NULL` の索引を足す。元に戻す手順（印の付いた行を消す → 列を外す → 関数を前の形に戻す）をコメントに書く
- [ ] **Step 2**: 使い捨ての PostgreSQL 16 で、既存のマイグレーションのあとに反映し、Review Focus の 1〜3 と、送り直しで新しい時刻なら印が外れること、もう一度反映しても失敗しないことを確かめる
- [ ] **Step 3**: コミット

### Task 2: アプリ

**Files:**
- Modify: `src/lib/db.ts`（`noteToRow`・`getReadingNotes`・`saveReadingNote`・`deleteReadingNote`・`deleteBook`・`migrateLocalDataToSupabase`）
- Test: `src/test/dbWrites.test.ts`、`src/test/migrateLocalData.test.ts`

**Interfaces:**
- Consumes: Task 1 の書き込みのきまり

- [ ] **Step 1: 失敗するテストを書く**
  - `saveReadingNote` は `deleted_at: null`・`updated_at: null` で upsert する
  - `migrateLocalDataToSupabase` は端末の `updatedAt` をそのまま `updated_at` に入れ、`deleted_at: null` で upsert する
  - `getReadingNotes` は `deleted_at` が空の行だけを引く（`is('deleted_at', null)`）
  - `deleteReadingNote` は delete ではなく `update({ deleted_at: <時刻>, body: '' })` を自分の行に送る
  - `deleteBook` は、その本のメモに印を入れる update を送ってから本を消す。印が入れられなければ本を消さない
- [ ] **Step 2**: テストが失敗するのを確かめる
- [ ] **Step 3**: 直す
- [ ] **Step 4**: `npx tsc -b --noEmit` → `npm run lint` → `npm test` → `npm run build`
- [ ] **Step 5**: コミット
