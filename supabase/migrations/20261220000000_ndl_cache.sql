-- 国立国会図書館サーチの答えを貯める表（Issue #256）
-- 言葉（normalize(タイトル)|normalize(著者名)）ごとに、本の一覧と取った時刻を入れる。
-- 利用者からは読み書きできない（RLS オン・方針なし）。Edge Function ndl-search が service_role で使う。
--
-- 元に戻す手順:
--   drop table if exists public.ndl_cache;

create table if not exists public.ndl_cache (
  key text primary key,
  books jsonb not null,
  fetched_at timestamptz not null default now()
);

create index if not exists ndl_cache_fetched_at_idx on public.ndl_cache (fetched_at);

alter table public.ndl_cache enable row level security;

revoke all on table public.ndl_cache from anon, authenticated;
