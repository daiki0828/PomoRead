-- 国立国会図書館サーチの答えを貯める表 ndl_cache の books に、形と大きさの決まりを付ける（Issue #257）。
-- 書くのは関数 ndl-search だけで、30 冊までに絞って書いているが、表の側でも守る。
-- books は配列で、30 冊まで・文字にして 64KB まで（本番の行は多くても 30 冊・約 4KB）。
--
-- 元に戻す手順:
--   ALTER TABLE public.ndl_cache DROP CONSTRAINT IF EXISTS ndl_cache_books_check;

ALTER TABLE public.ndl_cache DROP CONSTRAINT IF EXISTS ndl_cache_books_check;
ALTER TABLE public.ndl_cache ADD CONSTRAINT ndl_cache_books_check CHECK (
  CASE WHEN jsonb_typeof(books) = 'array'
    THEN jsonb_array_length(books) <= 30 AND octet_length(books::text) <= 65536
    ELSE false
  END
);
