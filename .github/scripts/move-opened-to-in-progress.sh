#!/usr/bin/env bash
# PR を開いたとき（ドラフトも含む）・開き直したとき・説明を書き直したときに、
# GitHub Projects「PomoRead」で、その PR と、説明の「Closes #番号」などで結び付いた開いている Issue を「作業中」に移す。
# 「未着手」か、列が空のものだけを移す（ほかの列にあるものは戻さない）。
# プロジェクトにまだ入っていなければ入れる（Auto-add より先に動くことがあるため）。
# あわせて、PR の項目「種類」に「PR」を入れる（ボードで PR を Issue より上に並べるため。項目がなければ何もしない）。
#
# 必要な環境変数:
#   GH_TOKEN      プロジェクトを読み書きできるトークン（GitHub の Secrets の PROJECT_TOKEN）
#   PROJECT_OWNER プロジェクトの持ち主（daiki0828）
#   PROJECT_TITLE プロジェクトの名前（PomoRead）
#   REPOSITORY    owner/name
#   PR_NUMBER     PR の番号
set -euo pipefail

TODO="未着手"
DOING="作業中"
KIND_FIELD="種類"
KIND_PR="PR"

project=$(gh api graphql -f owner="$PROJECT_OWNER" -f q="$PROJECT_TITLE" -f query='
  query($owner: String!, $q: String!) {
    user(login: $owner) {
      projectsV2(first: 20, query: $q) {
        nodes {
          id title
          fields(first: 50) {
            nodes { ... on ProjectV2SingleSelectField { id name options { id name } } }
          }
        }
      }
    }
  }' | jq -c --arg t "$PROJECT_TITLE" '.data.user.projectsV2.nodes | map(select(.title == $t)) | first')

if [ -z "$project" ] || [ "$project" = "null" ]; then
  echo "::warning::プロジェクト「$PROJECT_TITLE」が見つからないので、列の移動はしない"
  exit 0
fi

project_id=$(jq -r '.id' <<<"$project")
# 項目は一覧から名前で探す（GitHub は、ない項目を名前で問い合わせるとエラーにするため）
status_field=$(jq -c '.fields.nodes[] | select(.name == "Status")' <<<"$project")
kind_field=$(jq -c --arg n "$KIND_FIELD" '.fields.nodes[] | select(.name == $n)' <<<"$project")
field_id=$(jq -r '.id // empty' <<<"$status_field")
doing_id=$(jq -r --arg n "$DOING" '.options[]? | select(.name == $n) | .id' <<<"$status_field")
if [ -z "$doing_id" ]; then
  echo "::warning::Status に「$DOING」がないので、列の移動はしない"
  exit 0
fi
kind_field_id=$(jq -r '.id // empty' <<<"$kind_field")
kind_pr_id=$(jq -r --arg n "$KIND_PR" '.options[]? | select(.name == $n) | .id' <<<"$kind_field")
if [ -z "$kind_field_id" ] || [ -z "$kind_pr_id" ]; then
  echo "::notice::項目「$KIND_FIELD」（選択肢「$KIND_PR」）がないので、種類は入れない"
fi

set_option() {
  gh api graphql -f project="$project_id" -f item="$1" -f field="$2" -f option="$3" -f query='
    mutation($project: ID!, $item: ID!, $field: ID!, $option: String!) {
      updateProjectV2ItemFieldValue(input: {
        projectId: $project, itemId: $item, fieldId: $field, value: { singleSelectOptionId: $option }
      }) { projectV2Item { id } }
    }' >/dev/null
}

pr=$(gh api graphql -f owner="${REPOSITORY%/*}" -f name="${REPOSITORY#*/}" -F number="$PR_NUMBER" -f query='
  query($owner: String!, $name: String!, $number: Int!) {
    repository(owner: $owner, name: $name) {
      pullRequest(number: $number) {
        id state
        closingIssuesReferences(first: 20) { nodes { id number state } }
      }
    }
  }' | jq -c '.data.repository.pullRequest')

if [ "$(jq -r '.state' <<<"$pr")" != "OPEN" ]; then
  echo "PR #$PR_NUMBER は開いていないので、何もしない"
  exit 0
fi

# PR と、結び付いた開いている Issue
pr_id=$(jq -r '.id' <<<"$pr")
contents=$(jq -r '.id, (.closingIssuesReferences.nodes[] | select(.state == "OPEN") | .id)' <<<"$pr")

while read -r content; do
  [ -n "$content" ] || continue
  # プロジェクトに入れる（入っていれば、いまの項目が返る）
  item=$(gh api graphql -f project="$project_id" -f content="$content" -f query='
    mutation($project: ID!, $content: ID!) {
      addProjectV2ItemById(input: { projectId: $project, contentId: $content }) { item { id } }
    }' | jq -r '.data.addProjectV2ItemById.item.id')

  # PR には、列に関係なく「種類」に PR を入れる
  if [ "$content" = "$pr_id" ] && [ -n "$kind_field_id" ] && [ -n "$kind_pr_id" ]; then
    set_option "$item" "$kind_field_id" "$kind_pr_id"
    echo "$content の「$KIND_FIELD」を「$KIND_PR」にした"
  fi

  status=$(gh api graphql -f item="$item" -f query='
    query($item: ID!) {
      node(id: $item) {
        ... on ProjectV2Item {
          status: fieldValueByName(name: "Status") {
            ... on ProjectV2ItemFieldSingleSelectValue { name }
          }
        }
      }
    }' | jq -r '.data.node.status.name // empty')

  if [ -n "$status" ] && [ "$status" != "$TODO" ]; then
    echo "$content は「$status」にあるので、そのまま"
    continue
  fi

  set_option "$item" "$field_id" "$doing_id"
  echo "$content を「$DOING」に移した"
done <<<"$contents"
