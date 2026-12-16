# iPhone の共有から読書メモを送る 手順書

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** ほかのアプリの共有から PomoRead に文を送り、次に PomoRead を開いたときに本の引用のメモとして取り込む。

**Architecture:** 共有の拡張（Swift・SwiftUI）が App Group の UserDefaults に「送られたメモ」を積み、PomoRead は自前の Capacitor の部品 `ShareInbox` でそれを読み、Web 側の純粋な関数で本とメモに直して、いつもの保存の流れ（`handleAddBook`・`handleSaveNote`）に渡す。本の一覧は PomoRead が同じ場所に書き出す。

**Tech Stack:** React + TypeScript（Vitest）、Swift（Capacitor 9 の部品、SwiftUI の共有の拡張）、Codemagic

**Spec:** `docs/superpowers/specs/2026-12-16-share-extension-design.md`

## Global Constraints

- App Group: `group.com.readingpomodoro.app`。共有の拡張の ID: `com.readingpomodoro.app.share`。本体の ID: `com.readingpomodoro.app`。チーム: `DS4N2VZ8SY`
- 置き場所は `UserDefaults(suiteName: "group.com.readingpomodoro.app")`。キーは 2 つ、値はどちらも JSON の文字列
  - `pr_share_books`: `[{ "id": string, "title": string, "status": "reading" | "want" | "done" }]`（PomoRead が書く。ログアウトでキーごと消す）
  - `pr_share_inbox`: `[{ "id": string, "text": string, "page": number | null, "bookId": string | null, "newBook": { "id": string, "title": string, "author": string } | null, "createdAt": string（ISO 8601） }]`（共有の拡張が足し、PomoRead が読んだものを消す）。`bookId` と `newBook` はどちらか一方だけ
- ログインの鍵やメモの本文以外の個人の情報は置かない
- ページは空か 1〜999999 の整数。文・タイトル・著者名は前後の空白を除いて空なら保存できない
- 引用の形: 各行の頭に `> `、最後の行の終わりに（ページがあれば）`（p.数字）`。メモの id は共有の拡張が作った `id` をそのまま使う
- 新しい本: 状態「読書中」（`reading`）、ページ数 0、ジャンル「その他」、`author` は `formatAuthor` を通す
- Web・Android では共有の部品は何もしない（`src/lib/native.ts` の `isApp()` で分ける）
- Swift のコードは PR でビルドされない。承認のあとの Codemagic で初めてビルドされる（`CLAUDE.md` の iOS の部品と同じ）
- コミットは日本語。最後に `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` と `Claude-Session: https://claude.ai/code/session_019ueXVor3fz7mirZ6nUWf2M`

## Review Focus

- 取り込みの途中でアプリが閉じても、同じメモが二重にならない（メモの id が同じなので上書きになる。消すのは保存を頼んだあと）
- `pr_share_inbox` が壊れた JSON や、知らない形の行を含むときは、読める行だけ取り込み、読めない行は捨てて消す（アプリは止まらない）
- 新しい本を付けたメモが 2 件あり、同じ `newBook.id` を指すとき、本は 1 冊だけ足す
- ログインしていないとき（`user` が null）は取り込まない（あとでログインしたときに取り込む）
- 取り込む前に本棚のデータを読み終えている（`dataLoaded`）。読み終える前に取り込むと、本がないと判断して捨ててしまう

---

### Task 1: 送られたメモを本とメモに直す（純粋な関数）

**Files:**
- Create: `src/lib/shareInbox.ts`
- Test: `src/test/shareInbox.test.ts`

**Interfaces:**
- Produces: `export interface ShareBookEntry { id: string; title: string; status: BookStatus }`
- Produces: `export interface SharedNote { id: string; text: string; page: number | null; bookId: string | null; newBook: { id: string; title: string; author: string } | null; createdAt: string }`
- Produces: `export function shareBookList(books: Book[]): ShareBookEntry[]`（読書中 → 読みたい → 読了、同じ中は `books` の並び。タイトルは trim）
- Produces: `export function parseInbox(json: string | null): SharedNote[]`（形の合わない行は除く）
- Produces: `export function quoteBody(text: string, page: number | null): string`
- Produces: `export function importShared(items: SharedNote[], books: Book[]): { newBooks: Book[]; notes: ReadingNote[] }`

