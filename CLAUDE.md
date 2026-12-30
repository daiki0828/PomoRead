# PomoRead 開発メモ（Claude Code 向け）

新しいセッションの開始時に自動で読み込まれる。作業の約束と、前のセッションからの引き継ぎをまとめる。
公開リポジトリなので、秘密の値（トークン・鍵・パスフレーズ）や個人のメールアドレスは書かない。

## 進め方の約束

- 返答は日本語で、専門用語は避けてやさしく書く
- 秘密の値はチャットに貼ってもらわない。Supabase の Secrets、GitHub の Secrets、Claude の環境の network secrets などに、本人が直接入れる
- 不具合は、先に失敗するテストを書いて原因を確かめてから直す
- push する前に、CI と同じ確認をする: `npx tsc -b --noEmit` → `npm run lint` → `npm test` → `npm run build`
- 設計メモや手順書など、見てもらうファイルを知らせるときは、ファイルの場所だけでなく、置いてあるブランチ名と GitHub で開けるリンク（`https://github.com/daiki0828/PomoRead/blob/<ブランチ>/<ファイル>`）も書く（master にまだないことが多いため）
- アプリ全体を手で試すテストは、`docs/testing/README.md` の進め方（記録 → 確かめ役 → 突き合わせ）で行う。ひな形は `docs/testing/templates/`
- テストがコードのどれだけを通るか（カバレッジ）は `npm run test:coverage` で測れる。結果は画面と `coverage/index.html` に出る。CI では測っていない（決まった割合も設けていない）

### PR からマージ・本番反映までの流れ

1. 変更はすべて作業用ブランチで行い、PR は**ドラフト**で作る。ドラフトは「作業中なのでマージしない」という目印
   - ブランチの名前は `<種類>/<Issue の番号>-<中身>`（例: `feature/274-note-share`）。先頭に `claude/` は付けない。中身は短い英語で、単語は `-` でつなぐ
   - 種類は `feature`（機能）・`fix`（不具合）・`design`（見た目）・`ci`（CI・デプロイ）・`docs`（文書）・`refactor`・`test`・`setup`（開発環境・パッケージ）
   - Issue のない小さな直しは番号を除く（例: `fix/login-gap`）
   - Dependabot（`dependabot/...`）・毎月の候補の本（`bot/bundled-books-<年月>`）・Revert（`revert-...`）は、GitHub や仕組みが付ける名前のまま
2. 作業が終わり、CI がすべて成功したら、Claude が PR を **Ready for review** に切り替えて、チャットでも知らせる。**Ready for review の PR だけマージしてよい**
3. マージは利用者が行う。Claude はマージしない（Dependabot の PR だけは下の例外がある）
   - **Dependabot の PR**（利用者と決めたこと）: Claude が更新の中身（変更履歴）を調べ、アプリへの影響を判断する
     - 影響が小さいとき: CI が通ったら Claude がマージしてよい。マージしたこと（どの部品を何から何へ、変わった点、アプリへの影響）を必ず報告する
     - 影響が大きいとき: 何もしない（マージも、まとめる PR も作らない）。マージしたら何が変わるかを報告して、利用者の判断を待つ
     - 同じ版にそろえる必要がある部品（Capacitor の core・cli・ios・android など）は、1 つの PR にまとめてから同じように扱い、元の PR は閉じる
     - master より古い PR はマージできない（ルールで最新を求めている）ので、`gh api -X PUT repos/daiki0828/PomoRead/pulls/<番号>/update-branch` で master を取り込み、CI が通ってからマージする
4. 開いている PR にあとから変更を足すときは、push の**前に** PR をドラフトに戻し、チャットでも伝える（push とマージが重なると、追加分が master に入らない。PR #102 で実際に起きた）
5. マージすると、`deploy.yml` が master の版を**プレビュー**として公開し、本番の前で止まる
   - プレビューは、いつも同じアドレス **https://staging.pomoread.com** で開ける（承認待ちの最新の版が出る）
   - マージした PR には、まず承認・却下の画面のリンクが数秒でコメントされ、プレビューができると（30 秒ほど）同じコメントにプレビューのアドレスが書き足される。Claude もアドレスを知らせる
   - マージした PR には、ラベル **`承認待ち`** が自動で付く。承認して本番に反映されると、`本番反映済み` に自動で付け替わる（`deploy.yml` の `labels` ジョブ、`.github/scripts/relabel-released.sh`）
     - 承認待ちの PR の一覧: Pull requests タブで `is:pr is:merged label:承認待ち` と絞り込む（https://github.com/daiki0828/PomoRead/pulls?q=is%3Apr+is%3Amerged+label%3A%E6%89%BF%E8%AA%8D%E5%BE%85%E3%81%A1）
     - 却下（Reject）した版の PR は `承認待ち` のまま残り、次に承認した版に含まれた時点で付け替わる（master に入ったままなので、次の承認で一緒に本番に出るため）
   - `staging.pomoread.com` は独自ドメインなので Vercel のログインなしで誰でも開ける。検索サイトには載らないようにしてある（`vercel.json` の `X-Robots-Tag`）
   - Google ログインは、Supabase に登録したアドレスでしか戻れないので、プレビューではメールでのログインを使う
6. 利用者がプレビューを確かめて、Actions の画面（または GitHub Mobile アプリの通知）の「Review deployments」で **production** を承認すると、データベース（マイグレーション・Edge Function）と pomoread.com に反映され、そのあと Codemagic の iOS ビルドが始まる
   - プレビューの確認は、このマージ後・承認前の 1 回でよい（本番に出る版そのものなので）。見た目を大きく変えるときは、PR のプレビューで先に見てもよい
7. Claude は、承認後の反映と、Codemagic の iOS ビルド・TestFlight への配信が終わるまで見届けて、結果を知らせる
   - PR がマージされたら、Claude はその版の `deploy.yml` の実行を見張り始める。利用者が「承認しました」と知らせなくても、承認されたことに自分で気づいて、そのまま反映と TestFlight への配信まで見届ける（承認を待つ間は、承認待ちであることだけを伝えて待つ）
   - 承認されたことに気づいたら、それより古い承認待ちの `deploy.yml` の実行を、聞かずに取り消す（新しい実行に古い変更もすべて入っているため。利用者と決めたこと）。新しい実行は残す
8. マイグレーションは、元に戻す手順も書けるように作る

### ラベル・マイルストーン・プロジェクト

