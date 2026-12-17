#!/usr/bin/env bash
set -euo pipefail
uuid='native-osk-layout@technick.ca'
data="${XDG_DATA_HOME:-$HOME/.local/share}"
dest="$data/gnome-shell/extensions/$uuid"
if (( EUID == 0 )); then echo "Run as your desktop user, not root." >&2; exit 1; fi
gnome-extensions disable "$uuid" 2>/dev/null || true
if [[ -d "$dest" && ! -L "$dest" ]]; then
  backup="$data/gnome-shell/extension-backups/$uuid/removed-$(date +%Y%m%d-%H%M%S)-$$"
  mkdir -p -- "$(dirname -- "$backup")"
  mv -- "$dest" "$backup"
  echo "Extension removed from active path and saved to $backup"
fi
echo "Log out and back in. Launcher flags and accessibility settings were left unchanged."
echo "See README for optional rollback."
