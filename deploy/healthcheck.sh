#!/bin/sh
# Is the app really being served? The page must be this app's, and the script and stylesheet it names must arrive
# whole (a 200 on "/" alone would also be true of a missing bundle). The team feed is deliberately not checked: the
# planner works without it.
set -u
base=http://127.0.0.1:8080
get() { wget -q -T 3 -U planner-health -O - "$base$1"; }
fail() { echo "unhealthy: $1"; exit 1; }

page=$(get /) || fail "/ did not answer"
echo "$page" | grep -q '<title>VGC' || fail "/ is not the planner's page"
for ext in js css; do
  file=$(echo "$page" | grep -o "/assets/[A-Za-z0-9._-]*\.$ext\"" | head -n 1 | tr -d '"')
  [ -n "$file" ] || fail "the page names no .$ext file"
  size=$(get "$file" | wc -c)
  [ "$size" -gt 5000 ] || fail "$file is missing or too small ($size bytes)"
done
echo ok
