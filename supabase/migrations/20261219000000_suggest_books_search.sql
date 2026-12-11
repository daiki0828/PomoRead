-- 本の候補を、サーバー側で速く探せるようにする（Issue #253）。
-- 候補がこれから何万冊に増えても、アプリを開くたびに全部を読み込まずに済むようにするため。
--
-- 1. pr_normalize: 文字のそろえ方。アプリの normalize（supabase/functions/_shared/ndlBook.ts）と同じ順・同じ結果にする。
--    同じ例を src/test/fixtures/normalizeCases.json に置き、アプリはテスト、SQL は scripts/check-normalize-sql.sh で確かめる。
--    どちらかを変えるときは、もう片方と例も変える。
-- 2. title_key・author_key・publisher_key: そろえた文字を入れておく列（行を入れ直すと自動で作り直される）。部分一致に強い索引を付ける。
-- 3. pick_count（選ばれた回数。だれが選んだかは残さない）と featured（有名な本の印）。
-- 4. search_suggest_books: 上位の候補だけを返す。返すのは、承認済みと、自分が登録した承認待ちだけ（本棚の候補と同じ。
--    管理者にも非表示の本は出さない）。ログインしていない人は呼べない。
--    行ごとの見え方の決まり（RLS）がかかったままだと、部分一致（LIKE）に索引が使えないので、表の持ち主の権限で動かし、
--    見せる行の条件を関数の中に書いている（SECURITY DEFINER）。
-- 5. bump_suggest_pick: 選ばれた回数を 1 増やす。サーバーの関数（service_role）だけが呼べる。
-- 6. 利用者・管理者がアプリから入れた行は、pick_count を 0、featured を false にする（自分で順位を上げられないように）。
--
-- 元に戻す手順（列を消すと pick_count と featured の値も消える）:
--   CREATE OR REPLACE FUNCTION public.suggest_books_before_insert()
--   RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
--   BEGIN
--     IF current_user = 'service_role' THEN
--       IF NEW.created_by IS NULL THEN RAISE EXCEPTION 'created_by is required'; END IF;
--       RETURN NEW;
--     END IF;
--     NEW.created_by := auth.uid();
--     IF public.get_my_role() = 'admin' THEN NEW.status := 'approved'; ELSE NEW.status := 'pending'; END IF;
--     RETURN NEW;
--   END;
--   $$;
--   DROP FUNCTION IF EXISTS public.bump_suggest_pick(uuid);
--   DROP FUNCTION IF EXISTS public.search_suggest_books(text, text, text, text, integer);
--   DROP INDEX IF EXISTS public.suggest_books_title_key_trgm;
--   DROP INDEX IF EXISTS public.suggest_books_author_key_trgm;
--   DROP INDEX IF EXISTS public.suggest_books_publisher_key_trgm;
--   ALTER TABLE public.suggest_books
--     DROP COLUMN IF EXISTS title_key, DROP COLUMN IF EXISTS author_key, DROP COLUMN IF EXISTS publisher_key,
--     DROP COLUMN IF EXISTS pick_count, DROP COLUMN IF EXISTS featured;
--   DROP FUNCTION IF EXISTS public.pr_normalize(text);
--   （pg_trgm は、ほかで使っていなければ DROP EXTENSION IF EXISTS pg_trgm; で外せる。残しても害はない）

CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA extensions;

