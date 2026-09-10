#!/bin/sh
# Wraps the artifact fragment (hexlawn.html) into a standalone page you can open
# straight off the filesystem. The fragment stays the single source of truth:
# everything above <div id="app"> is head material, everything from it is body.
set -e
SRC=hexlawn.html
OUT=${1:-index.html}
SPLIT=$(grep -n '^<div id="app">' "$SRC" | head -1 | cut -d: -f1)
[ -n "$SPLIT" ] || { echo "build.sh: could not find <div id=\"app\"> in $SRC" >&2; exit 1; }
{
  echo '<!doctype html>'
  echo '<html lang="en">'
  echo '<head>'
  echo '<meta charset="utf-8">'
  echo '<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">'
  echo '<meta name="theme-color" content="#12101d">'
  echo '<meta name="mobile-web-app-capable" content="yes">'
  echo '<style>html,body{margin:0}img{max-width:100%}[hidden]{display:none!important}</style>'
  head -n "$((SPLIT - 1))" "$SRC"
  echo '</head>'
  echo '<body>'
  tail -n "+$SPLIT" "$SRC"
  echo '</body>'
  echo '</html>'
} > "$OUT"
echo "wrote $OUT"
