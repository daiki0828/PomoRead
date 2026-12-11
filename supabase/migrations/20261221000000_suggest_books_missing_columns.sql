-- 本の候補の表（suggest_books）の列のうち、本番にはあるが、どのマイグレーションにも書かれていなかったものを足す（Issue #250）。
-- マイグレーションだけで作ったデータベース（毎週のバックアップの復元確認、手元の確認など）でも同じ形になるようにする。
-- 本番にはもうあるので、本番では何も変わらない（IF NOT EXISTS）。
--
-- 元に戻す手順: なし（本番の列を消すと、候補の ISBN などが失われるため。新しく作ったデータベースだけなら
--   ALTER TABLE public.suggest_books DROP COLUMN IF EXISTS ccode, DROP COLUMN IF EXISTS catalog_number,
--     DROP COLUMN IF EXISTS ndc, DROP COLUMN IF EXISTS memo;）

ALTER TABLE public.suggest_books ADD COLUMN IF NOT EXISTS ccode TEXT;
ALTER TABLE public.suggest_books ADD COLUMN IF NOT EXISTS catalog_number TEXT;
ALTER TABLE public.suggest_books ADD COLUMN IF NOT EXISTS ndc TEXT;
ALTER TABLE public.suggest_books ADD COLUMN IF NOT EXISTS memo TEXT;
