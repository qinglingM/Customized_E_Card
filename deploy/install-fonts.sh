#!/usr/bin/env bash
# Restore the licensed font bundle without committing multi-GB binary assets to Git.
set -euo pipefail
cd "$(dirname "$0")/.."
base="https://github.com/qinglingM/Customized_E_Card/releases/download/calendar-fonts-20261217"
target="${1:-assets/fonts}"
if [[ -e "$target" ]]; then
  echo "Font directory already exists: $target. Use a fresh destination." >&2
  exit 1
fi
mkdir -p "$(dirname "$target")"
cache="${CALENDAR_FONT_CACHE:-${TMPDIR:-/tmp}/calendar-fonts-20261217-$UID}"
mkdir -p "$cache"
work=$(mktemp -d "$(dirname "$target")/.font-install.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
parts=()
while read -r digest name; do
  [[ "$name" =~ ^calendar-fonts\.tar\.gz\.part-[a-z]{2}$ ]]
  file="$cache/$name"
  if [[ ! -f "$file" ]]; then
    curl -fLsS --proto '=https' --proto-redir '=https' --retry 4 --connect-timeout 20 \
      -o "$file.tmp" "$base/$name"
    mv "$file.tmp" "$file"
  fi
  if command -v sha256sum >/dev/null; then
    actual=$(sha256sum "$file")
  else
    actual=$(shasum -a 256 "$file")
  fi
  if [[ "${actual%% *}" != "$digest" ]]; then
    echo "Checksum mismatch: $file. Remove the invalid part before retrying." >&2
    exit 1
  fi
  parts+=("$file")
done < deploy/calendar-fonts.sha256
cat "${parts[@]}" | tar -xzf - -C "$work" assets/fonts
test -s "$work/assets/fonts/catalog.json"
mv "$work/assets/fonts" "$target"
echo "Font library ready: $target"
