# 長い休憩・今日の目標・延長とスキップ Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** タイマーに、長い休憩・今日の目標（回数とお祝い）・「＋5分」・「休憩をとばす」を足し、新しい 3 つの設定をほかの端末ともそろえる。

**Architecture:** 設定は今の `pr_timer_durations`（`src/lib/timerSettings.ts`）と表 `user_settings` に 3 項目を足し、`settingsSync.ts` が今と同じくまとめて送る。タイマーは種類を `'focus' | 'break' | 'longBreak'` にし、「次の休憩が長いかどうか」と「この回で延長した分」を ref で持つ。目標のお祝いは、今の読了・連続日数のお祝い（`celebrations.ts`・`useCelebrations`・`CelebrationModal`・`drawCelebrationImage`）に 3 つ目の種類 `goal` として足す。

**Tech Stack:** React 19 + TypeScript、Vitest + Testing Library、Supabase（PostgreSQL 16）、Capacitor の LocalNotifications

**Spec:** `docs/superpowers/specs/2026-12-11-timer-flow-design.md`

## Global Constraints

- 長い休憩まで: なし（0）・2〜8 回、はじめは 4 回。長い休憩: 5〜60 分、はじめは 15 分。今日の目標: なし（0）・1〜20 回、はじめは なし
- 区切りの回数は「スタートしてから停止するまで」で数える。停止・長い休憩・長い休憩をとばしたときに数え直す。普通の休憩をとばしても数え方は変えない
- 延長は 5 分に決め打ち。記録する集中の長さに足した分を入れる。通知の予約も直す
- 休憩をとばしても、集中のあとのカードは閉じない
- 適用: 集中・休憩・長い休憩の長さが変わったら止めて最初から（今と同じ）。「今日の目標」と「長い休憩まで」だけなら止めない。「長い休憩まで」の新しい値は、いま数えている回数にもすぐ当てはめる
- 目標のお祝い: その日の回数が目標以上になった最初の記録で 1 回だけ（`pr_celebrated` に `goal:<日付>`）。設定の「お祝い」がオフなら出さない。画像と「共有する」を付ける
- 共有の文（決め打ち）: `今日の読書の目標（6 回）を達成しました #PomoRead #読書 #読書記録`（6 は目標の数）
- 表 `user_settings` の新しい列に既定値は入れない。null は「サーバーにまだ値がない」。なしは 0
- コミットは日本語。最後に `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` と `Claude-Session: https://claude.ai/code/session_019ueXVor3fz7mirZ6nUWf2M`
- push の前に `npx tsc -b --noEmit` → `npm run lint` → `npm test` → `npm run build`

## Review Focus

1. 裏にいる間に集中と長い休憩まで終わっていた: 集中は 1 回だけ記録し、戻った時刻から次の集中（PR #102 と同じ）。長い休憩の長さで判定する → Task 5 のテスト「裏から戻ったとき、長い休憩まで終わっていても集中は 1 回だけ記録する」
2. 延長してから裏に回った: 通知は延長後の終わりと、そのあとの（長い）休憩の終わりに来る → Task 5「＋5分で、終わりの時刻と通知の予約が 5 分のびる」
3. 古いアプリが作った行（新しい列が null）: ログインしても端末の値を既定で上書きせず、端末の値を送って埋める → Task 2「新しい列が空なら、端末の値を送る」
4. 目標をあとから今日の回数より下げた: 次の記録で 1 回だけお祝い。同じ日にもう出ない → Task 4「目標を下げたあとの次の記録で 1 回だけ」
5. 動いている間に目標だけを変えて適用: タイマーは止まらない → Task 5「目標と長い休憩までだけの変更では止まらない」

---

### Task 1: 表 user_settings に 3 つの列を足す

**Files:**
- Create: `supabase/migrations/20261216000000_user_settings_timer_flow.sql`
- Modify: `src/lib/db.ts:332-362`
- Test: `src/test/dbWrites.test.ts`（`端末をまたいでそろえる設定（user_settings）` の describe）

