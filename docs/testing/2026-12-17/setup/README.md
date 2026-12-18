# 試す環境の作り方（2026-12-17 のテスト）

本番のデータに触れずに試すため、使い捨ての Supabase を手元に立て、本番と同じビルドの画面をつなぐ。確かめ役もこの手順で同じ環境を作る。

## 1. Docker を動かす

```bash
setsid nohup dockerd > /var/tmp/dockerd.log 2>&1 &
```

## 2. 使い捨ての Supabase を立てる

リポジトリのマイグレーションは、最初の表（profiles・books・sessions・admin_actions と、ログインした人の行を作る仕組み）を作る前提になっていない（本番では最初に手で作ったため）。このフォルダの `20260101000000_base.sql`（本番の形を写したもの）を先に入れる。

```bash
mkdir -p /var/tmp/sb && cp -r supabase /var/tmp/sb/ && cd /var/tmp/sb && npx -y supabase@3.5.0 init --force
```

```bash
cp <リポジトリ>/docs/testing/2026-12-17/setup/20260101000000_base.sql /var/tmp/sb/supabase/migrations/
```

- `supabase/config.jsonc` の auth の `enable_confirmations` を `false` にする（メールの確認なしで登録できるように）

```bash
cd /var/tmp/sb && npx -y supabase@3.5.0 start -x studio,imgproxy,vector,logflare,supavisor,postgres-meta,realtime,storage-api
```

- 33 本のマイグレーションがすべて入れば成功。API は `http://127.0.0.1:54321`、公開用のキーは `npx -y supabase@3.5.0 status` に出る（手元専用の決まった値）
- Edge Function は、この環境では部品を取ってこられず動かない（国立国会図書館の答えを貯める・本の登録の照らし合わせ・フィードバックの知らせは試せない）

## 3. 画面をビルドして開く

```bash
VITE_SUPABASE_URL=http://127.0.0.1:54321 VITE_SUPABASE_ANON_KEY=<status に出た公開用のキー> npx vite build --outDir /var/tmp/at/dist
```

```bash
npx vite preview --outDir /var/tmp/at/dist --port 5310
```

- ブラウザは Playwright の Chromium で、`devices['iPhone 13']` に合わせて開く
- 画面に「invalid file signature」が出ることがあるが、手元の preview の辞書ファイルの渡し方のためで、本番では出ない
- 試し用のアカウントは、画面の新規登録で作る（例: tester1@example.com）
