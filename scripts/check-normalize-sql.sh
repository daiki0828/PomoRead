#!/usr/bin/env bash
# 本の候補をサーバーで探すしくみ（Issue #253）を、使い捨ての PostgreSQL で確かめる。CI では動かさない。
#   1. 本の候補の表（suggest_books）に関わるマイグレーションを順に流す
#      （アプリの元の表を作る最初のマイグレーションはリポジトリにないので、Supabase の auth・役と profiles は最小限の偽物を先に作る）
#   2. src/test/fixtures/normalizeCases.json の全例で、SQL の pr_normalize がアプリの normalize と同じ結果になるか
#   3. search_suggest_books で読み（ひらがな）から本が見つかるか、ログインしていない人は呼べないか
#   4. 同じマイグレーションを 2 回流しても失敗しないか
#   5. 元に戻す手順で、追加した列・関数がなくなるか
# 使い方: scripts/check-normalize-sql.sh （root で動かすときは postgres ユーザーで PostgreSQL を起動する）
set -euo pipefail

ROOT=$(cd "$(dirname "$0")/.." && pwd)
PGBIN=${PGBIN:-/usr/lib/postgresql/16/bin}
MIG=$ROOT/supabase/migrations/20261219000000_suggest_books_search.sql
# /tmp はほかのユーザーが入れない環境があるので /var/tmp を使う
WORK=$(mktemp -d "${CHECK_TMPDIR:-/var/tmp}/pr-check.XXXXXX")
chmod 755 "$WORK"
PORT=${PORT:-55439}
RUN=()
if [ "$(id -u)" = 0 ]; then RUN=(runuser -u postgres --); chown postgres "$WORK"; fi
cleanup() { "${RUN[@]}" "$PGBIN/pg_ctl" -D "$WORK/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$WORK"; }
trap cleanup EXIT

"${RUN[@]}" "$PGBIN/initdb" -D "$WORK/data" -E UTF8 --locale=C.UTF-8 -U postgres >/dev/null
"${RUN[@]}" "$PGBIN/pg_ctl" -D "$WORK/data" -o "-p $PORT -k $WORK -c listen_addresses=''" -l "$WORK/log" -w start >/dev/null
export PGOPTIONS="-c client_min_messages=warning"
psql() { "${RUN[@]}" env PGOPTIONS="$PGOPTIONS" "$PGBIN/psql" -h "$WORK" -p "$PORT" -U postgres -d postgres -v ON_ERROR_STOP=1 -qAtX "$@"; }

# Supabase にあって、マイグレーションが前提にしているもの（最小限の偽物）
psql <<'SQL'
CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE SCHEMA auth; CREATE SCHEMA extensions;
GRANT USAGE ON SCHEMA public, extensions TO anon, authenticated, service_role;
CREATE TABLE auth.users (id uuid PRIMARY KEY, email text);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
  $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
CREATE TABLE public.profiles (id uuid PRIMARY KEY REFERENCES auth.users(id), role text NOT NULL DEFAULT 'user');
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
-- 候補に関わるマイグレーションが、ついでに触るほかの表（中身は使わない）
CREATE TABLE public.books (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, title text, author text);
CREATE TABLE public.sessions (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, book_id uuid);
CREATE TABLE public.feedback (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid);
CREATE TABLE public.admin_actions (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), admin_id uuid);
CREATE FUNCTION public.delete_user_account() RETURNS void LANGUAGE sql AS $$ SELECT $$;
SQL

