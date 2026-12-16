-- 本の候補の ISBN を 13 桁にそろえた列を足し、同じ ISBN の本が 2 行入らないようにする（Issue #250）。
-- サーバーの関数が入れたのに返事がアプリに届かず、アプリが直接入れ直したときに、同じ本が重ならないようにするため。
--
-- 1. pr_isbn13: ISBN を 13 桁にそろえる（10 桁は 978 を付けて直す。読めなければ NULL）。
--    アプリの isbnKey（supabase/functions/_shared/ndlBook.ts）と同じ結果にする。同じ例を src/test/fixtures/isbnCases.json に置き、
--    アプリはテスト、SQL は scripts/check-normalize-sql.sh で確かめる。どちらかを変えるときは、もう片方と例も変える。
-- 2. isbn_key: そろえた ISBN を入れておく列（自動で作られる）。一意の索引を付ける（ISBN のない行は NULL なので何行でもよい）。
--
-- 流す前（承認の直前）に、同じ ISBN の行がないことを確かめる（あると索引を作れず、反映が止まる）。
-- 元に戻すときは、先にサーバーの関数 register-suggest-book を前の版に戻す（新しい版は isbn_key を使うため）。
--
-- 元に戻す手順:
--   DROP INDEX IF EXISTS public.suggest_books_isbn_key_unique;
--   ALTER TABLE public.suggest_books DROP COLUMN IF EXISTS isbn_key;
--   DROP FUNCTION IF EXISTS public.pr_isbn13(text);

CREATE OR REPLACE FUNCTION public.pr_isbn13(p text)
RETURNS text
LANGUAGE plpgsql IMMUTABLE PARALLEL SAFE
SET search_path = ''
AS $$
DECLARE
  s text := upper(regexp_replace(coalesce(p, ''), '[^0-9Xx]', '', 'g'));
  body text;
  total int := 0;
BEGIN
  IF s ~ '^[0-9]{13}$' THEN RETURN s; END IF;
  IF s !~ '^[0-9]{9}[0-9X]$' THEN RETURN NULL; END IF;
  body := '978' || substr(s, 1, 9);
  FOR i IN 1..12 LOOP
    total := total + substr(body, i, 1)::int * (CASE WHEN i % 2 = 1 THEN 1 ELSE 3 END);
  END LOOP;
  RETURN body || ((10 - total % 10) % 10)::text;
END;
$$;

ALTER TABLE public.suggest_books
  ADD COLUMN IF NOT EXISTS isbn_key text GENERATED ALWAYS AS (public.pr_isbn13(isbn)) STORED;

CREATE UNIQUE INDEX IF NOT EXISTS suggest_books_isbn_key_unique ON public.suggest_books (isbn_key);
