-- 端末をまたいでそろえる、利用者ごとの設定を置く表。
-- いまはお祝いの画面のオン・オフ（celebrate）だけ。アプリはログインしたときに読み、設定の画面で切り替えたときに書く。
-- 行がない人は、アプリがその端末の値を初めて送ったときに行ができる。
-- アカウントを消すと、auth.users の行と一緒に消える（ON DELETE CASCADE）。
--
-- 元に戻す手順:
--   DROP TABLE IF EXISTS public.user_settings;
--   （アプリは読めなかったときに端末の値のまま動くので、表を消しても止まらない）
CREATE TABLE IF NOT EXISTS public.user_settings (
  user_id    UUID        PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  celebrate  BOOLEAN     NOT NULL DEFAULT true,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.user_settings ENABLE ROW LEVEL SECURITY;

-- 本人の行だけ読める・作れる・書き換えられる。消すのはアカウントの削除だけ
DROP POLICY IF EXISTS "user_settings_select_own" ON public.user_settings;
CREATE POLICY "user_settings_select_own" ON public.user_settings
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "user_settings_insert_own" ON public.user_settings;
CREATE POLICY "user_settings_insert_own" ON public.user_settings
  FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "user_settings_update_own" ON public.user_settings;
CREATE POLICY "user_settings_update_own" ON public.user_settings
  FOR UPDATE TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));

-- Supabase では新しい表に anon・authenticated の全部の権限が最初から付くので、先に全部外してから必要なものだけ付ける
-- （ログインしていない人は触れない。行の削除はできない）
-- アプリの保存（upsert）は、行があるときに送った列をすべて書き直すので、UPDATE にも user_id を含める。
-- user_id を自分以外に変えることは、上の update の WITH CHECK で止まる
REVOKE ALL ON public.user_settings FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.user_settings TO authenticated;
GRANT INSERT (user_id, celebrate, updated_at) ON public.user_settings TO authenticated;
GRANT UPDATE (user_id, celebrate, updated_at) ON public.user_settings TO authenticated;