- [ ] **Step 1: 失敗するテストを書く**
  - `shareBookList`: 状態が done・reading・want・reading の本 → reading 2 冊（元の並び）→ want → done
  - `parseInbox`: `null`・`'壊れた'`・`'{}'` は `[]`。`text` が文字列でない行、`bookId` も `newBook` もない行、ページが 0 や小数の行は除き、正しい行だけ返す
  - `quoteBody('一行目\n二行目', 42)` は `'> 一行目\n> 二行目（p.42）'`、`quoteBody(' 言葉 ', null)` は `'> 言葉'`（前後の空白は除く）
  - `importShared`: `bookId` が本棚にある → その本のメモ（`id`・`createdAt`・`updatedAt` は送られた値、`page` はページ、`sessionId` なし）
  - `importShared`: `bookId` が本棚にない → 捨てる
  - `importShared`: `newBook` → 状態 `reading`・ページ数 0・ジャンル「その他」・`currentPage` 0・`sessions` 0 の本を足し、メモはその本に付く。`author` は `formatAuthor` を通した値
  - `importShared`: 同じ `newBook.id` のメモが 2 件 → 本は 1 冊
  - `importShared`: 本棚に同じタイトルと著者名（trim して同じ）の本がある → 足さずにその本に付ける
- [ ] **Step 2: 失敗を確かめる** — Run: `npx vitest run src/test/shareInbox.test.ts` / Expected: FAIL（ファイルがない）
- [ ] **Step 3: 作る**
- [ ] **Step 4: 通るのを確かめる** — Expected: PASS
- [ ] **Step 5: コミット**「共有で送られたメモを本とメモに直す（#319）」

### Task 2: iPhone の部品 ShareInbox（Web 側の呼び出しと Swift）

**Files:**
- Modify: `src/lib/native.ts`
- Create: `ios/App/App/ShareInboxPlugin.swift`
- Modify: `ios/App/App/PomoBridgeViewController.swift`（`registerPluginInstance(ShareInboxPlugin())`）
- Modify: `ios/App/App/App.entitlements`（`com.apple.security.application-groups` に `group.com.readingpomodoro.app`）
- Test: `src/test/native.test.ts`

**Interfaces:**
- Consumes: `ShareBookEntry`・`SharedNote`・`parseInbox`（Task 1）
- Produces（`native.ts`）: `export async function writeShareBooks(list: ShareBookEntry[] | null): Promise<void>`（null はキーを消す）、`export async function readSharedNotes(): Promise<SharedNote[]>`、`export async function removeSharedNotes(ids: string[]): Promise<void>`。iPhone アプリ以外・部品がないとき・失敗したときは何もしない／`[]`（投げない）
- Produces（Swift `ShareInboxPlugin`、jsName `ShareInbox`）: `setBooks({ json: string | null })`、`getInbox() → { json: string | null }`、`remove({ ids: string[] })`（`pr_share_inbox` を読み、その id の行を除いて書き戻す）

- [ ] **Step 1: 失敗するテストを書く**（`native.test.ts` の今の偽の Capacitor の作りにならう）
  - アプリのとき `writeShareBooks([...])` が `ShareInbox.setBooks` を `{ json: JSON.stringify(list) }` で、`writeShareBooks(null)` が `{ json: null }` で呼ぶ
  - アプリのとき `readSharedNotes()` が `getInbox` の `json` を `parseInbox` で読んだものを返す。`getInbox` が投げたら `[]`
  - アプリのとき `removeSharedNotes(['a'])` が `remove({ ids: ['a'] })`
  - Web のとき、3 つとも部品を呼ばず、`readSharedNotes()` は `[]`
- [ ] **Step 2: 失敗を確かめる** — Run: `npx vitest run src/test/native.test.ts` / Expected: FAIL
- [ ] **Step 3: 作る**（Swift は `KeepAwakePlugin.swift` と同じ形。UserDefaults の読み書きはどのスレッドでもよい）
- [ ] **Step 4: 通るのを確かめる** — Expected: PASS
- [ ] **Step 5: コミット**「共有の置き場所を読み書きする iPhone の部品を足す（#319）」

