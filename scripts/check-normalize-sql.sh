#!/usr/bin/env bash
# 本の候補をサーバーで探すしくみ（Issue #253）を、使い捨ての PostgreSQL で確かめる。CI では動かさない。
#   1. 本の候補の表（suggest_books）に関わるマイグレーションを順に流す
#      （アプリの元の表を作る最初のマイグレーションはリポジトリにないので、Supabase の auth・役と profiles は最小限の偽物を先に作る）
#   2. src/test/fixtures/normalizeCases.json の全例で、SQL の pr_normalize がアプリの normalize と同じ結果になるか
#   3. search_suggest_books で読み（ひらがな）から本が見つかるか、ログインしていない人は呼べないか
#   4. 同じマイグレーションを 2 回流しても失敗しないか
#   5. 元に戻す手順で、追加した列・関数がなくなるか
#   6. 選ばれた回数は 1 人 1 冊につき 1 回だけ（Issue #254）
# 文字のそろえ方 pr_normalize を変えたときは、保存済みの title_key などが作り直されないので、
# 変えるマイグレーションの最後に UPDATE public.suggest_books SET title = title; を入れる（Issue #254）。
# 本番は大文字・小文字の直し方に ICU を使うので、ここでも ICU で作る（トルコ語の İ などで食い違わないか確かめるため）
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

"${RUN[@]}" "$PGBIN/initdb" -D "$WORK/data" -E UTF8 --locale=C.UTF-8 --locale-provider=icu --icu-locale=en-US -U postgres >/dev/null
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
-- Supabase は、新しく作った関数をはじめから anon・authenticated・service_role が呼べるようにしている
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon, authenticated, service_role;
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
  -- 欄が空でも、ほかの欄の文字があれば、その本を返す（欄に入っただけで候補を出すため。#253 の直し）
  IF NOT EXISTS (SELECT 1 FROM public.search_suggest_books('', 'title', '小川', '')) THEN
    RAISE EXCEPTION 'NG: タイトルが空で著者のしぼり込みだけのときに見つからない';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.search_suggest_books('', 'author', '', '新潮')) THEN
    RAISE EXCEPTION 'NG: 著者名が空で出版社のしぼり込みだけのときに見つからない';
  END IF;
  IF EXISTS (SELECT 1 FROM public.search_suggest_books('', 'title', '岩波にない著者', '')) THEN
    RAISE EXCEPTION 'NG: 空の言葉で、しぼり込みに合わない本が返った';
  END IF;
END $$;
RESET ROLE;
SQL
echo "OK: 読み・半角カナ・上限・空・しぼり込み"

# 見せる行: 承認済みと自分の承認待ちだけ（ほかの人の承認待ち・非表示は出さない）
psql <<'SQL'
INSERT INTO auth.users VALUES ('00000000-0000-0000-0000-000000000002', 'v@example.com');
SET ROLE service_role;
INSERT INTO public.suggest_books (title, author, genre, publisher, total_pages, status, created_by) VALUES
  ('見え方の本・自分の承認待ち', 'a', '小説', 'p', 1, 'pending', '00000000-0000-0000-0000-000000000001'),
  ('見え方の本・人の承認待ち', 'a', '小説', 'p', 1, 'pending', '00000000-0000-0000-0000-000000000002'),
  ('見え方の本・非表示', 'a', '小説', 'p', 1, 'hidden', '00000000-0000-0000-0000-000000000001');
RESET ROLE;
SET ROLE authenticated;
SET request.jwt.claim.sub = '00000000-0000-0000-0000-000000000001';
DO $$
BEGIN
  IF (SELECT array_agg(title ORDER BY title) FROM public.search_suggest_books('見え方の本')) <> ARRAY['見え方の本・自分の承認待ち'] THEN
    RAISE EXCEPTION 'NG: 見せる行が違う: %', (SELECT array_agg(title) FROM public.search_suggest_books('見え方の本'));
  END IF;
END $$;
SQL
echo "OK: 承認済みと自分の承認待ちだけを返す"

# 並び順: 選ばれた回数が多い本が先
psql <<'SQL'
SELECT public.bump_suggest_pick(id, '00000000-0000-0000-0000-000000000001') FROM public.suggest_books WHERE title = 'テスト本7';
DO $$
BEGIN
  IF (SELECT title FROM public.search_suggest_books('てすと本') LIMIT 1) <> 'テスト本7' THEN
    RAISE EXCEPTION 'NG: 選ばれた回数の多い本が先頭にない';
  END IF;
