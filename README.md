# Fluent Tray & Controls (`fluent-tray-and-controls@tylerlmelton`)

A unified Windows 11 Fluent-styled Quick Settings control center, collapsible XApp/StatusNotifier system tray, and Removable Drives manager for the **Cinnamon** desktop environment.

## Screenshots

| Quick Settings Flyout | Collapsible System Tray Overflow |
| --- | --- |
| ![Fluent Tray & Controls Quick Settings flyout](screenshots/Screenshot%202026-12-19%2022-16-53.541.png) | ![Fluent Tray & Controls overflow tray flyout](screenshots/Screenshot%202026-12-19%2022-17-04.084.png) |

## Features

### Collapsible System Tray & Removable Drives
- **Windows 11-Style Overflow Tray:** Collapsible `^` chevron button with a floating Fluent overflow grid flyout, uniform `10px` edge-to-edge panel icon spacing, and a screen recording indicator.
- **Per-App Pinning:** Right-click the chevron (or Quick Settings pill) → **Pin icons to panel**, or **Shift+Left-click** any tray icon to move it between the panel and the `^` overflow popup.
- **Smart Light-Mode Icon Adaptation:** Automatically detects light/white tray icons on light panels (including outlined icons like Dropbox and Insync, and white+dot icons like Portmaster) and inverts exposed neutral pixels to dark charcoal while preserving colored badges and inner white symbols.
- **Integrated Removable Drives:** Powered directly by `Gio.VolumeMonitor` for instant mount/unmount updates. Configurable to appear either inside the `^` overflow popup (keeping the overflow flyout open when clicked) or pinned directly on the panel, with a Fluent flyout to open drives, safely eject/stop media, or launch the file manager.
- **External Tray Menu Support:** Preserves X11 modal grab handoff so GTK, Qt, and Electron tray context menus work cleanly inside the overflow flyout.

### Quick Settings Control Center
- **Fluent Taskbar Indicator:** Compact Network, Bluetooth, Cinnamon Connect (when daemon is active), Printers, Volume, and Battery indicators inside an independent rounded Fluent highlight (scroll to adjust volume; middle-click to mute/unmute).
- **3-Column Quick Tiles:** Windows 11-style rectangular tiles (3×3 paged grid with right-edge pagination dots when more than 9 tiles are enabled) with split toggle/action controls for **Wi-Fi**, **Ethernet**, **Bluetooth**, **Cinnamon Connect** (shown automatically when the daemon is active), **Power**, **Night Light** (opens Night Light settings), **Printers**, plus toggles for **Dark Style** (switches system GTK, Cinnamon, GNOME, and XApp portal themes including accent-suffixed Mint themes), **Do Not Disturb**, and **Keep Awake**.
- **Borderless Fluent Sliders:** Custom Cairo-drawn sliders with `4px` system-accent tracks and concentric-dot circular thumbs for:
  - **Display Brightness** (supports Cinnamon `csd-power` and external monitors via `ddcutil`; click icon to dim to 1% / restore; trailing button opens Power Management → Brightness)
  - **Keyboard Backlight** (when supported by hardware)
  - **Volume** (click icon to mute/unmute; trailing button opens Sound output subpage)
