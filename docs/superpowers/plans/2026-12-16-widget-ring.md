# ウィジェットのタイマーの円 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** ホーム画面のウィジェットに、残り時間と一緒にタイマーの円を出す（止まっているときは今日の目標に対する回数の円）。

**Architecture:** アプリがウィジェットに渡す値に、その集中・休憩の全体の長さ `totalMs` を足す（`TimerTab` → `TimerSnapshot` → `WidgetState` → App Group の JSON）。Swift のウィジェットは、動いている間は `ProgressView(timerInterval:countsDown:)` の円、一時停止・止まっているときは自前の円（`Circle().trim`）を描く。

**Tech Stack:** React + TypeScript + Vitest、SwiftUI + WidgetKit（iOS 16 以上）

**Spec:** `docs/superpowers/specs/2026-12-16-widget-ring-design.md`

## Global Constraints

- 色: 集中 `#534AB7`（いまの `accent`）、休憩 `#7C75D4`（いまの `accentLight`）
- ラベル: 「読書中」「休憩中」「今日の集中」、一時停止は「読書中（一時停止）」「休憩中（一時停止）」
- 止まっているときの円の中は「2/4」（回数/目標）。目標をこえたら満タン
- `totalMs` はミリ秒。集中は「＋5分」を含む。止まっているとき（`phase: 'idle'`）は `null`
- 置き場所の JSON の形を変えるので、`widgetState.ts` と `PomoWidget.swift` の両方を変える。Swift の `totalMs` は省略可（古いアプリが書いた値）。ないときは円を満タンで描く
- ウィジェットは iOS 16 以上。iOS 17 だけの部品は `#available` で分ける

## Review Focus

1. 「＋5分」で延長したとき、ウィジェットの円の全体の長さも延びる（`totalMs` が渡し直される）
2. 長い休憩（設定の分）のときも、全体の長さがその分になる
3. 一時停止の円は `pausedLeftMs / totalMs` の割合。`totalMs` が 0 や null でも落ちない（満タン）
4. 目標が 0（→4）や、回数が目標をこえたとき、止まっているときの円が 0〜1 に収まる
5. 古いアプリの JSON（`totalMs` なし）を新しいウィジェットが読んでも、表示できる

---

### Task 1: ウィジェットに全体の長さを渡す

**Files:**
- Modify: `src/lib/widgetState.ts`
- Modify: `src/components/TimerTab.tsx`
- Test: `src/test/widgetState.test.ts`, `src/test/TimerTab.test.tsx`

**Interfaces:**
- Produces: `TimerSnapshot.totalMs: number`（いまのフェーズの全体の長さ。止まっていても入れる）、`WidgetState.totalMs: number | null`（`phase: 'idle'` のときだけ `null`）

- [ ] **Step 1: 失敗するテストを書く**

`src/test/widgetState.test.ts`（`idle` に `totalMs: 25 * 60 * 1000` を足す）:
```ts
it('動いている・一時停止中は全体の長さを渡し、止まっているときは null', () => {
  const run = buildWidgetState({ ...idle, running: true, endAt: 1000, totalMs: 30 * 60 * 1000 }, [], [], TODAY)
  expect(run.totalMs).toBe(30 * 60 * 1000)
  const paused = buildWidgetState({ ...idle, pausedLeftMs: 5000, totalMs: 5 * 60 * 1000 }, [], [], TODAY)
  expect(paused.totalMs).toBe(5 * 60 * 1000)
  expect(buildWidgetState(idle, [], [], TODAY).totalMs).toBeNull()
})
```

`src/test/TimerTab.test.tsx`（`TimerTab とホーム画面のウィジェット` の中）:
```ts
it('全体の長さを渡し、＋5分で延びた長さを渡し直す', () => {
  const { onSnapshot, request } = setup()
  request({ bookId: 'b1', nonce: Date.now() })
  expect(last(onSnapshot)).toMatchObject({ totalMs: 25 * 60 * 1000 })
  fireEvent.click(screen.getByRole('button', { name: '集中を5分延長' }))
  expect(last(onSnapshot)).toMatchObject({ totalMs: 30 * 60 * 1000 })
})
it('休憩に入ったら、休憩の長さを渡す', () => {
  const { onSnapshot, request } = setup()
  request({ bookId: 'b1', nonce: Date.now() })
  jumpAndReturn(26 * 60 * 1000)
  expect(last(onSnapshot)).toMatchObject({ phase: 'break', totalMs: 5 * 60 * 1000 })
})
```

- [ ] **Step 2: 失敗するのを見る**

Run: `npx vitest run src/test/widgetState.test.ts src/test/TimerTab.test.tsx -t "全体の長さ|休憩の長さ"`
Expected: 3 件 FAIL（`totalMs` が undefined）。型エラーは `idle` に足した項目が原因なら次の手順で消える

