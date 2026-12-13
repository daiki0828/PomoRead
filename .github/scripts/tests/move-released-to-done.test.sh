#!/usr/bin/env bash
# move-released-to-done.sh のテスト。本物の GitHub にはつながず、偽物の gh で答えを返す。
# 実行: bash .github/scripts/tests/move-released-to-done.test.sh
# （「承認待ち」の PR を「本番反映済み」へ移す部分は git の履歴を見るので、ここでは
#   承認待ちの PR がない場合だけを試し、アーカイブと「種類」を入れる部分を確かめる）
set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)
script="$here/../move-released-to-done.sh"
fails=0

# 偽物の gh を作る。FAKE_* の環境変数で答えを決め、書き換えの問い合わせは LOG に残す
make_fake() {
  local dir=$1
  cat > "$dir/gh" <<'FAKE'
#!/usr/bin/env bash
args="$*"
case "$args" in
  *projectsV2*) echo "$FAKE_PROJECT" ;;
  *updateProjectV2ItemFieldValue*)
    item=$(printf '%s\n' "$@" | sed -n 's/^item=//p')
    option=$(printf '%s\n' "$@" | sed -n 's/^option=//p')
    echo "set $item $option" >> "$LOG"
    echo '{}' ;;
  *archiveProjectV2Item*)
    item=$(printf '%s\n' "$@" | sed -n 's/^item=//p')
    echo "archive $item" >> "$LOG"
    echo '{}' ;;
  *items\(first*) echo "$FAKE_ITEMS" ;;
  *) echo "unexpected: $args" >&2; exit 1 ;;
esac
FAKE
  chmod +x "$dir/gh"
}

STATUS_FIELD='{"id":"F1","name":"Status","options":[{"id":"O-todo","name":"未着手"},{"id":"O-wait","name":"承認待ち"},{"id":"O-done","name":"本番反映済み"}]}'
KIND_FIELD='{"id":"F2","name":"種類","options":[{"id":"O-pr","name":"PR"},{"id":"O-issue","name":"Issue"}]}'
project_json() {
  echo '{"id":"P1","title":"PomoRead","field":'"$STATUS_FIELD"',"fields":{"nodes":[{"id":"F0","name":"Title"},'"$1"']}}'
}
PROJECT=$(project_json "$STATUS_FIELD,$KIND_FIELD")
PROJECT_NO_KIND=$(project_json "$STATUS_FIELD")

# 項目の一覧。kind が「種類」に入っている値（なければ空）
item() { # id status kind content
  local kind_values='[]'
  [ -n "$3" ] && kind_values='[{"name":"'"$3"'","field":{"id":"F2"}}]'
  echo '{"id":"'"$1"'","isArchived":false,"status":{"name":"'"$2"'"},"fieldValues":{"nodes":'"$kind_values"'},"content":'"$4"'}'
}
pr() { # number state merged repo
  echo '{"number":'"$1"',"state":"'"$2"'","merged":'"$3"',"mergeCommit":null,"repository":{"nameWithOwner":"'"${4:-daiki0828/PomoRead}"'"}}'
}
items_json() { echo '{"pageInfo":{"hasNextPage":false,"endCursor":null},"nodes":['"$1"']}'; }

run_case() {
  local name=$1 items=$2 expected=$3 project=${4:-$PROJECT}
  local dir; dir=$(mktemp -d)
  make_fake "$dir"
  : > "$dir/log"
  PATH="$dir:$PATH" LOG="$dir/log" FAKE_PROJECT="$project" FAKE_ITEMS="$(items_json "$items")" \
    GH_TOKEN=x RELEASED_SHA=0000000 PROJECT_OWNER=daiki0828 PROJECT_TITLE=PomoRead REPOSITORY=daiki0828/PomoRead \
    bash "$script" > "$dir/out" 2>&1 || { echo "NG: $name（終了コードが 0 でない）"; cat "$dir/out"; fails=$((fails+1)); return; }
  if [ "$(cat "$dir/log")" = "$expected" ]; then
    echo "OK: $name"
  else
    echo "NG: $name"; echo "--- 期待"; echo "$expected"; echo "--- 実際"; cat "$dir/log"; echo "--- 出力"; cat "$dir/out"; fails=$((fails+1))
  fi
  rm -rf "$dir"
}

run_case "「種類」が空の PR に PR を入れる（入っているもの・Issue・ほかのリポジトリは触らない）" \
  "$(item it-dep 未着手 "" "$(pr 10 OPEN false)"),$(item it-own 作業中 PR "$(pr 11 OPEN false)"),$(item it-issue 未着手 "" '{}'),$(item it-other 未着手 "" "$(pr 12 OPEN false other/repo)"),$(item it-old 本番反映済み "" "$(pr 9 MERGED true)")" \
  "set it-dep O-pr
set it-old O-pr"

run_case "マージせずに閉じた PR はアーカイブし、「種類」は入れない" \
  "$(item it-closed 未着手 "" "$(pr 13 CLOSED false)"),$(item it-dep 未着手 "" "$(pr 14 OPEN false)")" \
  "archive it-closed
set it-dep O-pr"

run_case "項目「種類」がなければ何もしない" \
  "$(item it-dep 未着手 "" "$(pr 10 OPEN false)")" \
  "" "$PROJECT_NO_KIND"

if [ "$fails" -gt 0 ]; then echo "$fails 件失敗"; exit 1; fi
echo "すべて成功"