PR を作ったら、毎回ラベルとマイルストーンを付ける（PR の番号に、Issue と同じやり方で付けられる。下の「GitHub の操作」）。

- **ラベル**: `labels.json` の定義から、内容に合うものを付ける（複数可）
  - 不具合の修正 → `fix`、機能追加 → `feature`、仕様の変更 → `spec-change`
  - 画面 → `screen`、見た目 → `design`、CI・デプロイ → `ci-cd`、文書 → `documentation`
  - リファクタリング → `refactor`、テスト → `test`、開発環境・パッケージ → `setup`
  - `承認待ち`・`本番反映済み` は `deploy.yml` が自動で付け外しするので、Claude は付けない
- **マイルストーン**: 次の 3 つから選ぶ。どれにも当てはまらないアプリの改善や不具合の修正も「保守・運用」に入れる
  - `Android 版の配信`（番号 1）: Google Play で配信するまで
  - `App Store 公開`（番号 2）: TestFlight から App Store で一般公開するまで
  - `保守・運用`（番号 3）: 依存パッケージの更新、CI の改善、期限のあるものの対応、日々の改善・修正
- **プロジェクト**: GitHub Projects の「PomoRead」（daiki0828 の個人のプロジェクト、非公開）。列は自動で動くので、Claude が操作する必要はない
  - 列は日本語の名前にしている。`move-released-to-done.sh` は列を名前で探すので、名前を変えるときはスクリプトも直す
  - 未着手: 開いた Issue と PR が自動で入る（Auto-add）
  - 作業中: PR を開いた（ドラフトも含む）・開き直した・説明を書き直したときに、`project-in-progress.yml` がその PR と、説明の `Closes #番号` で結び付いた開いている Issue を移す（「未着手」か列が空のものだけ。`.github/scripts/move-opened-to-in-progress.sh`、テストは `bash .github/scripts/tests/move-opened-to-in-progress.test.sh`）。Issue だけで作業するときは手で移す
  - 種類: 選択肢の項目「種類」（`PR`・`Issue`）。PR を開いた・開き直した・説明を書き直したときに、`project-in-progress.yml` が PR に「PR」を入れる（Issue には入れない）。Dependabot の PR や毎月の候補の本の PR では、この仕組みが動かないので、本番反映の承認のたびに `deploy.yml` の `project` ジョブが「種類」の空の PR に「PR」を入れる（`.github/scripts/move-released-to-done.sh`、テストは `bash .github/scripts/tests/move-released-to-done.test.sh`）。ボードの並べ方を「種類」→「優先度」にして、どの列でも PR を Issue より上に出す。項目の名前と選択肢の名前を変えるときはスクリプトも直す
  - 承認待ち: PR をマージすると移る（プロジェクトの「Pull request merged」の設定）。master には入ったが、本番にはまだ出ていない
  - 本番反映済み: 本番への反映が承認されると、`deploy.yml` の `project` ジョブが、今回反映した版に含まれる PR を移す（`.github/scripts/move-released-to-done.sh`）。閉じた Issue もここに移る
  - マージせずに閉じた PR（Dependabot の PR をまとめて取り込んだときなど）は、どの列にも自動で動かないので、`project` ジョブが承認のたびにアーカイブする（プロジェクトの「Item closed」は Issue だけが対象のため）
  - `project` ジョブは GitHub の Secrets の `PROJECT_TOKEN`（プロジェクトを読み書きできるトークン）を使う
  - ビューは 4 つ: `ボード`（Status の列）・`一覧`（表。Labels・Milestone・Type を表示）・`マイルストーン別`（Board の Swimlanes を Milestone にしたもの。Board の列の分け方は Status しか選べないため）・`ロードマップ`（Roadmap。Dates に `開始日`・`終了日`、Markers に Milestone。絞り込みは `-status:本番反映済み`）
  - 日付の入っていない Issue はロードマップに横棒が出ない。予定が決まったら開始日・終了日を入れる。マイルストーンに期限（Due date）を入れると、ロードマップに目印が出る
  - Insights（右上）のグラフは 2 つ: `Burn up`（完了した数の推移。最初からあるもの）・`Status ごとの件数`（Stacked bar。X-axis が Status、Group by が Milestone）
  - **Auto-archive items**（プロジェクトの Workflows）をオンにしている。条件は `is:issue,pr is:closed,merged updated:<@today-4w`（閉じた・マージしてから 4 週間たったものを、12 時間ごとに自動でしまう）。しまったものは右上の … → Archived items で見られ、Restore で戻せる
    - マージしてから 4 週間以上承認しないと、PR が「承認待ち」のまましまわれ、承認しても「本番反映済み」に自動で移らない。そのときは Archived items から Restore する（まだ承認していなければ次の承認で移る。承認済みなら手で「本番反映済み」へ移す）
    - 2 週間ではなく 4 週間にしているのは、この食い違いを起こしにくくするため

### Issue の作り方

- **作業を始める前に、Issue を作る**（頼まれなくても作る）。新しい機能・不具合の修正・調査など、PR になる作業はすべて対象。すでに対応する Issue があれば、それを使う
  - 大きな作業は、相談で中身が決まった時点で親と子の Issue に分けて作っておき、作業はその子の Issue ごとに進める
  - レビューで見つかって今回は直さないこと（あとで対応するもの）も、Issue に残す
- Claude が Issue を作るときは、**Type・ラベル・マイルストーン・優先度**を付ける
  - Type は 3 つ: `Task`（作業）・`Bug`（不具合）・`Feature`（機能の要望）。Issue テンプレートと同じ考え方で選ぶ（不具合の報告 → Bug、機能の要望 → Feature、調査・質問 → Task）
  - Issue の Fields（独自の項目）がある（daiki0828 のアカウントの設定 → Planning → Issue fields で作ったもの。Permissions は Restricted で、見るのも変えるのもリポジトリに書き込める人だけ）
    - **`優先度`**（Single select・ID `51056939`）: `高`（公開や利用者に大きく関わるので先にやる）・`中`（次の版までにやる）・`低`（手が空いたらやる）。Issue を作るたびに必ず付ける
    - **`開始日`**・**`終了日`**（Date）: 予定が分かっている Issue に入れる
    - 入れ方（REST）: `echo '{"issue_field_values":[{"field_id":51056939,"value":"高"}]}' | gh api -X POST repos/daiki0828/PomoRead/issues/<番号>/issue-field-values --input -`（`value` は選択肢の名前で入れられる。今入っている値は `gh api repos/daiki0828/PomoRead/issues/<番号> --jq .issue_field_values` で見られる）
    - 開始日は ID `50481801`、終了日は ID `50481834`（Date）。値は `2027-03-31` の形で入れる。例: `echo '{"issue_field_values":[{"field_id":50481801,"value":"2026-12-11"},{"field_id":50481834,"value":"2027-03-31"}]}' | gh api -X POST repos/daiki0828/PomoRead/issues/<番号>/issue-field-values --input -`
    - プロジェクト「PomoRead」の表やロードマップのビューにも出せる。ロードマップでは、View → Dates で開始日・終了日を選ぶ
