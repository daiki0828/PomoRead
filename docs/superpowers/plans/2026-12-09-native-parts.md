# iPhone アプリの iOS の部品（振動・確認・共有・ステータスバー） 実装計画

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** iPhone アプリに、振動・本の削除の確認・SNS への共有（ふり返りとお祝い）・ステータスバーの色合わせを入れる。

**Architecture:** Capacitor の公式の部品を `src/lib/native.ts` の小さな関数で包み、iPhone と Web の出し分けをそこにまとめる。共有の数字の計算・お祝いの判定は、画面から切り離した純粋な関数（`src/lib/shareStats.ts`・`src/lib/celebrations.ts`）にしてテストする。画像は canvas で描く。

**Tech Stack:** React + TypeScript + Vitest、Capacitor 9（`@capacitor/haptics`・`@capacitor/dialog`・`@capacitor/share`・`@capacitor/filesystem`・`@capacitor/status-bar`）

**Spec:** `docs/superpowers/specs/2026-12-09-native-parts-design.md`

## Global Constraints

- 取りかかるのは PR #176（Capacitor 9）が master に入ったあと。ブランチはその時点の master から作る。部品は Capacitor 9 に合う版（`^9`）
- iOS の部品を使うのは `Capacitor.isNativePlatform()` が `true` のときだけ。部品の呼び出しが失敗しても、アプリの動きは止めない（`catch` して何もしない、または Web の動きに戻す）
- 本の削除の確認は、iPhone でも Web でもアプリの `ConfirmDialog`（`danger`）
- 共有の期間は「今日」（`toLocalDate()`）と「一週間」（6 日前から今日までの 7 日）。画像に期間の日付を書く（例 `12/3〜12/9`）
- 画像は 1080 × 1350 ピクセル。色はアプリの紫。絵文字は使わない
- 投稿の文: `<ひとこと> #PomoRead https://pomoread.com`
- 節目の日数: 7・30・100・365
- 端末に覚える名前: お祝いの設定 `pr_celebrate`（`'off'` のときだけオフ）、出したお祝い `pr_celebrated`（JSON）
- `supabase` の問い合わせは `await` する。「今日」は `toLocalDate()`（CLAUDE.md）
- push の前に `npx tsc -b --noEmit` → `npm run lint` → `npm test` → `npm run build`

## Review Focus

1. **お祝いの画面が開いている間に、もう 1 つお祝いが起きる**（読了にした直後に節目の集中が終わる）→ 2 つ目は 1 つ目を閉じたあとに出す。片方が消えない（Task 5 のテスト）
2. **`localStorage` が壊れている・読めない**（JSON でない値、プライベートモード）→ お祝いは出してよいが、アプリは落ちない（Task 5）
3. **本のタイトルがとても長い・絵文字を含む** → 画像の幅に収まるよう「…」で切る。文字化けで落ちない（Task 4。切る関数をテスト）
4. **共有の画面を開いて、何もせず閉じる**（キャンセル）→ エラーを出さない（Task 1）
5. **日付をまたいで集中が終わる**（23:50 に始めて 0:15 に終わる）→ 節目は終わった日の連続日数で判定する（Task 5）

---

### Task 1: 部品を入れて、呼び出しを包む

**Files:**
- Modify: `package.json`・`package-lock.json`（5 つの部品を `^9` で足す）、`ios/` の SPM の設定（`npx cap sync ios` が書き換えるもの）
- Create: `src/lib/native.ts`
- Test: `src/test/native.test.ts`

