# iPhone のホーム画面のウィジェット 手順書

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** ホーム画面のウィジェットに今日の集中の回数と目標を出し、押すとタイマーの画面が開く（中くらいのボタンは前の本で集中を始める）ようにする。

**Architecture:** アプリ（Web 側）が、今日の回数・目標・前の本・タイマーの様子を純粋な関数で JSON にし、自前の Capacitor の部品 `WidgetBridge` で App Group に書いてウィジェットに書き直しを頼む。ウィジェット（SwiftUI・WidgetKit）はそれを読んで出し、押すとアプリ専用のリンクでアプリを開く。アプリはいまの `appUrlOpen` でリンクを受け、タイマーに「始めて」と頼む。

**Tech Stack:** React + TypeScript（Vitest）、Swift（Capacitor 9 の部品、WidgetKit・SwiftUI）、Codemagic

**Spec:** `docs/superpowers/specs/2026-12-16-home-widget-design.md`

## Global Constraints

- App Group: `group.com.readingpomodoro.app`。ウィジェットの ID: `com.readingpomodoro.app.widget`。チーム: `DS4N2VZ8SY`。iOS 16
- 置き場所のキー: `pr_widget_state`（JSON の文字列）。形は `{ date: "YYYY-MM-DD", count: number, goal: number, book: { id, title } | null, phase: "idle" | "focus" | "break", paused: boolean, endAt: number | null, pausedLeftMs: number | null }`。ログアウトでキーごと消す
- 目標が 0（決めていない）のときは `goal` を 4 にして書く
- リンク: `com.readingpomodoro.app://widget/timer`（タイマーの画面を開く）・`com.readingpomodoro.app://widget/start?book=<本の id>`（前の本で集中を始める）
- 文言: 「今日の集中」「3 / 4 回」「読書中 あと mm:ss」「休憩中 あと mm:ss」「読書中（一時停止） あと mm:ss」「休憩中（一時停止） あと mm:ss」「▶ 集中を始める」「本を選んで始めましょう」「PomoRead を開いてログインしてください」
- 「今日」は端末の日付（`toLocalDate()`）。`toISOString()` は使わない
- Web・Android では部品は何もしない（`src/lib/native.ts` の `isApp()` で分ける）
- Swift のコードは PR でビルドされない。承認後の Codemagic で初めてビルドされる
- コミットは日本語。最後に `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` と `Claude-Session: https://claude.ai/code/session_019ueXVor3fz7mirZ6nUWf2M`

## Review Focus

- 一時停止中・集中中・休憩中に「集中を始める」のリンクが届いても、タイマーは動かない（画面が開くだけ）
- 本棚を読み込む前・ログインしていないときにリンクが届いても、落ちずに、読み込んだあとで扱う（ログインしていなければ何もしない）
- 前の本が読了になった・消されたときは、`book` に出さない（ボタンを押しても始まらない）
- 日付が変わったあとにアプリを開くと、`count` が 0、`date` が今日になる
- 同じ中身を何度も書かない（タイマーの数字が 1 秒ごとに変わっても、書き直しは頼まない）

---

### Task 1: ウィジェットに渡す値とリンクの読み方

**Files:**
- Create: `src/lib/widgetState.ts`
- Test: `src/test/widgetState.test.ts`

**Interfaces:**
- Produces:
  - `interface TimerSnapshot { phase: 'focus' | 'break'; running: boolean; endAt: number | null; pausedLeftMs: number | null; selectedBookId: string | null; dailyGoal: number }`（タイマーの様子。止まっていて一時停止でもないときは `running: false, pausedLeftMs: null`）
  - `interface WidgetState { date: string; count: number; goal: number; book: { id: string; title: string } | null; phase: 'idle' | 'focus' | 'break'; paused: boolean; endAt: number | null; pausedLeftMs: number | null }`
  - `buildWidgetState(snap: TimerSnapshot, books: Book[], sessions: Session[], today: string): WidgetState`
  - `type WidgetLink = { kind: 'timer' } | { kind: 'start'; bookId: string }`
  - `parseWidgetLink(url: string): WidgetLink | null`（`widget/` で始まらないリンク・`start` に `book` がないものは null）