- Issue に対応する PR を作るときは、PR の説明の「関連タスク」に **`Closes #番号`** を書く。Issue の Development 欄に PR がつながり、マージすると Issue が自動で閉じる
- 大きな作業は、**親の Issue と子の Issue（Sub-issues）**に分ける。先にやる必要がある Issue があるときは、Relationships の Blocked by でつなぐ

### GitHub の操作（2026/12 から）

GitHub へのつなぎ方が変わり、GitHub の MCP ツール（`mcp__github__*`）と `gh` の GraphQL（`gh pr`・`gh issue` など）が使えなくなった。`gh api` の REST で行う。

- Issue を作る: `gh api -X POST repos/daiki0828/PomoRead/issues --input <JSON>`（`title`・`body`・`labels`・`milestone`（番号）・`type`（`Task` など）を入れる）
- ラベル: `gh api -X POST repos/daiki0828/PomoRead/issues/<番号>/labels -f "labels[]=<名前>"`、マイルストーン: `gh api -X PATCH repos/daiki0828/PomoRead/issues/<番号> -F milestone=<番号>`
- 子の Issue: `gh api -X POST repos/daiki0828/PomoRead/issues/<親>/sub_issues -F sub_issue_id=<子の id>`（番号ではなく `id`）
- Blocked by: `gh api -X POST repos/daiki0828/PomoRead/issues/<番号>/dependencies/blocked_by -F issue_id=<先にやる Issue の id>`
- PR を作る: `gh api -X POST repos/daiki0828/PomoRead/pulls -f title=... -f head=<ブランチ> -f base=master -F draft=true -F body=@<ファイル>`
- Ready for review: `gh api -X POST repos/daiki0828/PomoRead/pulls/<番号>/ccr/ready_for_review`（ドラフトに戻すときは `convert_to_draft`）
- CI の結果: `gh api repos/daiki0828/PomoRead/commits/<sha>/check-runs` と `.../status`
- プロジェクト（GitHub Projects）は GraphQL でしか触れないので、Claude からは操作できない（`deploy.yml` の `project` ジョブは Actions の中で動くので問題ない）
- **Template リポジトリ（`daiki0828/Template`）の作業は、子のセッションに任せる**（利用者と決めたこと）。`create_session` で `source_url` を `https://github.com/daiki0828/Template` にした子のセッションを作り、やること（ブランチ・PR・ラベル・マイルストーン・CI のあとの Ready for review など）を書いて頼む。終わったら結果を `send_message` で返してもらい、利用者に知らせる
  - 理由: 名前が `0daiki0-s-organization/template` から変わったため、PomoRead のセッションに付いている古い名前では PR やラベルの操作が断られ、同じ名前（template）のリポジトリは 1 つのセッションに 2 つ付けられない（Template の PR #32 を作るときに起きた）

### スマホで承認・却下する

GitHub Mobile アプリを入れておくと、承認待ちになったときに通知が届き、そこから承認・却下できる。

1. GitHub Mobile アプリを入れて、daiki0828 でログインする
2. アプリの設定で、プッシュ通知の「Deployment reviews」（承認待ち）をオンにする
3. 承認待ちになると通知が届く。開いて「Review deployments」→「Production」→「Approve」または「Reject」

### バグを見つけたとき

承認しない限り本番には出ないが、直すまで master にはバグが残る。その間に承認すると、ほかの変更と一緒にバグも本番に出るので、直すまでは承認しない。

| 状況 | すること |
|---|---|
| プレビュー（マージ後・承認前）で見つけた | 1. その実行を **Reject** する（本番に出さない）<br>2. すぐ直せる小さなバグなら、Claude が直す PR を作る<br>3. 時間がかかりそうなら、マージした PR を **Revert**（取り消し）して master を戻してから、落ち着いて直す |
| 承認したあと、本番で見つけた | 1. Web は Vercel で前の版に戻す（すぐ戻せる）<br>2. Revert か、直す PR を作る |

- Revert は、マージ済みの PR のページの **Revert** ボタンで作れる（変更をそっくり元に戻す PR ができる）。Claude が作ってもよい
- Revert の PR も直す PR も、ほかの PR と同じ流れ（ドラフト → Ready for review → マージ → 承認）で出す

### PR の説明の最後の表記

2026/12 から、GitHub へのつなぎ方の仕組みが、PR の説明の最後を次の表記に**自動で置き換える**ようになった。Claude からは変えられないので、この形を決まりとする。

```
---
_Generated by [Claude Code](https://claude.ai/code)_
```

- 説明の最後に自分で表記を書かなくてよい（書いても置き換えられる）。自動の表記は、書き直したり消したりしない
- その PR を作ったセッションのリンクは、「備考」に `https://claude.ai/code/<セッションの ID>` と書く（最後の表記と一緒に消えないように）
- **絵文字は絶対に付けない**（説明のどこにも）

## 構成

| 役割 | 使っているもの |
|---|---|
| アプリ本体 | React + Vite + TypeScript |
| Web 公開 | Vercel（https://pomoread.com） |
| iOS アプリ | Capacitor（依存は SPM）→ Codemagic でビルド → TestFlight |
| データベース・ログイン | Supabase（無料プラン） |
| メール送信 | Resend（差出人は `noreply@pomoread.com` に統一） |
| 受信用メール | ImprovMX（`support@pomoread.com` を転送） |
| ドメイン・DNS | Vercel で購入・管理（自動更新オン） |

### GitHub Actions