**Interfaces:**
- Produces:
  - `RemoteSettings` に `longBreakEvery: number | null; longBreakMin: number | null; dailyGoal: number | null`
  - `SettingsPatch` に `longBreakEvery?: number; longBreakMin?: number; dailyGoal?: number`
  - 列名 `long_break_every`・`long_break_min`・`daily_goal`

- [ ] **Step 1: テストを書く**（今の describe に足す）
  - 「新しい 3 つの列も読む」: `rows = { user_settings: [{ celebrate: true, focus_min: 25, break_min: 5, long_break_every: 0, long_break_min: 20, daily_goal: 6 }] }` → `getUserSettings` が `{ ..., longBreakEvery: 0, longBreakMin: 20, dailyGoal: 6 }`。select の文字列に 3 列が入る
  - 「古い行（新しい列が null）は null のまま返す」: 3 つとも `null`
  - 「渡した新しい項目だけを送る」: `saveUserSettings('u', { dailyGoal: 3 })` の upsert の行に `daily_goal: 3` があり、`long_break_every` のキーはない

- [ ] **Step 2: 失敗を確かめる**

Run: `npx vitest run src/test/dbWrites.test.ts`
Expected: 新しい 3 つが FAIL

- [ ] **Step 3: マイグレーションを書く**（`20261212000000_user_settings_timer.sql` と同じ形）
  - `ADD COLUMN IF NOT EXISTS` で 3 列（SMALLINT、既定値なし）
  - CHECK: `long_break_every IS NULL OR long_break_every = 0 OR long_break_every BETWEEN 2 AND 8`、`long_break_min IS NULL OR long_break_min BETWEEN 5 AND 60`、`daily_goal IS NULL OR daily_goal BETWEEN 0 AND 20`（それぞれ `DROP CONSTRAINT IF EXISTS` してから足す）
  - `GRANT INSERT (...)`・`GRANT UPDATE (...)` を `authenticated` に
  - 先頭のコメントに元に戻す手順（DROP COLUMN 3 つ・アプリも前の版に戻す・`supabase migration repair --status reverted 20261216000000`）

- [ ] **Step 4: `db.ts` を直す**（select・行の型・戻り値・patch の写し）

- [ ] **Step 5: テストが通るのを確かめる**

Run: `npx vitest run src/test/dbWrites.test.ts`
Expected: PASS

- [ ] **Step 6: 使い捨ての PostgreSQL で確かめる**（`scratchpad/pg4` の setup を使い、マイグレーションを 2 回入れる）
  - 範囲外（`long_break_every = 1`・`9`、`long_break_min = 4`・`61`、`daily_goal = 21`）が CHECK で失敗、境界と 0・null が通る
  - `authenticated` で 3 列を insert・update できる
  - 元に戻す手順を流したあと、今の列だけの upsert が通る

Expected: すべて期待どおり

- [ ] **Step 7: コミット**（`表 user_settings に長い休憩・今日の目標の列を足す（#224）`）

### Task 2: 端末に覚える設定と、サーバーとのそろえ方

**Files:**
- Modify: `src/lib/timerSettings.ts`、`src/lib/settingsSync.ts`
- Test: `src/test/timerSettings.test.ts`、`src/test/settingsSync.test.ts`

**Interfaces:**
- Consumes: Task 1 の `RemoteSettings`・`SettingsPatch`
- Produces（`timerSettings.ts`）:
  - `TimerDurations` に `longBreakEvery: number; longBreakMin: number; dailyGoal: number` を足す（名前は変えない。使っている所が多いため）
  - `DEFAULT_DURATIONS = { focusMin: 25, breakMin: 5, longBreakEvery: 4, longBreakMin: 15, dailyGoal: 0 }`
  - `isValidLongBreakEvery(n: unknown): n is number`（0 または 2〜8）、`isValidLongBreakMin`（5〜60）、`isValidDailyGoal`（0〜20）、`clampLongBreakMin(n: number): number`
  - `loadTimerDurations()` は 5 項目を、壊れた項目だけ既定に戻して返す