END $$;
SQL
echo "OK: 選ばれた回数の多い本が先"

# 登録するとき、利用者は選ばれた回数・有名な本の印を自分で入れられない
psql <<'SQL'
SET ROLE authenticated;
SET request.jwt.claim.sub = '00000000-0000-0000-0000-000000000001';
INSERT INTO public.suggest_books (title, author, genre, publisher, total_pages, pick_count, featured)
  VALUES ('ずるい本', '著者', '小説', '出版社', 100, 999999, true);
RESET ROLE;
DO $$
BEGIN
  IF (SELECT pick_count <> 0 OR featured FROM public.suggest_books WHERE title = 'ずるい本') THEN
    RAISE EXCEPTION 'NG: 利用者が選ばれた回数・有名な本の印を入れられた';
  END IF;
END $$;
SQL
echo "OK: 利用者は回数・印を入れられない"

# サーバーの関数（service_role）は回数を増やせる
psql <<'SQL'
SET ROLE service_role;
SELECT public.bump_suggest_pick(id, '00000000-0000-0000-0000-000000000001') FROM public.suggest_books WHERE title = 'テスト本8';
RESET ROLE;
DO $$
BEGIN
  IF (SELECT pick_count FROM public.suggest_books WHERE title = 'テスト本8') <> 1 THEN
    RAISE EXCEPTION 'NG: service_role が回数を増やせない';
  END IF;
END $$;
SQL
echo "OK: サーバーの関数は回数を増やせる"

# 選ばれた回数は 1 人 1 冊につき 1 回だけ。見られるのは本人と管理者だけ（Issue #254）
psql <<'SQL'
SET ROLE service_role;
SELECT public.bump_suggest_pick(id, '00000000-0000-0000-0000-000000000001') FROM public.suggest_books WHERE title = 'テスト本8';
SELECT public.bump_suggest_pick(id, '00000000-0000-0000-0000-000000000002') FROM public.suggest_books WHERE title = 'テスト本8';
SELECT public.bump_suggest_pick(id, '00000000-0000-0000-0000-000000000002') FROM public.suggest_books WHERE title = 'テスト本8';
RESET ROLE;
DO $$
BEGIN
  IF (SELECT pick_count FROM public.suggest_books WHERE title = 'テスト本8') <> 2 THEN
    RAISE EXCEPTION 'NG: 同じ人の 2 回目も数えた: %', (SELECT pick_count FROM public.suggest_books WHERE title = 'テスト本8');
  END IF;
END $$;
SET ROLE authenticated;
SET request.jwt.claim.sub = '00000000-0000-0000-0000-000000000002';
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.suggest_book_picks WHERE user_id <> '00000000-0000-0000-0000-000000000002') THEN
    RAISE EXCEPTION 'NG: ほかの人が選んだ本が見えた';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.suggest_book_picks) THEN
    RAISE EXCEPTION 'NG: 自分が選んだ本が見えない';
  END IF;
END $$;
RESET ROLE;
SQL
if psql -c "SET ROLE authenticated; SET request.jwt.claim.sub = '00000000-0000-0000-0000-000000000002'; INSERT INTO public.suggest_book_picks (book_id, user_id) SELECT id, '00000000-0000-0000-0000-000000000002' FROM public.suggest_books WHERE title = 'テスト本7';" >/dev/null 2>&1; then
  echo "NG: 利用者が選んだ記録を書けた"; exit 1; fi
# 登録した人を数え直すマイグレーションは、もう一度流しても回数を増やさない
# （1 回目は、このあと入れた行の登録した人を数える。2 回目で増えないことを見る）
psql -f "$ROOT/supabase/migrations/20261224000000_suggest_book_picks.sql" >/dev/null
BEFORE=$(psql -c "SELECT sum(pick_count) FROM public.suggest_books")
psql -f "$ROOT/supabase/migrations/20261224000000_suggest_book_picks.sql" >/dev/null
AFTER=$(psql -c "SELECT sum(pick_count) FROM public.suggest_books")
[ "$BEFORE" = "$AFTER" ] || { echo "NG: 数え直しを 2 回流すと回数が増えた（$BEFORE → $AFTER）"; exit 1; }
echo "OK: 選ばれた回数は 1 人 1 冊につき 1 回・見られるのは本人だけ・数え直しは 2 回流しても増えない"