- `ci.yml`（Run Tests）: 型チェック → lint → テスト（ビルドの確認は Vercel の PR プレビューが兼ねる）。Node 24。`node_modules` を取っておき、`package-lock.json` が変わらなければ `npm ci` を飛ばす。同じ PR に新しい push があると、古い実行は止まる
- `deploy.yml`: master への push で動く。PR に承認・却下のリンクをコメント → プレビューを公開（ビルドは Vercel 側だけで行う。本番も同じ） → Environment「production」の承認を待つ → Supabase のマイグレーション・Edge Function の反映 → Vercel への本番公開 → 承認したコミットにタグ `release-<番号>` を付けて Codemagic の iOS ビルドを始める。承認者は GitHub の Settings → Environments → production で設定する（daiki0828）。Codemagic の API トークンは GitHub の Secrets の `CODEMAGIC_API_TOKEN`
- `vercel.json`: Vercel が GitHub を見て master を自動公開するのを止めている（本番に出るのは `deploy.yml` の承認後だけにするため）。PR ごとのプレビューは Vercel が自動で作る。`staging.pomoread.com` には検索サイトに載せない印を付けている
- `pr-checks.yml`: ルールセットが求めるチェック名を PR で満たすためのもの
- `supabase-keepalive.yml`: 無料プランの自動停止を防ぐ
- `supabase-backup.yml`: 毎週の暗号化バックアップと、使い捨ての DB への復元確認
- `sync-labels.yml`: `labels.json` を GitHub のラベルにそろえる
- `cleanup-branches.yml`: 使い終わったブランチをまとめて消す（手で動かす。Actions の画面の「Run workflow」）。master に取り込み済みのブランチと、閉じた PR のブランチを消し、master と開いている PR のブランチは残す。はじめは「試し」（一覧を出すだけ）で、消すときは `dry_run` のチェックを外す。Claude のセッションからはブランチを消せないので、片付けはこれで行う。テストは `bash .github/scripts/tests/cleanup-branches.test.sh`
- `project-in-progress.yml`: PR を開いたら、プロジェクトの「作業中」に移す（Secrets の `PROJECT_TOKEN` を使う）

### Codemagic

- master への push では自動でビルドしない。本番への反映が承認されたあと、`deploy.yml` がタグ `release-<番号>` を指定して API でビルドを始め、TestFlight に配信される。順番待ちで 5〜15 分かかることがある
  - ブランチ名ではなくタグで頼むのは、承認したコミットそのものをビルドするため（その間にマージされた未承認の版をビルドしないため）
  - TestFlight のアプリも本番のデータベースを使うので、マイグレーションの反映より先に新しいアプリが届かないようにしている
- PR ではビルドしない（Issue #340。PR の Codemagic のチェックは master のルールで必須になっていない）
- 無料で使えるのは macOS のビルドが毎月 250 分まで（毎月 1 日に戻る。Codemagic の Billing の画面で使った分が見られる）。超えると `BILLING_NOT_ENABLED`（HTTP 402）でビルドを断られる。2026/12 は 254 分使って 12/16 から止まり、支払いは有効にせず 1 月まで待つことにした。本物のビルドは 1 回 15〜20 分なので、月 12 回ほどが目安
- Claude の環境「PomoRead」には Codemagic の API トークンが保存してあり、`https://api.codemagic.io/builds` でビルドの結果を確認できる（値は見えない）
- `deploy.yml` の Supabase CLI は `3.5.0` に固定している（`latest` だと最新の版を調べる問い合わせが rate limit で時々失敗していた）。バックアップ（`supabase-backup.yml`）も同じ版にそろえている（上げるときは両方を変える）
- `codemagic.yaml` の Node は `24` に固定している（`latest` だと試験版の v27 alpha が入っていた。PR #179）
- Xcode は、指定しないと最新が使われる。2026/12/2 に 27 に変わったとき、UIScene を使っていない Capacitor 8 のアプリは開いた瞬間に閉じるようになった（ビルド 170〜181。PR #177 で 26.6 に固定した）。Capacitor 9（PR #176）で UIScene になったので、その PR で固定を外した（ビルド 193 から最新の Xcode）
  - TestFlight で開けないときは、まず Codemagic のログで Xcode の版（`Use Xcode`）を、前に開けたビルドと比べる
- ビルドが「post-processing failed」になっても、App Store Connect への送信は済んでいることがある。同じ版の前のビルドが TestFlight のベータ版審査中だと、外部テスター向けの審査に出す手順だけが 422（Another build is in review）で失敗する。内部テストと App Store の審査には影響しない

### Claude Code の追加設定（`.claude/`）

ECC（affaan-m/ECC 2.2.3）から、この構成に合うものだけを選んで入れている。クラウドのセッションでも使えるように、リポジトリに入れてある。

- スキル（`.claude/skills/`）: React・TypeScript・Vite・テスト・Supabase/Postgres・マイグレーション・アクセシビリティ・E2E・リリース前点検など
- エージェント（`.claude/agents/`）: レビュー用（`code-reviewer`、`typescript-reviewer`、`react-reviewer`、`security-reviewer`、`database-reviewer`、`silent-failure-hunter`、利用者目線の `user-reviewer`）と、`tdd-guide`、`build-error-resolver`
- コマンド（`.claude/commands/`）: `/react-review`、`/react-test`、`/build-fix`、`/plan` など
- ルール（`.claude/rules/`）: TypeScript と React のルール。該当するファイルを触ったときだけ読み込まれる
- フック（`.claude/settings.json` → `.claude/hooks/stop-tsc.js`）: 応答の終わりに、.ts/.tsx が変わっていれば `tsc -b --noEmit` を 1 回実行し、型エラーがあれば直させる。`node_modules` がないときは何もしない
- この CLAUDE.md の約束（PR の流れ、日本語のコミットなど）が、スキルやエージェントの書き方より優先する
- 使い分け（利用者と決めたこと。superpowers のスキルと役割が重なるため）
  - 計画: superpowers の流れ（設計メモ → 手順書。`docs/superpowers/specs/`・`docs/superpowers/plans/`）で立てる。`/plan` は、利用者が名前を挙げて頼んだときだけ使う
  - テストを先に書く進め方: superpowers の手順で進める。`tdd-guide` は使わない（コード全体で 80% 以上を求めるが、いまは約 60% のため）
  - レビュー: 作業の最後のレビューは、2 つのエージェントで同時に行う（Issue #378。利用者と決めたこと）
    - 技術的な面: superpowers の最後のレビュー（正しく動くか・壊れないか・作りの良し悪し）
    - 利用者目線: `user-reviewer`（`.claude/agents/user-reviewer.md`。使う人の立場で、言葉・流れ・うまくいかないとき・データが消えないか・いろいろな使い方・説明とのずれを見る）
    - 2 つの報告の扱いは同じ。重大・重要なものは、失敗するテストを先に書いて直す。小さいものは一覧に残して知らせ、あとで直すものは Issue にする
    - 画面やデータの処理を大きく変えたときは、`code-reviewer` も同時に動かして別の見方で確かめる。データベースを触るときは `database-reviewer`、React の画面を触るときは `react-reviewer` を足す
  - `code-reviewer` の「50 行を超える関数」「800 行を超えるファイル」の指摘は、その作業で増やしたものでなければ小さい扱いにして、一覧に残すだけにする
