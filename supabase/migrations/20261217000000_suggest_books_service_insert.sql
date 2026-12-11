-- 本の候補（suggest_books）を、サーバーの関数 register-suggest-book が入れられるようにする（Issue #234）。
-- その関数は、国立国会図書館サーチの情報と照らし合わせて中身が同じなら「承認済み」で入れる。
-- そのため、service_role（サーバーの関数だけが使える役）で入れたときは、送られた status と created_by をそのまま使う。
-- 利用者・管理者がアプリから入れたときは、これまでどおりサーバー側で決める（利用者は承認待ち、管理者は承認済み）。
--
-- 元に戻す手順（20261126010000_suggest_books_status.sql の定義に戻す）。先に関数 register-suggest-book を止めるか消しておく
-- （戻したあとも関数が動いていると、関数が入れた行が登録者なし（created_by が空）の承認待ちになり、本人にも見えなくなる）:
--   CREATE OR REPLACE FUNCTION public.suggest_books_before_insert()
--   RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
--   BEGIN
--     NEW.created_by := auth.uid();
--     IF public.get_my_role() = 'admin' THEN
--       NEW.status := 'approved';
--     ELSE
--       NEW.status := 'pending';
--     END IF;
--     RETURN NEW;
--   END;
--   $$;
--   REVOKE EXECUTE ON FUNCTION public.suggest_books_before_insert() FROM PUBLIC, anon, authenticated;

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
  IF public.get_my_role() = 'admin' THEN
    NEW.status := 'approved';
  ELSE
    NEW.status := 'pending';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.suggest_books_before_insert() FROM PUBLIC, anon, authenticated;