- [ ] **Step 1: 失敗するテストを書く** — `widgetState.test.ts` に次を書く
  - `count` は `sessions` のうち `date === today` の数
  - `goal`: `dailyGoal` が 0 なら 4、3 なら 3
  - `book`: 選んでいる本があればその本。なければ `sessions` の中でいちばん新しい（`date` と並び順で最後の）記録の本。読了（`status: 'done'`）と本棚にない本は除く。どれもなければ null。`title` は前後の空白を除く
  - `phase`: 動いていなくて一時停止でもなければ `idle`（`endAt`・`pausedLeftMs` は null、`paused` は false）。動いていれば `snap.phase` と `endAt`。一時停止（`running: false` で `pausedLeftMs` が数）なら `snap.phase`・`paused: true`・`pausedLeftMs`・`endAt: null`
  - `parseWidgetLink`: `com.readingpomodoro.app://widget/timer` → `{ kind: 'timer' }`、`com.readingpomodoro.app://widget/start?book=b1` → `{ kind: 'start', bookId: 'b1' }`、`.../widget/start`（book なし）→ null、`com.readingpomodoro.app://?code=x`（ログインのリンク）→ null、`https://example.com/widget/timer` → null
- [ ] **Step 2:** Run: `npx vitest run src/test/widgetState.test.ts` / Expected: FAIL（ファイルがない）
- [ ] **Step 3:** 上の 2 つの関数を書く。リンクの頭は `src/lib/constants.ts` の `APP_URL_SCHEME`
- [ ] **Step 4:** Run: 同じ / Expected: PASS
- [ ] **Step 5: コミット**「ウィジェットに渡す値とリンクの読み方を足す（#320）」

### Task 2: 置き場所に書く部品（Web と Swift）

**Files:**
- Modify: `src/lib/native.ts`、`src/test/native.test.ts`
- Create: `ios/App/App/WidgetBridgePlugin.swift`
- Modify: `ios/App/App/PomoBridgeViewController.swift`（部品の登録）、`ios/App/App.xcodeproj/project.pbxproj`（本体の Sources に足す）

**Interfaces:**
- Consumes: `WidgetState`（Task 1）
- Produces: `writeWidgetState(state: WidgetState | null): Promise<void>`（アプリでだけ動く。null ならキーを消す。失敗しても投げない）

- [ ] **Step 1: 失敗するテストを書く**（`native.test.ts`。`registerPlugin` の偽物は名前ごとに物を返す作りになっている）
  - アプリで `writeWidgetState(state)` は `WidgetBridge.setState({ json: JSON.stringify(state) })` を呼ぶ。null なら `{ json: null }`
  - 部品が失敗しても投げない
  - Web では部品を呼ばない
- [ ] **Step 2:** Run: `npx vitest run src/test/native.test.ts` / Expected: FAIL
- [ ] **Step 3:** `writeWidgetState` を書く（`ShareInbox` と同じ作り）。Swift の `WidgetBridgePlugin`（`jsName = "WidgetBridge"`、メソッド `setState`）は、`json` があれば `pr_widget_state` に入れ、なければ消し、そのあと `WidgetCenter.shared.reloadAllTimelines()`（`import WidgetKit`）。`PomoBridgeViewController` で `ShareInboxPlugin` と同じように登録し、pbxproj の本体の Sources に足す（新しい ID は既存と重ならない 24 桁の 16 進）
- [ ] **Step 4:** Run: 同じ / Expected: PASS
- [ ] **Step 5: コミット**「ウィジェットの置き場所に書く部品を足す（#320）」

### Task 3: タイマーの様子を渡し、リンクで集中を始める

**Files:**
- Modify: `src/components/TimerTab.tsx`、`src/test/TimerTab.test.tsx`
- Create: `src/hooks/useWidgetSync.ts`、`src/test/useWidgetSync.test.tsx`
- Modify: `src/App.tsx`