**Interfaces:**
- Produces（`src/lib/native.ts`）:
  - `haptic(kind: 'success' | 'light' | 'selection'): void` — `success` は `Haptics.notification({ type: NotificationType.Success })`、`light` は `Haptics.impact({ style: ImpactStyle.Light })`、`selection` は `Haptics.selectionStart()` → `selectionChanged()` → `selectionEnd()`。iPhone アプリでないときは何もしない。返り値を待たない（失敗は握りつぶす）
  - `nativeConfirm(opts: { title?: string; message: string; okButtonTitle: string; cancelButtonTitle: string }): Promise<boolean | null>` — iPhone アプリなら `Dialog.confirm` の `value`。iPhone アプリでない・失敗したら `null`（呼び出し側が Web の確認画面を出す）
  - `shareImage(opts: { blob: Blob; text: string; fileName: string }): Promise<'shared' | 'saved' | 'cancelled'>` — iPhone アプリ: `Filesystem.writeFile`（`Directory.Cache`、base64）→ `Share.share({ text, files: [uri] })`。Web: `navigator.canShare?.({ files })` が `true` なら `navigator.share({ files, text })`、そうでなければ `<a download>` で保存して `'saved'`。利用者が閉じたとき（`AbortError`、Capacitor の `Share canceled`）は `'cancelled'`
  - `setStatusBarStyle(theme: 'light' | 'dark' | 'system'): void` — Task 6 で使う。`light` → `Style.Light`、`dark` → `Style.Dark`、`system` → `Style.Default`

- [ ] **Step 1: 部品を入れる**
  Run: `npm install @capacitor/haptics@^9 @capacitor/dialog@^9 @capacitor/share@^9 @capacitor/filesystem@^9 @capacitor/status-bar@^9 && npx cap sync ios`
  Expected: エラーなし。`git diff --stat` に `package.json`・`package-lock.json`・`ios/App/CapApp-SPM/Package.swift` が出る

- [ ] **Step 2: 失敗するテストを書く**（`vi.mock('@capacitor/core')` で `isNativePlatform` を切り替え、5 つの部品も偽物にする）

```ts
it('アプリでないとき haptic は部品を呼ばない')
it('アプリで haptic("success") は notification(Success) を呼ぶ')
it('haptic の部品が失敗しても例外を投げない')
it('アプリでないとき nativeConfirm は null')
it('アプリで nativeConfirm は Dialog.confirm の value を返す')
it('Dialog.confirm が失敗したら null')
it('アプリで shareImage は書き出したファイルの uri と文を Share.share に渡し、shared')
it('アプリで共有を閉じたら cancelled（例外を投げない）')          // Review Focus 4
it('Web で canShare が true なら navigator.share、shared')
it('Web で navigator.share が AbortError なら cancelled')       // Review Focus 4
it('Web で canShare がないなら、ダウンロードして saved')
```

- [ ] **Step 3: 失敗を見る**
  Run: `npx vitest run src/test/native.test.ts`
  Expected: FAIL（`../lib/native` がない）

- [ ] **Step 4: `src/lib/native.ts` を書く**

- [ ] **Step 5: 通るのを見る**
  Run: `npx vitest run src/test/native.test.ts`
  Expected: PASS（11 件）

- [ ] **Step 6: コミット**
  `git commit -m "iOS の部品（振動・確認・共有・ステータスバー）を入れて、呼び出しを包む"`

---

### Task 2: 振動

**Files:**
- Modify: `src/components/TimerTab.tsx`（`finishPhase`・`handleStart`・`handlePause`）、`src/components/TabBar.tsx`（`onChange` を呼ぶところ）
- Test: `src/test/TimerTab.test.tsx`・`src/test/TabBar.test.tsx` に足す

**Interfaces:**
- Consumes: `haptic`（Task 1）

- [ ] **Step 1: 失敗するテストを書く**（`vi.mock('../lib/native')`）

```tsx
it('集中の時間が終わると haptic("success") を 1 回呼ぶ')
it('休憩の時間が終わると haptic("success") を 1 回呼ぶ')
it('裏から戻って、終わっていたフェーズをあとから片付けるときは haptic を呼ばない')
  // 終了時刻から 2 秒以上たってから finishPhase が走る場合。fake timers で、終了時刻を過ぎてから visibilitychange を起こす
it('スタートと一時停止で haptic("light")')
it('タブを切り替えると haptic("selection")。今のタブを押しても呼ばない')
it('押せないタブ（タイマー中の本棚）を押しても haptic を呼ばない')
```