for f in $(grep -l "suggest_books" "$ROOT"/supabase/migrations/*.sql | sort); do
  psql -f "$f" >/dev/null 2>"$WORK/err" || { echo "NG: $(basename "$f")"; cat "$WORK/err"; exit 1; }
done
echo "OK: 本の候補に関わるマイグレーションを流した"

# 例を 1 行ずつ確かめる
python3 -I - "$ROOT/src/test/fixtures/normalizeCases.json" > "$WORK/cases.sql" <<'PY'
import json, sys
def q(s): return "'" + s.replace("'", "''") + "'"
print("CREATE TEMP TABLE cases (i int, input text, expected text);")
for i, c in enumerate(json.load(open(sys.argv[1], encoding='utf-8'))):
    print(f"INSERT INTO cases VALUES ({i}, {q(c['in'])}, {q(c['out'])});")
print("SELECT 'NG: ' || input || ' -> ' || public.pr_normalize(input) || ' (期待: ' || expected || ')' FROM cases WHERE public.pr_normalize(input) <> expected;")
print("SELECT 'OK: 例 ' || count(*) || ' 件' FROM cases WHERE public.pr_normalize(input) = expected;")
PY
OUT=$(psql -f "$WORK/cases.sql")
echo "$OUT"
if echo "$OUT" | grep -q '^NG'; then echo "NG: アプリと SQL のそろえ方が食い違っている"; exit 1; fi

# 探す: 読みから見つかるか、並び順、上限、ログインしていない人
psql <<'SQL'
INSERT INTO auth.users VALUES ('00000000-0000-0000-0000-000000000001', 'u@example.com');
SET ROLE service_role;
INSERT INTO public.suggest_books (title, author, genre, publisher, total_pages, status, created_by, title_reading)
  VALUES ('博士の愛した数式', '小川洋子', '小説', '新潮社', 291, 'approved', '00000000-0000-0000-0000-000000000001', 'はかせのあいしたすうしき');
INSERT INTO public.suggest_books (title, author, genre, publisher, total_pages, status, created_by)
  SELECT 'テスト本' || g, '著者' || g, '小説', '出版社', 100, 'approved', '00000000-0000-0000-0000-000000000001'
  FROM generate_series(1, 30) g;
RESET ROLE;
SQL
psql <<'SQL'
SET ROLE authenticated;
SET request.jwt.claim.sub = '00000000-0000-0000-0000-000000000001';
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.search_suggest_books('はかせ') WHERE title = '博士の愛した数式') THEN
    RAISE EXCEPTION 'NG: 読み「はかせ」で博士の愛した数式が見つからない';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.search_suggest_books('ﾊｶｾ') WHERE title = '博士の愛した数式') THEN
    RAISE EXCEPTION 'NG: 半角カナ「ﾊｶｾ」で見つからない';
  END IF;
  IF (SELECT count(*) FROM public.search_suggest_books('てすと本', 'title', '', '', 100)) <> 15 THEN
    RAISE EXCEPTION 'NG: 上限 15 件になっていない';
  END IF;
  IF EXISTS (SELECT 1 FROM public.search_suggest_books('')) THEN
    RAISE EXCEPTION 'NG: 空の言葉で候補が返った';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.search_suggest_books('小川', 'author', '', '新潮')) THEN
    RAISE EXCEPTION 'NG: 著者の欄と出版社のしぼり込みで見つからない';
  END IF;
  IF EXISTS (SELECT 1 FROM public.search_suggest_books('小川', 'author', '', '岩波')) THEN
    RAISE EXCEPTION 'NG: 出版社のしぼり込みが効いていない';
  END IF;
END $$;
RESET ROLE;
SQL
echo "OK: 読み・半角カナ・上限・空・しぼり込み"

# 並び順: 選ばれた回数が多い本が先
psql <<'SQL'
SELECT public.bump_suggest_pick(id) FROM public.suggest_books WHERE title = 'テスト本7';
DO $$
BEGIN
  IF (SELECT title FROM public.search_suggest_books('てすと本') LIMIT 1) <> 'テスト本7' THEN
    RAISE EXCEPTION 'NG: 選ばれた回数の多い本が先頭にない';
  END IF;
END $$;
SQL
echo "OK: 選ばれた回数の多い本が先"

# 権限: ログインしていない人は探せない、利用者は回数を増やせない
if psql -c "SET ROLE anon; SELECT * FROM public.search_suggest_books('はかせ');" >/dev/null 2>&1; then
  echo "NG: ログインしていない人が探せた"; exit 1; fi
if psql -c "SET ROLE authenticated; SELECT public.bump_suggest_pick(gen_random_uuid());" >/dev/null 2>&1; then
  echo "NG: 利用者が回数を増やせた"; exit 1; fi
echo "OK: ログインしていない人は探せない・利用者は回数を増やせない"

# 2 回流す
psql -f "$MIG" >/dev/null
echo "OK: 2 回流しても失敗しない"

# 元に戻す（ヘッダーの手順を取り出して流す）
sed -n '/^-- 元に戻す手順/,/^$/p' "$MIG" | grep '^--   ' | grep -v '^--   （' | sed 's/^--   //' > "$WORK/rollback.sql"
psql -f "$WORK/rollback.sql" >/dev/null
LEFT=$(psql -c "SELECT count(*) FROM information_schema.columns WHERE table_schema='public' AND table_name='suggest_books' AND column_name IN ('title_key','author_key','publisher_key','pick_count','featured')")
FN=$(psql -c "SELECT count(*) FROM pg_proc WHERE proname IN ('pr_normalize','search_suggest_books','bump_suggest_pick')")
ROWS=$(psql -c "SELECT count(*) FROM public.suggest_books")
if [ "$LEFT" != 0 ] || [ "$FN" != 0 ]; then echo "NG: 戻したあとに列 $LEFT・関数 $FN が残った"; exit 1; fi
echo "OK: 元に戻せた（行は $ROWS 件のまま）"
psql -f "$MIG" >/dev/null
echo "OK: 戻したあとにもう一度流せた"
echo "すべて OK"
