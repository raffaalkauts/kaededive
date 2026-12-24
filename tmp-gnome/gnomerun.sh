#!/bin/bash
# commit + push the GNOME worktree, wait, print the interesting lines
cd "$(dirname "$0")/gnomewt" || exit 1
git add -A && git commit -qm "Temporary: ${1:-run}" && git push -q origin test/gnome-stream:test/gnome-stream 2>&1 | grep -v remote
sha=$(git rev-parse HEAD); id=""
until [ -n "$id" ]; do sleep 4; id=$(gh run list --branch test/gnome-stream --commit $sha --limit 1 --json databaseId --jq '.[0].databaseId // empty'); done
until [ "$(gh run view $id --json status --jq .status)" = completed ]; do sleep 8; done
gh run view $id --json jobs --jq '.jobs[]|[.databaseId,.name]|@tsv' | while read j name; do echo "=== $name ($id)"; gh api --allow-escape-sequences repos/saadkamal/opensky/actions/jobs/$j/logs | sed $'s/\x1b\\[[0-9;]*m//g' | tr -d '\r' | cut -c30- | sed -n '/Status: Downloaded/,/Post job cleanup/p' | grep -v "dbus-daemon\[" | cut -c1-${2:-260}; done