- `.gitignore` は `.claude/*` を除外したうえで、上の 5 つと `settings.json` だけを入れている。`settings.local.json` は入れない

## 気をつけること（過去に起きたこと）

- **`supabase.rpc()` や `.from()` は、`await` か `.then()` をするまで通信を送らない。** `void supabase.rpc(...)` と書くと何も送られない（PR #101 の iPhone のプッシュ通知の不具合の原因）。テストの偽物も、本物と同じく then されるまで送らない作りにしてある
- **タイマー**（`src/components/TimerTab.tsx`）
  - 1 秒ごとに数を減らす方式ではなく、フェーズの終了時刻から残りを計算する（裏のタブや iOS でタイマーが遅れるため）
  - アプリが裏にいる間に休憩まで終わっていたら、記録する集中は 1 回だけにして、戻った時刻から次の集中を始める（PR #102）
  - 集中の終わりを通知で予約するときに、そのあとの休憩の終わりもあわせて予約する（裏にいる間は JavaScript が止まるため）
  - 円のゲージは `requestAnimationFrame` で描画のたびに動かす。数字は 1 秒ごと
  - 集中は本を選んでからでないと始めない（PR #103）
  - 読書中（集中）の途中で停止すると、その回は記録されないので確かめる。動いている・一時停止中に時間の設定で長さを変えても止めず、いまの回はそのままで次の集中・休憩から使う（ほかの端末から届いた長さも同じ）。選んだ本は端末の `localStorage` の `pr_timer_book` に覚え、読了・本棚にない本なら忘れる（Issue #354）
- 「今日」の判定は端末の日付（`src/lib/format.ts` の `toLocalDate()`）を使う。`toISOString()` は UTC なので使わない
- 管理者の判定は `get_my_role()`（SECURITY DEFINER）にまとめてある。利用者が自分の `role` を書き換えられないようにするため
- **iPhone アプリの本物のタブバー**（Issue #202。`ios/App/App/PomoBridgeViewController.swift`・`NativeTabBarPlugin.swift`、Web 側は `src/hooks/useNativeTabBar.ts`）は、Supabase の表 `app_flags` の `native_tab_bar` で、新しいビルドを出さずに止められる。アプリは起動したときに 1 回だけ読み、読めないときは Web の帯を出す
  - 止める: `UPDATE public.app_flags SET enabled = false, updated_at = now() WHERE key = 'native_tab_bar';`（使うときは `true`）。値を変えたら、アプリを開き直すと効く
  - iOS 26 以上のアプリでだけ出る。iOS 25 以下・Web・Android は、いままでの帯のまま
  - iPhone 側（Swift）のコードは PR では確かめられない。承認後の Codemagic のビルドで初めてビルドされ、TestFlight で動きを確かめる
- **iOS の部品**（振動・確認画面・共有・ステータスバー。Issue #203〜#207）の呼び出しは `src/lib/native.ts` にまとめてある。Web やアプリの外では何もしないか、Web の代わりの動きになる。画面からは直接 `@capacitor/...` を読み込まない
  - iPhone 側の動き（振動・確認画面・共有の画面・ステータスバーの色）は、テストでも PR のプレビューでも確かめられない。承認後の TestFlight で確かめる
  - `npx cap sync ios` は Node 24 以上が要る。手元の Node が古いときは `npx -y -p node@24 node node_modules/@capacitor/cli/bin/capacitor sync ios` で動かす
- **お祝いの画面**（読了と、連続日数が 7・30・100・365 日になったとき）は、出したことを端末の `localStorage` の `pr_celebrated` に覚える。オン・オフは `pr_celebrate`（設定の画面の「お祝い」）。端末ごとなので、アプリを入れ直すと記録は消えるが、もう一度読了にするか、節目の日に最初の集中をしない限りは出ない
- **タイマーの設定**（集中・休憩の長さ、長い休憩、今日の目標）は、端末の `localStorage` の `pr_timer_durations` と、表 `user_settings` の `focus_min`・`break_min`・`long_break_every`（長い休憩まで。0 はなし）・`long_break_min`（長い休憩の分）・`daily_goal`（今日の目標の回数。0 はなし）に覚える。サーバーとのそろえ方は `src/lib/settingsSync.ts`（お祝いのオン・オフと一緒に、全部まとめて送る）。列が空（null）や範囲の外なら、その項目は端末の値を送る（古いアプリが作った行のため）
  - 長い休憩の区切り（Issue #224）は、スタートしてから停止するまでの集中の回数で数え、長い休憩に入ったら数え直す。集中中は「＋5分」（記録する長さにも足す）、休憩中は「休憩をとばす」（集中のあとのカードは閉じない）
  - 今日の目標を達成したお祝いは、その日に 1 回だけ（`pr_celebrated` に `goal:<日付>`）
