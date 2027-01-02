%global uuid fluent-tray-and-controls@tylerlmelton

Name:           cinnamon-applet-fluent-tray-and-controls
Version:        1.3.0
Release:        1%{?dist}
Summary:        Windows 11 Fluent Quick Settings and collapsible system tray for Cinnamon

License:        GPL-3.0-or-later
URL:            https://github.com/tylerlmelton/fluent-tray-and-controls
Source0:        %{url}/archive/v%{version}/%{name}-%{version}.tar.gz

BuildArch:      noarch

Requires:       cinnamon >= 6.0
Requires:       cinnamon-desktop
Requires:       ddcutil
Requires:       NetworkManager-libnm
Requires:       upower-libs
Requires:       xapps

Recommends:     blueman
Recommends:     power-profiles-daemon
Recommends:     system-config-printer

Suggests:       zenity

%description
Fluent Tray & Controls is a unified Windows 11 Fluent-styled Quick Settings
control center, collapsible XApp/StatusNotifier system tray, and Removable
Drives manager for the Cinnamon 6.x desktop environment.

Features include a 3-column paged quick-toggle grid (Wi-Fi, Ethernet,
Bluetooth, optional Cinnamon Connect, Power Modes, Night Light, Dark Style,
Do Not Disturb, Keep Awake, and Printers), Cairo-drawn Display Brightness,
Keyboard Backlight, and Volume sliders, slide-in detail subpages, peripheral
device battery indicators, smart light-mode tray icon adaptation, Blur
Cinnamon compatibility, and inline docking for companion applets.

%prep
%autosetup -n %{name}-%{version}

%build
# Pure Cinnamon JS/CSS/JSON applet; no compilation required.

%install
install -d %{buildroot}%{_datadir}/cinnamon/applets/%{uuid}
install -m 0644 \
    metadata.json \
    settings-schema.json \
    stylesheet.css \
    applet.js \
    controllers.js \
    widgets.js \
    tray.js \
    %{buildroot}%{_datadir}/cinnamon/applets/%{uuid}/

%files
%license LICENSE
%doc README.md
%{_datadir}/cinnamon/applets/%{uuid}/

%changelog
* Sat Jan 02 2027 Tyler Melton <tylerlmelton@gmail.com> - 1.3.0-1
- Add Fedora COPR RPM packaging (cinnamon-applet-fluent-tray-and-controls.spec, .copr/Makefile, scripts/build-rpm.sh).
- Require ddcutil as a runtime dependency on Fedora, Debian, and Ubuntu.