- **Full-Flyout Slide-In Subpages:**
  - **Wi-Fi** (`←` back header, Fluent pill toggle switch, expanded connected card with left accent bar + `Disconnect`, saved/secured network connecting, and `More Wi-Fi settings` + refresh footer)
  - **Ethernet** (wired connection status, connect/disconnect, link speed, and `More network settings`)
  - **Bluetooth** (adapter toggle, paired devices connect/disconnect, and `More Bluetooth settings`)
  - **Cinnamon Connect** (appears only when the `org.cinnamon.Connect` daemon is running; displays connected devices with battery status, **Unpair**/**Pair**, **Send Ping**, **Send File…**, **Browse Files**, **SMS / Messages**, **Ring Phone**, and `Cinnamon Connect settings`)
  - **Power** (`Energy saver` switch, Power Saver / Balanced / Performance profiles, full **Batteries** breakdown for laptop + peripheral devices, and `More Power & Battery settings`)
  - **Sound output** (`Output device` & `Input device` selection with left accent indicators, Microphone toggle, and `More volume settings`)
  - **Printers** (CUPS D-Bus monitoring, IPP printer warnings, active print queue management with send-to-front / cancel job / cancel all jobs, printer properties, and `More printer settings`)
- **Media Mini-Bar:** Compact MPRIS playback card shown automatically when media is playing.
- **Footer Bar:** Laptop battery chip alongside compact **peripheral device battery chips** (Bluetooth mice, keyboards, headsets, controllers, etc., with `+N` overflow into the Power subpage), plus **Screenshot** (`cinnamon-screenshot -i`), **Configure Applet**, and **All Settings** buttons.

### Theme, Accent & Blur Integration
- **System Accent & Dark/Light Sync:** Automatically tracks your system accent color (`org.freedesktop.appearance` portal + Cinnamon theme fallback) and Dark/Light mode, with optional manual overrides and a configurable global hotkey (default `Super+A`).
- **Blur Cinnamon Compatible:** Quick Settings, the `^` tray overflow flyout, and the Removable Drives flyout all work natively with the **Blur Cinnamon** (`BlurCinnamon@klangman`) extension while keeping the `6px` floating gap and `10px` rounded corners intact.

## Requirements & Optional Dependencies

- **Cinnamon 6.x** (tested on Linux Mint / Cinnamon 6.8 on X11)
- `ddcutil` (for brightness control on external desktop monitors)
- Optional tools used when present:
  - `power-profiles-daemon` (for Power Mode switching)
  - `blueman-manager` (for "More Bluetooth settings")
  - `system-config-printer` / CUPS (for printer queue & properties actions)
  - `cinnamon-connect` + `zenity` (for optional Cinnamon Connect integration when the daemon is active)
  - `cinnamon-screenshot` (for the footer Screenshot button)

## Installation

Clone the repository and run `install.sh`:

```bash
git clone https://github.com/tylerlmelton/fluent-tray-and-controls.git
cd fluent-tray-and-controls
chmod +x install.sh
./install.sh
```

For live development (symlinks the repo into `~/.local/share/cinnamon/applets/`):

```bash
./install.sh --symlink
```

Then:
1. Open **System Settings → Applets → Manage**, search for **Fluent Tray & Controls**, and add it to your panel.
2. *(Recommended)* Remove the built-in **XApp Status**, **Network**, **Sound**, **Power Manager**, **Printers**, and **Removable Drives** applets from your panel so icons aren't duplicated.
3. Reload Cinnamon on X11 if needed (`Alt+F2` → `r` → `Enter`).

### Build for Fedora / COPR (RPM & SRPM)

The repository includes [cinnamon-applet-fluent-tray-and-controls.spec](cinnamon-applet-fluent-tray-and-controls.spec) and [.copr/Makefile](.copr/Makefile) for direct Fedora COPR `make_srpm` builds:

1. In [Fedora COPR](https://copr.fedorainfracloud.org/), create a project and enable your target Fedora chroots.
2. Add a new package with **SCM**:
   - **Clone URL**: `https://github.com/tylerlmelton/fluent-tray-and-controls.git`
   - **Build SRPM with**: `make_srpm`
3. Trigger a build (or enable the GitHub webhook for automatic rebuilds on push).

To build an SRPM or local `.noarch.rpm` on Fedora:

```bash
./scripts/build-rpm.sh          # builds dist/rpm/cinnamon-applet-fluent-tray-and-controls-*.src.rpm
./scripts/build-rpm.sh --rpm    # also builds dist/rpm/noarch/cinnamon-applet-fluent-tray-and-controls-*.noarch.rpm
./scripts/build-rpm.sh --copr <copr-user>/<copr-project>
```

## Debugging

- Open Looking Glass: `Super+L` (or `Alt+F2` → `lg`) → **Log** tab
- Watch session errors: `tail -f ~/.xsession-errors`
- Reload Cinnamon on X11: `Alt+F2` → `r` → `Enter`

## License

Licensed under the **GNU General Public License v3.0** — see [LICENSE](LICENSE) for details.
