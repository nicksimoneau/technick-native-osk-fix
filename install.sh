#!/usr/bin/env bash
set -euo pipefail
uuid='native-osk-layout@technick.ca'
src="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)/extension"
data="${XDG_DATA_HOME:-$HOME/.local/share}"
dest="$data/gnome-shell/extensions/$uuid"
configure=false
if [[ ${1:-} == --configure-launchers ]]; then configure=true; shift; fi
if (( $# )); then echo "Usage: $0 [--configure-launchers]" >&2; exit 2; fi
if (( EUID == 0 )); then echo "Run as your desktop user, not root." >&2; exit 1; fi
if ! gnome-shell --version 2>/dev/null | grep -Eq '^GNOME Shell 50(\.|$)'; then
  echo "This release was tested only with GNOME Shell 50. Installation stopped." >&2; exit 1
fi
if ! /usr/bin/python3 -c 'import gi; gi.require_version("Atspi", "2.0"); from gi.repository import Atspi'; then
  echo "Python 3 / PyGObject / AT-SPI2 required. See README." >&2; exit 1
fi
for f in metadata.json extension.js scroll-focused.py; do
  [[ -f "$src/$f" ]] || { echo "Missing $src/$f" >&2; exit 1; }
done
if [[ -e "$dest" ]]; then
  backup="$data/gnome-shell/extension-backups/$uuid/$(date +%Y%m%d-%H%M%S)-$$"
  mkdir -p -- "$backup"
  cp -a -- "$dest/." "$backup/"
  printf 'Previous extension backed up to %s\n' "$backup"
  gnome-extensions disable "$uuid" 2>/dev/null || true
fi
mkdir -p -- "$dest"
for f in metadata.json extension.js scroll-focused.py; do
  install -m 0644 -- "$src/$f" "$dest/$f"
done
if "$configure"; then
  /usr/bin/python3 "$(dirname -- "$src")/configure-launchers.py"
fi
gsettings set org.gnome.desktop.a11y.applications screen-keyboard-enabled true
# Fresh installations may only be discovered on the next login.
if ! gnome-extensions enable "$uuid" 2>/dev/null; then
  echo "After logging out and back in, run: gnome-extensions enable $uuid"
fi
printf '\nInstalled %s. Log out and back in to reload GNOME Shell.\n' "$uuid"
