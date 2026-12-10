-- user_settings に、タイマーの集中と休憩の長さ（分）を足す。端末をまたいでそろえるため。
-- 既定値は入れない。null は「サーバーにまだ値がない」の意味で、アプリはそのとき端末の値を送る
-- （既定値を入れると、お祝いの設定だけある人の長さを 25・5 で上書きしてしまうため）。
--
-- 元に戻す手順:
--   ALTER TABLE public.user_settings DROP COLUMN IF EXISTS focus_min, DROP COLUMN IF EXISTS break_min;
--   （アプリは読めなかった列を端末の値のまま使うので、列を消しても止まらない）
ALTER TABLE public.user_settings ADD COLUMN IF NOT EXISTS focus_min SMALLINT;
ALTER TABLE public.user_settings ADD COLUMN IF NOT EXISTS break_min SMALLINT;

-- アプリの画面と同じ範囲（集中 1〜90 分、休憩 1〜30 分）
ALTER TABLE public.user_settings DROP CONSTRAINT IF EXISTS user_settings_focus_min_range;
ALTER TABLE public.user_settings ADD CONSTRAINT user_settings_focus_min_range
  CHECK (focus_min IS NULL OR focus_min BETWEEN 1 AND 90);
ALTER TABLE public.user_settings DROP CONSTRAINT IF EXISTS user_settings_break_min_range;
ALTER TABLE public.user_settings ADD CONSTRAINT user_settings_break_min_range
  CHECK (break_min IS NULL OR break_min BETWEEN 1 AND 30);

-- 書き込める列に足す（行の守り（RLS）と SELECT の権限はいまのまま）
GRANT INSERT (focus_min, break_min) ON public.user_settings TO authenticated;
GRANT UPDATE (focus_min, break_min) ON public.user_settings TO authenticated;
