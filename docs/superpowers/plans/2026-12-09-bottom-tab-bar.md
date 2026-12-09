# タブを画面の下に移す 実装の手順

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 上にあるタブを、画面の下に固定した帯（アイコン＋名前）に移す。管理者は 5 つ並ぶ。

**Architecture:** タブの帯を `App.tsx` から新しい部品 `TabBar` に切り出し、`<main>` の後ろに置いて、CSS で画面の下に固定する（`position: sticky; bottom: 0`。スクロールするのは `#root`）。チュートリアルは、設定のタブを指す目印だけを新しい並びに合わせる。カードは、照らす場所が画面の下に近いと上に出す作りが、すでにある。

**Tech Stack:** React + TypeScript + Vite、Vitest + Testing Library、CSS（`src/index.css`）

**Spec:** `docs/superpowers/specs/2026-12-09-bottom-tab-bar-design.md`

## Global Constraints

- 並びは左から「タイマー」「本棚」「統計」「（管理者のみ）管理」「設定」
- どの画面幅でも、アイコンの下に名前を出す
- タイマーが動いている間は、本棚と統計を押せない（`disabled`、薄く表示、`title="タイマー動作中は移動できません"`）
- 画面の切り替えに動きは付けない
- 管理のタブの未読の数（`.tab-badge`、`aria-label="未読のフィードバック N 件"`）は残す
- 帯は、iPhone の画面下の安全な余白（`env(safe-area-inset-bottom)`）に重ならない。帯の色は、その余白の下まで続ける
- 広い画面では、帯の中のボタンを真ん中に寄せ、広がりすぎないようにする（ボタンの並びの幅は最大 560px）

## Review Focus

- いちばん下までスクロールしたとき、最後の部分（設定の画面の下のほうのボタン、本棚のいちばん下の本）が帯に隠れない
- 文字入力でキーボードが出たときに、帯が入力欄の上にかぶさらない（`body` は `position: fixed` で、キーボードで高さが変わらない作り。iPhone の実機で確かめる）
- 画面の下から出る表示（トースト・モーダル）が帯の下に潜らない（帯の `z-index` はモーダルより低くする）
- 設定の画面から「チュートリアルをもう一度見る」で開いたとき、最後のステップの光の枠が設定のタブ（管理者でも設定）に合う
- タブの名前が長くても 5 つが 1 行に収まる（幅 320px の画面でも折り返さない）

---

### Task 1: タブの帯を部品 `TabBar` に切り出す

**Files:**
- Create: `src/components/TabBar.tsx`
- Modify: `src/App.tsx`（いまの `<nav className="tab-nav">…</nav>` を `TabBar` に置き換え、`<main>` の後ろに移す。`.tab-nav-right` はなくす）
- Test: `src/test/TabBar.test.tsx`

**Interfaces:**
- Produces: `export type Tab = 'timer' | 'bookshelf' | 'stats' | 'settings' | 'admin'`（`App.tsx` にすでに同じ型があれば、そちらを使う）
- Produces: `export default function TabBar(props: { tab: Tab; onChange: (tab: Tab) => void; timerRunning: boolean; isAdmin: boolean; feedbackUnread: number }): JSX.Element`
- 出す HTML: `<nav className="tab-nav">` の直下に `<button className="tab-btn …">` を並べる（間に別の要素を入れない）。選ばれているものに `active`、管理には `admin-tab-btn`、押せないものに `tab-btn-locked`。ボタンの中は アイコン（`size={22}`）と `<span className="tab-label">名前</span>`

- [ ] **Step 1: 失敗するテストを書く**（`src/test/TabBar.test.tsx`）
  - `一般の利用者には 4 つのタブが、タイマー・本棚・統計・設定の順に並ぶ`: `getAllByRole('button').map(b => b.textContent)` が `['タイマー','本棚','統計','設定']`
  - `管理者には 5 つ並び、管理は設定の前に来る`: `['タイマー','本棚','統計','管理','設定']`（`feedbackUnread=0`）
  - `タイマーが動いている間は、本棚と統計だけ押せない`: 本棚・統計が `toBeDisabled()`、タイマー・設定は押せる。本棚を押しても `onChange` が呼ばれない
  - `押したタブが onChange に渡る`: 統計を押すと `onChange` が `'stats'` で呼ばれる
  - `未読があると管理のタブに数が出る`: `feedbackUnread=3` で `getByLabelText('未読のフィードバック 3 件')`
  - `選ばれているタブに active が付く`: `tab='bookshelf'` で本棚のボタンが `toHaveClass('active')`

- [ ] **Step 2: 実行して失敗を確かめる**
  Run: `npx vitest run src/test/TabBar.test.tsx`
  Expected: FAIL（`TabBar` がない）

- [ ] **Step 3: `TabBar` を作り、`App.tsx` から使う**
  - いまの `App.tsx` のボタンの中身（アイコン、`disabled`、`title`、バッジ）をそのまま移す
  - `App.tsx` では `<TabBar tab={tab} onChange={setTab} timerRunning={timerRunning} isAdmin={role === 'admin'} feedbackUnread={feedbackUnread} />` を `</main>` の直後に置く。`.app-top` には `<header>` だけが残る