# % や _ は文字として探す（何にでも合う印にしない）
psql <<'SQL'
SET ROLE authenticated;
SET request.jwt.claim.sub = '00000000-0000-0000-0000-000000000001';
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.search_suggest_books('%')) OR EXISTS (SELECT 1 FROM public.search_suggest_books('_')) THEN
    RAISE EXCEPTION 'NG: %% や _ で何にでも合った';
  END IF;
END $$;
SQL
echo "OK: % や _ は文字として探す"

# 権限: ログインしていない人は探せない、利用者は回数を増やせない
if psql -c "SET ROLE anon; SELECT * FROM public.search_suggest_books('はかせ');" >/dev/null 2>&1; then
  echo "NG: ログインしていない人が探せた"; exit 1; fi
if psql -c "SET ROLE authenticated; SELECT public.bump_suggest_pick(gen_random_uuid(), gen_random_uuid());" >/dev/null 2>&1; then
  echo "NG: 利用者が回数を増やせた"; exit 1; fi
echo "OK: ログインしていない人は探せない・利用者は回数を増やせない"

# 3 万冊でも索引を使う（表を頭から全部読まない）
psql <<'SQL' >/dev/null
INSERT INTO public.suggest_books (title, author, genre, publisher, total_pages, status)
  SELECT 'ダミー本' || g || 'ごう', 'ダミー著者' || g || 'さん', '小説', 'ダミー出版' || g || 'しゃ', 100, 'approved'
  FROM generate_series(1, 30000) g;
-- 入れるときのトリガーで承認待ちになるので、承認済みに直す（利用者に見えるように）
UPDATE public.suggest_books SET status = 'approved' WHERE title LIKE 'ダミー本%';
ANALYZE public.suggest_books;
SQL
# 読みの入っていない行に、アプリの読みの表から読みを入れる（#253 の直し。前は端末で読みを作っていた）
BACKFILL=$ROOT/supabase/migrations/20261219200000_suggest_books_backfill_readings.sql
[ -f "$BACKFILL" ] || { echo "NG: 読みを入れるマイグレーションがない"; exit 1; }
psql <<'SQL'
INSERT INTO public.suggest_books (title, author, genre, publisher, total_pages, status, created_by)
  VALUES ('白夜行', '東野圭吾', '小説', '集英社', 860, 'approved', '00000000-0000-0000-0000-000000000001');
-- 利用者として入れた行は承認待ちになる（トリガー）ので、承認済みにする
UPDATE public.suggest_books SET status = 'approved' WHERE title = '白夜行';
SQL
psql -f "$BACKFILL" >/dev/null
psql -f "$BACKFILL" >/dev/null
psql <<'SQL'
SET ROLE authenticated;
SET request.jwt.claim.sub = '00000000-0000-0000-0000-000000000001';
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.search_suggest_books('びゃくや') WHERE title = '白夜行') THEN
    RAISE EXCEPTION 'NG: 読みを入れたあと、ひらがなで白夜行が見つからない';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.search_suggest_books('ひがしの', 'author') WHERE title = '白夜行') THEN
    RAISE EXCEPTION 'NG: 読みを入れたあと、著者のひらがなで見つからない';
  END IF;
END $$;
SQL
echo "OK: 読みの入っていない行に読みを入れられる（2 回流しても失敗しない）"
PLANS=$(psql 2>&1 <<'SQL'
LOAD 'auto_explain';
SET auto_explain.log_min_duration = 0;
SET auto_explain.log_nested_statements = on;
SET auto_explain.log_level = notice;
SET client_min_messages = notice;
SET ROLE authenticated;
SET request.jwt.claim.sub = '00000000-0000-0000-0000-000000000001';
SELECT count(*) FROM public.search_suggest_books('だみー本12345');
SELECT count(*) FROM public.search_suggest_books('だみー著者123さん', 'author');
SELECT count(*) FROM public.search_suggest_books('だみー出版123しゃ', 'publisher');
SELECT count(*) FROM public.search_suggest_books('だみー本1234ご', 'title', 'だみー著者1234', 'だみー出版1234');
SELECT count(*) FROM public.search_suggest_books('', 'title', 'だみー著者1234', '');
SQL
)
if echo "$PLANS" | grep -q "Seq Scan on suggest_books"; then
  echo "$PLANS" | grep -B2 -A6 "Seq Scan on suggest_books" | head -30
  echo "NG: 表を頭から全部読んでいる（索引を使っていない）"; exit 1