CREATE OR REPLACE FUNCTION public.pr_normalize(input text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
PARALLEL SAFE
SET search_path = ''
AS $$
DECLARE
  s text := coalesce(input, '');
BEGIN
  -- 全角英数字 → 半角
  s := pg_catalog.translate(s, 'ＡＢＣＤＥＦＧＨＩＪＫＬＭＮＯＰＱＲＳＴＵＶＷＸＹＺａｂｃｄｅｆｇｈｉｊｋｌｍｎｏｐｑｒｓｔｕｖｗｘｙｚ０１２３４５６７８９', 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789');
  -- 半角カタカナ（濁点・半濁点つき）→ 全角カタカナ
  s := pg_catalog.replace(s, 'ｶﾞ', 'ガ');
  s := pg_catalog.replace(s, 'ｷﾞ', 'ギ');
  s := pg_catalog.replace(s, 'ｸﾞ', 'グ');
  s := pg_catalog.replace(s, 'ｹﾞ', 'ゲ');
  s := pg_catalog.replace(s, 'ｺﾞ', 'ゴ');
  s := pg_catalog.replace(s, 'ｻﾞ', 'ザ');
  s := pg_catalog.replace(s, 'ｼﾞ', 'ジ');
  s := pg_catalog.replace(s, 'ｽﾞ', 'ズ');
  s := pg_catalog.replace(s, 'ｾﾞ', 'ゼ');
  s := pg_catalog.replace(s, 'ｿﾞ', 'ゾ');
  s := pg_catalog.replace(s, 'ﾀﾞ', 'ダ');
  s := pg_catalog.replace(s, 'ﾁﾞ', 'ヂ');
  s := pg_catalog.replace(s, 'ﾂﾞ', 'ヅ');
  s := pg_catalog.replace(s, 'ﾃﾞ', 'デ');
  s := pg_catalog.replace(s, 'ﾄﾞ', 'ド');
  s := pg_catalog.replace(s, 'ﾊﾞ', 'バ');
  s := pg_catalog.replace(s, 'ﾋﾞ', 'ビ');
  s := pg_catalog.replace(s, 'ﾌﾞ', 'ブ');
  s := pg_catalog.replace(s, 'ﾍﾞ', 'ベ');
  s := pg_catalog.replace(s, 'ﾎﾞ', 'ボ');
  s := pg_catalog.replace(s, 'ﾊﾟ', 'パ');
  s := pg_catalog.replace(s, 'ﾋﾟ', 'ピ');
  s := pg_catalog.replace(s, 'ﾌﾟ', 'プ');
  s := pg_catalog.replace(s, 'ﾍﾟ', 'ペ');
  s := pg_catalog.replace(s, 'ﾎﾟ', 'ポ');
  s := pg_catalog.replace(s, 'ｳﾞ', 'ヴ');
  -- 半角カタカナ（1 文字）→ 全角カタカナ
  s := pg_catalog.translate(s, 'ｦｧｨｩｪｫｬｭｮｯｰｱｲｳｴｵｶｷｸｹｺｻｼｽｾｿﾀﾁﾂﾃﾄﾅﾆﾇﾈﾉﾊﾋﾌﾍﾎﾏﾐﾑﾒﾓﾔﾕﾖﾗﾘﾙﾚﾛﾜﾝﾞﾟ', 'ヲァィゥェォャュョッーアイウエオカキクケコサシスセソタチツテトナニヌネノハヒフヘホマミムメモヤユヨラリルレロワンﾞﾟ');
  -- ヴ → ブ行（カタカナ → ひらがなの前に）
  s := pg_catalog.replace(s, 'ヴァ', 'バ');
  s := pg_catalog.replace(s, 'ヴィ', 'ビ');
  s := pg_catalog.replace(s, 'ヴェ', 'ベ');
  s := pg_catalog.replace(s, 'ヴォ', 'ボ');
  s := pg_catalog.replace(s, 'ヴ', 'ブ');
  -- カタカナ → ひらがな（ァ〜ン）
  s := pg_catalog.translate(s, 'ァアィイゥウェエォオカガキギクグケゲコゴサザシジスズセゼソゾタダチヂッツヅテデトドナニヌネノハバパヒビピフブプヘベペホボポマミムメモャヤュユョヨラリルレロヮワヰヱヲン', 'ぁあぃいぅうぇえぉおかがきぎくぐけげこごさざしじすずせぜそぞただちぢっつづてでとどなにぬねのはばぱひびぴふぶぷへべぺほぼぽまみむめもゃやゅゆょよらりるれろゎわゐゑをん');
  -- 括弧を除く
  s := pg_catalog.translate(s, '（）()「」『』【】〔〕[]{}｛｝', '');
  -- 全角の ！？ → 半角、波ダッシュ・チルダをそろえる
  s := pg_catalog.translate(s, '！？～〜', '!?~~');
  -- 空白（JavaScript の \s と同じ範囲）と中点を除く
  s := pg_catalog.translate(s, E' \t\n\r\f\u000b\u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff・･', '');
  RETURN pg_catalog.lower(s);
END;
$$;

ALTER TABLE public.suggest_books
  ADD COLUMN IF NOT EXISTS title_key text
    GENERATED ALWAYS AS (public.pr_normalize(title) || ' ' || public.pr_normalize(title_reading)) STORED,
  ADD COLUMN IF NOT EXISTS author_key text
    GENERATED ALWAYS AS (public.pr_normalize(author) || ' ' || public.pr_normalize(author_reading)) STORED,
  ADD COLUMN IF NOT EXISTS publisher_key text
    GENERATED ALWAYS AS (public.pr_normalize(publisher)) STORED,
  ADD COLUMN IF NOT EXISTS pick_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS featured boolean NOT NULL DEFAULT false;

-- 利用者がアプリから入れた行の回数・印は使わない（サーバーの関数 service_role が入れる行も 0 から始まる）
CREATE OR REPLACE FUNCTION public.suggest_books_before_insert()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF current_user = 'service_role' THEN
    -- サーバーの関数が入れるときは、登録した利用者の id が必ず要る
    IF NEW.created_by IS NULL THEN
      RAISE EXCEPTION 'created_by is required';
    END IF;
    RETURN NEW;
  END IF;
  NEW.created_by := auth.uid();
  NEW.pick_count := 0;
  NEW.featured := false;
  IF public.get_my_role() = 'admin' THEN
    NEW.status := 'approved';
  ELSE
    NEW.status := 'pending';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.suggest_books_before_insert() FROM PUBLIC, anon, authenticated;

CREATE INDEX IF NOT EXISTS suggest_books_title_key_trgm
  ON public.suggest_books USING gin (title_key extensions.gin_trgm_ops);
CREATE INDEX IF NOT EXISTS suggest_books_author_key_trgm
  ON public.suggest_books USING gin (author_key extensions.gin_trgm_ops);
CREATE INDEX IF NOT EXISTS suggest_books_publisher_key_trgm
  ON public.suggest_books USING gin (publisher_key extensions.gin_trgm_ops);

-- field: 'title'（タイトルの欄）・'author'（著者名の欄）・'publisher'（出版社の欄）
-- author_filter・publisher_filter: ほかの欄に入っている文字で、さらにしぼる（空ならしぼらない）
-- 速さのために: そろえ方の計算は最初に 1 回だけ行い、欄ごとに決まった形の問い合わせを、そのときの値で組み立て直して
-- 流す（EXECUTE）。こうすると、部分一致の索引（*_key の gin_trgm_ops）が使われる。
-- % と _ と \ は、何にでも合う印ではなく、ただの文字として探す。長すぎる入力は 100 文字で切る。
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
  IF me IS NULL OR nq = '' OR n = 0 THEN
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

CREATE OR REPLACE FUNCTION public.bump_suggest_pick(p_id uuid)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  UPDATE public.suggest_books SET pick_count = pick_count + 1 WHERE id = p_id;
$$;

REVOKE EXECUTE ON FUNCTION public.bump_suggest_pick(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bump_suggest_pick(uuid) TO service_role;
