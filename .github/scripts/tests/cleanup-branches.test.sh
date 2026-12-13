#!/usr/bin/env bash
# cleanup-branches.sh のテスト。本物の GitHub にはつながず、偽物の gh で答えを返す。
# 実行: bash .github/scripts/tests/cleanup-branches.test.sh
set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)
script="$here/../cleanup-branches.sh"
fails=0

# 偽物の gh。ブランチの一覧・開いている PR・閉じた PR・master との比べ方は FAKE_* で決め、消した記録を LOG に残す
make_fake() {
  local dir=$1
  cat > "$dir/gh" <<'FAKE'
#!/usr/bin/env bash
args="$*"
case "$args" in
  *"-X DELETE"*git/refs/heads/*)
    ref=$(printf '%s\n' "$@" | sed -n 's#.*/git/refs/heads/##p')
    echo "delete $ref" >> "$LOG" ;;
  *"/branches"*) printf '%s\n' $FAKE_BRANCHES ;;
  *"pulls?state=open"*) printf '%s\n' $FAKE_OPEN ;;
  *"pulls?state=closed"*) printf '%s\n' $FAKE_CLOSED ;;
  *"/compare/"*)
    b=$(printf '%s\n' "$@" | sed -n 's#.*/compare/master\.\.\.##p' | sed 's#?.*##')
    # FAKE_AHEAD に名前があるブランチは、master にない変更がある（取り込まれていない）
    if printf '%s\n' $FAKE_AHEAD | grep -qx "$b"; then echo 3; else echo 0; fi ;;
  *) echo "unexpected: $args" >&2; exit 1 ;;
esac
FAKE
  chmod +x "$dir/gh"
}

run_case() {
  local name=$1 dry=$2 expected=$3
  local dir; dir=$(mktemp -d)
  make_fake "$dir"
  : > "$dir/log"
  PATH="$dir:$PATH" LOG="$dir/log" REPOSITORY=daiki0828/PomoRead DEFAULT_BRANCH=master DRY_RUN="$dry" \
    bash "$script" > "$dir/out" 2>&1 || { echo "NG: $name（終了コードが 0 でない）"; cat "$dir/out"; fails=$((fails+1)); return; }
  if [ "$(sort "$dir/log")" = "$expected" ]; then
    echo "OK: $name"
  else
    echo "NG: $name"; echo "--- 期待"; echo "$expected"; echo "--- 実際"; sort "$dir/log"; echo "--- 出力"; cat "$dir/out"; fails=$((fails+1))
  fi
  rm -rf "$dir"
}

export FAKE_BRANCHES="master feature/1-done fix/2-open claude/old-closed dependabot/npm/x work/unmerged"
export FAKE_OPEN="fix/2-open"
export FAKE_CLOSED="claude/old-closed dependabot/npm/x"
# 取り込まれていない（master にない変更がある）もの
export FAKE_AHEAD="fix/2-open claude/old-closed dependabot/npm/x work/unmerged"

run_case "取り込み済みと、閉じた PR のブランチを消す（master・開いている PR・どちらでもないものは残す）" false \
"delete claude/old-closed
delete dependabot/npm/x
delete feature/1-done"

run_case "試しのときは何も消さない" true ""

# まとめのページ（GITHUB_STEP_SUMMARY）に一覧の表が書かれる
summary_case() {
  local name=$1 dry=$2; shift 2
  local dir; dir=$(mktemp -d)
  make_fake "$dir"
  : > "$dir/log"; : > "$dir/summary"
  PATH="$dir:$PATH" LOG="$dir/log" GITHUB_STEP_SUMMARY="$dir/summary" REPOSITORY=daiki0828/PomoRead DEFAULT_BRANCH=master DRY_RUN="$dry" \
    bash "$script" > "$dir/out" 2>&1 || { echo "NG: $name（終了コードが 0 でない）"; cat "$dir/out"; fails=$((fails+1)); return; }
  local want missing=0
  for want in "$@"; do
    grep -qF -- "$want" "$dir/summary" || { echo "  まとめに見つからない: $want"; missing=1; }
  done
  if [ "$missing" = 0 ]; then echo "OK: $name"; else echo "NG: $name"; echo "--- まとめ"; cat "$dir/summary"; fails=$((fails+1)); fi
  rm -rf "$dir"
}

summary_case "試しのとき、まとめに消す・残すの表と「試し」が出る" true \
  "| 消す | 取り込み済み | \`feature/1-done\` |" \
  "| 消す | 閉じた PR | \`claude/old-closed\` |" \
  "| 残す | 開いている PR | \`fix/2-open\` |" \
  "| 残す | 取り込まれていない・PR なし | \`work/unmerged\` |" \
  "消す対象: 3 本" \
  "試しなので消していません"

summary_case "実際に消したとき、まとめに「消しました」が出る" false \
  "消す対象: 3 本" \
  "3 本を消しました"

if [ "$fails" -gt 0 ]; then echo "$fails 件失敗"; exit 1; fi
echo "すべて成功"
