#!/usr/bin/env bash
# Copies results to the branch claude/checks-output under <name>/.
set -e
name=$1; src=$(realpath "$2")
git config --global user.name "github-actions[bot]"; git config --global user.email "41898282+github-actions[bot]@users.noreply.github.com"
d=$(mktemp -d); url="https://x-access-token:${GH_TOKEN:-$GITHUB_TOKEN}@github.com/$GITHUB_REPOSITORY"
hdr=$(git config --get http.https://github.com/.extraheader || true)
git init -q "$d"; cd "$d"; git remote add origin "https://github.com/$GITHUB_REPOSITORY"
[ -n "$hdr" ] && git config http.https://github.com/.extraheader "$hdr"
for i in 1 2 3 4; do
  if git fetch -q --depth 1 origin claude/checks-output; then git checkout -q -B out FETCH_HEAD; else git checkout -q --orphan out; fi
  rm -rf "$name"; mkdir -p "$name"; cp -r "$src" "$name/"; echo "$GITHUB_SHA" > "$name/commit.txt"
  git add -A; git commit -qm "$name $GITHUB_SHA"; git push -q origin out:claude/checks-output && exit 0; sleep $((i*4))
done
exit 1