- [ ] **Step 1: テストを書く**
  - timerSettings: 「何も保存していなければ 4 回・15 分・目標なし」、「古い保存（2 項目だけ）でも、新しい 3 項目は既定で読める」、「範囲の外（`longBreakEvery: 1`、`longBreakMin: 61`、`dailyGoal: 21`）はその項目だけ既定」
  - settingsSync:
    - 「サーバーに新しい 3 つがあれば、端末もそれにする」（remote に `longBreakEvery: 0, longBreakMin: 20, dailyGoal: 6`）
    - 「新しい列が空なら、端末の値を送る」: remote が `focusMin: 40, breakMin: 10` と新しい 3 つが null、端末は `dailyGoal: 3` → 端末は 40・10 になり、`dailyGoal: 3` のまま。`saveUserSettings` に 5 項目と celebrate がまとめて送られる
    - 「長さを変えると 6 項目まとめて送る」（今の「3 つまとめて」のテストを 6 項目に直す）

- [ ] **Step 2: 失敗を確かめる**

Run: `npx vitest run src/test/timerSettings.test.ts src/test/settingsSync.test.ts`
Expected: 新しいテストが FAIL

- [ ] **Step 3: 作る**
  - `push` は `loadTimerDurations()` の 5 項目を全部送る
  - `syncSettingsOnLogin`: サーバーの各項目のうち正しいものだけを端末の値に重ねて `setTimerDurations` し、どれか 1 つでも空・範囲外なら `push`

- [ ] **Step 4: 通るのを確かめる**（同じコマンド、Expected: PASS）

- [ ] **Step 5: コミット**（`長い休憩・今日の目標の設定を端末に覚え、サーバーとそろえる（#224）`）

### Task 3: 長い休憩の通知

**Files:**
- Modify: `src/lib/timerNotify.ts`
- Test: `src/test/timerNotify.test.ts`

**Interfaces:**
- Produces:
  - `export type TimerPhase = 'focus' | 'break' | 'longBreak'`
  - `MESSAGES.longBreak = { title: '長い休憩が終わりました', body: '次の集中を始めましょう。' }`
  - `scheduleTimerNotification(endingPhase: TimerPhase, endAt: number, followingBreakEndAt?: number, followingBreak: 'break' | 'longBreak' = 'break')`: そのあとの休憩の通知の文を `followingBreak` で選ぶ
  - `showTimerNotificationIfHidden('longBreak')` も長い休憩の文を出す

- [ ] **Step 1: テストを書く**: 「集中の終わりと、そのあとの長い休憩の終わりを予約する」→ 2 つ目の通知の title が `長い休憩が終わりました`。「長い休憩の終わりを予約する」→ `scheduleTimerNotification('longBreak', t)` の title が同じ
- [ ] **Step 2: 失敗を確かめる**（`npx vitest run src/test/timerNotify.test.ts`、FAIL）
- [ ] **Step 3: 作る**
- [ ] **Step 4: 通るのを確かめる**（PASS）
- [ ] **Step 5: コミット**（`長い休憩の終わりを通知で知らせる（#224）`）

### Task 4: 今日の目標のお祝い

**Files:**
- Modify: `src/lib/celebrations.ts`、`src/hooks/useCelebrations.ts`、`src/components/CelebrationModal.tsx`、`src/lib/shareImage.ts`（`drawCelebrationImage`）
- Test: `src/test/celebrations.test.ts`、`src/test/CelebrationModal.test.tsx`

**Interfaces:**
- Consumes: Task 2 の `loadTimerDurations().dailyGoal`
- Produces:
  - `Celebration` に `| { kind: 'goal'; date: string; goal: number; count: number; totalMin: number }`（`count`・`totalMin` はその日の回数と分の合計）
  - `keyOf` は `goal:${date}`
  - `goalCelebration(sessionsBefore: Session[], newSession: Session, goal: number): Celebration | null`: お祝いがオフ・`goal <= 0`・その日の回数（newSession を含む）が `goal` 未満・その日すでに出した、のどれかなら null
  - `celebrationText` の goal: `今日の読書の目標（${goal} 回）を達成しました #PomoRead #読書 #読書記録`
  - `useCelebrations().sessionAdded` は連続日数のあとに `goalCelebration(before, session, loadTimerDurations().dailyGoal)` も並べる

