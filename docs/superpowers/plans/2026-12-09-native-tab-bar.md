# iPhone アプリの本物のタブバー 実装計画

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** iOS 26 以上の iPhone アプリで、Web の帯の代わりに iOS の本物のタブバー（`UITabBar`）を出し、リキッドグラスの見た目にする。

**Architecture:** Capacitor 9 の `CapacitorView` が返す画面を `CAPBridgeViewController` の子にして、その上に `UITabBar` を 1 本重ねる。自前のプラグイン `NativeTabBar` で Web とやりとりし、Web 側は `useNativeTabBar` フックで状態を送り、押されたタブを受け取る。使うかどうかは Supabase の値（`app_flags`）と `isAvailable()` の両方が「はい」のときだけ。

**Tech Stack:** React + TypeScript + Vitest、Capacitor 9（`registerPlugin`）、Swift（UIKit）、Supabase（マイグレーション）

**Spec:** `docs/superpowers/specs/2026-12-09-native-tab-bar-design.md`

## Global Constraints

- 取りかかるのは、PR #193（Web の帯）と PR #176（Capacitor 9）が master に入ったあと。ブランチは、その時点の master から作る
- 対象は iOS 26 以上の iPhone と iPad。それ以外（iOS 25 以下・Android・Web・パソコン）は、いまの Web の帯（`src/components/TabBar.tsx`）のまま
- 並び: タイマー・本棚・統計・（管理者のみ）管理・設定。タイマー中は本棚と統計を押せない。管理のタブに未読の数
- SF Symbols: タイマー `clock`、本棚 `books.vertical`、統計 `chart.bar`、管理 `shield`、設定 `gearshape`（選んだときは `.fill`）
- 名前（タブの下の文字）: タイマー・本棚・統計・管理・設定（Web の帯と同じ）
- 明るさは、アプリの設定（`light`・`dark`・`system`）に合わせる
- スイッチの初期値は「使わない」。読めないとき・時間切れのときも「使わない」（Web の帯を出す）
- マイグレーションには「元に戻す手順」をコメントで書く（CLAUDE.md の約束）
- `supabase` の問い合わせは `await` する（`void` で書くと送られない。CLAUDE.md）
- push の前に `npx tsc -b --noEmit` → `npm run lint` → `npm test` → `npm run build`
- iPhone 側（Swift）は、この環境ではビルドできない。確かめるのはマージ・承認後の TestFlight

## Review Focus

1. **プラグインが途中で失敗する**: `isAvailable()` は通ったが `getHeight()` や `setState()` が失敗した → タブが 1 つもない状態にせず、Web の帯に戻す（Task 2 のテストで押さえる）
2. **ログイン・ログアウトで管理者かどうかが変わる**: 管理のタブが出たり消えたりしても、選ばれているタブが食い違わない。管理を開いたままログアウトしたら、タイマーに戻る（Task 2・Task 3）
3. **画面全体に重なる表示が 2 つ同時に出て、片方だけ閉じる**: どれか 1 つでも出ている間は隠したまま（Task 3）
4. **チュートリアルの途中で閉じる・スキップする**: タブバーが押せない状態のまま残らない（Task 4）
5. **起動時の画面（スプラッシュ）の間**: タブバーが出ない（Task 3。スプラッシュを重なる表示に数える）

---

### Task 1: オフにするスイッチ（Supabase の値と、それを読む関数）

**Files:**
- Create: `supabase/migrations/<作る日時>_app_flags.sql`
- Create: `src/lib/appFlags.ts`
- Test: `src/test/appFlags.test.ts`

**Interfaces:**
- Produces: `fetchNativeTabBarFlag(): Promise<boolean>`（`src/lib/appFlags.ts`）。時間切れは 3000 ミリ秒。失敗・時間切れ・行がない・値が `true` でないときは `false`

- [ ] **Step 1: マイグレーションを書く**
  - 表 `public.app_flags`（`key TEXT PRIMARY KEY CHECK (char_length(key) BETWEEN 1 AND 64)`, `enabled BOOLEAN NOT NULL DEFAULT false`, `updated_at TIMESTAMPTZ NOT NULL DEFAULT now()`）
  - 行を 1 つ入れる: `('native_tab_bar', false)`（`ON CONFLICT (key) DO NOTHING`）
  - RLS を有効にする。`SELECT` は `anon, authenticated` に `USING (true)`。`UPDATE` は `authenticated` に `USING ((SELECT public.get_my_role()) = 'admin') WITH CHECK (同じ)`。`INSERT`・`DELETE` のポリシーは作らない
  - 先頭のコメントに「元に戻す手順: `DROP TABLE IF EXISTS public.app_flags;`」と、値の変え方（`UPDATE public.app_flags SET enabled = true, updated_at = now() WHERE key = 'native_tab_bar';`）を書く

