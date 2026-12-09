-- サジェストの本に、タイトル・著者の読み（ひらがな）を保存する列を足す（Issue #164）。
-- iPhone のアプリでは読み方の辞書（kuromoji）を使わないので、管理画面で本を追加・編集したときに
-- 読みを作ってここに保存し、アプリはこの読みでひらがなの入力から本を探す。
-- 今ある本の読みは、アプリに同梱している（src/data/suggestReadings.ts）ので、ここでは埋めない。
--
-- 元に戻す手順:
--   ALTER TABLE public.suggest_books DROP COLUMN IF EXISTS title_reading;
--   ALTER TABLE public.suggest_books DROP COLUMN IF EXISTS author_reading;
ALTER TABLE public.suggest_books ADD COLUMN IF NOT EXISTS title_reading text;
ALTER TABLE public.suggest_books ADD COLUMN IF NOT EXISTS author_reading text;