- [ ] **Step 1: テストを書く**
  - celebrations:
    - 「目標 3 で、その日の 3 回目の記録でお祝い。count 3・totalMin は合計」
    - 「2 回目ではお祝いなし、4 回目でもなし（その日はもう出した）」
    - 「目標を下げたあとの次の記録で 1 回だけ」: その日 5 回の記録があり目標 3 → 6 回目でお祝い（count 6）、7 回目はなし
    - 「次の日は、また出る」
    - 「目標なし（0）・お祝いオフなら null」
    - 「共有の文」: `celebrationText({ kind: 'goal', date: '2026-12-11', goal: 6, count: 6, totalMin: 150 })` が `今日の読書の目標（6 回）を達成しました #PomoRead #読書 #読書記録`
  - CelebrationModal: 「goal のお祝い: 『今日の目標を達成しました』と、回数（今日 6 回・目標 6 回）が出て、共有できる」
- [ ] **Step 2: 失敗を確かめる**（`npx vitest run src/test/celebrations.test.ts src/test/CelebrationModal.test.tsx`、FAIL）
- [ ] **Step 3: 作る**
  - 画面: 題 `今日の目標を達成しました`、本文 `今日 ${count} 回集中しました`、小さく `目標 ${goal} 回・${formatMinutes(totalMin)}`。アイコンは `IconTarget`
  - 画像: 札 `今日の目標`、題 `今日の目標を達成`、紫のカードに大きく `${count}回`（ラベル `今日の集中`）、下の 2 つのカードは `[目標 ${goal}回, '今日の目標']`・`[formatMinutes(totalMin), '集中した時間']`。連続日数の画像と同じ配置
- [ ] **Step 4: 通るのを確かめる**（PASS）
- [ ] **Step 5: コミット**（`今日の目標を達成したときのお祝いを足す（#224）`）

### Task 5: タイマー（長い休憩・延長・スキップ・目標の表示・設定の欄）

**Files:**
- Modify: `src/components/TimerTab.tsx`、`src/index.css`（ボタンと札の見た目。今の `.phase-badge.break` にそろえる）
- Test: `src/test/TimerTab.test.tsx`

**Interfaces:**
- Consumes: Task 2 の `TimerDurations`（5 項目）・検証と丸めの関数・`onTimerDurationsChange`、Task 3 の `TimerPhase` と `scheduleTimerNotification(..., followingBreak)`
- Produces（中身の決めごと）:
  - `type Phase = TimerPhase`。札の文字 `集中`・`休憩`・`長い休憩`、円の色は休憩も長い休憩も `break` の色
  - 数え方は ref（`focusCountRef`）。集中が終わったら 1 足し、`longBreakEvery > 0 && count >= longBreakEvery` なら長い休憩にして 0 に戻す。`stopRun` で 0 に戻す
  - 延長した分は ref（`extraMinRef`）。集中を始めるとき 0、記録する `duration` は `focusMin + extraMinRef.current`
  - 種類ごとの長さを返す小さな関数を 1 つ作り、`totalMs`・裏から戻ったときの片付け・`finishPhase` で使う
  - `finishPhase(endedAt: number, opts?: { keepCard?: boolean })`。スキップは `finishPhase(Date.now(), { keepCard: true })`

