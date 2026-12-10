# タイマーの長さを覚える・動いている間は画面を消さない Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 集中・休憩の長さを端末とサーバー（ログイン時）に覚え、タイマーが動いている間は画面を消さない。

**Architecture:** 長さは `src/lib/timerSettings.ts` が端末に覚え、お祝いの同期（`celebrateSync.ts`）を広げた `src/lib/settingsSync.ts` が表 `user_settings` とそろえる。画面を消さないのは `src/lib/native.ts` の `setKeepAwake()` が窓口で、iPhone アプリは自前の Swift 部品、Web は Screen Wake Lock を使う。タイマーの画面は `useKeepAwake(running)` を呼ぶだけ。

**Tech Stack:** React + TypeScript + Vitest、Supabase（PostgreSQL・PostgREST）、Capacitor 9（Swift）

**Spec:** `docs/superpowers/specs/2026-12-10-timer-settings-design.md`

## Global Constraints

- 集中は 1〜90 分、休憩は 1〜30 分。既定は 25 分・5 分
- サーバーの新しい列 `focus_min`・`break_min` は null を許し、既定値を入れない（null＝サーバーにまだ値がない）
- 通信に失敗しても端末の値で動く。アプリを止めない
- 動いているタイマーの長さは、サーバーの値が届いても変えない
- 画面を消さないのは、タイマーが動いている間（集中も休憩も）。一時停止・停止で戻す。設定のオン・オフは端末ごと、既定はオン
- iOS の部品は外の部品を入れず、自前の Swift の部品で `UIApplication.shared.isIdleTimerDisabled` を切り替える
- 画面から `@capacitor/...` を直接読み込まない（`src/lib/native.ts` を通す）
- マイグレーションの先頭に元に戻す手順を書く
- コミットは日本語。末尾に `Co-Authored-By` と `Claude-Session` の 2 行

## Review Focus

1. 行がまだなく、お祝いだけの古い行がある人: 新しい列が null なので、端末の長さを送り、お祝いの値は上書きしない
2. 端末に壊れた値（文字列・範囲の外・片方だけ）が残っている: その項目だけ既定に戻し、もう片方は残す
3. 一時停止中にサーバーの長さが届く: 残り時間も円もそのまま。止めたあとに新しい長さになる
4. Web でタブを裏に回して戻る: タイマーが動いていれば Wake Lock をかけ直す。止まっていればかけない
5. 設定で画面を消さないをオフにした瞬間に、動いているタイマーの Wake Lock も外れる

---

### Task 1: 表に列を足し、設定をまとめて読み書きする

**Files:**
- Create: `supabase/migrations/20261212000000_user_settings_timer.sql`
- Modify: `src/lib/db.ts`（`getCelebrateSetting`・`saveCelebrateSetting` を置き換える）
- Test: `src/test/dbWrites.test.ts`

**Interfaces:**
- Produces:
  - `interface RemoteSettings { celebrate: boolean; focusMin: number | null; breakMin: number | null }`
  - `type SettingsPatch = { celebrate?: boolean; focusMin?: number; breakMin?: number }`
  - `getUserSettings(userId: string): Promise<RemoteSettings | null>`（行がなければ null。エラーは throw）
  - `saveUserSettings(userId: string, patch: SettingsPatch): Promise<void>`（upsert。送るのは `user_id`・`updated_at` と patch に入っている項目だけ。列名は `celebrate`・`focus_min`・`break_min`。エラーは throw）

- [ ] **Step 1: 失敗するテストを書く**（`dbWrites.test.ts` のいまの `user_settings` のテストを置き換える）
  - `getUserSettings` が行の `focus_min: null` を `focusMin: null` で返す・行がなければ null・エラーで throw
  - `saveUserSettings('u1', { focusMin: 30, breakMin: 10 })` の upsert の中身に `celebrate` が**入っていない**こと、`focus_min: 30`・`break_min: 10`・`onConflict: 'user_id'` であること
  - `saveUserSettings('u1', { celebrate: false })` に `focus_min` が入っていないこと
- [ ] **Step 2:** `npx vitest run src/test/dbWrites.test.ts` → 新しいテストが失敗する
- [ ] **Step 3:** マイグレーションを書く
  - `ADD COLUMN IF NOT EXISTS focus_min SMALLINT` と `break_min SMALLINT`。既定なし、null 可
  - CHECK 制約: `focus_min IS NULL OR focus_min BETWEEN 1 AND 90`、`break_min IS NULL OR break_min BETWEEN 1 AND 30`（名前付き。くり返し流せるよう `DROP CONSTRAINT IF EXISTS` してから足す）
  - `GRANT INSERT (focus_min, break_min)` と `GRANT UPDATE (focus_min, break_min)` を authenticated に
  - 先頭に元に戻す手順: `ALTER TABLE public.user_settings DROP COLUMN IF EXISTS focus_min, DROP COLUMN IF EXISTS break_min;`
