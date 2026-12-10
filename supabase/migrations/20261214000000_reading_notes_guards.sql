-- 読書ノートの表まわりの小さな守り（Issue #237）。
--
-- 1. メモの本文に長さの上限（20000 文字）を付ける。アプリの入力欄も同じ上限にする
-- 2. ページ（sessions.end_page・reading_notes.page）に上限（100000）を付ける
-- 3. updated_at はサーバーの時刻で入れる。created_at は端末の時刻のまま受け取るが、
--    未来の時刻はサーバーの今にそろえ、書きかえでは変えない。
--    （端末に残っていたメモをあとで送るとき、書いた時刻の並びを崩さないため、送った時刻にはしない）
-- 4. アカウントを消すとき、reading_notes と user_settings も明示的に消す
--    （いまも auth.users の CASCADE で消えるが、ほかの表と同じく関数に書いておく）
--
-- 元に戻す手順:
--   ALTER TABLE public.reading_notes DROP CONSTRAINT IF EXISTS reading_notes_body_length;
--   ALTER TABLE public.reading_notes DROP CONSTRAINT IF EXISTS reading_notes_page_max;
--   ALTER TABLE public.sessions DROP CONSTRAINT IF EXISTS sessions_end_page_max;
--   DROP TRIGGER IF EXISTS reading_notes_timestamps ON public.reading_notes;
--   DROP FUNCTION IF EXISTS public.reading_notes_set_timestamps();
--   delete_user_account は、20260526000000_delete_user_account.sql の定義で CREATE OR REPLACE し直す。
--   （どれもデータは消えない。reading_notes の表そのものを消すと、メモがすべて消えるので、先にバックアップを取る）

-- 1・2. 上限（すでにある行が上限を超えていたら、この反映は失敗する。そのときは行を直してから反映し直す）
ALTER TABLE public.reading_notes DROP CONSTRAINT IF EXISTS reading_notes_body_length;
ALTER TABLE public.reading_notes ADD CONSTRAINT reading_notes_body_length
  CHECK (char_length(body) <= 20000);
ALTER TABLE public.reading_notes DROP CONSTRAINT IF EXISTS reading_notes_page_max;
ALTER TABLE public.reading_notes ADD CONSTRAINT reading_notes_page_max
  CHECK (page IS NULL OR page <= 100000);
ALTER TABLE public.sessions DROP CONSTRAINT IF EXISTS sessions_end_page_max;
ALTER TABLE public.sessions ADD CONSTRAINT sessions_end_page_max
  CHECK (end_page IS NULL OR end_page <= 100000);

-- 3. 時刻
CREATE OR REPLACE FUNCTION public.reading_notes_set_timestamps()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.created_at := LEAST(COALESCE(NEW.created_at, now()), now());
  ELSE
    NEW.created_at := OLD.created_at;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.reading_notes_set_timestamps() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS reading_notes_timestamps ON public.reading_notes;
CREATE TRIGGER reading_notes_timestamps
  BEFORE INSERT OR UPDATE ON public.reading_notes
  FOR EACH ROW EXECUTE FUNCTION public.reading_notes_set_timestamps();

-- 4. アカウントの削除（権限は CREATE OR REPLACE でそのまま残る）
CREATE OR REPLACE FUNCTION public.delete_user_account()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  uid uuid := auth.uid();
BEGIN
  DELETE FROM public.reading_notes WHERE user_id = uid;
  DELETE FROM public.user_settings WHERE user_id = uid;
  DELETE FROM public.books    WHERE user_id = uid;
  DELETE FROM public.sessions WHERE user_id = uid;
  DELETE FROM public.feedback WHERE user_id = uid;
  DELETE FROM public.profiles WHERE id = uid;
  DELETE FROM auth.users      WHERE id = uid;
END;
$$;