### Task 3: アプリで書き出しと取り込みをする

**Files:**
- Create: `src/hooks/useShareInbox.ts`
- Modify: `src/App.tsx`、`src/index.css`
- Test: `src/test/useShareInbox.test.tsx`

**Interfaces:**
- Consumes: `shareBookList`・`importShared`（Task 1）、`writeShareBooks`・`readSharedNotes`・`removeSharedNotes`（Task 2）
- Produces: `export function useShareInbox(opts: { loggedIn: boolean; ready: boolean; books: Book[]; onAddBook: (b: Book) => void; onSaveNote: (n: ReadingNote) => void }): { message: string | null; dismiss: () => void }`

- [ ] **Step 1: 失敗するテストを書く**（`../lib/native` を vi.mock）
  - `loggedIn && ready` のとき、本が変わるたびに `writeShareBooks(shareBookList(books))`。`loggedIn` が false になると `writeShareBooks(null)`
  - `loggedIn && ready` になったときに 1 回取り込む: 送られたメモ 2 件（既存の本 1・新しい本 1）→ `onAddBook` 1 回、`onSaveNote` 2 回、そのあと `removeSharedNotes` に 2 件の id、`message` が「共有から 2 件のメモを入れました（本を 1 冊足しました。ページ数などは本の画面の「編集」から入れられます）」
  - 本を足さないときの `message` は「共有から 1 件のメモを入れました」
  - 本がもうなくて捨てたメモの id も `removeSharedNotes` に入る。取り込めた件数が 0 なら `message` は null のまま
  - `ready` が false の間は `readSharedNotes` を呼ばない。`loggedIn` が false の間も呼ばない
  - アプリが裏から戻ったとき（`@capacitor/app` の `appStateChange` で `isActive: true`。vi.mock で発火させる）にも取り込む
  - 取り込みが重なって走らない（読んでいる間にもう一度戻っても、`readSharedNotes` は 1 回）
- [ ] **Step 2: 失敗を確かめる** — Run: `npx vitest run src/test/useShareInbox.test.tsx` / Expected: FAIL
- [ ] **Step 3: 作る**
  - App.tsx: `useShareInbox({ loggedIn: !!user, ready: dataLoaded, books, onAddBook: handleAddBook, onSaveNote: handleSaveNote })`。`message` は画面の下に `role="status"` の小さな知らせで出し、6 秒で消える（閉じるボタンも付ける。今の `feedback-toast` の見た目にそろえる）
  - `appStateChange` の購読は `@capacitor/app` を動的に読み込む（今の `appUrlOpen` と同じやり方）。アプリでないときは購読しない
- [ ] **Step 4: 通るのを確かめる** — Expected: PASS
- [ ] **Step 5: コミット**「アプリを開いたときに共有のメモを取り込む（#319）」

### Task 4: 共有の拡張（Swift）と、プロジェクト・署名の設定

**Files:**
- Create: `ios/App/ShareExtension/ShareViewController.swift`、`ios/App/ShareExtension/ShareForm.swift`、`ios/App/ShareExtension/Info.plist`、`ios/App/ShareExtension/ShareExtension.entitlements`
- Modify: `ios/App/App.xcodeproj/project.pbxproj`（新しいターゲット `ShareExtension`、本体の「Embed Foundation Extensions」）
- Modify: `codemagic.yaml`

**Interfaces:**
- Consumes: Global Constraints の JSON の形とキー