- [ ] **Step 2: 失敗するテストを書く**（`src/test/appFlags.test.ts`。`vi.mock('../lib/supabase')` で `from().select().eq().maybeSingle()` の偽物を作る。偽物は then されるまで結果を返さない作りにする）

```ts
it('値が true なら true', async () => { /* { data: { enabled: true }, error: null } */ expect(await fetchNativeTabBarFlag()).toBe(true) })
it('値が false なら false', ...)
it('行がないなら false', ...)            // { data: null, error: null }
it('エラーなら false', ...)              // { data: null, error: { message: 'x' } }
it('3 秒たっても返らないなら false', ...) // 偽物が resolve しない。vi.useFakeTimers で 3000ms 進める
it('key に native_tab_bar を指定して読む', ...) // eq が ('key', 'native_tab_bar') で呼ばれる
```

- [ ] **Step 3: テストを走らせて失敗を見る**
  Run: `npx vitest run src/test/appFlags.test.ts`
  Expected: FAIL（`fetchNativeTabBarFlag` がない）

- [ ] **Step 4: `fetchNativeTabBarFlag()` を `src/lib/appFlags.ts` に書く**
  `withTimeout`（`src/lib/withTimeout.ts`）で 3000ms の時間切れを付け、`try/catch` で `false` にする

- [ ] **Step 5: テストが通るのを確かめる**
  Run: `npx vitest run src/test/appFlags.test.ts`
  Expected: PASS（6 件）

- [ ] **Step 6: コミット**
  `git add supabase/migrations src/lib/appFlags.ts src/test/appFlags.test.ts && git commit -m "本物のタブバーを止めるスイッチを Supabase に置く"`

---

### Task 2: Web 側のプラグインの窓口と、状態をそろえるフック

**Files:**
- Create: `src/lib/nativeTabBar.ts`
- Create: `src/hooks/useNativeTabBar.ts`
- Test: `src/test/useNativeTabBar.test.tsx`

**Interfaces:**
- Consumes: `fetchNativeTabBarFlag()`（Task 1）、`type Tab`（`src/components/TabBar.tsx`）、`type Theme`（`src/App.tsx`）
- Produces（`src/lib/nativeTabBar.ts`）:
  - `interface TabFrame { tab: Tab; left: number; width: number }`（Web の画面の左はしからの CSS ピクセル）
  - `interface NativeTabBarPlugin { isAvailable(): Promise<{ available: boolean }>; setState(s: NativeTabBarState): Promise<void>; setVisible(o: { visible: boolean }): Promise<void>; setInteractive(o: { interactive: boolean }): Promise<void>; getTabFrames(): Promise<{ frames: TabFrame[] }>; getHeight(): Promise<{ height: number }>; addListener(e: 'tabSelected', cb: (d: { tab: Tab }) => void): Promise<{ remove(): Promise<void> }> }`
  - `interface NativeTabBarState { tab: Tab; timerRunning: boolean; isAdmin: boolean; feedbackUnread: number; theme: Theme }`
  - `export const NativeTabBar = registerPlugin<NativeTabBarPlugin>('NativeTabBar')`
  - `isNativeTabBarAvailable(): Promise<boolean>` — `Capacitor.getPlatform() === 'ios'` かつ `isAvailable()` が `available: true`。例外は `false`
- Produces（`src/hooks/useNativeTabBar.ts`）:
  - `useNativeTabBar(state: NativeTabBarState, onSelect: (tab: Tab) => void): { active: boolean }`
  - `active` が `true` の間、`document.documentElement.style` に `--native-tab-bar-height: <height>px` を置く。`false` に戻るとき消す

- [ ] **Step 1: 失敗するテストを書く**（`vi.mock('@capacitor/core')` で `Capacitor.getPlatform` と `registerPlugin` を偽物にし、`registerPlugin` が返す偽物のプラグインを各テストで差し替える。`vi.mock('../lib/appFlags')`）