fi
if ! echo "$PLANS" | grep -q "suggest_books_title_key_trgm"; then
  echo "$PLANS" | tail -30
  echo "NG: タイトルの索引を使っていない"; exit 1
fi
echo "OK: 3 万冊でも索引を使う"

# 2 回流す
psql -f "$MIG" >/dev/null
echo "OK: 2 回流しても失敗しない"

# 元に戻す（ヘッダーの手順を取り出して流す）。新しいマイグレーションから順に戻す
PICKS=$ROOT/supabase/migrations/20261224000000_suggest_book_picks.sql
sed -n '/^-- 元に戻す手順/,/^$/p' "$PICKS" | grep '^--   ' | grep -v '^--   （' | sed 's/^--   //' > "$WORK/rollback-picks.sql"
psql -f "$WORK/rollback-picks.sql" >/dev/null
[ "$(psql -c "SELECT count(*) FROM pg_tables WHERE tablename = 'suggest_book_picks'")" = 0 ] || { echo "NG: 戻したあとに選んだ記録の表が残った"; exit 1; }
[ "$(psql -c "SELECT count(*) FROM pg_proc WHERE proname = 'bump_suggest_pick' AND pronargs = 1")" = 1 ] || { echo "NG: 戻したあとに前の bump_suggest_pick がない"; exit 1; }
echo "OK: 選んだ記録（#254）を元に戻せた"
sed -n '/^-- 元に戻す手順/,/^$/p' "$MIG" | grep '^--   ' | grep -v '^--   （' | sed 's/^--   //' > "$WORK/rollback.sql"
psql -f "$WORK/rollback.sql" >/dev/null
LEFT=$(psql -c "SELECT count(*) FROM information_schema.columns WHERE table_schema='public' AND table_name='suggest_books' AND column_name IN ('title_key','author_key','publisher_key','pick_count','featured')")
FN=$(psql -c "SELECT count(*) FROM pg_proc WHERE proname IN ('pr_normalize','search_suggest_books','bump_suggest_pick')")
ROWS=$(psql -c "SELECT count(*) FROM public.suggest_books")
if [ "$LEFT" != 0 ] || [ "$FN" != 0 ]; then echo "NG: 戻したあとに列 $LEFT・関数 $FN が残った"; exit 1; fi
echo "OK: 元に戻せた（行は $ROWS 件のまま）"
psql -f "$MIG" >/dev/null
psql -f "$PICKS" >/dev/null
echo "OK: 戻したあとにもう一度流せた"
# 6. 約 1000 冊を足すマイグレーション（20261222000000）: 承認済み・印つきで入り、2 回流しても増えず、元に戻せるか
ADD=$ROOT/supabase/migrations/20261222000000_suggest_books_add_1000.sql
count_added() { psql -c "SELECT count(*) FROM public.suggest_books_added_253"; }
# 上の 5 で列を消して作り直したので、足した行を一度消してから流し直す
psql <<'SQL'
DELETE FROM public.suggest_books WHERE id IN (SELECT id FROM public.suggest_books_added_253);
DROP TABLE public.suggest_books_added_253;
SQL
psql -f "$ADD" >/dev/null
N1=$(count_added)
[ "$N1" -gt 900 ] || { echo "NG: 足した行が少ない ($N1)"; exit 1; }
BAD=$(psql -c "SELECT count(*) FROM public.suggest_books WHERE id IN (SELECT id FROM public.suggest_books_added_253) AND (status <> 'approved' OR title_reading IS NULL OR author_reading IS NULL)")
[ "$BAD" = 0 ] || { echo "NG: 承認済みでない・読みのない行がある ($BAD)"; exit 1; }
FEAT=$(psql -c "SELECT count(*) FROM public.suggest_books WHERE featured")
[ "$FEAT" -gt 200 ] || { echo "NG: 有名な本の印が少ない ($FEAT)"; exit 1; }
psql -f "$ADD" >/dev/null
TOTAL1=$(psql -c "SELECT count(*) FROM public.suggest_books")
psql -f "$ADD" >/dev/null
[ "$(psql -c "SELECT count(*) FROM public.suggest_books")" = "$TOTAL1" ] || { echo "NG: 2 回流すと行が増えた"; exit 1; }
psql <<'SQL'
DELETE FROM public.suggest_books WHERE id IN (SELECT id FROM public.suggest_books_added_253);
UPDATE public.suggest_books SET featured = false WHERE featured;
DROP TABLE IF EXISTS public.suggest_books_added_253;
SQL
[ "$(psql -c "SELECT count(*) FROM public.suggest_books")" = "$((TOTAL1 - N1))" ] || { echo "NG: 元に戻すと行の数が合わない"; exit 1; }
psql -f "$ADD" >/dev/null
[ "$(count_added)" = "$N1" ] || { echo "NG: 戻したあとに流すと数が違う"; exit 1; }
echo "OK: 約 1000 冊を足せた（$N1 行。2 回流しても増えない・元に戻せる）"

