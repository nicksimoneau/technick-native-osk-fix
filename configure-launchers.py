#!/usr/bin/env python3
"""Opt-in, per-user desktop launcher configuration. No system files modified."""
import os
import re
import shutil
from pathlib import Path

data = Path(os.environ.get("XDG_DATA_HOME", str(Path.home() / ".local/share")))
destination = data / "applications"
destination.mkdir(parents=True, exist_ok=True)
apps = {
    "chromium-browser.desktop": ("chromium-browser", [
        "--ozone-platform=wayland", "--force-renderer-accessibility=complete"
    ]),
    "chatgpt.desktop": ("chatgpt", [
        "--ozone-platform=wayland", "--enable-wayland-ime", "--wayland-text-input-version=3"
    ]),
}
for filename, (exe, flags) in apps.items():
    target = destination / filename
    source = target if target.exists() else Path("/usr/share/applications") / filename
    if not source.is_file():
        print(f"Skipped {filename}: launcher not found.")
        continue
    if target.is_symlink():
        print(f"Skipped {filename}: local launcher is a symbolic link.")
        continue
    original = source.read_text(encoding="utf-8")
    pattern = re.compile(r"^(Exec=(?:/usr/bin/)?" + re.escape(exe) + r")(?=\s|$)(.*)$", re.M)
    conflicts = []
    def update(match):
        args = match.group(2)
        missing = []
        for flag in flags:
            key = flag.split("=")[0]
            if re.search(r"(?<!\S)" + re.escape(flag) + r"(?=\s|$)", args):
                continue
            if re.search(r"(?<!\S)" + re.escape(key) + r"(?:=\S+)?(?=\s|$)", args):
                conflicts.append(key)
                continue
            missing.append(flag)
        return match.group(1) + (" " + " ".join(missing) if missing else "") + args
    changed, matches = pattern.subn(update, original)
    if conflicts:
        print(f"Skipped {filename}: existing conflicting flags: {', '.join(sorted(set(conflicts)))}")
        continue
    if not matches:
        print(f"Skipped {filename}: custom Exec commands; configure manually.")
        continue
    if changed == original and target.exists():
        print(f"Already configured: {filename}")
        continue
    if target.exists():
        backup = target.with_name(target.name + ".technick-osk-original")
        if not backup.exists():
            shutil.copy2(target, backup)
            print(f"Local launcher backed up: {backup}")
    tmp = target.with_name(target.name + ".technick-osk-tmp")
    tmp.write_text(changed, encoding="utf-8")
    tmp.chmod(0o644)
    tmp.replace(target)
    print(f"Configured {target}")