- [ ] **Step 4:** `db.ts` に上の 2 つの関数を書き、古い 2 つを消す（呼んでいるのは `celebrateSync.ts` だけ。Task 3 で置き換えるので、この Task ではそちらも新しい関数に書き換えて型を通す）
- [ ] **Step 5:** `npx vitest run src/test/dbWrites.test.ts src/test/celebrateSync.test.ts` → 通る
- [ ] **Step 6:** 使い捨ての PostgreSQL 16（前回の `user_settings` の確認と同じ、Supabase に似せた役割）で、前のマイグレーション → 今回を流し、次を確かめる: 2 回流せる・範囲の外の値（0、91）が入らない・ほかの人の行を読めない・元に戻す手順で列が消える
- [ ] **Step 7:** コミット

### Task 2: 長さを端末に覚える

**Files:**
- Create: `src/lib/timerSettings.ts`
- Test: `src/test/timerSettings.test.ts`

**Interfaces:**
- Produces:
  - `interface TimerDurations { focusMin: number; breakMin: number }`
  - `DEFAULT_DURATIONS: TimerDurations = { focusMin: 25, breakMin: 5 }`
  - `clampFocus(n: number): number`（1〜90 に収め、整数にする）・`clampBreak(n: number): number`（1〜30）
  - `isValidFocus(n: unknown): n is number`・`isValidBreak(n: unknown): n is number`（整数で範囲内）
  - `loadTimerDurations(): TimerDurations`（`localStorage` の `pr_timer_durations` の JSON。読めない・壊れているときは項目ごとに既定へ）
  - `setTimerDurations(d: TimerDurations): void`（保存して、登録された関数に知らせる）
  - `onTimerDurationsChange(cb: (d: TimerDurations) => void): () => void`（登録を外す関数を返す）

- [ ] **Step 1: 失敗するテストを書く**
  - 何も保存していない → `{ focusMin: 25, breakMin: 5 }`
  - `setTimerDurations({ focusMin: 40, breakMin: 10 })` のあと `loadTimerDurations()` → 同じ値
  - 保存値が `'{"focusMin":"abc","breakMin":10}'` → `{ focusMin: 25, breakMin: 10 }`（Review Focus 2）
  - 保存値が `'{"focusMin":120,"breakMin":0}'` → 既定、`'not json'` → 既定
  - `localStorage.getItem` が throw しても既定を返す
  - `onTimerDurationsChange` の関数が `setTimerDurations` で呼ばれ、外したあとは呼ばれない
- [ ] **Step 2:** `npx vitest run src/test/timerSettings.test.ts` → 失敗
- [ ] **Step 3:** 実装（`localStorage` の読み書きは try/catch で包む。`celebrations.ts` の書き方に合わせる）
- [ ] **Step 4:** 同じコマンド → 通る
- [ ] **Step 5:** コミット

### Task 3: お祝いと長さをまとめてサーバーとそろえる

**Files:**
- Create: `src/lib/settingsSync.ts`（`celebrateSync.ts` を広げて置き換える）
- Delete: `src/lib/celebrateSync.ts`、`src/test/celebrateSync.test.ts`（中身は新しいテストへ移す）
- Modify: `src/auth/AuthContext.tsx`、`src/components/SettingsTab.tsx`、`src/test/auth.test.tsx`
- Test: `src/test/settingsSync.test.ts`

**Interfaces:**
- Consumes: Task 1 の `getUserSettings`・`saveUserSettings`、Task 2 の `loadTimerDurations`・`setTimerDurations`・`isValidFocus`・`isValidBreak`、いまの `isCelebrateEnabled`・`setCelebrateEnabled`
- Produces:
  - `syncSettingsOnLogin(userId: string): Promise<void>`
  - `forgetSettingsUser(): void`（ログアウトしたとき。いまの利用者を忘れる）
  - `changeCelebrate(on: boolean, userId: string | null): Promise<void>`（いまと同じ）
  - `changeTimerDurations(d: TimerDurations): Promise<void>`（端末に保存し、ログイン中ならサーバーへ。利用者は `syncSettingsOnLogin` で覚えた ID を使う。タイマーの画面にはログイン情報がないため）