- [ ] **Step 3: 作る**

- `widgetState.ts`: 2 つの型に `totalMs` を足し、`buildWidgetState` で動いている・一時停止中は `snap.totalMs`、止まっているときは `null`
- `TimerTab.tsx`: `onSnapshot?.({ ... })` に、すでにある `totalMs`（`const totalMs = ...` の値）を渡し、効果の依存に `totalMs` を足す（`extraMin` はそのまま残してよい）

- [ ] **Step 4: 通るのを見る**

Run: `npx vitest run src/test/widgetState.test.ts src/test/TimerTab.test.tsx src/test/useWidgetSync.test.ts`
Expected: すべて PASS

- [ ] **Step 5: コミット**

```bash
git add src/lib/widgetState.ts src/components/TimerTab.tsx src/test/widgetState.test.ts src/test/TimerTab.test.tsx
git commit -m "ウィジェットにタイマーの全体の長さを渡す（#325）"
```

### Task 2: ウィジェットに円を描く

**Files:**
- Modify: `ios/App/Widget/PomoWidget.swift`
- Modify: `CLAUDE.md`（ホーム画面のウィジェットの項目に、円のことを 1 行）

**Interfaces:**
- Consumes: JSON の `totalMs: number | null`（Task 1）

- [ ] **Step 1: 値を受け取る**

`WidgetData` に `let totalMs: Double?` を足す。`WidgetDisplay.Timer` を `.running(label:, phase:, end:, totalMs:)`・`.paused(label:, phase:, leftMs:, totalMs:)` にする（`phase` は色を決めるため。`"break"` なら `accentLight`、ほかは `accent`）。`placeholder` の `WidgetData` にも `totalMs: nil` を足す。

- [ ] **Step 2: 円の部品を作る**

`private struct Ring: View` を足す。中身は次のとおり:
- 動いている（`end` と `totalMs` あり）: `ProgressView(timerInterval: (end - totalMs)...end, countsDown: true, label: { EmptyView() }, currentValueLabel: { EmptyView() })` を `.progressViewStyle(.circular)`・`.tint(色)` で描き、上に重ねて `Text(timerInterval: entry.date...end, countsDown: true)` を真ん中に出す。`totalMs` がない・0 以下のときは、始まりを `entry.date` にする（満タンから減る）
- 一時停止・止まっている: 自前の円。背景の輪（`Circle().stroke(色.opacity(0.18), lineWidth: 8)`）の上に `Circle().trim(from: 0, to: 割合).stroke(色, style: StrokeStyle(lineWidth: 8, lineCap: .round)).rotationEffect(.degrees(-90))`
  - 一時停止の割合: `min(1, max(0, leftMs / totalMs))`。`totalMs` がない・0 以下なら 1。真ん中は `mmss(leftMs)`
  - 止まっているときの割合: `min(1, Double(count) / Double(max(goal, 1)))`。真ん中は `"\(count)/\(goal)"`、色は `accent`
- 大きさ: 小さいウィジェットは 72pt、中くらいは 84pt（`.frame(width:height:)`）。真ん中の文字は `.title3.weight(.bold).monospacedDigit()`、`minimumScaleFactor(0.6)`

- [ ] **Step 3: 並べ方を変える**

- 小さい: `VStack(spacing: 6)` で真ん中に `Ring`、その下にラベル（`.caption`、`.secondary`）と本の名前（1 行）
- 中くらい: `HStack(spacing: 14)` で左に `Ring`、右の `VStack(alignment: .leading)` にラベル、「今日 \(count) / \(goal) 回」（`.footnote`）、本の名前、止まっていて本があるときは「▶ 集中を始める」（いまの `Link` をそのまま）
- いまの点の並び（`ForEach(0..<d.goal ...)`）と、「あと」付きの残り時間の行は消す（円の中に出すため）

- [ ] **Step 4: 確かめる**

Swift はここではビルドできない。次を目で確かめる:
- `WidgetData` の項目名が `widgetState.ts` の `WidgetState` と同じ（`totalMs`）
- iOS 17 だけの部品を `#available` なしで使っていない（`ProgressView(timerInterval:)` と `.tint` は iOS 16 で使える）
- `switch` で `Timer?` の 3 つ（running・paused・nil）をすべて扱っている

Run: `npx tsc -b --noEmit && npm run lint && npm test && npm run build`
Expected: すべて成功

- [ ] **Step 5: CLAUDE.md とコミット**

CLAUDE.md の「ホーム画面のウィジェット」の最初の行の後ろに足す: 「タイマーの円も出す（Issue #325。動いている間は iPhone が自動で減らす円、一時停止と止まっているときは自前の円。止まっているときは今日の目標に対する回数）」

```bash
git add ios/App/Widget/PomoWidget.swift CLAUDE.md
git commit -m "ウィジェットにタイマーの円を描く（#325）"
```