- [ ] **Step 2: 失敗を見る**
  Run: `npx vitest run src/test/TimerTab.test.tsx src/test/TabBar.test.tsx`
  Expected: FAIL（haptic が呼ばれない）

- [ ] **Step 3: 実装する**
  - `finishPhase(endedAt)` の中で、`Date.now() - endedAt < 2000` のときだけ `haptic('success')`（あとから片付ける場合を除くため）
  - `TabBar` は `t !== tab` かつ押せるときだけ `haptic('selection')` してから `onChange(t)`

- [ ] **Step 4: 通るのを見る**
  Run: `npx vitest run src/test/TimerTab.test.tsx src/test/TabBar.test.tsx`
  Expected: PASS

- [ ] **Step 5: コミット**
  `git commit -m "タイマーの切り替え・スタート・タブの切り替えで振動させる"`

---

### Task 3: 確認のダイアログ

**Files:**
- Modify: `src/components/BookshelfTab.tsx`（ゴミ箱のボタン。いまは `onClick={() => onDelete(book.id)}`）
- Modify: `src/components/AdminTab.tsx`（`requireReason: false` の確認＝サジェストの削除）
- Test: `src/test/bookDelete.test.tsx`、`src/test/adminActions.test.ts` に足す

**Interfaces:**
- Consumes: `nativeConfirm`（Task 1）、`ConfirmDialog`（既存。`danger`・`confirmLabel`・`requireReason={false}`）

- [ ] **Step 1: 失敗するテストを書く**

```tsx
it('ゴミ箱を押すと確認が出て、まだ onDelete は呼ばれない')
it('確認の文は「『<タイトル>』を削除しますか？読書の記録は残ります。」、ボタンは「削除」と「キャンセル」')
  // 記録が残るのは、deleteBook が books の行だけを消し、sessions は bookTitle を持って残るため
it('「削除」で onDelete(book.id) が呼ばれ、確認が閉じる')
it('「キャンセル」で onDelete は呼ばれない')
it('アプリでも確認はアプリの画面（.confirm-overlay）で出る（nativeConfirm を呼ばない）')
it('管理画面: アプリでサジェストの削除を押すと nativeConfirm が呼ばれ、true なら削除する')
it('管理画面: nativeConfirm が null（Web）なら、いままでどおり ConfirmDialog が出る')
it('管理画面: 理由の欄がある確認（ロールの変更など）は、アプリでも ConfirmDialog')
```

- [ ] **Step 2: 失敗を見る**
  Run: `npx vitest run src/test/bookDelete.test.tsx src/test/adminActions.test.ts`
  Expected: FAIL

- [ ] **Step 3: 実装する**
  - 本棚: 削除しようとしている本を state に持ち、あるときに `ConfirmDialog`（`danger`・`confirmLabel="削除"`・`requireReason={false}`）を出す
  - 管理画面: `confirm(action)` で `action.requireReason === false` なら、先に `nativeConfirm({ message, okButtonTitle: action.confirmLabel ?? '確認', cancelButtonTitle: 'キャンセル' })` を待ち、`true` なら `action` を実行、`false` なら何もしない、`null` ならいままでどおり `setPending(action)`

- [ ] **Step 4: 通るのを見る**
  Run: `npx vitest run src/test/bookDelete.test.tsx src/test/adminActions.test.ts`
  Expected: PASS

- [ ] **Step 5: コミット**
  `git commit -m "本の削除に確認を足し、管理画面の確認の一部を iOS の確認画面にする"`

---

### Task 4: 共有（ふり返りの画像）