決まり（お祝いでいまある決まりは、そのまま守る）:
- 送るときは、端末の値 3 つ（celebrate・focusMin・breakMin）をまとめて 1 回の `saveUserSettings` で送る。1 つずつ順番に送り、順番が来たときの端末の値を送る
- 送れなかった印は `pr_settings_dirty`（中身は利用者の ID）。古い `pr_celebrate_dirty` も同じ意味として読み、どちらかが同じ人なら送り直して、両方消す（設計者の判断: 1.1.0 までの端末に残る印を捨てないため）
- ログインしたときにサーバーを読む。行がない → 端末の値を送る。行がある → お祝いはサーバーの値に合わせる。長さは、両方が有効ならサーバーの値に合わせる（`setTimerDurations`）。どちらかが null または無効なら、端末の長さのままにして、まとめて送る（このときお祝いはサーバーの値に合わせたあとなので、上書きしない。Review Focus 1）
- 読んでいる間に端末で変えたら（お祝い・長さのどちらでも）、読んだ値で上書きしない

- [ ] **Step 1: 失敗するテストを書く**。`celebrateSync.test.ts` の 11 件を、関数名を変えて移す。足すもの:
  - サーバーが `{ celebrate: false, focusMin: 40, breakMin: 10 }` → 端末のお祝いがオフ、長さが 40・10
  - サーバーが `{ celebrate: false, focusMin: null, breakMin: null }`、端末の長さ 30・5 → 端末のお祝いがオフになり、`saveUserSettings` が `{ celebrate: false, focusMin: 30, breakMin: 5 }` で呼ばれる
  - ログイン後の `changeTimerDurations({ focusMin: 45, breakMin: 5 })` → 端末に保存され、サーバーへ 3 つまとめて送られる
  - `forgetSettingsUser()` のあとの `changeTimerDurations` → 端末にだけ保存し、サーバーへは送らない
  - 読んでいる間に `changeTimerDurations` → 読んだ長さで上書きしない
  - 古い印 `pr_celebrate_dirty` = 'u1' → `syncSettingsOnLogin('u1')` で送り直し、両方の印が消える
- [ ] **Step 2:** `npx vitest run src/test/settingsSync.test.ts` → 失敗
- [ ] **Step 3:** 実装し、`AuthContext.tsx` の 2 か所を `syncSettingsOnLogin` に、ログアウトで `setUser(null)` にする所で `forgetSettingsUser()` を呼ぶ。`SettingsTab.tsx` の import を変える。`auth.test.tsx` のモックと名前を変え、ログアウトで `forgetSettingsUser` が呼ばれるテストを 1 件足す
- [ ] **Step 4:** `npx vitest run src/test/settingsSync.test.ts src/test/auth.test.tsx src/test/SettingsTab.test.tsx` → 通る
- [ ] **Step 5:** コミット

### Task 4: タイマーの画面で、覚えた長さを使う

**Files:**
- Modify: `src/components/TimerTab.tsx`（76〜81 行の初期値、`applySettings`、`handleStop`）
- Test: `src/test/TimerTab.test.tsx`

**Interfaces:**
- Consumes: Task 2 の `loadTimerDurations`・`onTimerDurationsChange`、Task 3 の `changeTimerDurations`

決まり:
- 開いたときの `focusMin`・`breakMin`・残り時間は `loadTimerDurations()` から
- 「適用」で `void changeTimerDurations({ focusMin: newFocus, breakMin: newBreak })` も呼ぶ（いまの画面の動きはそのまま）
- `onTimerDurationsChange` で届いた値は、タイマーが**止まっている**（動いていない・一時停止でもない）ときだけすぐ使い、残り時間も新しい集中の長さにする。動いている・一時停止中なら覚えておき、「停止」を押したときに使う（Review Focus 3）

- [ ] **Step 1: 失敗するテストを書く**
  - 端末に `{ focusMin: 40, breakMin: 10 }` を保存してから描画 → `40:00` が出る
  - 歯車で 30 分にして「適用」→ `changeTimerDurations` が `{ focusMin: 30, breakMin: 5 }` で呼ばれる（`settingsSync` はモック）
  - 止まっているときに `setTimerDurations({ focusMin: 50, breakMin: 5 })` → `50:00` になる
  - 一時停止中に `setTimerDurations({ focusMin: 50, breakMin: 5 })` → 表示は変わらない。「停止」を押すと `50:00`
- [ ] **Step 2:** `npx vitest run src/test/TimerTab.test.tsx` → 新しいテストが失敗
- [ ] **Step 3:** 実装
- [ ] **Step 4:** 同じコマンド → すべて通る
- [ ] **Step 5:** コミット

### Task 5: 動いている間は画面を消さない