**Interfaces:**
- Consumes: `TimerSnapshot`・`buildWidgetState`・`parseWidgetLink`（Task 1）、`writeWidgetState`（Task 2）
- Produces:
  - TimerTab の新しい props: `onSnapshot?: (s: TimerSnapshot) => void`（`running`・`phase`・選んでいる本・今日の目標・延長・一時停止が変わるたびに呼ぶ。1 秒ごとには呼ばない）と `startRequest?: { bookId: string; nonce: number } | null`（`nonce` が変わるたびに 1 回だけ扱う）
  - `useWidgetSync(opts: { loggedIn: boolean; ready: boolean; books: Book[]; sessions: Session[]; snapshot: TimerSnapshot | null }): void`

- [ ] **Step 1: 失敗するテストを書く**
  - `TimerTab.test.tsx`
    - スタートすると `onSnapshot` が `running: true, phase: 'focus'` と終わる時刻で呼ばれる。一時停止すると `running: false` と残り（`pausedLeftMs`）で呼ばれる
    - 止まっていて集中のとき、`startRequest` で本 b1 を渡すと、b1 を選んで集中が始まる
    - 一時停止中・動いている間・休憩中に `startRequest` が届いても始まらない（`running` も残り時間も変わらない）
    - 読了の本・本棚にない本の `startRequest` では始まらない
    - 同じ `nonce` で描き直しても、2 回目は扱わない
  - `useWidgetSync.test.tsx`（`../lib/native` を偽物にする）
    - ログインしていて `ready` なら、`buildWidgetState` の結果を書く
    - 中身が同じなら、もう一度は書かない
    - ログアウトしたら `null` を書く
    - `ready` が false の間は書かない
    - 日付が変わったあとに裏から戻る（`@capacitor/app` の `appStateChange` で `isActive: true`）と、今日の日付で書き直す
- [ ] **Step 2:** Run: `npx vitest run src/test/TimerTab.test.tsx src/test/useWidgetSync.test.tsx` / Expected: FAIL
- [ ] **Step 3: 書く**
  - TimerTab: `handleStart` の中身を「本の id を受け取って始める」形に分け、`startRequest` の effect から使う（始める条件: `running` が false・`pausedMsRef.current` が null・`phase` が `focus`・本が選べる本の中にある）。始めるときは、その本を選んでから始める
  - `useWidgetSync`: `loggedIn` でなければ `writeWidgetState(null)`。`ready` なら `buildWidgetState(snapshot ?? 止まっているときの値, books, sessions, toLocalDate())` を書く。前に書いた JSON と同じなら書かない。裏から戻ったときも計算し直す（`useShareInbox` の待ち受けと同じ作り）
  - App: `onSnapshot` を state に持ち、`useWidgetSync({ loggedIn: !!user, ready: serverLoaded, books, sessions, snapshot })`。`appUrlOpen` の中で、ログインのリンクを見る前に `parseWidgetLink(url)` を見て、`timer` なら `setTab('timer')`、`start` なら `setTab('timer')` と `startRequest` を新しい `nonce` で入れる。ログインしていなければ何もしない。本棚を読み込む前に届いた `start` は、`dataLoaded` になってから TimerTab に渡す
- [ ] **Step 4:** Run: 同じ、と `npm test` / Expected: PASS
- [ ] **Step 5: コミット**「ウィジェットにタイマーの様子を書き、リンクで集中を始める（#320）」

### Task 4: ウィジェット（Swift）と、プロジェクト・署名の設定

**Files:**
- Create: `ios/App/Widget/PomoWidget.swift`、`ios/App/Widget/Info.plist`、`ios/App/Widget/Widget.entitlements`
- Modify: `ios/App/App.xcodeproj/project.pbxproj`、`codemagic.yaml`

**Interfaces:**
- Consumes: Global Constraints の置き場所の形・リンク・文言