- **タイマーが動いている間は画面を消さない**。オン・オフは `pr_keep_awake`（端末ごと、はじめはオン）。iPhone アプリは自前の部品 `ios/App/App/KeepAwakePlugin.swift`、Web は Screen Wake Lock（呼び出しは `src/lib/native.ts` の `setKeepAwake`）
- **読書ノート**（Issue #223）: 集中が終わると、休憩中に「何ページまで」とメモを聞くカードを出す（`src/components/AfterFocusCard.tsx`。停止したときは記録していない最後の回に 1 枚だけ）。ページは表 `sessions` の `end_page`（と終わった時刻 `ended_at`）、メモは表 `reading_notes` に入れる。メモは 1 回の集中に 1 行（`(user_id, session_id)` で 1 つだけ）、集中と関係のないメモは `session_id` が空。本との外部キーは付けず、本を消すとアプリがその本のメモも消す
  - メモは行ごと消さず、`deleted_at`（消した印）を入れて本文を空にする（Issue #242。ほかの端末に送れずに残っていたメモの送り直しで、消したメモが戻らないように）。読むときは印のある行を出さない。どの書き込みを通すかはトリガー `reading_notes_set_timestamps` が決める: つながっているときの保存は `updated_at` を空で送っていつも書き込み、送り直しは端末で書いた時刻を送って消した時刻より新しいときだけ書き込む。アカウントの削除は行ごと消す
  - メモの書式（見出し・太字・箇条書き・チェック・4 色のマーカー `=={"red"}…==` など）は自前の解析 `src/lib/noteMarkdown.ts` で読み、HTML は通さない（文字として出す）
  - 整理（Issue #229）: 引用は書式の「引用」でページを聞き `> 本の言葉（p.42）` で入れる（行の終わりの（p.数字）は札で出す。あとの空白は無視する）。タグは本文の `#名言`（全角の `＃` も可。# のあとに空白なし。数字だけ・前に文字が続く `C#` はタグにしない。全角の句読点・コロン・三点リーダー・括弧でも切る。読み方は `noteTags`）。星と章はメモ全体に付け、表 `reading_notes` の `starred`・`chapter`（50 文字まで。切り方は `src/lib/noteChapter.ts`）に入れる。メモを消すと星と章も消える。ほかの端末と同時に星や章を変えたときは、本文と同じく、あとから保存したほうが残る（Issue #271 で決めた）。本の詳しい画面の読書ノートの上に、すべて／★だけ／章ごと／タグの絞り込みの帯がある（`src/lib/readingNotebook.ts` の `filterNotebook`・`bookTags`・`groupByChapter`）
  - すべてのメモと検索（Issue #230）: 本棚の画面の上の「本｜メモ」の「メモ」。全部の本のメモを日付ごとに新しい順に出し、本文・本の名前・著者名・章の言葉（空白区切りは「かつ」、`#` から始めるとタグ）で探す。端末だけで探す（`src/lib/noteSearch.ts`。そろえ方は `normalize`）。30 件ずつ出し、打つ手が 0.2 秒止まってから探す。何万件になったらサーバーで探す作りに移す。色は段落全体で探して付ける（太字の境目・タグ・ページの中も。`NoteView.tsx`）。大きさや半角・全角だけが違うタグは帯で 1 つにまとめる。本の詳しい画面から戻ると、言葉・絞り込み・出した数・スクロールの位置（`#root` の `scrollTop`）を戻す
  - 書き出し（Issue #273）: 本の詳しい画面と本棚の「メモ」の「書き出す」。いま絞っている分のメモを、Obsidian 向け（本ごとのファイル・プロパティ付き。何冊かあるときは zip）か Notion 向け（1 つの文章。マーカーは太字）の Markdown にして、コピーかファイルに保存する。中身は `src/lib/noteExport.ts`、zip は自前の `src/lib/zip.ts`、選んだ形は端末の `pr_export_format`。中身はシートを開いたときのもので作る。ファイル名は Windows・Obsidian で困る文字や名前（`.` で始まる名前・CON など・`# ^ [ ] |`）を避ける。マーカーは行ごとに囲み直す（Notion の太字は行をまたげないため）
  - 画像で共有（Issue #274）: 本の詳しい画面の読書ノートの「共有」と、本棚の「メモ」の共有のボタン。メモの中の引用 1 つか、自分の一言（60 文字まで。改行は空白にする）を、統計の共有と同じ見た目の画像（縦長・横長）にする。字は 72・60・48・40 ピクセルの順に試して収まるいちばん大きい字にし、入らなければ「…」で切る（`src/lib/shareImage.ts` の `fitText`）。引用の取り出しと付く文は `src/lib/noteShare.ts`。付く文に言葉そのものは入れない
  - 読み終えたあとの感想（Issue #275）: 読了のお祝いの画面と、読了の本の詳しい画面の「感想を書く」で開く（`src/components/BookReflection.tsx`。お祝いから開く流れは `src/components/CelebrationLayer.tsx`）。上で読書ノートを章ごと（閉じたり開いたりできる・★だけに絞れる）に古い順で読み返し、下で本全体の感想を書く。感想は本のメモ（`Book.memo`）に入れ、開いたときから変わっていれば閉じるときにも保存する。並べ方と集計は `src/lib/bookReflection.ts`
  - 本と本をつなぐ（Issue #232）: メモに `[[本の名前]]` と書く（入力欄の「本」のボタンで本棚の本から選べる）。押すとその本の詳しい画面に移り、指された本の画面には「この本に触れているメモ」を新しい順に出す。名前は前後の空白を除いてそのまま比べ、同じ名前が 2 冊なら本棚の並びで先の本（「この本に触れているメモ」もその本にだけ出す）。`]` で終わる名前や `**`・`==` を含む名前の本は、入力欄の「本」の一覧に出さない（`linkableBooks`）。名前で指すので、本の名前を直すと古いつながりは切れる（薄い文字になり押せない）。書式は `noteMarkdown.ts` の `book`、解決と逆向きの一覧は `src/lib/bookLinks.ts`。書き出しは Obsidian 向けで `[[ ]]` のまま（つながる本の書き出したファイル名が名前と違えば `[[ファイル名|名前]]`）、Notion 向けと共有の画像では『名前』
  - 本棚のカードはページの操作だけ。押すと本の詳しい画面（`src/components/BookDetail.tsx`）が開き、本のメモ・読書ノート・編集・削除がある。書きかけは端末の `pr_note_drafts` に本ごとに覚える
  - 本の詳しい画面の読書ノートは「読む」と「編集」に分けてある（Issue #309）。はじめは読むで、メモのあるものだけを並べる（チェック・星・共有はできる）。見出しの横の「編集」で、メモのない回も出て、ページを入れる・メモを足す・直す・消す・章を付けるができる。「完了」で読むに戻る