- [ ] **Step 4: 実行して通ることを確かめる**
  Run: `npx vitest run src/test/TabBar.test.tsx` → PASS。続けて `npx tsc -b --noEmit` と `npm test` も通る

- [ ] **Step 5: コミット**（`タブの帯を TabBar に切り出して、画面の下に置く`）

### Task 2: 帯を画面の下に固定する見た目

**Files:**
- Modify: `src/index.css`（`.tab-nav`・`.tab-btn` の指定と、768px・600px・480px の画面幅ごとの指定。`.tab-nav-right` は消す）

**Interfaces:**
- Consumes: Task 1 の HTML（`.tab-nav > .tab-btn > svg + .tab-label`）

- [ ] **Step 1: 帯の指定を書く**
  - `.tab-nav`: `position: sticky; bottom: 0; z-index: 100;`（`.app-top` と同じ。モーダルより低い）、背景は `var(--color-surface)`、上に 1px の線（`var(--color-border)`）、角丸なし、`display: flex; justify-content: center;`
  - 安全な余白の下まで色を続ける: `.tab-nav::after` で、帯の真下に高さ `env(safe-area-inset-bottom)` の同じ色の帯を置く（`body` が下の余白を空けているため、その分を埋める）
  - `.tab-btn`: 縦並び（`flex-direction: column; align-items: center; gap: 2px;`）、`flex: 1; max-width: 112px;`（5 つで 560px）、名前は `font-size: 0.68rem`、選ばれているものは文字とアイコンを `var(--accent)` にする（いまの紫の地の塗りはやめる）。押せないものは今と同じ `opacity: 0.35`
  - 600px 以下で名前を消している指定（`font-size: 0` など）を消し、どの幅でも名前を出す
  - `.app-main` の下の余白はそのまま（帯は sticky なので、中身は帯の上で終わる）
- [ ] **Step 2: 手元の画面で確かめる**
  `VITE_SUPABASE_URL=https://example.supabase.co VITE_SUPABASE_ANON_KEY=dummy npx vite --port 5199` で開き、Playwright で幅 320・390・820・1440px を撮る。
  確かめる点:
  - 帯が画面のいちばん下にある
  - 5 つ並べても 1 行に収まる（管理者の見た目は、手元では `TabBar` に `isAdmin` を渡したテスト用の画面か、開発者ツールで確かめる）
  - 本棚・設定をいちばん下までスクロールしたとき、最後の部分が帯の上に出ている
  - 暗い見た目（テーマ）でも帯の色が合っている
- [ ] **Step 3: `npm run lint` と `npm run build` が通る**
- [ ] **Step 4: コミット**（`タブの帯を画面の下に固定し、名前を出す`）

### Task 3: チュートリアルを新しい並びに合わせる

**Files:**
- Modify: `src/components/TutorialOverlay.tsx:73`（設定のステップの `selector`）
- Test: `src/test/tutorialPosition.test.tsx`（10〜11 行目のテスト用の HTML と、設定のステップを確かめるテスト）

**Interfaces:**
- Consumes: Task 1 の HTML（設定は常に `.tab-nav` の最後のボタン）

- [ ] **Step 1: 失敗するテストを書く**
  - テスト用の HTML を新しい並び（`<nav class="tab-nav">` の直下にボタン 4 つ、`.tab-nav-right` なし）に変える
  - `設定のステップでは、光の枠が設定のタブ（帯の最後のボタン）に合う`: 設定のステップまで進めて、`.tutorial-spotlight` の位置と大きさが、最後の `.tab-btn` の `getBoundingClientRect()` と同じ（既存のテストと同じ測り方。`getBoundingClientRect` はボタンごとに別の値を返すよう差し替える）
  - `管理者のときも、設定のステップは設定のタブに合う`: ボタン 5 つ（4 つ目が管理）でも同じ
  - `照らす場所が画面の下にあるとき、カードは光の枠の上に出る`: 設定のタブを `top = window.innerHeight - 60` にしたとき、`.tutorial-tooltip` の `style.bottom` が設定されていて、`style.top` は空
- [ ] **Step 2: 実行して失敗を確かめる**（`npx vitest run src/test/tutorialPosition.test.tsx`）
- [ ] **Step 3: 設定のステップの `selector` を `'.tab-nav > .tab-btn:last-child'` に変える**
- [ ] **Step 4: 実行して通ることを確かめる**。手元の画面でも、幅 390px と 1440px でチュートリアルを最後まで進め、光の枠が下のタブに合い、カードがタブの上に出ることを確かめる
- [ ] **Step 5: コミット**（`チュートリアルの光の枠を下のタブに合わせる`）

### Task 4: 仕上げの確認

- [ ] **Step 1: CI と同じ確認**: `npx tsc -b --noEmit` → `npm run lint` → `npm test` → `npm run build` がすべて通る
- [ ] **Step 2: 見た目の画像を、iPhone（390px）・iPad（820px）・パソコン（1440px）で撮り、PR の説明に載せる**
- [ ] **Step 3: push して、ドラフトの PR を作る**（ラベル `screen`・`design`・`spec-change`、マイルストーン 3）
