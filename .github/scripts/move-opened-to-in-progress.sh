#!/usr/bin/env bash
# PR を開いたとき（ドラフトも含む）・開き直したとき・説明を書き直したときに、
# GitHub Projects「PomoRead」で、その PR と、説明の「Closes #番号」などで結び付いた開いている Issue を「作業中」に移す。
# 「未着手」か、列が空のものだけを移す（ほかの列にあるものは戻さない）。
# プロジェクトにまだ入っていなければ入れる（Auto-add より先に動くことがあるため）。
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

project=$(gh api graphql -f owner="$PROJECT_OWNER" -f q="$PROJECT_TITLE" -f query='
  query($owner: String!, $q: String!) {
    user(login: $owner) {
      projectsV2(first: 20, query: $q) {
        nodes {
          id title
          field(name: "Status") {
            ... on ProjectV2SingleSelectField { id options { id name } }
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
field_id=$(jq -r '.field.id' <<<"$project")
doing_id=$(jq -r --arg n "$DOING" '.field.options[] | select(.name == $n) | .id' <<<"$project")
if [ -z "$doing_id" ]; then
  echo "::warning::Status に「$DOING」がないので、列の移動はしない"
  exit 0
fi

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
contents=$(jq -r '.id, (.closingIssuesReferences.nodes[] | select(.state == "OPEN") | .id)' <<<"$pr")

while read -r content; do
  [ -n "$content" ] || continue
  # プロジェクトに入れる（入っていれば、いまの項目が返る）
  item=$(gh api graphql -f project="$project_id" -f content="$content" -f query='
    mutation($project: ID!, $content: ID!) {
      addProjectV2ItemById(input: { projectId: $project, contentId: $content }) { item { id } }
    }' | jq -r '.data.addProjectV2ItemById.item.id')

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

  gh api graphql -f project="$project_id" -f item="$item" -f field="$field_id" -f option="$doing_id" -f query='
    mutation($project: ID!, $item: ID!, $field: ID!, $option: String!) {
      updateProjectV2ItemFieldValue(input: {
        projectId: $project, itemId: $item, fieldId: $field, value: { singleSelectOptionId: $option }
      }) { projectV2Item { id } }
    }' >/dev/null
  echo "$content を「$DOING」に移した"
done <<<"$contents"
