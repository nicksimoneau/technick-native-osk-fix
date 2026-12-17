# TechNick Native OSK Fix

Keep the native GNOME on-screen keyboard (OSK) usable on a touchscreen computer even when its physical keyboard remains attached.

**Version 11 — tested on a Microsoft Surface Pro 3 running Nobara (Fedora 44 base), GNOME Shell and Mutter 50.6, Wayland, Chromium 158.0.8127.107, and the ChatGPT desktop application.** Other distributions, display configurations, app builds and GNOME versions have not been validated.

[Documentation française](#français)

## What it does

- Opens the native GNOME keyboard on touch or pen input when the GNOME input method confirms text focus.
- Temporarily reserves the keyboard area for Chromium and the Wayland ChatGPT window, preventing their title bars from sliding off-screen.
- Reinitializes Chromium's numeric/telephone layout when appropriate.
- Uses a small local Python/AT-SPI helper to scroll the focused editable object into view after Chromium is resized. No browser add-on or synthetic keystrokes are required.
- Uses a compact native keyboard in ChatGPT when necessary, because the tested app has a 600-logical-pixel minimum window height.
- Leaves the native keyboard layout and behavior of other applications in place.

## Installation

Requirements: GNOME Shell **50**, a Wayland session, Python 3 at `/usr/bin/python3`, PyGObject, and AT-SPI 2 introspection bindings. On Fedora/Nobara, if the Python dependency check fails, install `python3-gobject` and `at-spi2-core` using the system package manager. The extension itself needs no administrator permissions.

Download or clone this repository, open a terminal in its directory, then run:

```bash
bash install.sh --configure-launchers
```

The optional flag updates local desktop launchers (not system launchers) for the applications found on the tested setup. Omit it to install only the GNOME extension. The installer enables the native screen keyboard accessibility setting and backs up any previous extension. Log out of GNOME and log back in. If needed:

```bash
gnome-extensions enable native-osk-layout@technick.ca
```

Avoid running other OSK replacement or resizing extensions simultaneously.

### Launch applications manually

Fully close the application before using these commands so the flags apply to the new process:

```bash
chromium-browser --ozone-platform=wayland --force-renderer-accessibility=complete
chatgpt --ozone-platform=wayland --enable-wayland-ime --wayland-text-input-version=3
```

Chromium requires the accessibility flag for the system scrolling helper to find the editable field. The installed application IDs on the tested machine were `chromium-browser.desktop` and `chatgpt.desktop`. Other packaging formats (including Flatpak) may use different IDs and commands, and are not covered by v11.

### Uninstall / rollback

```bash
bash uninstall.sh
```

Log out and in afterward. This removes the extension from the active directory and saves a backup, but deliberately leaves the native keyboard setting and launcher customizations in place. To remove the optional launcher flags, restore the original local launcher from its `.technick-osk-original` backup if one was created; otherwise remove only a local override created by this installer, if you no longer need it. Existing system launchers remain untouched. To restore GNOME's accessibility preference, use Settings → Accessibility → Screen Keyboard.

### Privacy and compatibility

The extension runs under the current desktop user. It uses GNOME Shell private APIs, so GNOME updates can break it. Version 11 assumes a 600-pixel minimum ChatGPT window height, and does not override apps' own size restrictions. It does not modify GNOME's installed files and does not send network requests. The AT-SPI helper matches the focused Chromium process, looks for a focused editable object, and requests scrolling without reading or writing its text. The extension retains up to 80 recent diagnostic lines locally in `diagnostic.log`, including timestamps, application IDs, window geometry and focus/layout status; no typed text or key values are recorded. Do not share the log publicly without reviewing it. For lock screen operation, the native GNOME accessibility keyboard setting must remain enabled; the extension does not replace the lock screen implementation.

## Français

TechNick Native OSK Fix conserve le clavier virtuel natif de GNOME sur les appareils tactiles, même si le clavier physique reste connecté ou replié derrière l'écran.

### Installation

Prérequis : GNOME Shell 50, Wayland, Python 3, PyGObject et AT-SPI 2. Téléchargez le dépôt ou clonez-le, puis ouvrez un terminal dans son dossier :

```bash
bash install.sh --configure-launchers
```

L'option configure les raccourcis locaux de Chromium et ChatGPT. Sans cette option, seul le module GNOME est installé. Déconnectez-vous, reconnectez-vous, puis activez l'extension si nécessaire :

```bash
gnome-extensions enable native-osk-layout@technick.ca
```

Le réglage d'accessibilité du clavier natif est activé. Ne combinez pas cette extension avec un autre clavier virtuel ou un module de redimensionnement concurrent.

Commandes de démarrage manuelles et procédure de désinstallation : voir les sections anglaises ci-dessus. La version 11 a été validée sur une Surface Pro 3 sous Nobara/Wayland/GNOME 50.6. Le code de cette version est sauvegardé sans modification par rapport à la machine testée. Les scripts d'installation et de désinstallation sont fournis séparément; ils ne modifient pas les fichiers système de GNOME.

**Confidentialité :** le module d'accessibilité demande le défilement sans lire le texte saisi. Les diagnostics locaux contiennent des identifiants d'applications, des dimensions et des états, jamais le contenu des champs. Ils ne sont pas inclus dans ce dépôt.

## Test checklist

- Touch input with a physical keyboard connected, in GNOME Settings.
- Chromium address bar, ordinary form field, telephone/number field, and a field near the bottom of a scrolled page.
- ChatGPT: open/close the OSK repeatedly, check composer and window controls; verify compact sizing.
- Close the OSK and verify the previously maximized window returns to its original area.
- Suspend/resume and test GNOME's lock-screen keyboard with its accessibility preference enabled.

## License

MIT. See [LICENSE](LICENSE).