- **iPhone の共有から読書メモを送る**（Issue #319）: ほかのアプリの共有の「PomoRead」で、本（本棚の本か、タイトルと著者名だけの新しい本）・ページ・文を選んで送る。共有の拡張（`ios/App/ShareExtension/`）が App Group `group.com.readingpomodoro.app` の UserDefaults に 1 件ずつ `pr_share_inbox.<id>` で置き（アプリが消すのと同時に書いても失われないように。Issue #321。前の形の 1 つの配列 `pr_share_inbox` も読む）、PomoRead は開いたとき・裏から戻ったときに自前の部品 `ShareInboxPlugin.swift` で読んで、引用のメモ（`> 文（p.数字）`）として入れる（`src/hooks/useShareInbox.ts`、直し方は `src/lib/shareInbox.ts`）。本の一覧は PomoRead が `pr_share_books` に書く（ログアウトで消す。まだ取り込んでいないメモも、ログインしていた人がログアウトしたときに消す）
  - 新しい本は、サーバーへの保存が終わってからその本のメモを保存する。保存に失敗したら本を本棚から外し、メモは置き場所に残して、次に開いたときにやり直す（Issue #321）
  - 手元の Xcode で動かすときの署名（Debug）は自動にしてある。Codemagic は Release を手での署名でビルドする
  - 置き場所の JSON の形を変えるときは、Swift（`ShareForm.swift`・`ShareInboxPlugin.swift`）と `shareInbox.ts` の両方を変える
  - 共有の拡張は PR でも手元でもビルドされない。承認後の Codemagic で初めてビルドされ、TestFlight で確かめる。Apple の開発者サイトの準備は `docs/share-extension-setup.md`
  - Codemagic は本体・共有の拡張・ウィジェットの 3 つ分のプロファイルを取ってきて、ビルド番号もそろえる（`codemagic.yaml`）
- **ホーム画面のウィジェット**（Issue #320）: 小さい・中くらいの 2 つ。今日の集中の回数と目標（決めていなければ 4 回として出す）、前の本、タイマーの残り（円の中に残り時間。ラベルは「読書中」「休憩中」）を出す。小さいのと、中くらいのボタン以外を押すとタイマーの画面が開き（`com.readingpomodoro.app://widget/timer`）、中くらいの「▶ 集中を始める」は前の本で集中を始める（`widget/start?book=<id>`。止まっている集中のときだけ。一時停止中・動いている間は画面が開くだけ）
  - タイマーの円も出す（Issue #325）。動いている間は iPhone が自動で減らす円（`ProgressView(timerInterval:)`）、一時停止と止まっているときは自前の円。止まっているときは今日の目標に対する回数（中に「2/4」）。中くらいは左に文字、右端に円（Issue #327）。円の全体の長さは `totalMs`（集中は延長を含む）で渡す
  - 値はアプリが作り（`src/lib/widgetState.ts`）、`src/hooks/useWidgetSync.ts` が App Group の `pr_widget_state` に書く（中身が同じなら書かない。ログアウトで消す）。書くのは自前の部品 `ios/App/App/WidgetBridgePlugin.swift`、ウィジェットは `ios/App/Widget/PomoWidget.swift`。リンクは App の `appUrlOpen` で受け、TimerTab の `startRequest` で始める（1 分より前の頼みは扱わない）
  - ウィジェットは自分でサーバーに読みに行かない。ほかの端末で記録した分は、その端末でアプリを開くまで出ない。日付が変わると、アプリを開かなくても 0 回に戻る
  - アプリが裏で止まったまま集中が終わっても、ウィジェットは終わった集中を 1 回に数えて休憩を出す（アプリが渡す `nextBreakMs`。Issue #323）。アプリを開いたまま 0 時をまたぐと、アプリが新しい日付で書き直す
  - ウィジェットの部品のモジュール名は `PomoWidget`（部品の名前 `Widget` が WidgetKit の `Widget` と同じため）
  - 置き場所の JSON の形を変えるときは、Swift（`PomoWidget.swift`）と `widgetState.ts` の両方を変える
  - PR でも手元でもビルドされない。承認後の Codemagic で初めてビルドされ、TestFlight で確かめる。Apple の開発者サイトの準備は `docs/share-extension-setup.md` の手順 4
- **本の候補は国立国会図書館サーチ（NDL サーチ）も使う**（Issue #234）。タイトルの欄で入力が 0.8 秒止まると、画面から直接 `ndlsearch.ndl.go.jp/api/opensearch` をたずねる（`src/lib/ndlClient.ts`・`src/hooks/useNdlSearch.ts`）。負担をかけないよう、同じ条件は覚えてたずね直さない。NDL サーチは全体の同時アクセス数が上限に達すると、だれの問い合わせも 429（Too Many Requests）で断る（よく起きる）。429 なら 3 秒待って 1 回だけたずね直し、だめなら 30 秒休んで、一覧の下に「混んでいるため、いまは探せません」と出す（つながらないときは「つながりませんでした」）。返事の読み方と「同じ本」の見分け方は `supabase/functions/_shared/ndlBook.ts`（アプリと Edge Function で共有）
  - ログインしているときは、先に Edge Function `ndl-search` にたずねる（Issue #256）。国立国会図書館の答えを表 `ndl_cache`（言葉ごとの本の一覧と取った時刻。利用者からは読み書きできない）に 30 日貯めて、みんなで使い回す。なければ国立国会図書館にたずね、429 なら 2 秒あけて 3 回まで（返事を待つ長さも含めて全体 15 秒まで）たずね直し、だめなら古い答えを返す。RSS でない返事は「つながらない」と同じ扱い。関数が「混んでいる」と返したら、アプリは直接はたずねず、30 秒は関数にも貯めた答えだけを聞く（`cacheOnly`）。関数の中でも、1 人 1 分 20 回まで・混んでいると分かったら 30 秒はだれも国立国会図書館にたずねない（実行環境ごとに数える）。関数を使えない・つながらないときと、ログインしていないときは、いままでどおり直接たずねる。判断は `supabase/functions/_shared/ndlCache.ts`。90 日より古い行は関数がときどき消す（返事のあとに回す）。表の `books` は配列で 30 冊・64KB まで（決まり `ndl_cache_books_check`）、関数は読んだ一覧も確かめてから返す（`parseCachedBooks`）。取った時刻を毎回書き換えるので古い行が残りやすい。行が数十万を超えたら `pg_stat_user_tables` の `n_dead_tup` を見る。1 人あたりの回数と混んでいるときの休みを全体で数えたくなったら表に持つ（いまは実行環境ごとで足りる）。関数の入口（401・400 など）は `supabase/functions/_shared/ndlSearchHandler.ts` にあり、テストがある（Issue #257）
  - ログインして本を登録すると、Edge Function `register-suggest-book` が ISBN で NDL と照らし合わせ、タイトル・著者・出版社・ページ数が同じなら承認済みで候補（`suggest_books`）に入れる。違えば承認待ち。関数を呼べないときは、いままでどおり直接入れる（承認待ち）
  - そのため、トリガー `suggest_books_before_insert` は、`service_role` で入れたときだけ送られた `status`・`created_by` をそのまま使う
  - 候補の本（アプリに入っている本 `src/suggestBooks.ts` と表 `suggest_books`）のタイトル・出版社・ページ数・ISBN は、国立国会図書館サーチの情報に直してある（Issue #249。著者名は日本語のまま）。直す前のデータベースの値は表 `suggest_books_backup_249` にとってある。アプリに入っている本を変えたら `node scripts/build-suggest-readings.mjs` で読みの表を作り直す
  - 利用条件（CC BY 4.0）の出どころの表示は、設定の画面の「法的情報」と、候補の一覧の下の注記。プライバシーポリシーにも書いてある