- [ ] **Step 1: 共有の拡張を作る**
  - `ShareViewController`（`UIViewController`）が `extensionContext` の入力から文（`public.plain-text`）か URL（`public.url`、文字として）を取り出し、SwiftUI の `ShareForm` を `UIHostingController` で出す
  - `ShareForm`: 見出し「PomoRead に送る」、本の選択（`pr_share_books` の本と、`pr_share_inbox` の `newBook` で、まだ本棚にない本。最後に「新しい本を足す」）、ページ（数字のキーボード）、文（直せる）。新しい本ではタイトルと著者名の欄
  - はじめに選ぶ本: App Group の `pr_share_last_book`（前回選んだ本の id）、なければ一覧の最初の `reading`、なければ一覧の最初
  - 保存できないとき: `pr_share_books` がない →「PomoRead を開いてログインしてください」。文が空・ページが不正・新しい本の欄が空 →「保存」を押せない
  - 保存: `UUID().uuidString.lowercased()` で id を作り、`pr_share_inbox` に 1 行足して書き戻す。新しい本の id も同じく作る。「保存しました。PomoRead を開くと読書ノートに入ります」を 1.2 秒出して `completeRequest`
  - Info.plist: `NSExtensionPointIdentifier` = `com.apple.share-services`、`NSExtensionPrincipalClass` = `$(PRODUCT_MODULE_NAME).ShareViewController`、`NSExtensionActivationRule` は文と URL（`NSExtensionActivationSupportsText` = true、`NSExtensionActivationSupportsWebURLWithMaxCount` = 1）、表示名 `PomoRead`
- [ ] **Step 2: Xcode のプロジェクトに足す** — `project.pbxproj` にターゲット・ファイル・ビルド設定（`PRODUCT_BUNDLE_IDENTIFIER = com.readingpomodoro.app.share`、`IPHONEOS_DEPLOYMENT_TARGET = 16.0`、`CODE_SIGN_ENTITLEMENTS = ShareExtension/ShareExtension.entitlements`、`SKIP_INSTALL = YES`、`MARKETING_VERSION`・`CURRENT_PROJECT_VERSION` は本体と同じ値）と、本体の依存・埋め込み（`.appex` を `PlugIns` へ）を足す。新しい ID は既存と重ならない 24 桁の 16 進
- [ ] **Step 3: 署名とビルドの設定**（`codemagic.yaml`）
  - `fetch-signing-files` を `com.readingpomodoro.app` と `com.readingpomodoro.app.share` の 2 回にする
  - 「Set build number」で共有の拡張の Info.plist の `CFBundleVersion` も同じ番号にする
  - 「Build iOS」でプロファイルを ID ごとに探し（`security cms -D` で `Entitlements.application-identifier` が `DS4N2VZ8SY.<ID>` のもの）、ExportOptions の `provisioningProfiles` に 2 つとも入れる
- [ ] **Step 4: 確かめる** — Run: `python3 -c "import plistlib;[plistlib.load(open(p,'rb')) for p in ['ios/App/ShareExtension/Info.plist','ios/App/ShareExtension/ShareExtension.entitlements','ios/App/App/App.entitlements']]"` と、`project.pbxproj` の `{` と `}` の数がそろっていること、`npx -y -p node@24 node node_modules/@capacitor/cli/bin/capacitor sync ios` が通ること / Expected: すべてエラーなし。Swift のビルドは承認後の Codemagic で確かめる
- [ ] **Step 5: コミット**「共有の拡張を足し、署名とビルドを 2 つ分にする（#319）」

### Task 5: 文書と全体の確認

**Files:**
- Create: `docs/share-extension-setup.md`（Apple の開発者サイトでの手順。画面の順に: Identifiers → App Groups で `group.com.readingpomodoro.app` を登録 → 本体の ID で App Groups を有効にしてグループを選ぶ → `com.readingpomodoro.app.share` を登録して同じくグループを選ぶ。終わったら Codemagic が新しいプロファイルを作るので、手で作るものはない）
- Modify: `CLAUDE.md`（「気をつけること」に 1 項目: 仕組み・キー・ファイルの場所・PR では確かめられないこと・置き場所の JSON の形を変えるときは Swift と `shareInbox.ts` の両方を変えること）

- [ ] **Step 1:** 上の 2 つを書く
- [ ] **Step 2:** Run: `npx tsc -b --noEmit && npm run lint && npm test && npm run build` / Expected: すべて成功
- [ ] **Step 3: コミット**「共有の拡張の準備の手順と仕組みを書く（#319）」