**Files:**
- Create: `src/lib/streak.ts`（`StatsTab.tsx` の `calcStreak` をここへ移して export。`StatsTab` はここから読む）
- Create: `src/lib/shareStats.ts`
- Create: `src/lib/shareImage.ts`（canvas で描く）
- Create: `src/components/ShareSheet.tsx`（見本・期間の切り替え・「共有する」）
- Modify: `src/components/StatsTab.tsx`（「共有」ボタン）
- Test: `src/test/shareStats.test.ts`、`src/test/ShareSheet.test.tsx`

**Interfaces:**
- Consumes: `shareImage`（Task 1）
- Produces:
  - `calcStreak(sessions: Session[], today?: Date): { current: number; best: number }`（`src/lib/streak.ts`。`today` を省くと今日）
  - `type SharePeriod = 'today' | 'week'`
  - `interface ShareSummary { period: SharePeriod; label: '今日' | '一週間'; rangeText: string; totalMin: number; sessionCount: number; streak: number; books: string[]; moreBooks: number }`
  - `summarize(sessions: Session[], period: SharePeriod, now: Date): ShareSummary`（`src/lib/shareStats.ts`。`books` は期間内に記録のある本のタイトルを、記録の時間の多い順に 3 冊まで。`moreBooks` は残りの冊数）
  - `formatMinutes(min: number): string`（`320` → `5時間20分`、`25` → `25分`、`60` → `1時間`）
  - `shareText(s: ShareSummary): string`（`今日は 1時間15分 読書しました #PomoRead https://pomoread.com` / `一週間で 5時間20分 読書しました #PomoRead https://pomoread.com`）
  - `ellipsize(text: string, maxWidth: number, measure: (s: string) => number): string`（幅に収まらなければ末尾を「…」に。サロゲートペアを切らない）
  - `drawSummaryImage(s: ShareSummary): Promise<Blob>`（`src/lib/shareImage.ts`。1080 × 1350 の PNG）

- [ ] **Step 1: 失敗するテストを書く**

```ts
// shareStats.test.ts（now = 2026-12-09 21:00 の端末時刻で作る）
it('today は今日の記録だけ数え、rangeText は 12/9')
it('week は 12/3〜12/9 の 7 日分を数え、rangeText は 12/3〜12/9。12/2 の記録は入らない')
it('books は時間の多い順に 3 冊、moreBooks は残り（5 冊なら 2）')
it('streak は calcStreak と同じ値')
it('formatMinutes: 320→5時間20分、25→25分、60→1時間、0→0分')
it('shareText: 今日と一週間の文の形')
it('ellipsize: 収まる文字列はそのまま、長いものは末尾が…で幅に収まる')       // Review Focus 3
it('ellipsize: 絵文字（サロゲートペア）を途中で切らない')                     // Review Focus 3
it('calcStreak: 今日まで 3 日連続なら current 3、今日の記録がなければ 0')       // 移す前と同じ答え

// ShareSheet.test.tsx（drawSummaryImage と shareImage は偽物）
it('統計の画面に「共有」ボタンがあり、押すと見本が出る')
it('「今日」「一週間」を切り替えると、表示の数字が変わる')
it('記録のない期間を選ぶと「共有する」が押せない')
it('「共有する」で shareImage に画像と shareText の文が渡る')
```

- [ ] **Step 2: 失敗を見る**
  Run: `npx vitest run src/test/shareStats.test.ts src/test/ShareSheet.test.tsx`
  Expected: FAIL

- [ ] **Step 3: 実装する**
  - 画像のレイアウト（作る人に任せる。目安）: 上に PomoRead のロゴの文字と期間の名前・日付、真ん中に集中時間を大きく、その下にセッション数と連続日数、下に本のタイトル（`ellipsize`）、いちばん下に `pomoread.com`。背景はアプリの紫のグラデーション
  - 見本は `drawSummaryImage` の Blob を `URL.createObjectURL` で `<img>` に出す（閉じるときに `revokeObjectURL`）

