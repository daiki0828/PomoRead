-- 読書メモに、お気に入りの星（starred）と章（chapter）を足す（Issue #229）
--
-- - starred: メモ全体に付ける星。はじめは false
-- - chapter: 「第 3 章」のような章。空でよい。50 文字まで（アプリも 50 文字で切って送る）
-- - メモを消したとき（deleted_at を入れたとき）は、本文・ページと一緒に星と章も消す（トリガーに 2 行足した）
-- - 古いアプリはこの 2 つの列を送らない。保存は upsert なので、送らない列は変わらず、星・章は消えない
-- 引用（`> …（p.42）`）とタグ（`#名言`）は本文の書き方なので、表は変えない。
--
-- 元に戻す手順（この順で行う。列を先に外すと、トリガーが列を読めずにメモの書き込みがすべて失敗する）:
--   0. アプリを、この変更より前の版に戻す（新しいアプリは starred・chapter を送るため）
--   1. 関数 reading_notes_set_timestamps を 20261215000000_reading_notes_tombstone.sql の形に戻す
--   2. ALTER TABLE public.reading_notes DROP CONSTRAINT IF EXISTS reading_notes_chapter_len;
--   3. ALTER TABLE public.reading_notes DROP COLUMN IF EXISTS chapter, DROP COLUMN IF EXISTS starred;

ALTER TABLE public.reading_notes ADD COLUMN IF NOT EXISTS starred boolean NOT NULL DEFAULT false;
ALTER TABLE public.reading_notes ADD COLUMN IF NOT EXISTS chapter text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'reading_notes_chapter_len' AND conrelid = 'public.reading_notes'::regclass
  ) THEN
    ALTER TABLE public.reading_notes
      ADD CONSTRAINT reading_notes_chapter_len CHECK (chapter IS NULL OR char_length(chapter) <= 50);
  END IF;
END;
$$;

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
    NEW.starred := false;
    NEW.chapter := NULL;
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