# 7. ISBN を 13 桁にそろえる列（20261225000000）: アプリの isbnKey と同じ例・同じ ISBN は 2 行入らない・元に戻せる
ISBN_MIG="$ROOT/supabase/migrations/20261225000000_suggest_books_isbn_key.sql"
python3 -I - "$ROOT/src/test/fixtures/isbnCases.json" > "$WORK/isbn.sql" <<'PY'
import json, sys
def q(s): return "NULL" if s is None else "'" + s.replace("'", "''") + "'"
print("CREATE TEMP TABLE isbn_cases (input text, expected text);")
for c in json.load(open(sys.argv[1], encoding='utf-8')):
    print(f"INSERT INTO isbn_cases VALUES ({q(c['in'])}, {q(c['out'])});")
print("SELECT 'NG: ' || input || ' -> ' || coalesce(public.pr_isbn13(input), 'NULL') || ' (期待: ' || coalesce(expected, 'NULL') || ')' FROM isbn_cases WHERE public.pr_isbn13(input) IS DISTINCT FROM expected;")
PY
NG=$(psql -f "$WORK/isbn.sql")
[ -z "$NG" ] || { echo "$NG"; exit 1; }
echo "OK: ISBN の例 $(python3 -I -c 'import json,sys; print(len(json.load(open(sys.argv[1]))))' "$ROOT/src/test/fixtures/isbnCases.json") 件"
psql <<'SQL' >/dev/null
INSERT INTO public.suggest_books (title, author, publisher, total_pages, genre, isbn, status, created_by)
VALUES ('ISBN の確かめ', 'だれか', 'どこか', 10, 'その他', '4-10-101305-0', 'approved', gen_random_uuid());
SQL
if psql -c "INSERT INTO public.suggest_books (title, author, publisher, total_pages, genre, isbn, status, created_by) VALUES ('ISBN の確かめ 2', 'だれか', 'どこか', 10, 'その他', '9784101013053', 'approved', gen_random_uuid());" >/dev/null 2>&1; then
  echo "NG: 10 桁と 13 桁で同じ ISBN の本が 2 行入った"; exit 1
fi
echo "OK: 同じ ISBN の本は 2 行入らない"
psql -c "DELETE FROM public.suggest_books WHERE title = 'ISBN の確かめ';" >/dev/null
psql -f "$ISBN_MIG" >/dev/null
sed -n '/^-- 元に戻す手順/,/^$/p' "$ISBN_MIG" | grep '^--   ' | sed 's/^--   //' > "$WORK/isbn_rollback.sql"
psql -f "$WORK/isbn_rollback.sql" >/dev/null
[ "$(psql -c "SELECT count(*) FROM information_schema.columns WHERE table_schema='public' AND table_name='suggest_books' AND column_name='isbn_key'")" = 0 ] || { echo "NG: 戻したあとに isbn_key が残った"; exit 1; }
psql -f "$ISBN_MIG" >/dev/null
echo "OK: ISBN の列は 2 回流しても失敗せず、元に戻せる"

echo "すべて OK"