- [ ] **Step 4: 通るのを見る**
  Run: `npx vitest run src/test/shareStats.test.ts src/test/ShareSheet.test.tsx src/test/`
  Expected: PASS（統計の画面のいまのテストも通る）

- [ ] **Step 5: 画像を目で確かめる**
  手元のブラウザ（Playwright）で、本と記録を入れた状態で統計 → 共有を開き、見本の画像を保存して見る。長いタイトルの本も入れる
  Expected: 文字がはみ出さない、期間の日付が正しい

- [ ] **Step 6: コミット**
  `git commit -m "統計の画面から、今日と一週間のふり返りを画像で共有できるようにする"`

---

### Task 5: お祝いの画面と設定

**Files:**
- Create: `src/lib/celebrations.ts`
- Create: `src/components/CelebrationModal.tsx`
- Modify: `src/lib/shareImage.ts`（お祝いの画像 `drawCelebrationImage` を足す）
- Modify: `src/App.tsx`（`handleUpdateBook`・`handleStatusChange`・`handleSessionComplete` で判定し、出すお祝いを並べて持つ）
- Modify: `src/components/SettingsTab.tsx`（「お祝いの画面を表示する」のスイッチ。テーマの欄の下に、新しい欄「お祝い」）
- Test: `src/test/celebrations.test.ts`、`src/test/CelebrationModal.test.tsx`、`src/test/SettingsTab.test.tsx` に足す

**Interfaces:**
- Consumes: `calcStreak`・`formatMinutes`（Task 4）、`shareImage`（Task 1）
- Produces（`src/lib/celebrations.ts`）:
  - `type Celebration = { kind: 'book'; bookId: string; title: string; totalMin: number; sessionCount: number } | { kind: 'streak'; days: 7 | 30 | 100 | 365; startDate: string }`
  - `isCelebrateEnabled(): boolean`・`setCelebrateEnabled(on: boolean): void`（`pr_celebrate`）
  - `bookDoneCelebration(prev: Book, next: Book, sessions: Session[]): Celebration | null` — `prev.status !== 'done' && next.status === 'done'` で、まだ出していない本のときだけ
  - `streakCelebration(sessionsBefore: Session[], newSession: Session): Celebration | null` — `newSession.date` の日に、`sessionsBefore` に記録がない（その日の最初の集中）とき、`[...sessionsBefore, newSession]` で `newSession.date` を今日として数えた連続日数が 7・30・100・365 なら。`startDate` は連続の始まりの日
  - `markCelebrated(c: Celebration): void`（`pr_celebrated` に、本は `book:<id>`、節目は `streak:<startDate>:<days>` を足す）
  - 判定の関数は、設定がオフのときと、出したことがあるときは `null`

- [ ] **Step 1: 失敗するテストを書く**

```ts
// celebrations.test.ts
it('reading → done で book のお祝い。totalMin と sessionCount はその本の記録の合計')
it('done → done（ほかの項目の変更）ではお祝いなし')
it('markCelebrated したあと、同じ本を reading → done にしてもお祝いなし')
it('新しく足した本（prev がない）は対象にしない')            // App 側で bookDoneCelebration を呼ばないことをテスト（下の App のテスト）
it('6 日連続のあと、7 日目の最初の集中で streak 7')
it('7 日目の 2 回目の集中ではお祝いなし')
it('8 日目はお祝いなし。30・100・365 日目はお祝い')
it('連続が途切れて、新しい連続の 7 日目にはまたお祝い（startDate が違うため）')
it('同じ連続の 7 日目のお祝いは 1 回だけ')
it('日付をまたいだ集中（newSession.date が翌日）は、翌日の連続日数で判定する')   // Review Focus 5
it('設定がオフなら、どちらも null')
it('pr_celebrated が壊れた JSON でも落ちず、お祝いを返す')                        // Review Focus 2
it('localStorage が例外を投げても落ちない')                                       // Review Focus 2

// CelebrationModal.test.tsx
it('book のお祝い: 本のタイトルと「読了」、時間とセッション数が出る')
it('streak のお祝い: 「30日連続」が出る')
it('「共有する」で shareImage、「閉じる」で onClose')

// App の振る舞い（App.tsx の小さなテスト、または判定を呼ぶ関数を切り出してテスト）
it('2 つのお祝いが続けて起きたら、1 つ目を閉じたあとに 2 つ目が出る')            // Review Focus 1
it('最初から読了で本を足しても、お祝いは出ない')

// SettingsTab.test.tsx
it('「お祝いの画面を表示する」は、はじめオン。オフにすると pr_celebrate が off')
```