- [ ] **Step 1: ウィジェットを書く**（`@main struct PomoWidgetBundle: WidgetBundle`、1 つのウィジェット `PomoWidget`、`supportedFamilies([.systemSmall, .systemMedium])`、表示名「PomoRead」、説明「今日の集中の回数と目標」）
  - 読み方: App Group の `pr_widget_state` を `Codable` で読む。読めない・ないときは「PomoRead を開いてログインしてください」
  - タイムライン: 今の 1 件に加え、`endAt` があればその時刻に「ふだん」に戻す 1 件、次の 0 時に `count` を 0 にする 1 件。`policy: .never`（アプリが書き直しを頼む）
  - `date` が今日（端末の日付）でなければ `count` は 0
  - ふだん: 「今日の集中」、`count / goal 回`、丸の並び（`goal` が 8 以下のときだけ。済んだ分を塗る）、本の名前（なければ「本を選んで始めましょう」）
  - 動いているとき: `Text(timerInterval: now...endAt, countsDown: true)` で「読書中 あと」「休憩中 あと」。一時停止は「（一時停止）」を付け、`pausedLeftMs` を mm:ss で止めて出す
  - リンク: 全体に `widgetURL(com.readingpomodoro.app://widget/timer)`。中くらいで、ふだんで本があるときだけ、`Link` で「▶ 集中を始める」（`widget/start?book=<id>`）
  - 色はアプリの紫に合わせ、ダークモードにも合わせる。iOS 17 以上では `containerBackground` を使う（`if #available`）
  - Info.plist: `NSExtensionPointIdentifier` = `com.apple.widgetkit-extension`。entitlements: App Group
- [ ] **Step 2: プロジェクトに足す** — 共有の拡張（`ShareExtension`）と同じ形で、ターゲット `Widget`（`com.apple.product-type.app-extension`、`PRODUCT_BUNDLE_IDENTIFIER = com.readingpomodoro.app.widget`、`IPHONEOS_DEPLOYMENT_TARGET = 16.0`、`CODE_SIGN_ENTITLEMENTS = Widget/Widget.entitlements`、`SKIP_INSTALL = YES`、`MARKETING_VERSION`・`CURRENT_PROJECT_VERSION` は本体と同じ）、本体の「Embed Foundation Extensions」と依存に足す。`WidgetKit.framework`・`SwiftUI.framework` をウィジェットの Frameworks に足す
- [ ] **Step 3: `codemagic.yaml`** — 取ってくる ID に `com.readingpomodoro.app.widget` を足す。ビルド番号を `ios/App/Widget/Info.plist` にもそろえる。`WIDGET_PROFILE=$(profile_name com.readingpomodoro.app.widget) || exit 1` を足し、ExportOptions の `provisioningProfiles` に 3 つ目を入れる
- [ ] **Step 4: 確かめる** — Run: plist（`ios/App/Widget/Info.plist`・`Widget.entitlements`）を `plistlib` で読む、`codemagic.yaml` を `yaml.safe_load` で読む、pbxproj を `pbxproj`（Python の部品）で読んでターゲット `Widget` と本体の埋め込みが 2 つあることを確かめる、`npx -y -p node@24 node node_modules/@capacitor/cli/bin/capacitor sync ios` / Expected: すべてエラーなし
- [ ] **Step 5: コミット**「ホーム画面のウィジェットを足し、署名とビルドを 3 つ分にする（#320）」

### Task 5: 文書と全体の確認

**Files:**
- Modify: `docs/share-extension-setup.md`（ウィジェットの ID の登録を足し、題を「iPhone の拡張（共有・ウィジェット）の準備」にする）、`CLAUDE.md`（「気をつけること」に 1 項目: 仕組み・キー・リンク・ファイルの場所・PR では確かめられないこと・置き場所の形を変えるときは Swift と `widgetState.ts` の両方を変えること）

- [ ] **Step 1:** 上の 2 つを書く
- [ ] **Step 2:** Run: `npx tsc -b --noEmit && npm run lint && npm test && npm run build` / Expected: すべて成功
- [ ] **Step 3: コミット**「ウィジェットの準備の手順と仕組みを書く（#320）」