- **本の候補は、打った文字でサーバーに探す**（Issue #253。候補がこれから何万冊に増えても重くならないように）。アプリを開いたときに候補の表 `suggest_books` を全部読み込むのはやめた（管理の画面だけは全部を読む）
  - 一覧の並び: 端末で前に選んだ本（`localStorage` の `pr_recent_picks`、30 冊まで）→ アプリに入っている本 → 自分が登録した本 → サーバーの本（入力が 0.3 秒止まったら）→ 国立国会図書館サーチの本（0.8 秒）。あとから届いた本は下に足すだけで、上の行は動かさない。合わせて 15 件まで
  - 欄が空でも、ほかの欄（著者名・出版社）に文字があれば、欄に入っただけでその本をサーバーにたずねる（前は全部を読み込んでいたので、欄に入るだけで出ていた）
  - 文字の入った欄に戻ったときも、その文字で候補を出す（Issue #262。国立国会図書館は覚えた答えを使い、同じ文字ではたずね直さない）。本を追加したあとや、候補から本を選んだ直後は出さない
  - 著者名・出版社の欄の名前の行は、端末の本の名前のあとに、サーバーから届いた本の名前を足す。サーバーはひらがなで探すのに表の `title_reading`・`author_reading` を使うので、読みの入っていない行にはアプリの読みの表から入れてある（`20261219200000_suggest_books_backfill_readings.sql`）。読みの表を作り直したら、同じやり方でマイグレーションを足す
  - 本を登録したときの読みは、アプリが作って送る。iPhone では読みを作れないことがあるので、国立国会図書館と照らし合わせられた本は、国立国会図書館の読み（タイトルと最初の著者）も使う（Issue #261。タイトルは国立国会図書館の読みを先に、著者名はアプリの読みを先に使う）
  - サーバーで探すのは関数 `search_suggest_books`（ログインした人だけ。見える行は RLS のまま）。文字のそろえ方は SQL の `pr_normalize` と、アプリの `normalize`（`supabase/functions/_shared/ndlBook.ts`）を同じ結果にしてある。どちらかを変えるときは、もう片方と例 `src/test/fixtures/normalizeCases.json` も変え、`scripts/check-normalize-sql.sh`（使い捨ての PostgreSQL で確かめる。CI では動かさない）を流す（本番と同じく、大文字・小文字の直し方は ICU。トルコ語の İ などの例も入れてある）。そろえた文字は列 `title_key`・`author_key`・`publisher_key`（自動で作られる）に入っていて、部分一致の索引（pg_trgm）を付けてある。`pr_normalize` を変えても保存済みの列は作り直されないので、変えるマイグレーションの最後に `UPDATE public.suggest_books SET title = title;` を入れて作り直す（Issue #254）。1〜2 文字の言葉は部分一致の索引を使えず、表を頭から読む（2026/12 に 1035 冊で約 30 ミリ秒）。1 万冊を超えたら測り直す
  - ISBN は列 `isbn_key`（13 桁にそろえたもの。自動で作られる）に一意の決まりがあり、同じ ISBN の本は 2 行入らない（Issue #250。関数が入れたのに返事が届かず、アプリが直接入れ直したときに重ならないように）。そろえ方は SQL の `pr_isbn13` とアプリの `isbnKey` を同じ結果にしてあり、例は `src/test/fixtures/isbnCases.json`（確かめ方は `pr_normalize` と同じ）。関数は 13 桁や 10 桁に読めない ISBN を捨てて受け取り、同じ本はそろえたタイトル（副題を除く）の前方一致（`title_key`）と `isbn_key` で探す
  - 国立国会図書館サーチと照らし合わせた約 800 作品（945 行）を、マイグレーション `20261222000000_suggest_books_add_1000.sql` で足した（Issue #253）。入れた行の id は表 `suggest_books_added_253` にあり、元に戻すときはその行を消す。`featured` はアプリに最初から入れる本（約 300 冊）に付けた
  - 本を登録すると、承認済みの同じ本の `pick_count`（選ばれた回数）を 1 増やす。同じ人は 1 冊につき 1 回だけ数え、新しい本と承認待ちから上がった本は登録した人の 1 から始まる（Issue #254。利用者と決めたこと）。だれがどの本を選んだかは表 `suggest_book_picks` に入れる（見られるのは本人と管理者だけ、書けるのはサーバーの関数だけ。数えるのは `bump_suggest_pick(本, 利用者)`）アプリに入っている本も関数に送るが、関数を呼べないときに候補の表へ直接は入れない。`featured` は有名な本の印
  - アプリに入っている本は `src/data/bundledBooks.json`。毎月 1 日に `bundled-books.yml` が、承認済みの本を `pick_count` の多い順 → `featured` → 古い順に 300 冊まで並べて作り直し、変わればドラフトの PR（ブランチ `bot/bundled-books-<年月>`）を出す。前の月の PR が開いたままなら、新しい PR に置き換えたと書いて閉じる。候補の表を読めないときは、返事の中身と、マイグレーションの反映を確かめるよう書いて止まる。中身を見てからマージする（`GITHUB_TOKEN` の PR では CI が自動で動かないので、同じワークフローが CI を起こす）
- 手元で `npm run build` した画面を開くと、Supabase の接続先（環境変数）がないので起動エラーになる。確かめるときは、公開用の URL とキーを環境変数で渡してビルドする

## 期限のあるもの

- 2027/5/21: Apple Developer Program の更新、Vercel のトークン（GitHub の `VERCEL_TOKEN`）の作り直し
- 2027/11/25: pomoread.com の更新（自動更新オン）
- 2027/11/27: GitHub のトークン「PomoRead project」（Secrets の `PROJECT_TOKEN`。権限は `project` だけ）の作り直し

## 今後の候補（未着手）

- Android 版の配信（自動ビルドは現在止めている）
