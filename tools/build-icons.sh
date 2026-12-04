#!/usr/bin/env sh
# Material Symbols Rounded subset (FILL axis included) for the kit's icons and the app's own.
# Shipped in the kit; each app runs it from its web/ folder after adding an icon:
#   npm run icons        ("icons": "sh node_modules/@beedywool/kit/tools/build-icons.sh")
# Names come from the kit's src/lib/icons.ts (BASE_ICONS) and the app's src/icons.ts (ICONS), one
# `name: 'ligature',` per line; SVG entries (brand marks) aren't font glyphs and are skipped. An app
# whose icons are also chosen as data (Roundbar's picker: every glyph its device can draw) passes
# those ligatures in ICON_NAMES, comma or space separated; nothing changes for an app without it. The
# font goes to the app's src/assets/fonts: Vite hashes its name, so the service worker never keeps
# an old subset without the icons added since.
set -eu
kit=$(cd "$(dirname "$0")/.." && pwd)
app=${1:-.}
out="$app/src/assets/fonts/material-symbols-rounded.woff2"
# Keys may be quoted ('chevron-right'): match both, keep the ligature
names=$( (cat "$kit/web/lib/icons.ts" "$app/src/icons.ts" 2>/dev/null \
  | grep -oE "^ +'?[a-zA-Z0-9_-]+'?: '[a-z0-9_]+'" | sed -E "s/.*'([a-z0-9_]+)'$/\1/"
  printf '%s\n' "${ICON_NAMES:-}" | tr ', ' '\n\n' | grep -E '^[a-z0-9_]+$' || true) | sort -u | paste -sd, -)
[ -n "$names" ] || { echo "No icon names found (run from the app's web/ folder)" >&2; exit 1; }
css=$(curl -sSf -A 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36' \
  "https://fonts.googleapis.com/css2?family=Material+Symbols+Rounded:opsz,wght,FILL,GRAD@20..48,400,0..1,0&icon_names=$names&display=block")
url=$(printf '%s' "$css" | grep -oE 'https://[^)]+' | head -1)
mkdir -p "$(dirname "$out")"
curl -sSf -o "$out" "$url"
echo "$(printf '%s' "$names" | tr ',' '\n' | wc -l) icons -> $out"