```tsx
it('スイッチが false なら active は false で、プラグインの setState を呼ばない')
it('スイッチが true でも、ios でなければ active は false')
it('スイッチが true で isAvailable が true なら active が true になり、setState を今の状態で呼ぶ')
it('tab・timerRunning・isAdmin・feedbackUnread・theme が変わるたびに setState を送り直す')
it('tabSelected を受けたら onSelect を呼ぶ')
it('タイマー中に本棚・統計の tabSelected が来ても onSelect を呼ばない')
it('管理者でないのに admin の tabSelected が来ても onSelect を呼ばない')
it('active の間、--native-tab-bar-height に getHeight の値（例 83）が入る')
it('getHeight が失敗したら active は false に戻る（Web の帯を出す）')   // Review Focus 1
it('setState が失敗したら active は false に戻る')                     // Review Focus 1
it('スイッチと isAvailable は 1 回しか問い合わせない（状態が変わっても）')
it('アンマウントでリスナーを外す')
```

- [ ] **Step 2: テストを走らせて失敗を見る**
  Run: `npx vitest run src/test/useNativeTabBar.test.tsx`
  Expected: FAIL（モジュールがない）

- [ ] **Step 3: `src/lib/nativeTabBar.ts` と `useNativeTabBar` を書く**
  - 起動時に 1 回: `fetchNativeTabBarFlag()` と `isNativeTabBarAvailable()` を `Promise.all` で待ち、両方 `true` なら `getHeight()` → CSS 変数 → `active = true`
  - 状態の変化は `useEffect` で `setState` を送る（`active` の間だけ）。失敗したら `active = false`
  - `onSelect` は ref に入れて、リスナーを張り直さない

- [ ] **Step 4: テストが通るのを確かめる**
  Run: `npx vitest run src/test/useNativeTabBar.test.tsx`
  Expected: PASS（12 件）

- [ ] **Step 5: コミット**
  `git commit -m "本物のタブバーとやりとりするフックを作る"`

---

### Task 3: App に組み込む（Web の帯との切り替え、余白、重なる表示の間は隠す）

**Files:**
- Modify: `src/App.tsx`（`<TabBar />` を出すところ）
- Create: `src/hooks/useOverlayHidesNativeBar.ts`
- Modify: `src/index.css`（`.app` の下の余白、`.banned-toast`・`.feedback-toast` の位置）
- Test: `src/test/nativeTabBarApp.test.tsx`、`src/test/tabBarCss.test.ts`（足す）

**Interfaces:**
- Consumes: `useNativeTabBar`、`NativeTabBar.setVisible`（Task 2）
- Produces: `useOverlayHidesNativeBar(active: boolean): void`。重なる表示のセレクタは `OVERLAY_SELECTOR = '.app-splash, .auth-overlay, .confirm-overlay, .help-overlay, .feedback-overlay'`（export する。Task 4 が除外に使う `.tutorial-overlay` は入れない）

- [ ] **Step 1: 失敗するテストを書く**

`src/test/nativeTabBarApp.test.tsx`（`useNativeTabBar` を `vi.mock` して `active` を切り替える小さな部品で確かめる。App 全体は描かない）:

```tsx
it('active が false なら .tab-nav（Web の帯）を出す')
it('active が true なら .tab-nav を出さない')
it('active で、.auth-overlay が出たら setVisible({visible:false})、消えたら {visible:true}')
it('.confirm-overlay と .help-overlay が両方出て、片方だけ消えても隠したまま')   // Review Focus 3
it('.app-splash が出ている間は隠す')                                              // Review Focus 5
it('.tutorial-overlay が出ても隠さない')
it('active が false なら setVisible を呼ばない')
```

App の側の振る舞い（`src/App.tsx` の中の `useEffect` で書く）:

```tsx
it('管理を開いたまま管理者でなくなったら、タイマーに戻す')   // Review Focus 2（tab === 'admin' && !isAdmin → setTab('timer')）
```

`src/test/tabBarCss.test.ts` に足す:

```ts
it('.app の下の余白に --native-tab-bar-height を使う')       // padding-bottom: var(--native-tab-bar-height, 0px)
it('.banned-toast と .feedback-toast の bottom に --native-tab-bar-height を足す')
```

- [ ] **Step 2: テストを走らせて失敗を見る**
  Run: `npx vitest run src/test/nativeTabBarApp.test.tsx src/test/tabBarCss.test.ts`
  Expected: FAIL

