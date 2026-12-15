# 読書ノートを「読む」と「編集」に分ける 手順書

**Spec:** docs/superpowers/specs/2026-12-15-notebook-read-edit-design.md

## Task 1: 本の詳しい画面に読む・編集を入れる

**Files:** `src/components/BookDetail.tsx`・`src/index.css`・`src/test/BookDetail.test.tsx`・`CLAUDE.md`

- [ ] テストを先に書く（`BookDetail.test.tsx` に describe「読む・編集（Issue #309）」）
  - はじめは読む: メモのある 1 件だけ並ぶ（article が 1 つ）。「メモを足す」「ページを入れる」「直す」「消す」と章の欄がない
  - 読むでもチェック・星（`お気に入り`）・`共有` が使える
  - 読むで章が付いたメモは、章を文字で出す
  - 「読書ノートを編集」で 3 件になり、「メモを足す」「直す」が出る。「読書ノートの編集を終える」で 1 件に戻る
  - 「メモのある回だけ」のチェックはない
  - 読むでメモが 0 件・回はある: 「まだメモがありません」の案内を出す
  - 読むでも「この本のメモを足す」で書ける
  - 既存のテストは、編集の操作を使うものの前に「読書ノートを編集」を押す（`setup` は編集に入ってから返す。読むを確かめるテストは `setup({ read: true })`）
- [ ] 失敗を確かめる: `npx vitest run src/test/BookDetail.test.tsx`
- [ ] `BookDetail.tsx`: `onlyWithNotes` を `notebookEditing`（はじめ false）に置き換え、`buildNotebook(..., !notebookEditing)`。直す・消す・章の欄・ページのボタンは編集のときだけ。読むときの章は `<span className="note-chapter-label">` で出す。チェックの行を外し、見出しの横に編集・完了のボタン
- [ ] 通るのを確かめ、全体の確認（`npx tsc -b --noEmit`・`npm run lint`・`npm test`・`npm run build`）
- [ ] CLAUDE.md の読書ノートの行に、読む・編集のことを足す
