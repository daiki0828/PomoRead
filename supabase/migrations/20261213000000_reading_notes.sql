-- 集中のあとに「何ページまで」とメモを残す（Issue #223）。
--
-- sessions に 2 列を足す。どちらも空を許し、既定値は入れない
-- （いま出ている 1.0.1・1.1.0 のアプリはこの列を送らないので、空のまま残る）。
--   end_page: その集中で、何ページまで読んだか
--   ended_at: その集中が終わった時刻（読書ノートの見出しに時刻を出すため。古い記録は空）
--
-- reading_notes は読書メモの表。1 回の集中に 1 行（session_id ごとに 1 行）、
-- 集中と関係のないメモ（session_id が空）は本ごとに何行でも。
-- book_id・session_id には外部キーを付けない（本・記録の id は端末で作る文字列で、
-- 送れずに端末に残っている本・記録のメモも保存できるようにするため）。
-- 本を消したときはアプリがその本のメモを消す。アカウントを消したときは user_id の CASCADE で消える。
-- メモは本人だけのものなので、管理者の読み取りは付けない。
--
-- 元に戻す手順:
--   DROP TABLE IF EXISTS public.reading_notes;
--   ALTER TABLE public.sessions DROP COLUMN IF EXISTS end_page, DROP COLUMN IF EXISTS ended_at;
--   この 2 列を送る版のアプリは、列を消すと集中の記録の保存に失敗する（端末に残る）。
--   列を消すときは、アプリも前の版に戻す。あとで入れ直すときは、先に
--   `supabase migration repair --status reverted 20261213000000` で記録を戻す。

ALTER TABLE public.sessions ADD COLUMN IF NOT EXISTS end_page INTEGER;
ALTER TABLE public.sessions ADD COLUMN IF NOT EXISTS ended_at TIMESTAMPTZ;
ALTER TABLE public.sessions DROP CONSTRAINT IF EXISTS sessions_end_page_range;
ALTER TABLE public.sessions ADD CONSTRAINT sessions_end_page_range
  CHECK (end_page IS NULL OR end_page >= 0);

CREATE TABLE IF NOT EXISTS public.reading_notes (
  id          TEXT        PRIMARY KEY,
  user_id     UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  book_id     TEXT        NOT NULL,
  session_id  TEXT,
  page        INTEGER     CHECK (page IS NULL OR page >= 0),
  body        TEXT        NOT NULL DEFAULT '',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 1 回の集中に 1 行
CREATE UNIQUE INDEX IF NOT EXISTS reading_notes_session_unique
  ON public.reading_notes (user_id, session_id) WHERE session_id IS NOT NULL;
-- 本ごとに読む・消す
CREATE INDEX IF NOT EXISTS reading_notes_user_book
  ON public.reading_notes (user_id, book_id);

ALTER TABLE public.reading_notes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "reading_notes_select" ON public.reading_notes;
DROP POLICY IF EXISTS "reading_notes_insert" ON public.reading_notes;
DROP POLICY IF EXISTS "reading_notes_update" ON public.reading_notes;
DROP POLICY IF EXISTS "reading_notes_delete" ON public.reading_notes;

CREATE POLICY "reading_notes_select" ON public.reading_notes
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));

CREATE POLICY "reading_notes_insert" ON public.reading_notes
  FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()));

CREATE POLICY "reading_notes_update" ON public.reading_notes
  FOR UPDATE TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));

CREATE POLICY "reading_notes_delete" ON public.reading_notes
  FOR DELETE TO authenticated
  USING (user_id = (SELECT auth.uid()));

REVOKE ALL ON public.reading_notes FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.reading_notes TO authenticated;
