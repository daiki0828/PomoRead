-- 本の候補の「選ばれた回数」（pick_count）を、1 人 1 冊につき 1 回だけ数える（Issue #254。利用者と決めたこと）。
-- いままでは同じ人が同じ本を何度も登録すると、回数をいくらでも増やせ、サーバーの候補の並びに効いてしまっていた。
--
-- 1. suggest_book_picks: だれがどの本を選んだか（本と利用者の組で 1 行だけ）。
--    「だれが選んだかは残さない」としていた決まりを変え、数え直しのために残す。見られるのは本人と管理者だけで、
--    書き込めるのはサーバーの関数（service_role）だけ。アカウントや本を消すと、その行も消える（回数はそのまま）。
-- 2. bump_suggest_pick(本, 利用者): その人がまだその本を数えられていなければ、組を入れて回数を 1 増やす。
--    初めて登録した人も 1 回に数える（新しい本・承認待ちから上がった本は 1 から始まる。利用者と決めたこと）。
--    前の bump_suggest_pick(本) は、だれでも何度でも増やせるので消す。
-- 3. いまある行は、登録した人（created_by）を 1 回に数え直す（まだ数えていない組だけ。2 回流しても増えない）。
--
-- 文字のそろえ方 pr_normalize を変えたときは、保存済みの title_key・author_key・publisher_key が作り直されないので、
-- 変えるマイグレーションの最後に UPDATE public.suggest_books SET title = title; を入れて作り直す（Issue #254）。
--
-- 元に戻す手順（だれが選んだかの記録は消える。数え直しで増えた回数は減らさず、そのまま残る）:
--   （先に、サーバーの関数 register-suggest-book を前の版に戻す。新しい版は 2 つの値で呼ぶので、戻さないと数えられない）
--   DROP FUNCTION IF EXISTS public.bump_suggest_pick(uuid, uuid);
--   CREATE OR REPLACE FUNCTION public.bump_suggest_pick(p_id uuid)
--   RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
--     UPDATE public.suggest_books SET pick_count = pick_count + 1 WHERE id = p_id;
--   $$;
--   REVOKE EXECUTE ON FUNCTION public.bump_suggest_pick(uuid) FROM PUBLIC, anon, authenticated;
--   GRANT EXECUTE ON FUNCTION public.bump_suggest_pick(uuid) TO service_role;
--   DROP TABLE IF EXISTS public.suggest_book_picks;

CREATE TABLE IF NOT EXISTS public.suggest_book_picks (
  book_id uuid NOT NULL REFERENCES public.suggest_books(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (book_id, user_id)
);
-- アカウントを消すときに、その人の行を速く見つけるため
CREATE INDEX IF NOT EXISTS suggest_book_picks_user_id ON public.suggest_book_picks (user_id);

ALTER TABLE public.suggest_book_picks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.suggest_book_picks FROM anon, authenticated;
GRANT SELECT ON public.suggest_book_picks TO authenticated;
GRANT ALL ON public.suggest_book_picks TO service_role;
DROP POLICY IF EXISTS suggest_book_picks_select_own_or_admin ON public.suggest_book_picks;
CREATE POLICY suggest_book_picks_select_own_or_admin ON public.suggest_book_picks
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()) OR (SELECT public.get_my_role()) = 'admin');

DROP FUNCTION IF EXISTS public.bump_suggest_pick(uuid);

CREATE OR REPLACE FUNCTION public.bump_suggest_pick(p_id uuid, p_user uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.suggest_book_picks (book_id, user_id) VALUES (p_id, p_user)
  ON CONFLICT (book_id, user_id) DO NOTHING;
  -- 同じ人が前に数えられていれば、増やさない
  IF FOUND THEN
    UPDATE public.suggest_books SET pick_count = pick_count + 1 WHERE id = p_id;
  END IF;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.bump_suggest_pick(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bump_suggest_pick(uuid, uuid) TO service_role;

-- いまある行の、登録した人を 1 回に数え直す（アカウントを消した人の行は数えない）
WITH added AS (
  INSERT INTO public.suggest_book_picks (book_id, user_id)
  SELECT b.id, b.created_by
  FROM public.suggest_books b
  JOIN auth.users u ON u.id = b.created_by
  ON CONFLICT (book_id, user_id) DO NOTHING
  RETURNING book_id
)
UPDATE public.suggest_books b SET pick_count = b.pick_count + 1
FROM added WHERE b.id = added.book_id;
