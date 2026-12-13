#!/usr/bin/env bash
# move-opened-to-in-progress.sh のテスト。本物の GitHub にはつながず、偽物の gh で答えを返す。
# 実行: bash .github/scripts/tests/move-opened-to-in-progress.test.sh
set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)
script="$here/../move-opened-to-in-progress.sh"
fails=0

# 偽物の gh を作る。FAKE_* の環境変数で答えを決め、書き換えの問い合わせは LOG に残す
make_fake() {
  local dir=$1
  cat > "$dir/gh" <<'FAKE'
#!/usr/bin/env bash
args="$*"
vars=""
for a in "$@"; do vars="$vars $a"; done
case "$args" in
  *projectsV2*) echo "$FAKE_PROJECT" ;;
  *closingIssuesReferences*) echo "$FAKE_PR" ;;
  *addProjectV2ItemById*)
    content=$(printf '%s\n' "$@" | sed -n 's/^content=//p')
    echo "add $content" >> "$LOG"
    echo "{\"data\":{\"addProjectV2ItemById\":{\"item\":{\"id\":\"item-$content\"}}}}" ;;
  *fieldValueByName*)
    item=$(printf '%s\n' "$@" | sed -n 's/^item=//p')
    name=$(jq -r --arg i "$item" '.[$i] // empty' <<<"$FAKE_STATUS")
    if [ -n "$name" ]; then
      echo "{\"data\":{\"node\":{\"status\":{\"name\":\"$name\"}}}}"
    else
      echo '{"data":{"node":{"status":null}}}'
    fi ;;
  *updateProjectV2ItemFieldValue*)
    item=$(printf '%s\n' "$@" | sed -n 's/^item=//p')
    option=$(printf '%s\n' "$@" | sed -n 's/^option=//p')
    echo "set $item $option" >> "$LOG"
    echo '{}' ;;
  *) echo "unexpected: $args" >&2; exit 1 ;;
esac
FAKE
  chmod +x "$dir/gh"
}

# プロジェクトの項目の一覧（GitHub は、ない項目を名前で問い合わせるとエラーになるので、一覧から名前で探す）
STATUS_FIELD='{"id":"F1","name":"Status","options":[{"id":"O-todo","name":"未着手"},{"id":"O-doing","name":"作業中"},{"id":"O-wait","name":"承認待ち"}]}'
KIND_FIELD='{"id":"F2","name":"種類","options":[{"id":"O-pr","name":"PR"},{"id":"O-issue","name":"Issue"}]}'
PROJECT='{"data":{"user":{"projectsV2":{"nodes":[{"id":"P1","title":"PomoRead","fields":{"nodes":[{"id":"F0","name":"Title"},'"$STATUS_FIELD"','"$KIND_FIELD"']}}]}}}}'
# 「種類」の項目がまだないプロジェクト
PROJECT_NO_KIND='{"data":{"user":{"projectsV2":{"nodes":[{"id":"P1","title":"PomoRead","fields":{"nodes":[{"id":"F0","name":"Title"},'"$STATUS_FIELD"']}}]}}}}'

run_case() {
  local name=$1 pr=$2 status=$3 expected=$4 project=${5:-$PROJECT}
  local dir; dir=$(mktemp -d)
  make_fake "$dir"
  : > "$dir/log"
  PATH="$dir:$PATH" LOG="$dir/log" FAKE_PROJECT="$project" FAKE_PR="$pr" FAKE_STATUS="$status" \
    GH_TOKEN=x PROJECT_OWNER=daiki0828 PROJECT_TITLE=PomoRead REPOSITORY=daiki0828/PomoRead PR_NUMBER=7 \
    bash "$script" > "$dir/out" 2>&1 || { echo "NG: $name（終了コードが 0 でない）"; cat "$dir/out"; fails=$((fails+1)); return; }
  if [ "$(cat "$dir/log")" = "$expected" ]; then
    echo "OK: $name"
  else
    echo "NG: $name"; echo "--- 期待"; echo "$expected"; echo "--- 実際"; cat "$dir/log"; fails=$((fails+1))
  fi
  rm -rf "$dir"
}

run_case "開いた PR と、結び付いた開いている Issue を作業中へ移す" \
  '{"data":{"repository":{"pullRequest":{"id":"PR7","state":"OPEN","closingIssuesReferences":{"nodes":[{"id":"I1","state":"OPEN"},{"id":"I2","state":"CLOSED"}]}}}}}' \
  '{"item-PR7":"未着手"}' \
  "add PR7
set item-PR7 O-pr
set item-PR7 O-doing
add I1
set item-I1 O-doing"

run_case "ほかの列にあるものは戻さない" \
  '{"data":{"repository":{"pullRequest":{"id":"PR7","state":"OPEN","closingIssuesReferences":{"nodes":[{"id":"I1","state":"OPEN"}]}}}}}' \
  '{"item-PR7":"作業中","item-I1":"承認待ち"}' \
  "add PR7
set item-PR7 O-pr
add I1"

run_case "閉じた PR は何もしない" \
  '{"data":{"repository":{"pullRequest":{"id":"PR7","state":"MERGED","closingIssuesReferences":{"nodes":[{"id":"I1","state":"OPEN"}]}}}}}' \
  '{}' \
  ""

run_case "「種類」の項目がなければ、種類は入れずに列だけ移す" \
  '{"data":{"repository":{"pullRequest":{"id":"PR7","state":"OPEN","closingIssuesReferences":{"nodes":[]}}}}}' \
  '{}' \
  "add PR7
set item-PR7 O-doing" \
  "$PROJECT_NO_KIND"

if [ "$fails" -gt 0 ]; then echo "$fails 件失敗"; exit 1; fi
echo "すべて OK"