**Files:**
- Create: `ios/App/App/KeepAwakePlugin.swift`、`src/lib/keepAwake.ts`、`src/hooks/useKeepAwake.ts`
- Modify: `ios/App/App/PomoBridgeViewController.swift`（44 行の隣で `registerPluginInstance(KeepAwakePlugin())`）、`ios/App/App.xcodeproj/project.pbxproj`（`NativeTabBarPlugin.swift` と同じ 4 か所に足す）、`src/lib/native.ts`、`src/components/TimerTab.tsx`、`src/components/SettingsTab.tsx`
- Test: `src/test/keepAwake.test.ts`、`src/test/keepAwakeSwift.test.ts`、`src/test/TimerTab.test.tsx`、`src/test/SettingsTab.test.tsx`

**Interfaces:**
- Produces:
  - Swift: `@objc(KeepAwakePlugin)`、`identifier = "KeepAwakePlugin"`、`jsName = "KeepAwake"`、メソッド `set`（引数 `{ on: Bool }`。メインスレッドで `UIApplication.shared.isIdleTimerDisabled = on`）
  - `src/lib/native.ts`: `setKeepAwake(on: boolean): Promise<void>`（アプリは `registerPlugin('KeepAwake').set({ on })`、Web は `navigator.wakeLock`。どちらも失敗を握りつぶす）
  - `src/lib/keepAwake.ts`: `isKeepAwakeEnabled(): boolean`（`localStorage` の `pr_keep_awake`。`'0'` のときだけオフ）・`setKeepAwakeEnabled(on: boolean): void`・`onKeepAwakeEnabledChange(cb: (on: boolean) => void): () => void`
  - `src/hooks/useKeepAwake.ts`: `useKeepAwake(active: boolean): void`（`active && isKeepAwakeEnabled()` を `setKeepAwake` に渡す。設定の変更でも渡し直す。外れるときは `false`）

Web の決まり: 取った `WakeLockSentinel` を覚え、オフで `release()`。`document` の `visibilitychange` で見える状態に戻ったとき、オンのはずなら取り直す（Review Focus 4）。`navigator.wakeLock` がなければ何もしない。

- [ ] **Step 1: 失敗するテストを書く**
  - `keepAwakeSwift.test.ts`: Swift のファイルに `jsName = "KeepAwake"`・`isIdleTimerDisabled`・`DispatchQueue.main` があり、`PomoBridgeViewController.swift` が `KeepAwakePlugin()` を登録し、`project.pbxproj` に `KeepAwakePlugin.swift` が 4 回出る（`nativeTabBarSwift.test.ts` と同じ書き方）
  - `keepAwake.test.ts`（Web、`navigator.wakeLock` を偽物にする）: `setKeepAwake(true)` で `request('screen')` が 1 回、`setKeepAwake(false)` で `release()`。オンのまま `visibilitychange`（`visible`）で取り直す。オフのあとは取り直さない。`wakeLock` がなくても throw しない。`isKeepAwakeEnabled()` の既定は true、`setKeepAwakeEnabled(false)` で false
  - `TimerTab.test.tsx`（`native` のモックに `setKeepAwake` を足す）: スタートで `setKeepAwake(true)`、一時停止で `setKeepAwake(false)`
  - `SettingsTab.test.tsx`: スイッチ「タイマーが動いている間は画面を消さない」が既定でオン、切るとオフが保存される。動いている間にオフにすると `setKeepAwake(false)` になること（Review Focus 5）は `useKeepAwake` のテストで確かめる（`src/test/keepAwake.test.ts` に `renderHook` で 1 件）
- [ ] **Step 2:** `npx vitest run src/test/keepAwake.test.ts src/test/keepAwakeSwift.test.ts src/test/TimerTab.test.tsx src/test/SettingsTab.test.tsx` → 失敗
- [ ] **Step 3:** 実装。設定の画面は「お祝い」の次に「タイマー」の区切りを足し、いまのお祝いのスイッチと同じ形で、説明は「机に置いて読むときに、残り時間が見えるようにします」
- [ ] **Step 4:** 同じコマンド → 通る
- [ ] **Step 5:** `npx -y -p node@24 node node_modules/@capacitor/cli/bin/capacitor sync ios` が通ること（部品の一覧に変化がないことも確かめる）
- [ ] **Step 6:** コミット

### Task 6: 仕上げ

- [ ] CI と同じ確認: `npx tsc -b --noEmit` → `npm run lint` → `npm test` → `npm run build`
- [ ] CLAUDE.md の「気をつけること」に 1 行: タイマーの長さは `pr_timer_durations` と表 `user_settings` に覚え、`settingsSync.ts` がそろえる。画面を消さないのは `pr_keep_awake`（端末ごと）
- [ ] コミット・push・ドラフトの PR（ラベル `feature`・`screen`、マイルストーン 3）。データベースを触るので `database-reviewer`、画面を触るので `react-reviewer` も最後のレビューで動かす