- [ ] **Step 3: 実装する**
  - `App.tsx`: `const { active } = useNativeTabBar({ tab, timerRunning, isAdmin, feedbackUnread, theme }, setTab)`。`{!active && <TabBar ... />}`。`useOverlayHidesNativeBar(active)`
  - `useOverlayHidesNativeBar`: `MutationObserver` で `document.body` の子孫を見張り（`childList: true, subtree: true`）、`document.querySelector(OVERLAY_SELECTOR)` の有無が変わったときだけ `setVisible` を送る。最初の 1 回も送る
  - CSS: `.app` に `padding-bottom: var(--native-tab-bar-height, 0px)`。トーストの `bottom` は `calc(今の値 + var(--native-tab-bar-height, 0px))`

- [ ] **Step 4: テストが通るのを確かめる**
  Run: `npx vitest run src/test/nativeTabBarApp.test.tsx src/test/tabBarCss.test.ts`
  Expected: PASS

- [ ] **Step 5: すべてのテスト**
  Run: `npm test`
  Expected: すべて PASS（Web の帯まわりのいまのテストも通る）

- [ ] **Step 6: コミット**
  `git commit -m "iPhone アプリでは本物のタブバーを使い、重なる表示の間は隠す"`

---

### Task 4: チュートリアル（本物のタブバーを矢印で指す）

**Files:**
- Modify: `src/components/TutorialOverlay.tsx`
- Modify: `src/App.tsx`（`<TutorialOverlay nativeTabBar={active} ... />`）
- Modify: `src/index.css`（`.tutorial-arrow`）
- Test: `src/test/tutorialNative.test.tsx`

**Interfaces:**
- Consumes: `NativeTabBar.getTabFrames`・`setInteractive`、`type TabFrame`（Task 2）
- Produces: `TutorialOverlay` の props に `nativeTabBar?: boolean`（省くと `false`。いまの動き）

- [ ] **Step 1: 失敗するテストを書く**（`NativeTabBar` を偽物にする。`getTabFrames` は `{ frames: [{tab:'timer',left:0,width:80},{tab:'bookshelf',left:80,width:80},{tab:'stats',left:160,width:80},{tab:'settings',left:240,width:80}] }` を返す）

```tsx
it('nativeTabBar のとき、開いたら setInteractive({interactive:false})')
it('完了・スキップ・閉じたら setInteractive({interactive:true})')      // Review Focus 4（アンマウントの片付けで送る）
it('nativeTabBar のとき、タブのステップでスポットライト（.tutorial-spotlight）を出さない')
it('タブのステップで、カードの説明の先頭に「下の本棚のタブ」と出る')  // タイマー・本棚・統計・設定で同じ形
it('矢印（.tutorial-arrow）の left が、そのタブの真ん中（本棚なら 120px）')
it('getTabFrames が失敗したら矢印を出さず、カードは画面の真ん中')
it('nativeTabBar でないときは、いまと同じくスポットライトを出す')
```

- [ ] **Step 2: テストを走らせて失敗を見る**
  Run: `npx vitest run src/test/tutorialNative.test.tsx`
  Expected: FAIL

- [ ] **Step 3: 実装する**
  - `Step` に `tab` があるステップは、本物のタブバーのときはセレクタを使わず、`getTabFrames()` の結果から `tab` の枠を探す
  - カードは画面の下のほう（`bottom: calc(var(--native-tab-bar-height, 0px) + 20px)`）に置き、矢印はカードの下に `left: frame.left + frame.width / 2`
  - 説明の先頭の文: `下の${TAB_LABEL[tab]}のタブ`（`TAB_LABEL = { timer: 'タイマー', bookshelf: '本棚', stats: '統計', settings: '設定' }`）
  - 暗い幕はいまの `.tutorial-overlay`（スポットライトなし）のまま

- [ ] **Step 4: テストが通るのを確かめる**
  Run: `npx vitest run src/test/tutorialNative.test.tsx src/test/tutorialPosition.test.tsx`
  Expected: PASS（いまのチュートリアルのテストも通る）

- [ ] **Step 5: コミット**
  `git commit -m "本物のタブバーのときは、チュートリアルで矢印を使ってタブを指す"`

---

### Task 5: iPhone 側（Swift）

