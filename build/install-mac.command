#!/bin/bash
# Orion Harness 1.0.0 / Adolfo GM, OrionLabs / Apache-2.0
set -euo pipefail
cd "$(dirname "$0")"
if [ "$(uname -m)" != "@ARCH@" ]; then
  printf 'This package is for @LABEL@ Mac computers.\n' >&2
  exit 1
fi
version=$(/usr/bin/sw_vers -productVersion)
if [[ "${version%%.*}" -lt 13 ]] || [[ "$version" == 13.[0-2] || "$version" == 13.[0-2].* ]]; then
  printf 'Orion Harness requires macOS 13.3 or later.\n' >&2
  exit 1
fi
case "${1:-}" in
  --no-shortcut) choice="Install only" ;;
  --yes) choice="Install + Desktop" ;;
  '') choice=$(/usr/bin/osascript <<'APPLESCRIPT'
button returned of (display dialog "Install Orion Harness in your Applications folder? The default also adds a Desktop shortcut. No model weights are included." with title "Orion Harness — OrionLabs" buttons {"Cancel", "Install only", "Install + Desktop"} default button "Install + Desktop" cancel button "Cancel")
APPLESCRIPT
  ) ;;
  *) echo "Use --yes or --no-shortcut, or run without options." >&2; exit 1 ;;
esac
echo '@HASH@  Orion.payload' | /usr/bin/shasum -a 256 -c -
dest="$HOME/Applications/Orion Harness.app"
mkdir -p "$HOME/Applications"
temp=$(/usr/bin/mktemp -d "$HOME/Applications/.orion-install.XXXXXX")
/usr/bin/tar -xzf Orion.payload -C "$temp"
app="$temp/Orion Harness.app"
# Apply local ad hoc signatures after file modes and framework symlinks are restored.
# No Developer ID, notarization, entitlements or changes to Gatekeeper settings.
for file in "$app"/Contents/Resources/llama/*.dylib "$app"/Contents/Resources/llama/llama-server; do
  if [ -f "$file" ] && [ ! -L "$file" ]; then /usr/bin/codesign --force --sign - "$file"; fi
done
for helper in "$app"/Contents/Frameworks/*.app; do
  /usr/bin/codesign --force --sign - "$helper"
done
/usr/bin/codesign --force --sign - "$app"
/usr/bin/codesign --verify --strict "$app"
if [ -e "$dest" ] || [ -L "$dest" ]; then
  if [ ! -f "$dest/Contents/Resources/app/NOTICE" ] || [ -L "$dest" ]; then
    echo "An unrelated application already exists at $dest. No files were overwritten." >&2
    exit 1
  fi
  previous="$HOME/Applications/Orion Harness previous $(date '+%Y%m%d-%H%M%S').app"
  mv "$dest" "$previous"
  printf 'Previous version retained at %s\n' "$previous"
fi
mv "$app" "$dest"
rmdir "$temp"
if [ "$choice" = "Install + Desktop" ]; then
  mkdir -p "$HOME/Desktop"
  link="$HOME/Desktop/Orion Harness.app"
  if [ ! -e "$link" ] && [ ! -L "$link" ]; then ln -s "$dest" "$link"; fi
fi
printf 'Installed %s\n' "$dest"
if [ -z "${1:-}" ]; then /usr/bin/open "$dest"; fi
