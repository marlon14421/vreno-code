#!/usr/bin/env bash
# Creates latest.json from the signatures of a release and uploads it, replacing an older one.
# Runs inside the release workflow. Usage: publish-manifest.sh <release id>

set -euo pipefail

release="repos/$GITHUB_REPOSITORY/releases/$1"
folder=$(mktemp -d)
assets=$(gh api "$release/assets?per_page=100" --jq '.[] | "\(.id) \(.name)"')

while read -r id name; do
  if [[ "$name" == *.sig ]]; then
    gh api "repos/$GITHUB_REPOSITORY/releases/assets/$id" -H "Accept: application/octet-stream" > "$folder/$name"
  fi
done <<< "$assets"

node scripts/update-manifest.mjs "$folder" "$GITHUB_REF_NAME" "$GITHUB_REPOSITORY" > latest.json

old=$(awk '$2 == "latest.json" { print $1 }' <<< "$assets")
if [[ -n "$old" ]]; then
  gh api -X DELETE "repos/$GITHUB_REPOSITORY/releases/assets/$old"
fi
curl -fsS --retry 3 -H "Authorization: Bearer $GH_TOKEN" -H "Content-Type: application/json" \
  --data-binary @latest.json "https://uploads.github.com/$release/assets?name=latest.json" > /dev/null
