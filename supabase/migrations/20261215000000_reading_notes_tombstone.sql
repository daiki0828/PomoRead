-- 消した読書メモが、ほかの端末の送り直しで戻ってこないようにする（Issue #242）
--
-- メモを消すときは行を消さず、deleted_at（消した時刻）を入れて本文を空にする。
-- 書き込みのきまり（トリガー reading_notes_set_timestamps で決める）:
--   - updated_at を空で送る: つながっているときの保存。いつも書き込み、消した印を外す
--   - updated_at を入れて送る: 送り直し（端末に残っていた分）。消した行には、
--     端末で書いた時刻が消した時刻より新しいときだけ書き込む。古いか同じなら書き込まない
--   - 消していない行に deleted_at を入れて送る: サーバーの時刻を入れ、本文とページを空にする
--   - 消した行に deleted_at を入れて送る: 何も変えない（最初に消した時刻のまま）
--   - 新しく入れる行の updated_at は、端末で書いた時刻（未来なら今）。空なら今。直した行は今
--     （20261214000000 では新しく入れる行も今にしていたが、upsert の比べ方のために変える）
-- アカウントの削除（delete_user_account）は、いままでどおり行ごと消す。
--
-- 元に戻す手順（この順で行う。列を先に外すと、トリガーが deleted_at を読めずにメモの書き込みがすべて失敗する）:
--   0. アプリを、この変更より前の版に戻す（新しいアプリは deleted_at を送り、読み込みでも使うため）
--   1. 関数 reading_notes_set_timestamps を 20261214000000_reading_notes_guards.sql の形に戻す
--   2. DELETE FROM public.reading_notes WHERE deleted_at IS NOT NULL;
--   3. DROP INDEX IF EXISTS public.reading_notes_session_unique;
--      CREATE UNIQUE INDEX reading_notes_session_unique ON public.reading_notes (user_id, session_id) WHERE session_id IS NOT NULL;
--   4. ALTER TABLE public.reading_notes DROP COLUMN IF EXISTS deleted_at;

ALTER TABLE public.reading_notes ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;

-- 1 回の集中に 1 行の決まりは、消していないメモだけに当てる
-- （消した行が集中の枠を持ったままだと、ちがう id で同じ集中のメモを送ったときに、送り直し全体が失敗するため）
DROP INDEX IF EXISTS public.reading_notes_session_unique;
CREATE UNIQUE INDEX reading_notes_session_unique
  ON public.reading_notes (user_id, session_id) WHERE session_id IS NOT NULL AND deleted_at IS NULL;

CREATE OR REPLACE FUNCTION public.reading_notes_set_timestamps()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.deleted_at IS NOT NULL THEN
    IF NEW.deleted_at IS NOT NULL THEN
      -- 消した行をもう一度消す: 何も変えない
      RETURN NULL;
    END IF;
    -- 消した行への送り直しは、消した時刻より新しく書いたものだけ通す
    IF NEW.updated_at IS NOT NULL AND NEW.updated_at <= OLD.deleted_at THEN
      RETURN NULL;
    END IF;
  END IF;

  IF NEW.deleted_at IS NOT NULL THEN
    -- 消す: サーバーの時刻を入れ、消した内容は残さない
    NEW.deleted_at := now();
    NEW.body := '';
    NEW.page := NULL;
  END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.created_at := LEAST(COALESCE(NEW.created_at, now()), now());
    -- 送り直し（upsert）は、同じ id の行があると INSERT のトリガーを通ってから UPDATE になり、
    -- UPDATE には INSERT のトリガーを通ったあとの値（EXCLUDED）が渡る。
    -- ここで now() にすると上の比べ方ができないので、端末で書いた時刻を（未来なら今に）そのまま残す
    NEW.updated_at := LEAST(COALESCE(NEW.updated_at, now()), now());
  ELSE
    NEW.created_at := OLD.created_at;
    NEW.updated_at := now();
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.reading_notes_set_timestamps() FROM PUBLIC, anon, authenticated;
