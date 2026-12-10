-- アプリの機能を、新しいビルドを出さずにオン・オフするための値を置く表（Issue #202）。
-- いまは iPhone アプリの本物のタブバー（native_tab_bar）だけ。はじめは「使わない」（false）。
-- アプリは起動したときに 1 回だけ読む。読めなかったときは「使わない」として扱う。
--
-- 値の変え方（Supabase の SQL Editor で、管理者が行う）:
--   UPDATE public.app_flags SET enabled = true,  updated_at = now() WHERE key = 'native_tab_bar';  -- 使う
--   UPDATE public.app_flags SET enabled = false, updated_at = now() WHERE key = 'native_tab_bar';  -- 止める
--
-- 元に戻す手順:
--   DROP TABLE IF EXISTS public.app_flags;
CREATE TABLE IF NOT EXISTS public.app_flags (
  key TEXT PRIMARY KEY CHECK (char_length(key) BETWEEN 1 AND 64),
  enabled BOOLEAN NOT NULL DEFAULT false,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO public.app_flags (key, enabled) VALUES ('native_tab_bar', false)
ON CONFLICT (key) DO NOTHING;

ALTER TABLE public.app_flags ENABLE ROW LEVEL SECURITY;

-- だれでも読める（ログインしていない人のアプリも、起動時に読むため）
DROP POLICY IF EXISTS "app_flags: anyone can read" ON public.app_flags;
CREATE POLICY "app_flags: anyone can read" ON public.app_flags
  FOR SELECT TO anon, authenticated
  USING (true);

-- 書き換えられるのは管理者だけ。行の追加・削除はマイグレーションで行う
DROP POLICY IF EXISTS "app_flags: admin can update" ON public.app_flags;
CREATE POLICY "app_flags: admin can update" ON public.app_flags
  FOR UPDATE TO authenticated
  USING ((SELECT public.get_my_role()) = 'admin')
  WITH CHECK ((SELECT public.get_my_role()) = 'admin');

-- Supabase では新しい表に anon・authenticated の全部の権限が最初から付くので、先に全部外してから必要なものだけ付ける
-- （key の書き換えや、行の追加・削除をできないようにする）
REVOKE ALL ON public.app_flags FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.app_flags TO anon, authenticated;
GRANT UPDATE (enabled, updated_at) ON public.app_flags TO authenticated;
