-- user_settings に、長い休憩まで（何回の集中ごと）・長い休憩の長さ（分）・今日の目標（集中の回数）を足す（Issue #224）。
-- 端末をまたいでそろえるため。
-- 既定値は入れない。null は「サーバーにまだ値がない」の意味で、アプリはそのとき端末の値を送る
-- （既定値を入れると、古いアプリで作った行の人の端末の値を、既定で上書きしてしまうため）。
-- 「なし」は 0 で表し、null とは分ける。
--
-- 元に戻す手順:
--   ALTER TABLE public.user_settings
--     DROP COLUMN IF EXISTS long_break_every,
--     DROP COLUMN IF EXISTS long_break_min,
--     DROP COLUMN IF EXISTS daily_goal;
--   アプリは止まらないが、この列を読み書きする版のアプリでは、お祝いのオン・オフやタイマーの長さも含めて
--   サーバーとのそろえが失敗するようになる。列を消すときは、アプリも前の版に戻す。
--   あとで同じマイグレーションを入れ直すときは、先に
--   `supabase migration repair --status reverted 20261216000000` で記録を戻す。
ALTER TABLE public.user_settings ADD COLUMN IF NOT EXISTS long_break_every SMALLINT;
ALTER TABLE public.user_settings ADD COLUMN IF NOT EXISTS long_break_min SMALLINT;
ALTER TABLE public.user_settings ADD COLUMN IF NOT EXISTS daily_goal SMALLINT;

-- アプリの画面と同じ範囲（長い休憩まで: なし（0）・2〜8 回、長い休憩: 5〜60 分、今日の目標: なし（0）・1〜20 回）
ALTER TABLE public.user_settings DROP CONSTRAINT IF EXISTS user_settings_long_break_every_range;
ALTER TABLE public.user_settings ADD CONSTRAINT user_settings_long_break_every_range
  CHECK (long_break_every IS NULL OR long_break_every = 0 OR long_break_every BETWEEN 2 AND 8);
ALTER TABLE public.user_settings DROP CONSTRAINT IF EXISTS user_settings_long_break_min_range;
ALTER TABLE public.user_settings ADD CONSTRAINT user_settings_long_break_min_range
  CHECK (long_break_min IS NULL OR long_break_min BETWEEN 5 AND 60);
ALTER TABLE public.user_settings DROP CONSTRAINT IF EXISTS user_settings_daily_goal_range;
ALTER TABLE public.user_settings ADD CONSTRAINT user_settings_daily_goal_range
  CHECK (daily_goal IS NULL OR daily_goal BETWEEN 0 AND 20);

-- 書き込める列に足す（行の守り（RLS）と SELECT の権限はいまのまま）
GRANT INSERT (long_break_every, long_break_min, daily_goal) ON public.user_settings TO authenticated;
GRANT UPDATE (long_break_every, long_break_min, daily_goal) ON public.user_settings TO authenticated;
