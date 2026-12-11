-- 本の候補を探す関数 search_suggest_books を、欄が空でもほかの欄の文字（しぼり込み）があれば探すように直す（Issue #253 の直し）。
-- 前は、アプリを開いたときに候補の表を全部読み込んでいたので、著者名を入れてからタイトルの欄に入るだけで、その著者の本が出た。
-- 20261219000000 で全部を読み込むのをやめ、空の言葉では何も返さなかったため、欄に入っただけでは出なくなっていた。
-- 変えるのは、最初に何も返さずに終える条件だけ（言葉・著者名・出版社がすべて空のときだけ終える）。
--
-- 元に戻す手順:
--   （supabase/migrations/20261219000000_suggest_books_search.sql の CREATE OR REPLACE FUNCTION public.search_suggest_books から
--    GRANT EXECUTE までを流し直す。空の言葉では何も返さない形に戻る）

CREATE OR REPLACE FUNCTION public.search_suggest_books(
  q text,
  field text DEFAULT 'title',
  author_filter text DEFAULT '',
  publisher_filter text DEFAULT '',
  lim integer DEFAULT 15
)
RETURNS SETOF public.suggest_books
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  me uuid := auth.uid();
  nq text := public.pr_normalize(pg_catalog.left(coalesce(q, ''), 100));
  na text := public.pr_normalize(pg_catalog.left(coalesce(author_filter, ''), 100));
  np text := public.pr_normalize(pg_catalog.left(coalesce(publisher_filter, ''), 100));
  n integer := greatest(0, least(coalesce(lim, 15), 15));
  col text;
  sql text;
BEGIN
  -- 欄が空でも、ほかの欄の文字（しぼり込み）があれば探す。全部空なら何も返さない
  IF me IS NULL OR n = 0 OR (nq = '' AND na = '' AND np = '') THEN
    RETURN;
  END IF;
  -- LIKE の印（\ % _）を、ただの文字にする
  nq := pg_catalog.replace(pg_catalog.replace(pg_catalog.replace(nq, '\', '\\'), '%', '\%'), '_', '\_');
  na := pg_catalog.replace(pg_catalog.replace(pg_catalog.replace(na, '\', '\\'), '%', '\%'), '_', '\_');
  np := pg_catalog.replace(pg_catalog.replace(pg_catalog.replace(np, '\', '\\'), '%', '\%'), '_', '\_');
  col := CASE field WHEN 'author' THEN 'author_key' WHEN 'publisher' THEN 'publisher_key' ELSE 'title_key' END;
  sql := 'SELECT b.* FROM public.suggest_books b WHERE b.' || col || ' LIKE $1'
      || ' AND (b.status = ''approved'' OR (b.status = ''pending'' AND b.created_by = $6))';
  IF na <> '' THEN sql := sql || ' AND b.author_key LIKE $3'; END IF;
  IF np <> '' THEN sql := sql || ' AND b.publisher_key LIKE $4'; END IF;
  sql := sql || ' ORDER BY (b.' || col || ' LIKE $2) DESC, b.pick_count DESC, b.featured DESC,'
             || ' pg_catalog.length(b.title), b.title LIMIT $5';
  RETURN QUERY EXECUTE sql
    USING '%' || nq || '%', nq || '%', '%' || na || '%', '%' || np || '%', n, me;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.search_suggest_books(text, text, text, text, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.search_suggest_books(text, text, text, text, integer) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION public.search_suggest_books(text, text, text, text, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.search_suggest_books(text, text, text, text, integer) TO authenticated, service_role;
