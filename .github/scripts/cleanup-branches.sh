#!/usr/bin/env bash
# 使い終わったブランチをまとめて消す（Issue #290。cleanup-branches.yml から手で動かす）。
# 消すもの: 既定のブランチ（master）に取り込み済みのブランチと、閉じた PR のブランチ。
# 消さないもの: 既定のブランチと、開いている PR のブランチ。どちらにも当たらないブランチも残す。
# 消したブランチは、PR のページの「Restore branch」で戻せる。
#
# 必要な環境変数:
#   GH_TOKEN        ブランチを消せるトークン（ワークフローの GITHUB_TOKEN）
#   REPOSITORY      owner/name
#   DEFAULT_BRANCH  既定のブランチ（master）
#   DRY_RUN         true なら消さずに一覧だけを出す
set -euo pipefail

branches=$(gh api "repos/$REPOSITORY/branches?per_page=100" --paginate --jq '.[].name')
open_heads=$(gh api "repos/$REPOSITORY/pulls?state=open&per_page=100" --paginate \
  --jq ".[] | select(.head.repo.full_name == \"$REPOSITORY\") | .head.ref")
closed_heads=$(gh api "repos/$REPOSITORY/pulls?state=closed&per_page=100" --paginate \
  --jq ".[] | select(.head.repo.full_name == \"$REPOSITORY\") | .head.ref")

in_list() { printf '%s\n' "$2" | grep -qxF -- "$1"; }

targets=()
while read -r b; do
  [ -z "$b" ] && continue
  [ "$b" = "$DEFAULT_BRANCH" ] && continue
  if in_list "$b" "$open_heads"; then echo "残す（開いている PR）: $b"; continue; fi
  # master にない変更の数（0 なら取り込み済み）
  ahead=$(gh api "repos/$REPOSITORY/compare/$DEFAULT_BRANCH...$b" --jq '.ahead_by')
  if [ "$ahead" = "0" ]; then
    targets+=("$b"); echo "消す（取り込み済み）: $b"
  elif in_list "$b" "$closed_heads"; then
    targets+=("$b"); echo "消す（閉じた PR）: $b"
  else
    echo "残す（取り込まれていない・PR なし）: $b"
  fi
done <<<"$branches"

echo "消す対象: ${#targets[@]} 本"
if [ "$DRY_RUN" = "true" ]; then
  echo "試しなので消さない（消すときは dry_run のチェックを外して動かす）"
  exit 0
fi
for b in "${targets[@]}"; do
  gh api -X DELETE "repos/$REPOSITORY/git/refs/heads/$b" >/dev/null
  echo "消した: $b"
done
