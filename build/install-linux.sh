#!/bin/sh
# Orion Harness 1.0.0 / Adolfo GM, OrionLabs / Apache-2.0
set -eu
if [ "$(uname -m)" != "@ARCH@" ]; then
  printf 'This installer requires @ARCH@ Linux.\n' >&2
  exit 1
fi
desktop=y
case "${1:-}" in
  --no-shortcut) desktop=n ;;
  --yes) ;;
  '')
    if [ -t 0 ]; then
      printf '\nOrion Harness 1.0.0 by Adolfo GM, OrionLabs\nInstall in %s/.local/opt/orion-harness\n\n' "$HOME"
      printf 'Create a desktop shortcut? [Y/n] '
      read -r choice || choice=y
      case "$choice" in n|N|no|No|NO) desktop=n ;; esac
    fi ;;
  *) echo 'Use --yes or --no-shortcut, or run without options.' >&2; exit 1 ;;
esac
base="$HOME/.local/opt/orion-harness"
data="${XDG_DATA_HOME:-$HOME/.local/share}"
mkdir -p "$base" "$data/applications" "$data/icons/hicolor/512x512/apps"
temp=$(mktemp -d "$base/.install.XXXXXX")
trap 'rm -f -- "$temp/payload.tar.xz"; rmdir -- "$temp" 2>/dev/null || true' EXIT
line=$(awk '/^__ORION_DATA__$/{print NR+1;exit}' "$0")
tail -n +"$line" "$0" > "$temp/payload.tar.xz"
printf '%s  %s\n' '@HASH@' "$temp/payload.tar.xz" | sha256sum -c -
install="$base/1.0.0-@SHORT@"
if [ ! -e "$install" ]; then
  mkdir "$temp/app"
  tar -xJf "$temp/payload.tar.xz" -C "$temp/app" --no-same-owner
  mv "$temp/app" "$install"
elif [ ! -f "$install/resources/app/NOTICE" ]; then
  echo "An unrelated path already exists at $install" >&2
  exit 1
fi
cp "$install/resources/app/assets/orion.png" "$data/icons/hicolor/512x512/apps/orion-harness.png"
entry="$data/applications/orion-harness.desktop"
# Quote characters interpreted in a desktop entry Exec field.
execpath=$(printf '%s' "$install/orion-harness" | sed 's/[\\"$`]/\\&/g;s/%/%%/g')
cat > "$entry" <<EOF
[Desktop Entry]
Version=1.0
Type=Application
Name=Orion Harness
Comment=Work with local and cloud AI models in project folders
Exec="$execpath" --class=OrionHarness
Icon=orion-harness
Terminal=false
Categories=Development;Utility;
StartupWMClass=OrionHarness
StartupNotify=true
EOF
chmod 755 "$entry"
if [ "$desktop" = y ]; then
  folder=$(xdg-user-dir DESKTOP 2>/dev/null || printf '%s' "$HOME/Desktop")
  if [ -z "$folder" ] || [ "$folder" = "$HOME" ]; then folder="$HOME/Desktop"; fi
  mkdir -p "$folder"
  cp "$entry" "$folder/Orion Harness.desktop"
  chmod 755 "$folder/Orion Harness.desktop"
fi
printf 'Installed Orion Harness.\nLaunch from the applications menu or run "%s/orion-harness".\n' "$install"
exit 0
__ORION_DATA__