- [ ] **Step 2: 失敗を見る**
  Run: `npx vitest run src/test/celebrations.test.ts src/test/CelebrationModal.test.tsx src/test/SettingsTab.test.tsx`
  Expected: FAIL

- [ ] **Step 3: 実装する**
  - App: お祝いは配列（待ち行列）で持ち、先頭だけ `CelebrationModal` で出す。出した時点で `markCelebrated`
  - 読了: `handleUpdateBook(updated)` と `handleStatusChange(bookId, status)` で、変更前の本と比べて `bookDoneCelebration`。`handleAddBook` では呼ばない
  - 節目: `handleSessionComplete(bookId, session)` で、足す前の `sessions` と `session` で `streakCelebration`
  - 見た目はアプリの確認画面に合わせる。アイコンは `@tabler/icons-react`（本 `IconBook`、節目 `IconFlame` など）

- [ ] **Step 4: 通るのを見る**
  Run: `npm test`
  Expected: すべて PASS

- [ ] **Step 5: コミット**
  `git commit -m "読了と連続日数の節目でお祝いの画面を出し、設定で止められるようにする"`

---

### Task 6: ステータスバー（確かめてから）

**Files:**
- Modify: `src/App.tsx`（テーマを当てる `useEffect`）
- Test: `src/test/statusBar.test.tsx`

**Interfaces:**
- Consumes: `setStatusBarStyle`（Task 1）

- [ ] **Step 0: 作るかどうかを決める**
  利用者に、いまの TestFlight の版で、アプリの設定をライト・ダークにして、iPhone 本体をその逆の見た目にしたとき、時計の文字が見えにくくならないかを確かめてもらう。ずれていなければ、このタスクは作らず、Task 1 の `setStatusBarStyle` と `@capacitor/status-bar` も外す（台帳に `Ruling:` で残す）

- [ ] **Step 1: 失敗するテストを書く**

```tsx
it('テーマが light なら setStatusBarStyle("light")、dark なら "dark"、system なら "system"')
it('テーマを変えるたびに呼び直す')
```

- [ ] **Step 2: 失敗を見る** → **Step 3: テーマを当てる `useEffect` で `setStatusBarStyle(theme)`** → **Step 4: 通るのを見る**
  Run: `npx vitest run src/test/statusBar.test.tsx`
  Expected: FAIL のあと PASS

- [ ] **Step 5: コミット**
  `git commit -m "ステータスバーの文字の色を、アプリの明るさの設定に合わせる"`

---

### Task 7: 仕上げ

**Files:**
- Modify: `CLAUDE.md`（「気をつけること」に: お祝いの記録は端末の `pr_celebrated`、iOS の部品は `src/lib/native.ts` にまとめていること、iPhone 側の動きは TestFlight でしか確かめられないこと）

- [ ] **Step 1: CI と同じ確認**
  Run: `npx tsc -b --noEmit && npm run lint && npm test && npm run build`
  Expected: すべて成功

- [ ] **Step 2: コミット**
  `git commit -m "CLAUDE.md に iOS の部品とお祝いの記録のことを書く"`

## マージのあと（利用者と一緒に）

TestFlight で、振動・本の削除の確認・管理画面のサジェストの削除の確認・共有の画面（X や Instagram を選べるか）・お祝いの画面・ステータスバーを確かめる。