- [ ] **Step 1: テストを書く**（今のファイルの、偽の時計を使う describe に足す。設定は `setTimerDurations` で入れる）
  - 長い休憩:
    - 「2 回ごと・長い休憩 15 分: 2 回目の集中のあとは『長い休憩』で 15:00」（1 回目のあとは「休憩」で 05:00）
    - 「集中の始まりで、そのあとが長い休憩なら、その終わりを長い休憩として予約する」: 2 回目の集中が始まったときの `scheduleTimerNotification` の 3 つ目の引数が集中の終わり＋15 分、4 つ目が `'longBreak'`
    - 「停止したら数え直す」: 1 回集中して停止、もう一度 1 回集中しても普通の休憩
    - 「なし（0）なら長い休憩にならない」
    - 「裏から戻ったとき、長い休憩まで終わっていても集中は 1 回だけ記録する」: 2 回目の集中の途中で 25＋15 分以上たってから戻る → 記録は 1 回増えるだけで、戻った時刻から 25:00 の集中
  - 延長:
    - 「集中中だけ『集中を5分延長』のボタンが出る」（休憩中・止まっているときは出ない）
    - 「＋5分で、終わりの時刻と通知の予約が 5 分のびる」: 10:00 に始めた集中で押すと、`scheduleTimerNotification('focus', 10:30, 10:35, 'break')`
    - 「延長した集中は、足した分も記録する」: 2 回押して終えると `duration` 35
  - スキップ:
    - 「休憩中だけ『休憩をとばす』が出て、押すとすぐ 25:00 の集中になる」
    - 「とばしてもカードは閉じない」
    - 「長い休憩をとばしたら数え直す」（2 回ごと: 2 回目のあとの長い休憩をとばし、次の集中のあとは普通の休憩）
  - 目標と設定:
    - 「目標があると『2 / 6』の形で出る。なしならいままでの数だけ」
    - 「目標と長い休憩までだけの変更では止まらない」: 動いている間に設定を開き、目標を 6 にして適用 → 一時停止のボタンが残り、残り時間も変わらない
    - 「長い休憩までを、いまの回数にすぐ当てはめる」: 4 回ごとで 2 回集中したあと、動いたまま 2 回ごとに変えて適用 → 次の集中のあとが長い休憩
    - 「長い休憩の長さを変えると、今と同じく止めて最初からにする」
- [ ] **Step 2: 失敗を確かめる**（`npx vitest run src/test/TimerTab.test.tsx`、新しいテストが FAIL）
- [ ] **Step 3: 作る**
  - ボタン: 集中中で動いているときに `＋5分`（`aria-label="集中を5分延長"`）、休憩・長い休憩で動いているときに `休憩をとばす`。並びは 一時停止・停止・（＋5分 か 休憩をとばす）・設定
  - 延長: `endAtRef` に 5 分を足し、`extraMinRef` に 5 を足し、残りの表示と通知の予約（集中の終わりと、そのあとの休憩の終わり）を直す
  - 設定の欄: 今の 2 つのあとに「長い休憩まで」（select: なし・2〜8 回）、「長い休憩（分）」（number 5〜60）、「今日の目標」（select: なし・1〜20 回）。開くときは今の値（ほかの端末から届いて停止を待つ値があればそれ）を入れる
  - 適用: 3 つの長さのどれかが変わったら今と同じく止める。変わっていなければ止めずに、目標と長い休憩までだけを変える。どちらも `changeTimerDurations` で 5 項目を覚える
  - ほかの端末から届いたとき（`onTimerDurationsChange`）: 目標と長い休憩まではすぐ使い、長さは今と同じく止まっているときだけすぐ使う（動いていれば停止を待つ）
  - 今日の目標: `dailyGoal > 0` なら「今日のセッション」の値を `${todaySessions} / ${dailyGoal}` にする
  - 使い方（`TIMER_HELP`）の「時間のカスタマイズ」の説明に、長い休憩・今日の目標・＋5分・休憩をとばすを書き足す
- [ ] **Step 4: 通るのを確かめる**（同じコマンド、PASS。そのあと `npm test` で全体も PASS）
- [ ] **Step 5: 画面を撮って確かめる**（ライトとダーク、集中中・休憩中・長い休憩・設定の欄。開発サーバーと Playwright で、scratchpad に保存）
- [ ] **Step 6: コミット**（`タイマーに長い休憩・＋5分・休憩をとばす・今日の目標を足す（#224）`）

### Task 6: 文書と、CI と同じ確認

**Files:**
- Modify: `CLAUDE.md`（「タイマーの長さ」の段落）

- [ ] **Step 1: CLAUDE.md を直す**: `pr_timer_durations` と表 `user_settings` に、長い休憩まで（`long_break_every`、0 はなし）・長い休憩の分（`long_break_min`）・今日の目標（`daily_goal`、0 はなし）も入ることと、目標のお祝いが `pr_celebrated` に `goal:<日付>` で覚えることを書き足す
- [ ] **Step 2: 確認**

Run: `npx tsc -b --noEmit && npm run lint && npm test && npm run build`
Expected: すべて成功

- [ ] **Step 3: コミット**（`CLAUDE.md に長い休憩・今日の目標の設定を書き足す（#224）`）
