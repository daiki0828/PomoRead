# 共有の拡張（iPhone の共有から読書メモを送る）の準備

Issue #319。ほかのアプリの「共有」から PomoRead に文を送るための、Apple の開発者サイトでの準備。
本番への反映を**承認する前に**、一度だけ行う（承認のあとの Codemagic のビルドで、この設定を使うため）。

## なぜ要るか

共有の拡張は、PomoRead 本体とは別の小さなアプリとして扱われる。
本体と拡張が同じ置き場所（App Group）を読み書きできるように、Apple に「この 2 つは同じグループ」と登録する。

## 手順（https://developer.apple.com/account → Certificates, IDs & Profiles）

1. **App Group を作る**
   - Identifiers → 右上の「＋」→ **App Groups** → Continue
   - Description: `PomoRead`、Identifier: `group.com.readingpomodoro.app` → Continue → Register
2. **本体の ID で App Groups を有効にする**
   - Identifiers → `com.readingpomodoro.app` を開く
   - Capabilities の **App Groups** にチェック → 右の「Configure」→ `group.com.readingpomodoro.app` を選ぶ → Continue → Save
   - 「プロファイルが無効になる」旨の確認が出たら Confirm（Codemagic が次のビルドで作り直す）
3. **共有の拡張の ID を登録する**
   - Identifiers → 「＋」→ **App IDs** → **App** → Continue
   - Description: `PomoRead Share`、Bundle ID: **Explicit** で `com.readingpomodoro.app.share`
   - Capabilities の **App Groups** にチェック → Continue → Register
   - 登録した `com.readingpomodoro.app.share` を開き、App Groups の「Configure」で `group.com.readingpomodoro.app` を選ぶ → Save

## そのあと

- プロファイル（Profiles）は手で作らなくてよい。Codemagic のビルドが `fetch-signing-files --create` で 2 つ分を作る（`codemagic.yaml`）
- 承認のあとのビルドが TestFlight に届いたら、Safari などで文を選んで「共有」→「PomoRead」が出るか確かめる
  - 出ないとき: 共有の一覧のいちばん右の「その他」で PomoRead をオンにする

## うまくいかないとき

- Codemagic のログに `No profile for com.readingpomodoro.app.share` → 手順 3 が済んでいない
- ビルドは通るが、送ったメモが PomoRead に入らない → 手順 2 か 3 で App Group を選び忘れている（本体と拡張の両方で選ぶ）