**Files:**
- Create: `ios/App/App/PomoBridgeViewController.swift`
- Create: `ios/App/App/NativeTabBarPlugin.swift`
- Modify: `ios/App/App/CapacitorView.swift`（`CAPBridgeViewController()` → `PomoBridgeViewController()`。型も合わせる）
- Modify: `ios/App/App.xcodeproj/project.pbxproj`（2 つのファイルを、`CapacitorView.swift` と同じ形で PBXBuildFile・PBXFileReference・グループ・Sources に足す。ID は 24 桁の 16 進で、ほかと重ならないもの）

**Interfaces:**
- Consumes: Task 2 の `NativeTabBarPlugin` の形（名前 `NativeTabBar`、メソッド名、引数と戻り値のキー）。Swift の側はこれに合わせる
- Produces: なし（最後の作業）

- [ ] **Step 1: `PomoBridgeViewController`（`CAPBridgeViewController` の子）を書く**
  - `capacitorDidLoad()` で `bridge?.registerPluginInstance(NativeTabBarPlugin())`
  - `UITabBar` を `view` に足し、左・右・下を `view` のはしに合わせる（Auto Layout。上は決めない）。最初は `isHidden = true`（`setState` が来るまで出さない）
  - `UITabBarDelegate` で押されたタブをプラグインに渡す

- [ ] **Step 2: `NativeTabBarPlugin`（`CAPPlugin, CAPBridgedPlugin`）を書く**
  - `identifier = "NativeTabBarPlugin"`, `jsName = "NativeTabBar"`、`pluginMethods` に 6 つ（すべて `CAPPluginReturnPromise`）
  - `isAvailable`: `if #available(iOS 26, *) { true } else { false }` を `["available": ...]` で返す
  - `setState`: 並びを `tab` の値の配列で作り（`isAdmin` のときだけ `admin` を `settings` の前に入れる）、並びが変わったときだけ `items` を作り直す。`selectedItem`、本棚・統計の `isEnabled = !timerRunning`、管理の `badgeValue`（0 なら `nil`）、`overrideUserInterfaceStyle`（`light`・`dark`・`system` → `.light`・`.dark`・`.unspecified`）。最後に `isHidden = false`
  - `setVisible`・`setInteractive`: `isHidden`・`isUserInteractionEnabled`
  - `getTabFrames`: 各タブのボタンの位置を Web の画面（`webView`）の座標に直して `[{tab,left,width}]`（タブのボタンが取れないときは、タブバーの幅を数で割った等分）
  - `getHeight`: `view.bounds.height - tabBar.frame.minY`（`layoutIfNeeded()` のあと）
  - タブが押されたら `notifyListeners("tabSelected", data: ["tab": tab])`
  - UI を触る処理は `DispatchQueue.main.async` の中で行う

- [ ] **Step 3: 書いたものを見直す**（ビルドできないので、目で確かめる）
  - Run: `grep -c "PomoBridgeViewController.swift\|NativeTabBarPlugin.swift" ios/App/App.xcodeproj/project.pbxproj`
    Expected: `8`（各ファイル 4 か所: BuildFile・FileReference・グループ・Sources）
  - Run: `grep -o '"[a-zA-Z]*"' ios/App/App/NativeTabBarPlugin.swift | sort -u` に、`isAvailable` `setState` `setVisible` `setInteractive` `getTabFrames` `getHeight` `tabSelected` がすべてある
    Expected: 7 つすべて出る

- [ ] **Step 4: CLAUDE.md に書き足す**（「気をつけること」に）
  - 本物のタブバーは Supabase の `app_flags` の `native_tab_bar` で止められること。止め方の SQL
  - iPhone 側のコードは PR では確かめられず、承認後の TestFlight で初めてビルドされること

- [ ] **Step 5: CI と同じ確認をして、コミット**
  Run: `npx tsc -b --noEmit && npm run lint && npm test && npm run build`
  Expected: すべて成功
  `git commit -m "iPhone 側に本物のタブバーとプラグインを足す"`

---

## マージのあと（利用者と一緒に）

1. 承認すると、マイグレーション（`app_flags`、値は「使わない」）と iOS のビルドが走る
2. TestFlight に届いたら、Supabase で `native_tab_bar` を「使う」にして、アプリを開き直す
3. 設計メモの「確かめ方」の項目を確かめる。合格の条件（浮かぶカプセル・レンズの動き）を満たさなければ「使わない」に戻して、作り方 B を考える
