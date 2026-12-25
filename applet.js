const Applet = imports.ui.applet;
const ByteArray = imports.byteArray;
const Clutter = imports.gi.Clutter;
const Gio = imports.gi.Gio;
const GLib = imports.gi.GLib;
const Pango = imports.gi.Pango;
const St = imports.gi.St;
const Main = imports.ui.main;
const PopupMenu = imports.ui.popupMenu;
const Settings = imports.ui.settings;
const Signals = imports.signals;
const Tooltips = imports.ui.tooltips;
const Util = imports.misc.util;
const Extension = imports.ui.extension;

const UUID = 'fluent-tray-and-controls@tylerlmelton';
const STANDALONE_CONNECT_APPLET_UUID = 'cinnamon-connect@tylerlmelton';
const Me = (typeof Extension.getCurrentExtension === 'function')
    ? Extension.getCurrentExtension()
    : { imports: imports.ui.appletManager.applets[UUID] };

const Widgets = Me.imports.widgets;
const Controllers = Me.imports.controllers;
const Tray = Me.imports.tray;

const TILES_PER_PAGE = 9; // 3 rows x 3 columns
const PAGE_TRANSITION_MS = 170;

// Optional external-applet docking registry (used by companion applets like CinnaTileApplet & Clipboard History)
function getFluentExternalSlotRegistry() {
    if (!globalThis.__fluentTrayExternalSlot) {
        let reg = {
            hosts: [],
            registerHost(host) {
                if (!this.hosts.includes(host))
                    this.hosts.push(host);
                this.emit('hosts-changed');
            },
            unregisterHost(host) {
                let idx = this.hosts.indexOf(host);
                if (idx >= 0)
                    this.hosts.splice(idx, 1);
                this.emit('hosts-changed');
            },
            notifyHostChanged(host) {
                this.emit('host-updated', host);
            },
            notifyHostMenuOpened(host) {
                this.emit('host-menu-opened', host);
            },
            notifyExternalMenuOpened(host, sourceWidget) {
                this.emit('external-menu-opened', host, sourceWidget || null);
            },
            getHostForMonitor(monitorIndex) {
                return this.hosts.find(h => h.getMonitorIndex() === monitorIndex) || null;
            }
        };
        Signals.addSignalMethods(reg);
        globalThis.__fluentTrayExternalSlot = reg;
    } else if (typeof globalThis.__fluentTrayExternalSlot.notifyExternalMenuOpened !== 'function') {
        globalThis.__fluentTrayExternalSlot.notifyExternalMenuOpened = function(host, sourceWidget) {
            this.emit('external-menu-opened', host, sourceWidget || null);
        };
    }
    return globalThis.__fluentTrayExternalSlot;
}

class FluentQuickSettingsApplet extends Applet.Applet {
    constructor(metadata, orientation, panelHeight, instanceId) {
        super(orientation, panelHeight, instanceId);

        this.metadata = metadata;
        this._orientation = orientation;
        this._activeSubpage = null; // null | 'wifi' | 'ethernet' | 'bluetooth' | 'connect' | 'power' | 'audio' | 'printers'
        this._selectedWifiSsid = null;
        this._selectedBtPath = null;
        this._tilePage = 0;
        this._lastGridKey = '';
        this._updatingSliders = false;
        this._isDark = true;
        this._ctrlSignals = [];

        this.setAllowedLayout(Applet.AllowedLayout.BOTH);

        // --- Applet Settings ---
        this.settings = new Settings.AppletSettings(this, metadata.uuid, instanceId);
        this._bindSettings();

        // --- Popup Menu ---
        this.menuManager = new PopupMenu.PopupMenuManager(this);
        this.menu = new Applet.AppletPopupMenu(this, orientation);
        this.menu.setCustomStyleClass('fqs-menu-shell fqs-shell-dark');
        this.menu.box.add_style_class_name('fqs-menu-box');
        this.menu.box.add_style_class_name('fqs-box-dark');
        this._installEdgeSnapPositioning();
        this.menuManager.addMenu(this.menu);
        this.menu.connect('open-state-changed', (menu, open) => this._onMenuOpenStateChanged(open));

        // --- System Controllers ---
        this._audio = new Controllers.AudioController();
        this._brightness = new Controllers.BrightnessController();
        this._keyboard = new Controllers.BrightnessController(Controllers.KEYBOARD_BRIGHTNESS_BUS, 0);
        this._power = new Controllers.PowerController();
        this._network = new Controllers.NetworkController();
        this._bluetooth = new Controllers.BluetoothController();
        this._sysToggles = new Controllers.SystemTogglesController();
        this._media = new Controllers.MediaController();
        this._printers = new Controllers.PrintersController();
        this._connect = new Controllers.CinnamonConnectController();
        this._accent = new Controllers.AccentColorController(() => this._probeThemeAccentColor());

        // --- Build Integrated System Tray + Panel Indicator & Popup UI ---
        this.actor.remove_style_class_name('applet-box');
        this.actor.add_style_class_name('fqs-applet-box');
        this.actor.add_style_class_name('xapp-status-applet');
        this.actor.add_style_class_name('fqs-panel-dark');

        this._tray = new Tray.FluentTrayController(this, orientation);
        this.actor.add_actor(this._tray.actor);

        // Optional inline slot between tray icons and Quick Settings pill for companion applets
        let verticalSlot = this._isVerticalPanel();
        this._externalSlot = new St.BoxLayout({
            style_class: 'fqs-external-slot',
            vertical: verticalSlot,
            x_expand: verticalSlot,
            y_expand: !verticalSlot,
            visible: false
        });
        this.actor.add(this._externalSlot, { x_fill: true, y_fill: true });
        this._externalHost = null;

        this._buildPanelIndicator();
        this._buildPopupUI();
        this._buildContextMenu();

        this._panelEditModeId = global.settings.connect('changed::panel-edit-mode', () => {
            this._onPanelEditModeChanged();
        });
        this._enabledAppletsId = global.settings.connect('changed::enabled-applets', () => {
            this._syncPanelVisibility();
        });

        // --- Wire Controller Signals ---
        this._connectCtrl(this._accent, 'changed', () => this._applyThemeStyle());
        this._connectCtrl(this._audio, 'changed', () => {
            this._syncAudio();
            if (this._activeSubpage === 'audio') this._populateAudioSubpage();
        });
        this._connectCtrl(this._audio, 'devices-changed', () => {
            this._syncAudio();
            if (this._activeSubpage === 'audio') this._populateAudioSubpage();
        });
        this._connectCtrl(this._brightness, 'changed', () => this._syncBrightness());
        this._connectCtrl(this._keyboard, 'changed', () => this._syncKeyboardBacklight());
        this._connectCtrl(this._power, 'battery-changed', () => {
            this._syncBattery();
            if (this._activeSubpage === 'power') this._populatePowerSubpage();
        });
        this._connectCtrl(this._power, 'profiles-changed', () => {
            this._syncPowerProfiles();
            this._rebuildTileGrid();
            if (this._activeSubpage === 'power') this._populatePowerSubpage();
        });
        this._connectCtrl(this._network, 'changed', () => {
            this._syncNetwork();
            if (this._activeSubpage === 'wifi') this._populateWifiSubpage();
            else if (this._activeSubpage === 'ethernet') this._populateEthernetSubpage();
        });
        this._connectCtrl(this._bluetooth, 'changed', () => {
            this._syncBluetooth();
            this._rebuildTileGrid();
            if (this._activeSubpage === 'bluetooth') this._populateBluetoothSubpage();
        });
        this._connectCtrl(this._sysToggles, 'changed', () => {
            this._syncSystemToggles();
            this._rebuildTileGrid();
            this._applyThemeStyle();
        });
        this._connectCtrl(this._media, 'changed', () => this._syncMedia());
        this._connectCtrl(this._printers, 'changed', () => {
            this._syncPrinters();
            if (this._activeSubpage === 'printers') this._populatePrintersSubpage();
        });
        this._connectCtrl(this._connect, 'changed', () => {
            this._syncConnect();
            this._rebuildTileGrid();
            if (this._activeSubpage === 'connect') {
                if (this._connect.available) {
                    this._populateConnectSubpage();
                } else {
                    this._closeSubpage(false);
                }
            }
        });

        // --- Global Keybinding ---
        this._bindKeybinding();

        // --- Initial Sync ---
        this._applyThemeStyle();
        this._syncAll();
        this._registerExternalSlotHost();
    }

    _registerExternalSlotHost() {
        if (this._externalHost)
            return;
        let self = this;
        this._externalHost = {
            getMonitorIndex() {
                return (self.panel && typeof self.panel.monitorIndex === 'number')
                    ? self.panel.monitorIndex
                    : (Main.layoutManager.primaryIndex || 0);
            },
            getOrientation() {
                return self._orientation;
            },
            isDark() {
                return Boolean(self._isDark);
            },
            getIconSize() {
                return self._getPanelSymbolicSize();
            },
            getPanelHeight() {
                return (self.panel && self._panelHeight) ? self._panelHeight : 40;
            },
            attachWidget(widget) {
                if (!self._externalSlot || self._externalSlot.is_finalized() || !widget)
                    return false;
                let parent = widget.get_parent();
                if (parent && parent !== self._externalSlot)
                    parent.remove_child(widget);
                if (widget.get_parent() !== self._externalSlot)
                    self._externalSlot.add_child(widget);
                self._externalSlot.show();
                return true;
            },
            detachWidget(widget) {
                if (!self._externalSlot || self._externalSlot.is_finalized() || !widget)
                    return;
                if (widget.get_parent() === self._externalSlot)
                    self._externalSlot.remove_child(widget);
                if (self._externalSlot.get_n_children() === 0)
                    self._externalSlot.hide();
            },
            closeMenus(sourceWidget = null) {
                self.closeQuickSettings(false);
                if (self._tray) {
                    self._tray.closeOverflowMenu(false);
                    self._tray.closeDrivesMenu(false);
                }
                getFluentExternalSlotRegistry().notifyExternalMenuOpened(self._externalHost, sourceWidget);
            }
        };
        getFluentExternalSlotRegistry().registerHost(this._externalHost);
    }

    _unregisterExternalSlotHost() {
        if (this._externalHost) {
            let host = this._externalHost;
            this._externalHost = null;
            getFluentExternalSlotRegistry().unregisterHost(host);
        }
        if (this._externalSlot && !this._externalSlot.is_finalized()) {
            for (let child of this._externalSlot.get_children()) {
                this._externalSlot.remove_child(child);
            }
            this._externalSlot.hide();
        }
    }

    _installEdgeSnapPositioning() {
        const origCalcPos = this.menu._calculatePosition.bind(this.menu);
        this.menu._calculatePosition = () => {
            let [xPos, yPos] = origCalcPos();
            if (this._orientation === St.Side.BOTTOM || this._orientation === St.Side.TOP) {
                let monitor = Main.layoutManager.findMonitorForActor(this.actor);
                let [, , natWidth] = this.menu.actor.get_preferred_size();
                if (monitor && natWidth > 0) {
                    let x1 = monitor.x;
                    let x2 = monitor.x + monitor.width;
                    let panels = Main.panelManager.getPanelsInMonitor(monitor.index) || [];
                    for (let p of panels) {
                        if (!p.getIsVisible()) continue;
                        let pw = (typeof p.get_width === 'function') ? p.get_width() : (p.actor ? p.actor.width : 0);
                        if (p.panelPosition === PopupMenu.PanelLoc.left) x1 += pw;
                        else if (p.panelPosition === PopupMenu.PanelLoc.right) x2 -= pw;
                    }
                    if (this.locationLabel === 'right') {
                        xPos = x2 - natWidth;
                    } else if (this.locationLabel === 'left') {
                        xPos = x1;
                    }
                }
            }
            return [xPos, yPos];
        };
    }

    _connectCtrl(ctrl, signal, handler) {
        let id = ctrl.connect(signal, handler);
        this._ctrlSignals.push({ ctrl, id });
    }

    _bindSettings() {
        const bind = (key, cb) => this.settings.bind(key, key, cb ? cb.bind(this) : null);

        bind('colorMode', this._applyThemeStyle);
        bind('popupWidth', this._applyPopupWidth);

        bind('lightGtkTheme');
        bind('darkGtkTheme');
        bind('lightCinnamonTheme');
        bind('darkCinnamonTheme');

        bind('showWifiToggle', () => this._rebuildTileGrid(true));
        bind('showEthernetToggle', () => this._rebuildTileGrid(true));
        bind('showBluetoothToggle', () => this._rebuildTileGrid(true));
        bind('showConnectToggle', () => this._rebuildTileGrid(true));
        bind('showPowerProfileToggle', () => this._rebuildTileGrid(true));
        bind('showNightLightToggle', () => this._rebuildTileGrid(true));
        bind('showDarkModeToggle', () => this._rebuildTileGrid(true));
        bind('showDndToggle', () => this._rebuildTileGrid(true));
        bind('showCaffeineToggle', () => this._rebuildTileGrid(true));
        bind('showPrintersToggle', () => this._rebuildTileGrid(true));

        bind('showBrightnessSlider', this._syncBrightness);
        bind('showKeyboardBacklightSlider', this._syncKeyboardBacklight);
        bind('showMediaCard', this._syncMedia);
        bind('showScreenshotButton', this._syncFooterButtons);

        bind('panelShowNetwork', this._syncPanelVisibility);
        bind('panelShowBluetooth', this._syncPanelVisibility);
        bind('panelShowConnect', this._syncPanelVisibility);
        bind('panelShowVolume', this._syncPanelVisibility);
        bind('panelShowBattery', this._syncPanelVisibility);
        bind('panelShowBatteryPercent', this._syncBattery);
        bind('panelShowDnd', this._syncPanelVisibility);
        bind('panelShowPrinters', this._syncPanelVisibility);

        bind('keyOpen', this._bindKeybinding);
    }

    _bindKeybinding() {
        try {
            Main.keybindingManager.removeXletHotKey(this, 'fluent-tray-and-controls-open');
        } catch (e) {}

        if (this.keyOpen) {
            try {
                Main.keybindingManager.addXletHotKey(
                    this,
                    'fluent-tray-and-controls-open',
                    this.keyOpen,
                    () => this.menu.toggle()
                );
            } catch (e) {
                global.logWarning(`[${UUID}] Failed to bind hotkey: ${e.message}`);
            }
        }
    }

    /* ========================================================================
     * PANEL INDICATOR (Fluent Taskbar Highlight)
     * ======================================================================== */
    _isVerticalPanel() {
        return this._orientation === St.Side.LEFT || this._orientation === St.Side.RIGHT;
    }

    _getPanelSymbolicSize() {
        return this.getPanelIconSize(St.IconType.SYMBOLIC) || 16;
    }

    _buildPanelIndicator() {
        let vertical = this._isVerticalPanel();
        let iconSize = this._getPanelSymbolicSize();

        this._qsSlot = new St.BoxLayout({
            style_class: 'fqs-qs-slot',
            reactive: !global.settings.get_boolean('panel-edit-mode'),
            track_hover: true,
            x_expand: true,
            y_expand: true,
            vertical: vertical
        });

        this._qsSlot.connect('button-press-event', (actor, event) => this._onQsSlotButtonPress(event));
        this._qsSlot.connect('button-release-event', () => {
            this._qsSlot.remove_style_class_name('fqs-pressed');
            return Clutter.EVENT_PROPAGATE;
        });
        this._qsSlot.connect('leave-event', () => {
            this._qsSlot.remove_style_class_name('fqs-pressed');
            return Clutter.EVENT_PROPAGATE;
        });
        this._qsSlot.connect('scroll-event', (actor, event) => this._onPanelScroll(event));

        this._panelBox = new St.BoxLayout({
            style_class: vertical ? 'fqs-panel-box-vertical' : 'fqs-panel-box',
            vertical: vertical
        });

        const makePanelIcon = (candidates) => new St.Icon({
            icon_name: Widgets.resolveIcon(candidates),
            icon_type: St.IconType.SYMBOLIC,
            style_class: 'system-status-icon fqs-panel-icon',
            icon_size: iconSize
        });

        this._panelNetIcon = makePanelIcon(['xsi-network-offline-symbolic', 'network-offline-symbolic']);
        this._panelBtIcon = makePanelIcon(['xsi-bluetooth-active-symbolic', 'bluetooth-active-symbolic']);
        this._panelConnectIcon = makePanelIcon(['xsi-phone-apple-iphone-symbolic', 'xsi-phone-apple-iphone', 'phone-symbolic', 'smartphone-symbolic']);
        this._panelPrinterIcon = makePanelIcon(['xsi-printer-printing-symbolic', 'xsi-printer', 'printer-symbolic']);
        this._panelDndIcon = makePanelIcon(['xsi-notifications-disabled-symbolic', 'notifications-disabled-symbolic']);
        this._panelVolIcon = makePanelIcon(['xsi-audio-volume-medium-symbolic', 'audio-volume-medium-symbolic']);

        this._panelBatBox = new St.BoxLayout({ vertical: false });
        this._panelBatIcon = makePanelIcon(['xsi-battery-level-100-symbolic', 'battery-full-symbolic']);
        this._panelBatLabel = new St.Label({
            text: '',
            style_class: 'fqs-panel-battery-label',
            y_align: Clutter.ActorAlign.CENTER
        });
        this._panelBatBox.add(this._panelBatIcon, { y_align: St.Align.MIDDLE, y_fill: false });
        this._panelBatBox.add(this._panelBatLabel, { y_align: St.Align.MIDDLE, y_fill: false });
        this._panelBatBox.hide();

        this._panelBtIcon.hide();
        this._panelConnectIcon.hide();
        this._panelPrinterIcon.hide();
        this._panelDndIcon.hide();

        this._panelBox.add(this._panelNetIcon, { y_align: St.Align.MIDDLE, y_fill: false });
        this._panelBox.add(this._panelBtIcon, { y_align: St.Align.MIDDLE, y_fill: false });
        this._panelBox.add(this._panelConnectIcon, { y_align: St.Align.MIDDLE, y_fill: false });
        this._panelBox.add(this._panelPrinterIcon, { y_align: St.Align.MIDDLE, y_fill: false });
        this._panelBox.add(this._panelDndIcon, { y_align: St.Align.MIDDLE, y_fill: false });
        this._panelBox.add(this._panelVolIcon, { y_align: St.Align.MIDDLE, y_fill: false });
        this._panelBox.add(this._panelBatBox, { y_align: St.Align.MIDDLE, y_fill: false });

        this._qsSlot.add(this._panelBox, { expand: true, x_fill: true, y_fill: true });
        this.actor.add(this._qsSlot, { expand: true, x_fill: true, y_fill: true });

        // Isolate tooltip to the Quick Settings pill so tray icons keep their own tooltips
        this.set_applet_tooltip('');
        this._qsTooltip = new Tooltips.PanelItemTooltip(
            { actor: this._qsSlot, _applet: this },
            'Quick Settings',
            this._orientation
        );
    }

    _updatePanelIconSizes() {
        let iconSize = this._getPanelSymbolicSize();
        for (let icon of [
            this._panelNetIcon,
            this._panelBtIcon,
            this._panelConnectIcon,
            this._panelPrinterIcon,
            this._panelDndIcon,
            this._panelVolIcon,
            this._panelBatIcon
        ]) {
            if (icon) icon.set_icon_size(iconSize);
        }
    }

    _isStandaloneConnectAppletActive() {
        try {
            let enabled = global.settings.get_strv('enabled-applets') || [];
            for (let entry of enabled) {
                let parts = String(entry).split(':');
                if (parts.length > 3 && parts[3] === STANDALONE_CONNECT_APPLET_UUID) {
                    return true;
                }
            }
        } catch (e) {}
        return false;
    }

    _syncPanelVisibility() {
        let bt = this._bluetooth.getState();
        let connect = this._connect.getState();
        let pr = this._printers.getState();
        this._panelNetIcon.visible = this.panelShowNetwork;
        this._panelBtIcon.visible = this.panelShowBluetooth && bt.available && bt.powered;
        this._panelConnectIcon.visible = this.panelShowConnect && connect.available && !this._isStandaloneConnectAppletActive();
        this._panelPrinterIcon.visible = this.panelShowPrinters && (pr.jobCount > 0 || Boolean(pr.warning));
        this._panelDndIcon.visible = this.panelShowDnd && this._sysToggles.dndEnabled;
        this._panelVolIcon.visible = this.panelShowVolume;
        this._panelBatBox.visible = this.panelShowBattery && Boolean(this._power.battery);
        if (this._isVerticalPanel()) {
            this._panelBatLabel.hide();
        }
    }

    _updatePanelTooltip() {
        let lines = [];
        let net = this._network.getState();
        if (net.wiredConnected) {
            lines.push('Network: Wired');
        } else if (net.wifiConnected) {
            lines.push(`Wi-Fi: ${net.activeSsid || 'Connected'} (${net.activeStrength}%)`);
        } else {
            lines.push('Network: Disconnected');
        }

        let audio = this._audio.getState();
        if (audio.ready) {
            lines.push(audio.muted ? 'Volume: Muted' : `Volume: ${audio.percent}%`);
        }

        let bat = this._power.battery;
        if (bat) {
            lines.push(bat.statusText);
        }

        let devBatteries = this._power.deviceBatteries || [];
        for (let dev of devBatteries) {
            lines.push(dev.statusText);
        }

        if (this._sysToggles.dndEnabled) {
            lines.push('Do Not Disturb: On');
        }

        let connect = this._connect.getState();
        if (connect.available) {
            if (connect.connectedCount === 1 && connect.activeDevice) {
                let d = connect.activeDevice;
                let batPart = d.charge >= 0 ? ` (${d.charge}%${d.charging ? ' ⚡' : ''})` : '';
                lines.push(`Cinnamon Connect: ${d.name}${batPart}`);
            } else if (connect.connectedCount > 1) {
                lines.push(`Cinnamon Connect: ${connect.connectedCount} devices connected`);
            } else {
                lines.push('Cinnamon Connect: No devices connected');
            }
        }

        let pr = this._printers.getState();
        if (pr.warning) {
            lines.push(`Printer: ${pr.warning.message}`);
        } else if (pr.jobCount > 0) {
            lines.push(`Printers: ${pr.jobCount} active ${pr.jobCount === 1 ? 'job' : 'jobs'}`);
        }

        if (this._qsTooltip) {
            this._qsTooltip.set_text(lines.join('\n'));
        }
    }

    /* ========================================================================
     * WINDOWS 11 QUICK SETTINGS POPUP UI
     * ======================================================================== */
    _buildPopupUI() {
        this._root = new St.BoxLayout({
            style_class: 'fqs-root fqs-dark',
            vertical: true,
            clip_to_allocation: true
        });
        this.menu.addActor(this._root);

        // --- VIEW 1: MAIN QUICK SETTINGS PAGE ---
        this._mainView = new St.BoxLayout({
            vertical: true,
            clip_to_allocation: true
        });

        this._mainBody = new St.BoxLayout({
            style_class: 'fqs-main-body',
            vertical: true
        });

        // 1. 3-Column Paged Tile Grid + Right-Edge Page Dots
        this._createTileWidgets();

        this._tilesWrapper = new St.BoxLayout({
            style_class: 'fqs-tiles-wrapper',
            vertical: false,
            reactive: true
        });
        this._tilesWrapper.connect('scroll-event', (a, ev) => this._onTilesScroll(ev));

        this._tilesGrid = new St.BoxLayout({
            style_class: 'fqs-tiles-grid',
            vertical: true
        });

        this._pagerBox = new St.BoxLayout({
            style_class: 'fqs-pager',
            vertical: true,
            y_align: Clutter.ActorAlign.CENTER
        });
        this._pagerBox.hide();

        this._tilesWrapper.add(this._tilesGrid, { expand: true, x_fill: true });
        this._tilesWrapper.add(this._pagerBox, { y_align: St.Align.MIDDLE, y_fill: false });
        this._mainBody.add(this._tilesWrapper, { x_fill: true });

        // Flexible spacer keeps sliders anchored smoothly above the footer
        this._mainBody.add(new St.Widget(), { expand: true });

        // 2. Borderless Fluent Sliders (Brightness above Volume, matching Win11)
        this._slidersBox = new St.BoxLayout({
            style_class: 'fqs-sliders-box',
            vertical: true
        });

        this._brightnessSlider = new Widgets.FluentSliderRow({
            icon: ['xsi-display-brightness-symbolic', 'display-brightness-symbolic'],
            tooltip: 'Dim to 1%',
            valuePrefix: 'Brightness',
            onIconClick: () => this._brightness.toggleDim(),
            subpageIcon: ['xsi-video-display-symbolic', 'video-display-symbolic', 'preferences-desktop-display-symbolic'],
            subpageTooltip: 'Brightness Settings',
            onSubpage: () => {
                this.menu.close();
                if (this._brightness.backend === 'ddcutil') {
                    Util.spawnCommandLine('cinnamon-settings display');
                } else {
                    Util.spawnCommandLine('cinnamon-settings power -t brightness');
                }
            }
        });
        this._brightnessSlider.connect('value-changed', (row, val) => {
            if (this._updatingSliders) return;
            let pct = Math.max(1, Math.round(val * 100));
            this._brightnessSlider.setValue(val, pct);
            this._brightness.setPercentage(pct);
        });
        this._brightnessSlider.connect('drag-end', () => {
            this._brightness.flush();
        });
        this._brightnessSlider.actor.hide();

        this._keyboardSlider = new Widgets.FluentSliderRow({
            icon: ['xsi-keyboard-brightness-symbolic', 'keyboard-brightness-symbolic', 'input-keyboard-symbolic'],
            tooltip: 'Toggle Keyboard Backlight',
            valuePrefix: 'Keyboard backlight',
            onIconClick: () => this._keyboard.toggleDim(),
            subpageIcon: ['xsi-input-keyboard-symbolic', 'input-keyboard-symbolic', 'preferences-desktop-keyboard-symbolic'],
            subpageTooltip: 'Keyboard Backlight Settings',
            onSubpage: () => {
                this.menu.close();
                Util.spawnCommandLine('cinnamon-settings power -t brightness');
            }
        });
        this._keyboardSlider.connect('value-changed', (row, val) => {
            if (this._updatingSliders) return;
            let pct = Math.round(val * 100);
            this._keyboardSlider.setValue(val, pct);
            this._keyboard.setPercentage(pct);
        });
        this._keyboardSlider.actor.hide();

        this._volumeSlider = new Widgets.FluentSliderRow({
            icon: ['xsi-audio-volume-high-symbolic', 'audio-volume-high-symbolic'],
            tooltip: 'Mute / Unmute',
            valuePrefix: 'Volume',
            subpageIcon: ['xsi-multimedia-volume-control-symbolic', 'multimedia-volume-control-symbolic', 'audio-speakers-symbolic'],
            subpageTooltip: 'Select sound output',
            onIconClick: () => this._audio.toggleMute(),
            onSubpage: () => this._openSubpage('audio')
        });
        this._volumeSlider.connect('value-changed', (row, val) => {
            if (this._updatingSliders) return;
            this._audio.setVolume(val);
        });
        this._volumeSlider.connect('drag-end', () => {
            try { Main.soundManager.play('volume'); } catch (e) {}
        });

        this._slidersBox.add(this._brightnessSlider.actor, { x_fill: true });
        this._slidersBox.add(this._keyboardSlider.actor, { x_fill: true });
        this._slidersBox.add(this._volumeSlider.actor, { x_fill: true });
        this._mainBody.add(this._slidersBox, { x_fill: true });

        // 3. Compact Media Mini-Bar (only shown when media is active)
        this._buildMediaCard();
        this._mainBody.add(this._mediaCard, { x_fill: true });

        this._mainView.add(this._mainBody, { expand: true, x_fill: true, y_fill: true });

        // 4. Bottom Tinted Footer Bar (Battery left | Screenshot, Configure Applet, Settings right)
        this._mainFooter = new St.BoxLayout({
            style_class: 'fqs-footer',
            vertical: false
        });

        this._footerBatteriesBox = new St.BoxLayout({
            style_class: 'fqs-footer-batteries',
            vertical: false
        });

        this._footerBattery = new Widgets.FooterBatteryChip(() => {
            this.menu.close();
            Util.spawnCommandLine('cinnamon-settings power');
        });
        this._footerBattery.actor.hide();

        this._footerDevicesBox = new St.BoxLayout({
            style_class: 'fqs-footer-batteries',
            vertical: false
        });
        this._footerDevicesBox.hide();
        this._footerDeviceChips = [];

        this._footerBatteriesBox.add(this._footerBattery.actor, { y_align: St.Align.MIDDLE, y_fill: false });
        this._footerBatteriesBox.add(this._footerDevicesBox, { y_align: St.Align.MIDDLE, y_fill: false });

        this._footerActions = new St.BoxLayout({
            style_class: 'fqs-footer-actions',
            vertical: false
        });

        this._screenshotBtn = new Widgets.FooterButton(
            ['xsi-camera-photo-symbolic', 'applets-screenshooter-symbolic', 'camera-photo-symbolic'],
            'Take Screenshot',
            () => {
                this.menu.close();
                GLib.timeout_add(GLib.PRIORITY_DEFAULT, 250, () => {
                    this._launchScreenshot();
                    return GLib.SOURCE_REMOVE;
                });
            }
        );

        this._configureBtn = new Widgets.FooterButton(
            ['xsi-document-edit-symbolic', 'document-edit-symbolic', 'edit-symbolic'],
            'Configure Fluent Tray & Controls',
            () => {
                this.menu.close();
                this.configureApplet();
            }
        );

        this._settingsBtn = new Widgets.FooterButton(
            ['xsi-preferences-symbolic', 'xsi-preferences', 'emblem-system-symbolic', 'preferences-system-symbolic'],
            'All Settings',
            () => {
                this.menu.close();
                Util.spawnCommandLine('cinnamon-settings');
            }
        );

        this._footerActions.add(this._screenshotBtn.actor);
        this._footerActions.add(this._configureBtn.actor);
        this._footerActions.add(this._settingsBtn.actor);

        this._mainFooter.add(this._footerBatteriesBox, { y_align: St.Align.MIDDLE, y_fill: false });
        this._mainFooter.add(new St.Widget(), { expand: true });
        this._mainFooter.add(this._footerActions, { y_align: St.Align.MIDDLE, y_fill: false });
        this._mainView.add(this._mainFooter, { x_fill: true });

        this._root.add(this._mainView, { expand: true, x_fill: true, y_fill: true });

        // --- VIEW 2: FULL-FLYOUT SUBPAGE (Wi-Fi, Bluetooth, Power, Sound output) ---
        this._subpageView = new Widgets.SubpageView(() => this._closeSubpage(true));
        this._root.add(this._subpageView.actor, { expand: true, x_fill: true, y_fill: true });

        this._applyPopupWidth();
        this._syncFooterButtons();
        this._rebuildTileGrid(true);
    }

    _createTileWidgets() {
        this._wifiTile = new Widgets.FluentTile({
            mode: 'split',
            label: 'Wi-Fi',
            tooltip: 'Toggle Wi-Fi',
            icon: ['xsi-network-wireless-signal-excellent-symbolic', 'network-wireless-signal-excellent-symbolic'],
            onToggle: () => this._network.toggleWifi(),
            onSubpage: () => this._openSubpage('wifi')
        });

        this._ethernetTile = new Widgets.FluentTile({
            mode: 'split',
            label: 'Ethernet',
            tooltip: 'Toggle Ethernet',
            icon: ['xsi-network-wired-symbolic', 'network-wired-symbolic'],
            onToggle: () => this._network.toggleWired(),
            onSubpage: () => this._openSubpage('ethernet')
        });

        this._btTile = new Widgets.FluentTile({
            mode: 'split',
            label: 'Bluetooth',
            tooltip: 'Toggle Bluetooth',
            icon: ['xsi-bluetooth-active-symbolic', 'bluetooth-active-symbolic'],
            onToggle: () => this._bluetooth.togglePower(),
            onSubpage: () => this._openSubpage('bluetooth')
        });

        this._connectTile = new Widgets.FluentTile({
            mode: 'split',
            label: 'Connect',
            tooltip: 'Open Cinnamon Connect Settings',
            subpageTooltip: 'Connected devices',
            icon: ['xsi-phone-apple-iphone-symbolic', 'xsi-phone-apple-iphone', 'phone-symbolic', 'smartphone-symbolic'],
            onToggle: () => {
                this.menu.close();
                this._connect.openSettings();
            },
            onSubpage: () => this._openSubpage('connect')
        });

        this._powerTile = new Widgets.FluentTile({
            mode: 'split',
            label: 'Power',
            tooltip: 'Cycle Power Mode',
            icon: ['power-profile-balanced-symbolic', 'xsi-battery-level-80-symbolic', 'preferences-system-power-symbolic'],
            onToggle: () => this._power.cycleProfile(),
            onSubpage: () => this._openSubpage('power')
        });

        this._nightLightTile = new Widgets.FluentTile({
            mode: 'split',
            label: 'Night light',
            tooltip: 'Toggle Night Light',
            subpageTooltip: 'Night Light Settings',
            icon: ['xsi-night-light-symbolic', 'night-light-symbolic', 'weather-clear-night-symbolic'],
            onToggle: () => this._sysToggles.toggleNightLight(),
            onSubpage: () => {
                this.menu.close();
                Util.spawnCommandLine('cinnamon-settings nightlight');
            }
        });

        this._darkModeTile = new Widgets.FluentTile({
            mode: 'toggle',
            label: 'Dark style',
            tooltip: 'Toggle Dark Style',
            icon: ['dark-mode-symbolic', 'weather-clear-night-symbolic', 'preferences-desktop-theme-symbolic'],
            onToggle: () => this._sysToggles.toggleDarkMode({
                lightGtk: this.lightGtkTheme,
                darkGtk: this.darkGtkTheme,
                lightCinnamon: this.lightCinnamonTheme,
                darkCinnamon: this.darkCinnamonTheme
            })
        });

        this._dndTile = new Widgets.FluentTile({
            mode: 'toggle',
            label: 'Do not disturb',
            tooltip: 'Toggle Do Not Disturb',
            icon: ['xsi-notifications-disabled-symbolic', 'notifications-disabled-symbolic'],
            onToggle: () => this._sysToggles.toggleDnd()
        });

        this._caffeineTile = new Widgets.FluentTile({
            mode: 'toggle',
            label: 'Keep awake',
            tooltip: 'Prevent Sleep / Screen Lock',
            icon: ['xsi-inhibit-symbolic', 'caffeine-cup-full', 'preferences-desktop-screensaver-symbolic'],
            onToggle: () => this._sysToggles.toggleCaffeine()
        });

        this._printersTile = new Widgets.FluentTile({
            mode: 'split',
            label: 'Printers',
            tooltip: 'Open Printers Settings',
            icon: ['xsi-printer-symbolic', 'xsi-printer', 'printer-symbolic'],
            onToggle: () => {
                this.menu.close();
                this._printers.openSettings();
            },
            onSubpage: () => this._openSubpage('printers')
        });

        this._allTiles = [
            this._wifiTile,
            this._ethernetTile,
            this._btTile,
            this._connectTile,
            this._powerTile,
            this._nightLightTile,
            this._darkModeTile,
            this._dndTile,
            this._caffeineTile,
            this._printersTile
        ];
    }

    _buildMediaCard() {
        this._mediaCard = new St.BoxLayout({
            style_class: 'fqs-media-card',
            vertical: false
        });
        this._mediaCard.hide();

        let infoBtn = new St.Button({
            reactive: true,
            can_focus: true,
            x_fill: true,
            x_align: St.Align.START
        });
        let infoBox = new St.BoxLayout({
            style_class: 'fqs-media-info',
            vertical: true
        });
        this._mediaTitle = new St.Label({ text: '', style_class: 'fqs-media-title' });
        this._mediaTitle.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        this._mediaArtist = new St.Label({ text: '', style_class: 'fqs-media-artist' });
        this._mediaArtist.clutter_text.ellipsize = Pango.EllipsizeMode.END;

        infoBox.add(this._mediaTitle, { x_fill: true, x_align: St.Align.START });
        infoBox.add(this._mediaArtist, { x_fill: true, x_align: St.Align.START });
        infoBtn.set_child(infoBox);
        infoBtn.connect('clicked', () => {
            this._media.raise();
            this.menu.close();
        });

        let controls = new St.BoxLayout({
            style_class: 'fqs-media-controls',
            vertical: false
        });

        const makeMediaBtn = (iconCandidates, onClick) => {
            let btn = new St.Button({
                style_class: 'fqs-media-btn',
                reactive: true,
                can_focus: true,
                track_hover: true
            });
            let icon = new St.Icon({
                icon_name: Widgets.resolveIcon(iconCandidates),
                icon_type: St.IconType.SYMBOLIC,
                icon_size: 14
            });
            btn.set_child(icon);
            btn.connect('clicked', onClick);
            return { btn, icon };
        };

        this._mediaPrev = makeMediaBtn(
            ['xsi-media-skip-backward-symbolic', 'media-skip-backward-symbolic'],
            () => this._media.previous()
        );
        this._mediaPlay = makeMediaBtn(
            ['xsi-media-playback-start-symbolic', 'media-playback-start-symbolic'],
            () => this._media.playPause()
        );
        this._mediaNext = makeMediaBtn(
            ['xsi-media-skip-forward-symbolic', 'media-skip-forward-symbolic'],
            () => this._media.next()
        );

        controls.add(this._mediaPrev.btn, { y_align: St.Align.MIDDLE, y_fill: false });
        controls.add(this._mediaPlay.btn, { y_align: St.Align.MIDDLE, y_fill: false });
        controls.add(this._mediaNext.btn, { y_align: St.Align.MIDDLE, y_fill: false });

        this._mediaCard.add(infoBtn, { expand: true, x_fill: true, y_align: St.Align.MIDDLE, y_fill: false });
        this._mediaCard.add(controls, { y_align: St.Align.MIDDLE, y_fill: false });
    }

    _buildContextMenu() {
        let settingsItem = new PopupMenu.PopupIconMenuItem(
            'System Settings',
            Widgets.resolveIcon(['xsi-preferences-symbolic', 'xsi-preferences', 'preferences-system-symbolic']),
            St.IconType.SYMBOLIC
        );
        settingsItem.connect('activate', () => Util.spawnCommandLine('cinnamon-settings'));
        this._applet_context_menu.addMenuItem(settingsItem);

        this._contextMenuOpenId = this._applet_context_menu.connect('open-state-changed', (menu, open) => {
            if (open) {
                this.closeQuickSettings(false);
            }
        });
    }

    /* ========================================================================
     * THEME, ACCENT & 3-COLUMN PAGED TILE GRID
     * ======================================================================== */
    _applyPopupWidth() {
        let width = Math.max(320, Math.min(480, this.popupWidth || 360));
        if (this._root) {
            this._root.set_style(`width: ${width}px;`);
        }
        this._lastGridKey = '';
        this._rebuildTileGrid(true);
        if (this._footerDevicesBox) {
            this._syncDeviceBatteries();
        }
    }

    _probeThemeAccentColor() {
        let probes = [
            { ctor: () => new St.Entry({ name: 'menu-search-entry', reactive: false }), prop: 'selection-background-color' },
            { ctor: () => new St.DrawingArea({ style_class: 'slider', reactive: false }), prop: '-slider-active-background-color' }
        ];
        for (let p of probes) {
            let actor = null;
            try {
                actor = p.ctor();
                actor.hide();
                Main.uiGroup.add_actor(actor);
                actor.ensure_style();
                let [found, color] = actor.get_theme_node().lookup_color(p.prop, false);
                if (found && color && color.alpha > 0) {
                    return { r: color.red, g: color.green, b: color.blue };
                }
            } catch (e) {
            } finally {
                if (actor) {
                    try { actor.destroy(); } catch (e) {}
                }
            }
        }
        return null;
    }

    _getAccentPalette() {
        let sysColor = this._accent ? this._accent.color : null;
        return sysColor
            ? Widgets.buildAccentPalette(sysColor.r, sysColor.g, sysColor.b)
            : Widgets.buildAccentPalette(0, 103, 192);
    }

    _applyThemeStyle() {
        if (!this._root) return;

        let isDark;
        if (this.colorMode === 'dark') {
            isDark = true;
        } else if (this.colorMode === 'light') {
            isDark = false;
        } else {
            isDark = this._sysToggles.darkModeEnabled;
        }
        this._isDark = isDark;

        if (isDark) {
            this._root.remove_style_class_name('fqs-light');
            this._root.add_style_class_name('fqs-dark');
            this.menu.setCustomStyleClass('fqs-menu-shell fqs-shell-dark');
            this.menu.box.remove_style_class_name('fqs-box-light');
            this.menu.box.add_style_class_name('fqs-box-dark');
            this.actor.remove_style_class_name('fqs-panel-light');
            this.actor.add_style_class_name('fqs-panel-dark');
        } else {
            this._root.remove_style_class_name('fqs-dark');
            this._root.add_style_class_name('fqs-light');
            this.menu.setCustomStyleClass('fqs-menu-shell fqs-shell-light');
            this.menu.box.remove_style_class_name('fqs-box-dark');
            this.menu.box.add_style_class_name('fqs-box-light');
            this.actor.remove_style_class_name('fqs-panel-dark');
            this.actor.add_style_class_name('fqs-panel-light');
        }

        if (this._tray) {
            this._tray.setDarkMode(isDark);
        }
        if (this._externalHost) {
            getFluentExternalSlotRegistry().notifyHostChanged(this._externalHost);
        }

        let accent = this._getAccentPalette();
        if (this._volumeSlider) this._volumeSlider.setTheme(isDark, accent);
        if (this._brightnessSlider) this._brightnessSlider.setTheme(isDark, accent);
        if (this._keyboardSlider) this._keyboardSlider.setTheme(isDark, accent);
        if (this._subpageView) this._subpageView.setAccent(accent);
        if (this._allTiles) {
            for (let t of this._allTiles) {
                t.setAccent(accent);
            }
        }

        // Refresh open subpage so left accent bars pick up the new accent color
        if (this._activeSubpage) {
            this._refreshActiveSubpage();
        }
    }

    _getVisibleTiles() {
        let list = [];
        let net = this._network.getState();
        let bt = this._bluetooth.getState();

        if (this.showWifiToggle && net.wifiAvailable) {
            list.push(this._wifiTile);
        }
        if (this.showEthernetToggle && net.wiredAvailable) {
            list.push(this._ethernetTile);
        }
        if (this.showBluetoothToggle && bt.available) {
            list.push(this._btTile);
        }
        if (this.showConnectToggle && this._connect.available) {
            list.push(this._connectTile);
        }
        if (this.showPowerProfileToggle && this._power.profilesAvailable) {
            list.push(this._powerTile);
        }
        if (this.showNightLightToggle && this._sysToggles.nightLightAvailable) {
            list.push(this._nightLightTile);
        }
        if (this.showDarkModeToggle) {
            list.push(this._darkModeTile);
        }
        if (this.showDndToggle) {
            list.push(this._dndTile);
        }
        if (this.showCaffeineToggle && this._sysToggles.caffeineAvailable) {
            list.push(this._caffeineTile);
        }
        if (this.showPrintersToggle) {
            list.push(this._printersTile);
        }
        return list;
    }

    _onTilesScroll(event) {
        let visible = this._getVisibleTiles();
        let totalPages = Math.ceil(visible.length / TILES_PER_PAGE);
        if (totalPages <= 1) return Clutter.EVENT_PROPAGATE;

        let dir = event.get_scroll_direction();
        if (dir === Clutter.ScrollDirection.DOWN && this._tilePage < totalPages - 1) {
            this._setTilePage(this._tilePage + 1);
            return Clutter.EVENT_STOP;
        }
        if (dir === Clutter.ScrollDirection.UP && this._tilePage > 0) {
            this._setTilePage(this._tilePage - 1);
            return Clutter.EVENT_STOP;
        }
        return Clutter.EVENT_PROPAGATE;
    }

    _setTilePage(pageIndex) {
        this._tilePage = pageIndex;
        this._rebuildTileGrid(true);

        if (Widgets.animationsEnabled()) {
            this._tilesGrid.remove_all_transitions();
            this._tilesGrid.opacity = 160;
            this._tilesGrid.ease({
                opacity: 255,
                duration: 140,
                mode: Clutter.AnimationMode.EASE_OUT_QUAD
            });
        }
    }

    _rebuildTileGrid(force = false) {
        if (!this._tilesGrid) return;

        let visible = this._getVisibleTiles();
        let totalPages = Math.max(1, Math.ceil(visible.length / TILES_PER_PAGE));
        if (this._tilePage >= totalPages) {
            this._tilePage = totalPages - 1;
        }

        let width = Math.max(320, Math.min(480, this.popupWidth || 360));
        let gridKey = `${width}:${this._tilePage}:${visible.map(t => this._allTiles.indexOf(t)).join(',')}`;
        if (!force && gridKey === this._lastGridKey) {
            return;
        }
        this._lastGridKey = gridKey;

        for (let t of this._allTiles) {
            let parent = t.actor.get_parent();
            if (parent) parent.remove_actor(t.actor);
        }
        this._tilesGrid.destroy_all_children();

        if (visible.length === 0) {
            this._tilesWrapper.hide();
            return;
        }
        this._tilesWrapper.show();

        let hasPager = totalPages > 1;
        let pagerReserve = hasPager ? 20 : 0;
        // Main body horizontal padding = 18 + 18 = 36px; 2 gaps of 12px = 24px
        let usableWidth = width - 36 - pagerReserve;
        let colWidth = Math.floor((usableWidth - 24) / 3);

        let pageStart = this._tilePage * TILES_PER_PAGE;
        let pageTiles = visible.slice(pageStart, pageStart + TILES_PER_PAGE);
        let rowCount = hasPager ? 3 : Math.ceil(pageTiles.length / 3);

        for (let rowIdx = 0; rowIdx < rowCount; rowIdx++) {
            let r = rowIdx * 3;
            let row = new St.BoxLayout({
                style_class: 'fqs-tiles-row',
                vertical: false
            });

            if (r < pageTiles.length) {
                for (let c = 0; c < 3; c++) {
                    let tile = pageTiles[r + c];
                    if (tile) {
                        tile.actor.set_width(colWidth);
                        row.add(tile.actor, { expand: true, x_fill: true });
                    } else {
                        let spacer = new St.Widget();
                        spacer.set_width(colWidth);
                        row.add(spacer, { expand: true, x_fill: true });
                    }
                }
            } else {
                // Keep paged grid height identical to a full 3-row page
                let dummyCell = new St.BoxLayout({
                    style_class: 'fqs-tile-cell',
                    vertical: true,
                    reactive: false,
                    opacity: 0
                });
                dummyCell.add(new St.Widget({ style_class: 'fqs-tile-box', reactive: false }));
                dummyCell.add(new St.Label({ text: ' ', style_class: 'fqs-tile-label', reactive: false }));
                dummyCell.set_width(colWidth);
                row.add(dummyCell, { expand: true, x_fill: true });
            }
            this._tilesGrid.add(row, { x_fill: true });
        }

        // Update Windows 11 right-edge pagination dots
        this._pagerBox.destroy_all_children();
        if (hasPager) {
            if (this._tilePage > 0) {
                let upBtn = new St.Button({ style_class: 'fqs-pager-arrow', reactive: true, track_hover: true });
                upBtn.set_child(new St.Icon({
                    icon_name: Widgets.resolveIcon(['xsi-pan-up-symbolic', 'pan-up-symbolic', 'go-up-symbolic']),
                    icon_type: St.IconType.SYMBOLIC,
                    icon_size: 10
                }));
                upBtn.connect('clicked', () => this._setTilePage(this._tilePage - 1));
                this._pagerBox.add(upBtn, { x_align: St.Align.MIDDLE });
            }

            for (let p = 0; p < totalPages; p++) {
                let dotBtn = new St.Button({
                    style_class: 'fqs-pager-dot-btn',
                    reactive: true,
                    track_hover: true
                });
                let dot = new St.Widget({
                    style_class: p === this._tilePage ? 'fqs-pager-dot fqs-pager-dot-active' : 'fqs-pager-dot'
                });
                dotBtn.set_child(dot);
                dotBtn.connect('clicked', () => {
                    if (p !== this._tilePage) this._setTilePage(p);
                });
                this._pagerBox.add(dotBtn, { x_align: St.Align.MIDDLE });
            }

            if (this._tilePage < totalPages - 1) {
                let downBtn = new St.Button({ style_class: 'fqs-pager-arrow', reactive: true, track_hover: true });
                downBtn.set_child(new St.Icon({
                    icon_name: Widgets.resolveIcon(['xsi-pan-down-symbolic', 'pan-down-symbolic', 'go-down-symbolic']),
                    icon_type: St.IconType.SYMBOLIC,
                    icon_size: 10
                }));
                downBtn.connect('clicked', () => this._setTilePage(this._tilePage + 1));
                this._pagerBox.add(downBtn, { x_align: St.Align.MIDDLE });
            }

            this._pagerBox.show();
        } else {
            this._pagerBox.hide();
        }
    }

    /* ========================================================================
     * FULL-FLYOUT SUBPAGE NAVIGATION (Wi-Fi, Bluetooth, Power, Sound output)
     * ======================================================================== */
    _openSubpage(name) {
        this._activeSubpage = name;
        this._selectedWifiSsid = null;
        this._selectedBtPath = null;
        this._lastConnectSubpageKey = null;
        this._lastConnectStructureKey = null;
        this._connectSubpageCards = null;
        this._subpageView.resetScroll();

        if (name === 'wifi') {
            this._network.requestScan();
        } else if (name === 'bluetooth') {
            this._bluetooth.refresh();
        } else if (name === 'connect') {
            this._connect.refresh();
        } else if (name === 'printers') {
            this._printers.refresh();
        }

        this._refreshActiveSubpage();

        let minH = Math.round(475 * (global.ui_scale || 1));
        let currentH = this._root ? Math.round(this._root.get_height()) : 0;
        this._subpageView.actor.set_height(Math.max(minH, currentH));

        this._mainView.remove_all_transitions();
        this._subpageView.actor.remove_all_transitions();
        this._mainView.hide();
        this._subpageView.actor.show();

        if (Widgets.animationsEnabled()) {
            this._subpageView.actor.translation_x = 22;
            this._subpageView.actor.opacity = 0;
            this._subpageView.actor.ease({
                translation_x: 0,
                opacity: 255,
                duration: PAGE_TRANSITION_MS,
                mode: Clutter.AnimationMode.EASE_OUT_QUAD,
                onComplete: () => {
                    if (this._subpageView && this._subpageView.actor && !this._subpageView.actor.is_finalized()) {
                        this._subpageView.actor.translation_x = 0;
                        this._subpageView.actor.queue_redraw();
                    }
                    if (this._root && !this._root.is_finalized()) {
                        this._root.queue_redraw();
                    }
                }
            });
        } else {
            this._subpageView.actor.translation_x = 0;
            this._subpageView.actor.opacity = 255;
            this._subpageView.actor.queue_redraw();
            if (this._root) this._root.queue_redraw();
        }
    }

    _closeSubpage(animate = true) {
        if (!this._activeSubpage) return;
        this._activeSubpage = null;
        this._selectedWifiSsid = null;
        this._selectedBtPath = null;
        this._lastConnectSubpageKey = null;
        this._lastConnectStructureKey = null;
        this._connectSubpageCards = null;

        this._subpageView.actor.remove_all_transitions();
        this._mainView.remove_all_transitions();
        this._subpageView.actor.hide();
        this._subpageView.actor.set_height(-1);
        this._mainView.show();

        if (animate && Widgets.animationsEnabled()) {
            this._mainView.translation_x = -18;
            this._mainView.opacity = 0;
            this._mainView.ease({
                translation_x: 0,
                opacity: 255,
                duration: PAGE_TRANSITION_MS,
                mode: Clutter.AnimationMode.EASE_OUT_QUAD,
                onComplete: () => {
                    if (this._mainView && !this._mainView.is_finalized()) {
                        this._mainView.translation_x = 0;
                        this._mainView.queue_redraw();
                    }
                    if (this._root && !this._root.is_finalized()) {
                        this._root.queue_redraw();
                    }
                }
            });
        } else {
            this._mainView.translation_x = 0;
            this._mainView.opacity = 255;
            this._mainView.queue_redraw();
            if (this._root) this._root.queue_redraw();
        }
    }

    _refreshActiveSubpage() {
        if (this._activeSubpage === 'wifi') this._populateWifiSubpage();
        else if (this._activeSubpage === 'ethernet') this._populateEthernetSubpage();
        else if (this._activeSubpage === 'bluetooth') this._populateBluetoothSubpage();
        else if (this._activeSubpage === 'connect') this._populateConnectSubpage();
        else if (this._activeSubpage === 'power') this._populatePowerSubpage();
        else if (this._activeSubpage === 'audio') this._populateAudioSubpage();
        else if (this._activeSubpage === 'printers') this._populatePrintersSubpage();
    }

    /* --- Subpage 1b: Ethernet (Wired LAN) --- */
    _populateEthernetSubpage() {
        let state = this._network.getState();

        this._subpageView.configureHeader('Ethernet', state.wiredCarrier || state.wiredConnected ? {
            checked: state.wiredConnected || state.wiredConnecting,
            onToggle: () => this._network.toggleWired()
        } : null);
        this._subpageView.setProgressVisible(state.wiredConnecting);
        this._subpageView.clearBody();

        if (!state.wiredAvailable) {
            this._subpageView.addEmptyMessage('No Ethernet adapter detected');
        } else if (!state.wiredCarrier && !state.wiredConnected && !state.wiredConnecting) {
            this._subpageView.addEmptyMessage('Ethernet cable is unplugged');
        } else {
            let conns = this._network.getWiredConnections();
            if (conns.length === 0 && state.wiredConnected) {
                let speedText = state.wiredSpeed > 0 ? `Connected • ${state.wiredSpeed} Mbps` : 'Connected';
                this._subpageView.addExpandedCard({
                    icon: ['xsi-network-wired-symbolic', 'network-wired-symbolic'],
                    label: state.wiredName || 'Wired connection',
                    subtitle: speedText,
                    active: true,
                    actionLabel: 'Disconnect',
                    onAction: () => this._network.disconnectWired(),
                    infoTooltip: 'Network Connections',
                    onInfo: () => {
                        this.menu.close();
                        Util.spawnCommandLine('nm-connection-editor');
                    }
                });
            } else if (conns.length === 0) {
                this._subpageView.addEmptyMessage('No Ethernet profiles configured');
            } else {
                for (let c of conns) {
                    if (c.active) {
                        let speedText = state.wiredSpeed > 0 ? `Connected • ${state.wiredSpeed} Mbps` : 'Connected';
                        this._subpageView.addExpandedCard({
                            icon: ['xsi-network-wired-symbolic', 'network-wired-symbolic'],
                            label: c.name,
                            subtitle: speedText,
                            active: true,
                            actionLabel: 'Disconnect',
                            onAction: () => this._network.disconnectWired(),
                            infoTooltip: 'Network Connections',
                            onInfo: () => {
                                this.menu.close();
                                Util.spawnCommandLine('nm-connection-editor');
                            }
                        });
                    } else {
                        this._subpageView.addSelectableRow({
                            icon: ['xsi-network-wired-symbolic', 'network-wired-symbolic'],
                            label: c.name,
                            subtitle: 'Click to connect',
                            active: false,
                            onClick: () => this._network.activateWiredConnection(c.connection)
                        });
                    }
                }
            }
        }

        this._subpageView.setFooter(
            'More Ethernet settings',
            () => {
                this.menu.close();
                Util.spawnCommandLine('cinnamon-settings network');
            }
        );
    }

    /* --- Subpage 1: Wi-Fi (matches Image 2) --- */
    _populateWifiSubpage() {
        let state = this._network.getState();

        this._subpageView.configureHeader('Wi-Fi', {
            checked: state.wifiEnabled,
            onToggle: () => this._network.toggleWifi()
        });
        this._subpageView.setProgressVisible(state.wifiConnecting);
        this._subpageView.clearBody();

        if (!state.wifiAvailable) {
            this._subpageView.addEmptyMessage('No Wi-Fi adapter detected');
        } else if (!state.wifiHardwareEnabled) {
            this._subpageView.addEmptyMessage('Wi-Fi is disabled by a hardware switch');
        } else if (!state.wifiEnabled) {
            this._subpageView.addEmptyMessage('Wi-Fi is turned off');
        } else {
            let networks = this._network.getWifiNetworks();
            if (networks.length === 0) {
                this._subpageView.addEmptyMessage('Scanning for available networks...');
            } else {
                for (let net of networks.slice(0, 16)) {
                    if (net.active || net.connecting) {
                        let statusText = net.connecting
                            ? 'Connecting...'
                            : (net.secure ? 'Connected, secured' : 'Connected, open');
                        this._subpageView.addExpandedCard({
                            icon: net.icon,
                            label: net.ssid,
                            subtitle: statusText,
                            active: true,
                            actionLabel: 'Disconnect',
                            onAction: () => this._network.connectToNetwork(net),
                            infoTooltip: 'Network Connections',
                            onInfo: () => {
                                this.menu.close();
                                Util.spawnCommandLine('nm-connection-editor');
                            }
                        });
                    } else if (this._selectedWifiSsid === net.ssid) {
                        this._subpageView.addExpandedCard({
                            icon: net.icon,
                            label: net.ssid,
                            subtitle: net.secure ? `Secured • ${net.strength}%` : `Open • ${net.strength}%`,
                            active: false,
                            actionLabel: 'Connect',
                            onAction: () => {
                                this._selectedWifiSsid = null;
                                this._network.connectToNetwork(net);
                            }
                        });
                    } else {
                        this._subpageView.addSelectableRow({
                            icon: net.icon,
                            label: net.ssid,
                            subtitle: net.saved ? 'Saved' : null,
                            active: false,
                            onClick: () => {
                                this._selectedWifiSsid = net.ssid;
                                this._populateWifiSubpage();
                            }
                        });
                    }
                }
            }
        }

        this._subpageView.setFooter(
            'More Wi-Fi settings',
            () => {
                this.menu.close();
                Util.spawnCommandLine('cinnamon-settings network');
            },
            [
                {
                    icon: ['xsi-view-refresh-symbolic', 'view-refresh-symbolic'],
                    tooltip: 'Refresh Wi-Fi networks',
                    onClick: () => {
                        this._network.requestScan(true);
                        this._populateWifiSubpage();
                    }
                }
            ]
        );
    }

    /* --- Subpage 2: Bluetooth (matches Image 3) --- */
    _populateBluetoothSubpage() {
        let state = this._bluetooth.getState();

        this._subpageView.configureHeader('Bluetooth', {
            checked: state.powered,
            onToggle: () => this._bluetooth.togglePower()
        });
        this._subpageView.setProgressVisible(state.powered && state.devices.length === 0);
        this._subpageView.clearBody();

        if (!state.available) {
            this._subpageView.addEmptyMessage('No Bluetooth adapter detected');
        } else if (!state.powered) {
            this._subpageView.addEmptyMessage('Bluetooth is turned off');
        } else {
            this._subpageView.addSectionHeading('Paired devices');
            if (state.devices.length === 0) {
                this._subpageView.addEmptyMessage('No paired Bluetooth devices found');
            } else {
                for (let dev of state.devices) {
                    if (dev.connected) {
                        this._subpageView.addExpandedCard({
                            icon: dev.icon,
                            label: dev.name,
                            subtitle: 'Connected',
                            active: true,
                            actionLabel: 'Disconnect',
                            onAction: () => this._bluetooth.toggleDevice(dev.path, true)
                        });
                    } else if (this._selectedBtPath === dev.path) {
                        this._subpageView.addExpandedCard({
                            icon: dev.icon,
                            label: dev.name,
                            subtitle: 'Paired',
                            active: false,
                            actionLabel: 'Connect',
                            onAction: () => {
                                this._selectedBtPath = null;
                                this._bluetooth.toggleDevice(dev.path, false);
                            }
                        });
                    } else {
                        this._subpageView.addSelectableRow({
                            icon: dev.icon,
                            label: dev.name,
                            subtitle: 'Paired',
                            active: false,
                            onClick: () => {
                                this._selectedBtPath = dev.path;
                                this._populateBluetoothSubpage();
                            }
                        });
                    }
                }
            }
        }

        this._subpageView.setFooter(
            'More Bluetooth settings',
            () => {
                this.menu.close();
                this._openBluetoothSettings();
            }
        );
    }

    /* --- Subpage 3: Power (matches Image 4) --- */
    _populatePowerSubpage() {
        this._subpageView.configureHeader('Power', null);
        this._subpageView.setProgressVisible(false);
        this._subpageView.clearBody();

        let profiles = this._power.getProfiles();
        let active = this._power.activeProfile;
        let hasSaver = profiles.some(p => p.id === 'power-saver');

        if (hasSaver) {
            this._subpageView.addSectionHeading('Energy saver');
            this._subpageView.addSwitchRow({
                icon: ['power-profile-power-saver-symbolic', 'xsi-battery-level-20-symbolic', 'battery-low-symbolic'],
                label: 'Energy saver',
                subtitle: 'Reduce energy consumption and increase battery life',
                checked: active === 'power-saver',
                onToggle: (enable) => {
                    this._power.setProfile(enable ? 'power-saver' : 'balanced');
                }
            });
        }

        if (profiles.length > 0) {
            this._subpageView.addSectionHeading('Power mode');
            for (let p of profiles) {
                this._subpageView.addSelectableRow({
                    icon: p.icon,
                    label: p.label,
                    active: p.active,
                    onClick: () => this._power.setProfile(p.id)
                });
            }
        } else if (!this._power.battery && (!this._power.deviceBatteries || this._power.deviceBatteries.length === 0)) {
            this._subpageView.addEmptyMessage('Power profiles are not available on this system');
        }

        let primaryBat = this._power.battery;
        let devBats = this._power.deviceBatteries || [];
        if (primaryBat || devBats.length > 0) {
            this._subpageView.addSectionHeading('Batteries');

            if (primaryBat) {
                let gicon = null;
                if (primaryBat.icon) {
                    try { gicon = Gio.icon_new_for_string(primaryBat.icon); } catch (e) {}
                }
                this._subpageView.addActionRow({
                    gicon: gicon,
                    icon: gicon ? null : ['xsi-battery-level-100-symbolic', 'battery-full-symbolic'],
                    label: primaryBat.name || 'Battery',
                    subtitle: primaryBat.statusText,
                    rightLabel: primaryBat.shortLabel || `${primaryBat.percentage}%`,
                    active: false,
                    onClick: () => {
                        this.menu.close();
                        Util.spawnCommandLine('cinnamon-settings power');
                    }
                });
            }

            for (let dev of devBats) {
                let gicon = null;
                if (dev.icon) {
                    try { gicon = Gio.icon_new_for_string(dev.icon); } catch (e) {}
                }
                let prefix = `${dev.name}: `;
                let sub = dev.statusText.startsWith(prefix)
                    ? dev.statusText.slice(prefix.length)
                    : dev.statusText;
                let devIconCandidates = dev.iconName
                    ? [`${dev.iconName}-symbolic`, dev.iconName, 'xsi-battery-level-100-symbolic', 'battery-symbolic']
                    : ['xsi-battery-level-100-symbolic', 'battery-symbolic'];
                this._subpageView.addActionRow({
                    gicon: gicon,
                    icon: gicon ? null : devIconCandidates,
                    label: dev.name,
                    subtitle: sub,
                    rightLabel: dev.shortLabel,
                    active: false,
                    onClick: () => {
                        this.menu.close();
                        Util.spawnCommandLine('cinnamon-settings power');
                    }
                });
            }
        }

        this._subpageView.setFooter(
            'More Power & Battery settings',
            () => {
                this.menu.close();
                Util.spawnCommandLine('cinnamon-settings power');
            }
        );
    }

    /* --- Subpage 4: Sound output (matches Image 5) --- */
    _populateAudioSubpage() {
        this._subpageView.configureHeader('Sound output', null);
        this._subpageView.setProgressVisible(false);
        this._subpageView.clearBody();

        this._subpageView.addSectionHeading('Output device');
        let outputs = this._audio.getOutputs();
        if (outputs.length === 0) {
            this._subpageView.addEmptyMessage('No audio output devices found');
        } else {
            for (let out of outputs) {
                let isHeadphones = /headphone|headset|earbud|airpod|bluetooth/i.test(out.description + ' ' + out.origin);
                let icon = isHeadphones
                    ? ['xsi-audio-headphones-symbolic', 'audio-headphones-symbolic', 'audio-speakers-symbolic']
                    : ['xsi-audio-speakers-symbolic', 'audio-speakers-symbolic', 'audio-card-symbolic'];
                let title = out.origin ? `${out.description} (${out.origin})` : out.description;

                this._subpageView.addSelectableRow({
                    icon,
                    label: title,
                    active: out.active,
                    onClick: () => this._audio.setOutput(out.device)
                });
            }
        }

        let audioState = this._audio.getState();
        let inputs = this._audio.getInputs();
        if (audioState.hasInput || inputs.length > 0) {
            this._subpageView.addSectionHeading('Input device');
            if (audioState.hasInput) {
                this._subpageView.addSwitchRow({
                    icon: audioState.inputMuted
                        ? ['xsi-microphone-sensitivity-muted-symbolic', 'microphone-sensitivity-muted-symbolic']
                        : ['xsi-audio-input-microphone-symbolic', 'audio-input-microphone-symbolic'],
                    label: 'Microphone',
                    subtitle: audioState.inputMuted ? 'Muted' : `Active • ${audioState.inputPercent}%`,
                    checked: !audioState.inputMuted,
                    onToggle: () => this._audio.toggleInputMute()
                });
            }
            if (inputs.length > 1) {
                for (let inp of inputs) {
                    let title = inp.origin ? `${inp.description} (${inp.origin})` : inp.description;
                    this._subpageView.addSelectableRow({
                        icon: ['xsi-audio-input-microphone-symbolic', 'audio-input-microphone-symbolic'],
                        label: title,
                        active: inp.active,
                        onClick: () => this._audio.setInput(inp.device)
                    });
                }
            }
        }

        this._subpageView.setFooter(
            'More volume settings',
            () => {
                this.menu.close();
                Util.spawnCommandLine('cinnamon-settings sound');
            }
        );
    }

    /* --- Subpage 5: Printers & Print Queue (from printers@cinnamon.org) --- */
    _populatePrintersSubpage() {
        let state = this._printers.getState();

        this._subpageView.configureHeader('Printers', null);
        this._subpageView.setProgressVisible(state.jobCount > 0);
        this._subpageView.clearBody();

        if (state.printers.length === 0) {
            this._subpageView.addEmptyMessage('No printers configured');
        } else {
            for (let printer of state.printers) {
                let statusText;
                if (printer.stopped) {
                    statusText = printer.warning ? `Stopped • ${printer.warning.message}` : 'Stopped';
                } else if (printer.warning) {
                    statusText = printer.warning.message;
                } else if (printer.jobs.length > 0) {
                    statusText = `${printer.jobs.length} active ${printer.jobs.length === 1 ? 'job' : 'jobs'}`;
                } else {
                    statusText = 'Ready';
                }

                let hasAttention = printer.jobs.length > 0 || printer.stopped || Boolean(printer.warning);

                if (hasAttention) {
                    this._subpageView.addExpandedCard({
                        icon: printer.icon,
                        label: printer.displayName,
                        subtitle: statusText,
                        active: printer.jobs.length > 0,
                        actionLabel: state.hasConfigTool ? 'Open queue' : null,
                        onAction: state.hasConfigTool ? () => {
                            this.menu.close();
                            this._printers.openQueue(printer.name);
                        } : null,
                        infoTooltip: 'Printer Properties',
                        onInfo: state.hasPrinterConfig ? () => {
                            this.menu.close();
                            this._printers.openProperties(printer.name);
                        } : null
                    });

                    let firstProcessing = printer.jobs.length > 0 && printer.jobs[0].processing;
                    for (let i = 0; i < printer.jobs.length; i++) {
                        let job = printer.jobs[i];
                        let jobButtons = [];

                        if (i > 0 && !(i === 1 && firstProcessing)) {
                            jobButtons.push({
                                icon: ['xsi-go-up-symbolic', 'xsi-go-up', 'go-up-symbolic'],
                                tooltip: 'Send to front of queue',
                                onClick: () => {
                                    this._printers.sendJobToFront(printer.name, job.id);
                                }
                            });
                        }

                        jobButtons.push({
                            icon: ['xsi-edit-delete-symbolic', 'xsi-edit-delete', 'process-stop-symbolic'],
                            tooltip: 'Cancel job',
                            onClick: () => {
                                this.menu.close();
                                this._printers.cancelJob(job.id, job.name);
                            }
                        });

                        let subParts = [job.processing ? 'Printing' : 'Queued'];
                        if (job.timeText) subParts.push(job.timeText);

                        this._subpageView.addActionRow({
                            icon: job.processing
                                ? ['xsi-run-symbolic', 'xsi-run', 'media-playback-start-symbolic']
                                : ['xsi-document-print-symbolic', 'document-print-symbolic'],
                            iconSize: 14,
                            indent: 14,
                            label: job.name,
                            subtitle: subParts.join(' • '),
                            active: job.processing,
                            buttons: jobButtons
                        });
                    }

                    if (printer.jobs.length > 1) {
                        let ids = printer.jobs.map(j => j.id);
                        this._subpageView.addActionRow({
                            icon: ['xsi-edit-delete-symbolic', 'xsi-edit-delete', 'process-stop-symbolic'],
                            iconSize: 14,
                            indent: 14,
                            label: 'Cancel all jobs',
                            onClick: () => {
                                this.menu.close();
                                this._printers.cancelAllJobs(ids);
                            }
                        });
                    }
                } else {
                    let rowButtons = [];
                    if (state.hasPrinterConfig) {
                        rowButtons.push({
                            icon: ['xsi-emblem-system-symbolic', 'xsi-emblem-system', 'emblem-system-symbolic'],
                            tooltip: 'Show properties',
                            onClick: () => {
                                this.menu.close();
                                this._printers.openProperties(printer.name);
                            }
                        });
                    }

                    this._subpageView.addActionRow({
                        icon: printer.icon,
                        label: printer.displayName,
                        subtitle: statusText,
                        active: false,
                        onClick: state.hasConfigTool ? () => {
                            this.menu.close();
                            this._printers.openQueue(printer.name);
                        } : null,
                        buttons: rowButtons
                    });
                }
            }
        }

        this._subpageView.setFooter(
            'More printer settings',
            () => {
                this.menu.close();
                this._printers.openSettings();
            },
            [
                {
                    icon: ['xsi-view-refresh-symbolic', 'view-refresh-symbolic'],
                    tooltip: 'Refresh printers & jobs',
                    onClick: () => {
                        this._printers.refresh();
                        this._populatePrintersSubpage();
                    }
                }
            ]
        );
    }

    /* --- Subpage 6: Cinnamon Connect (org.cinnamon.Connect) --- */
    _formatConnectStatus(dev) {
        let statusParts = ['Connected'];
        if (dev.charge >= 0) {
            statusParts.push(`${dev.charge}%${dev.charging ? ' ⚡' : ''}`);
        }
        return statusParts.join(' • ');
    }

    _populateConnectSubpage() {
        let state = this._connect.getState();
        let devList = state.devices || [];
        let structureKey = `${state.available ? 1 : 0}|` + devList.map(d =>
            `${d.objPath}:${d.name}:${d.type}:${d.connected ? 1 : 0}:${d.paired ? 1 : 0}`
        ).join(';');
        let renderKey = `${structureKey}|` + devList.map(d =>
            `${d.charge}:${d.charging ? 1 : 0}`
        ).join(';');

        if (this._lastConnectSubpageKey === renderKey) {
            return;
        }

        // If only battery charge/charging changed on connected devices, update subtitles in place
        // instead of destroying and recreating subpage rows while scrolling or hovering buttons.
        if (this._lastConnectStructureKey === structureKey && this._connectSubpageCards) {
            let canUpdateInPlace = true;
            for (let dev of devList) {
                if (dev.connected && dev.paired) {
                    let card = this._connectSubpageCards[dev.objPath];
                    if (!card || card.is_finalized() || !card._subtitleLabel) {
                        canUpdateInPlace = false;
                        break;
                    }
                }
            }
            if (canUpdateInPlace) {
                for (let dev of devList) {
                    if (dev.connected && dev.paired) {
                        this._connectSubpageCards[dev.objPath]._subtitleLabel.set_text(
                            this._formatConnectStatus(dev)
                        );
                    }
                }
                this._lastConnectSubpageKey = renderKey;
                return;
            }
        }

        let prevScroll = (this._lastConnectStructureKey !== null)
            ? this._subpageView.getScrollValue()
            : 0;

        this._subpageView.configureHeader('Cinnamon Connect', null);
        this._subpageView.setProgressVisible(false);
        this._subpageView.clearBody();
        this._connectSubpageCards = {};

        if (!state.available) {
            this._subpageView.addEmptyMessage('Cinnamon Connect daemon is not running');
        } else if (devList.length === 0) {
            this._subpageView.addEmptyMessage('No devices found');
        } else {
            for (let dev of devList) {
                if (dev.connected && dev.paired) {
                    let card = this._subpageView.addExpandedCard({
                        icon: dev.icon,
                        label: dev.name,
                        subtitle: this._formatConnectStatus(dev),
                        active: true,
                        actionLabel: 'Unpair',
                        onAction: () => this._connect.unpair(dev.objPath)
                    });
                    this._connectSubpageCards[dev.objPath] = card;

                    this._subpageView.addActionRow({
                        icon: ['xsi-dialog-information-symbolic', 'dialog-information-symbolic'],
                        iconSize: 14,
                        indent: 14,
                        label: 'Send Ping',
                        onClick: () => this._connect.ping(dev.objPath)
                    });

                    this._subpageView.addActionRow({
                        icon: ['xsi-document-send-symbolic', 'document-send-symbolic', 'mail-send-symbolic'],
                        iconSize: 14,
                        indent: 14,
                        label: 'Send File…',
                        onClick: () => {
                            this.menu.close();
                            this._connect.sendFile(dev.objPath, dev.name);
                        }
                    });

                    this._subpageView.addActionRow({
                        icon: ['xsi-folder-remote-symbolic', 'folder-remote-symbolic', 'folder-symbolic'],
                        iconSize: 14,
                        indent: 14,
                        label: 'Browse Files',
                        onClick: () => {
                            this.menu.close();
                            this._connect.browseFiles(dev.objPath);
                        }
                    });

                    this._subpageView.addActionRow({
                        icon: ['xsi-mail-unread-symbolic', 'mail-unread-symbolic', 'mail-message-new-symbolic'],
                        iconSize: 14,
                        indent: 14,
                        label: 'SMS / Messages',
                        onClick: () => {
                            this.menu.close();
                            this._connect.openSms(dev.objPath);
                        }
                    });

                    this._subpageView.addActionRow({
                        icon: ['xsi-audio-volume-high-symbolic', 'audio-volume-high-symbolic'],
                        iconSize: 14,
                        indent: 14,
                        label: 'Ring Phone',
                        onClick: () => this._connect.ring(dev.objPath)
                    });
                } else if (dev.connected && !dev.paired) {
                    this._subpageView.addExpandedCard({
                        icon: dev.icon,
                        label: dev.name,
                        subtitle: 'Available to pair',
                        active: false,
                        actionLabel: 'Pair',
                        onAction: () => this._connect.pair(dev.objPath)
                    });
                } else {
                    this._subpageView.addActionRow({
                        icon: dev.icon,
                        label: dev.name,
                        subtitle: dev.paired ? 'Paired • Offline' : 'Offline',
                        active: false
                    });
                }
            }
        }

        this._subpageView.setFooter(
            'Cinnamon Connect settings',
            () => {
                this.menu.close();
                this._connect.openSettings();
            },
            [
                {
                    icon: ['xsi-view-refresh-symbolic', 'view-refresh-symbolic'],
                    tooltip: 'Refresh devices',
                    onClick: () => {
                        this._connect.refresh();
                    }
                }
            ]
        );

        this._lastConnectStructureKey = structureKey;
        this._lastConnectSubpageKey = renderKey;
        if (prevScroll > 0) {
            this._subpageView.restoreScroll(prevScroll);
        }
    }

    /* ========================================================================
     * STATE SYNCHRONIZATION
     * ======================================================================== */
    _syncAll() {
        this._syncAudio();
        this._syncBrightness();
        this._syncKeyboardBacklight();
        this._syncBattery();
        this._syncPowerProfiles();
        this._syncNetwork();
        this._syncBluetooth();
        this._syncSystemToggles();
        this._syncMedia();
        this._syncPrinters();
        this._syncConnect();
        this._syncPanelVisibility();
        this._updatePanelTooltip();
    }

    _syncFooterButtons() {
        if (this._screenshotBtn) {
            this._screenshotBtn.actor.visible = this.showScreenshotButton;
        }
    }

    _syncAudio() {
        let state = this._audio.getState();
        this._panelVolIcon.icon_name = Widgets.resolveIcon(state.icon);

        if (!this._volumeSlider.isDragging) {
            this._updatingSliders = true;
            this._volumeSlider.setValue(state.normalized, state.muted ? 0 : state.percent);
            this._updatingSliders = false;
        }
        this._volumeSlider.setIcon(state.icon);
        this._volumeSlider.setTooltip(state.muted ? 'Unmute' : `Mute (${state.percent}%)`);
        this._updatePanelTooltip();
    }

    _syncBrightness() {
        let show = this.showBrightnessSlider && this._brightness.available;
        this._brightnessSlider.actor.visible = show;
        if (show) {
            let pct = this._brightness.percentage;
            if (!this._brightnessSlider.isDragging) {
                this._updatingSliders = true;
                this._brightnessSlider.setValue(pct / 100, pct);
                this._updatingSliders = false;
            }
            if (pct <= 1) {
                let restore = this._brightness.savedPercentage || 50;
                this._brightnessSlider.setTooltip(`Restore brightness (${restore}%)`);
            } else {
                this._brightnessSlider.setTooltip('Dim to 1%');
            }
        }
    }

    _syncKeyboardBacklight() {
        let show = this.showKeyboardBacklightSlider && this._keyboard.available;
        this._keyboardSlider.actor.visible = show;
        if (show) {
            let pct = this._keyboard.percentage;
            if (!this._keyboardSlider.isDragging) {
                this._updatingSliders = true;
                this._keyboardSlider.setValue(pct / 100, pct);
                this._updatingSliders = false;
            }
            if (pct <= 0) {
                let restore = this._keyboard.savedPercentage || 100;
                this._keyboardSlider.setTooltip(`Turn on keyboard backlight (${restore}%)`);
            } else {
                this._keyboardSlider.setTooltip('Turn off keyboard backlight');
            }
        }
    }

    _syncBattery() {
        let bat = this._power.battery;
        if (bat) {
            if (bat.icon) {
                try {
                    let gicon = Gio.icon_new_for_string(bat.icon);
                    this._panelBatIcon.gicon = gicon;
                    this._footerBattery.setGIcon(gicon);
                } catch (e) {
                    this._panelBatIcon.icon_name = Widgets.resolveIcon(['xsi-battery-level-100-symbolic', 'battery-full-symbolic']);
                }
            }
            this._panelBatLabel.set_text(`${bat.percentage}%`);
            this._panelBatLabel.visible = this.panelShowBatteryPercent && !this._isVerticalPanel();
            this._panelBatBox.visible = this.panelShowBattery;

            this._footerBattery.setLabel(`${bat.percentage}%`);
            this._footerBattery.setTooltip(bat.statusText);
            this._footerBattery.actor.show();
        } else {
            this._panelBatBox.hide();
            this._footerBattery.actor.hide();
        }
        this._syncDeviceBatteries();
        this._updatePanelTooltip();
    }

    _syncDeviceBatteries() {
        if (!this._footerDevicesBox) return;

        for (let chip of (this._footerDeviceChips || [])) {
            try { chip.destroy(); } catch (e) {}
        }
        this._footerDeviceChips = [];
        this._footerDevicesBox.destroy_all_children();

        let devices = this._power ? (this._power.deviceBatteries || []) : [];
        if (devices.length === 0) {
            this._footerDevicesBox.hide();
            return;
        }

        let width = Math.max(320, Math.min(480, this.popupWidth || 360));
        let hasPrimary = Boolean(this._power && this._power.battery);
        let maxChips = (width >= 420)
            ? (hasPrimary ? 3 : 4)
            : (hasPrimary ? 2 : 3);

        let showOverflow = devices.length > maxChips;
        let visibleCount = showOverflow ? Math.max(1, maxChips - 1) : devices.length;

        for (let i = 0; i < visibleCount; i++) {
            let dev = devices[i];
            let chip = new Widgets.FooterBatteryChip(() => {
                this.menu.close();
                Util.spawnCommandLine('cinnamon-settings power');
            }, 'fqs-footer-device-battery');

            let iconSet = false;
            if (dev.icon) {
                try {
                    chip.setGIcon(Gio.icon_new_for_string(dev.icon));
                    iconSet = true;
                } catch (e) {}
            }
            if (!iconSet) {
                let iconCandidates = dev.iconName
                    ? [`${dev.iconName}-symbolic`, dev.iconName, 'xsi-battery-level-100-symbolic', 'battery-symbolic']
                    : ['xsi-battery-level-100-symbolic', 'battery-symbolic'];
                chip.setIcon(iconCandidates);
            }
            chip.setLabel(dev.shortLabel);
            chip.setTooltip(dev.statusText);

            this._footerDeviceChips.push(chip);
            this._footerDevicesBox.add(chip.actor, { y_align: St.Align.MIDDLE, y_fill: false });
        }

        if (showOverflow) {
            let hiddenDevices = devices.slice(visibleCount);
            let moreChip = new Widgets.FooterBatteryChip(() => {
                this._openSubpage('power');
            }, 'fqs-footer-device-battery');
            moreChip.setIconVisible(false);
            moreChip.setLabel(`+${hiddenDevices.length}`);
            moreChip.setTooltip(hiddenDevices.map(d => d.statusText).join('\n'));

            this._footerDeviceChips.push(moreChip);
            this._footerDevicesBox.add(moreChip.actor, { y_align: St.Align.MIDDLE, y_fill: false });
        }

        this._footerDevicesBox.show();
    }

    _syncPowerProfiles() {
        if (!this._power.profilesAvailable) return;
        let active = this._power.activeProfile;
        this._powerTile.setLabel(this._power.activeProfileLabel);
        this._powerTile.setTooltip(`Power Mode: ${this._power.activeProfileLabel} (click to cycle)`);
        this._powerTile.setIcon(this._power.activeProfileIcon);
        this._powerTile.setActive(active === 'power-saver' || active === 'performance');
    }

    _syncNetwork() {
        let state = this._network.getState();
        this._panelNetIcon.icon_name = Widgets.resolveIcon(state.panelIcon);

        if (state.wifiAvailable) {
            this._wifiTile.setSplitVisible(true);
            this._wifiTile.setIcon(state.wifiIcon);
            if (state.wifiConnected) {
                this._wifiTile.setLabel(state.activeSsid || 'Wi-Fi');
                this._wifiTile.setTooltip(`Wi-Fi: ${state.activeSsid} (${state.activeStrength}%)`);
                this._wifiTile.setActive(true);
            } else if (state.wifiConnecting) {
                this._wifiTile.setLabel('Connecting...');
                this._wifiTile.setTooltip('Connecting to Wi-Fi...');
                this._wifiTile.setActive(true);
            } else if (state.wifiEnabled) {
                this._wifiTile.setLabel('Not connected');
                this._wifiTile.setTooltip('Wi-Fi On (Not connected)');
                this._wifiTile.setActive(true);
            } else {
                this._wifiTile.setLabel('Wi-Fi');
                this._wifiTile.setTooltip(state.wifiHardwareEnabled ? 'Wi-Fi Off' : 'Wi-Fi Disabled');
                this._wifiTile.setActive(false);
            }
        }

        if (state.wiredAvailable) {
            if (state.wiredConnected) {
                let speedNote = state.wiredSpeed > 0 ? ` (${state.wiredSpeed} Mbps)` : '';
                this._ethernetTile.setLabel('Ethernet');
                this._ethernetTile.setTooltip(`Ethernet: ${state.wiredName || 'Connected'}${speedNote}`);
                this._ethernetTile.setActive(true);
                this._ethernetTile.setIcon(['xsi-network-wired-symbolic', 'network-wired-symbolic']);
            } else if (state.wiredConnecting) {
                this._ethernetTile.setLabel('Connecting...');
                this._ethernetTile.setTooltip('Connecting Ethernet...');
                this._ethernetTile.setActive(true);
                this._ethernetTile.setIcon(['xsi-network-wired-acquiring-symbolic', 'network-wired-acquiring-symbolic', 'network-wired-symbolic']);
            } else if (state.wiredCarrier) {
                this._ethernetTile.setLabel('Ethernet');
                this._ethernetTile.setTooltip('Ethernet: Disconnected (click to connect)');
                this._ethernetTile.setActive(false);
                this._ethernetTile.setIcon(['xsi-network-wired-disconnected-symbolic', 'network-wired-disconnected-symbolic', 'network-wired-symbolic']);
            } else {
                this._ethernetTile.setLabel('Unplugged');
                this._ethernetTile.setTooltip('Ethernet: Cable unplugged');
                this._ethernetTile.setActive(false);
                this._ethernetTile.setIcon(['xsi-network-wired-disconnected-symbolic', 'network-wired-disconnected-symbolic', 'network-wired-offline-symbolic']);
            }
        }

        this._rebuildTileGrid();
        this._updatePanelTooltip();
    }

    _syncBluetooth() {
        let state = this._bluetooth.getState();
        if (!state.powered) {
            this._btTile.setLabel('Bluetooth');
        } else if (state.connectedCount > 0) {
            this._btTile.setLabel(state.subtitle);
        } else {
            this._btTile.setLabel('Not connected');
        }
        this._btTile.setTooltip(`Bluetooth: ${state.subtitle}`);
        this._btTile.setActive(state.powered);
        this._btTile.setIcon(
            state.powered
                ? ['xsi-bluetooth-active-symbolic', 'bluetooth-active-symbolic']
                : ['xsi-bluetooth-disabled-symbolic', 'bluetooth-disabled-symbolic']
        );
        this._syncPanelVisibility();
    }

    _syncSystemToggles() {
        let nl = this._sysToggles.nightLightEnabled;
        this._nightLightTile.setActive(nl);
        this._nightLightTile.setTooltip(`Night Light: ${nl ? 'On' : 'Off'}`);

        let dark = this._sysToggles.darkModeEnabled;
        this._darkModeTile.setActive(dark);
        this._darkModeTile.setTooltip(`Dark Style: ${dark ? 'On' : 'Off'}`);

        let dnd = this._sysToggles.dndEnabled;
        this._dndTile.setActive(dnd);
        this._dndTile.setTooltip(`Do Not Disturb: ${dnd ? 'On' : 'Off'}`);

        let caf = this._sysToggles.caffeineEnabled;
        this._caffeineTile.setActive(caf);
        this._caffeineTile.setTooltip(`Keep Awake: ${caf ? 'Active' : 'Off'}`);

        this._syncPanelVisibility();
        this._updatePanelTooltip();
    }

    _syncMedia() {
        let state = this.showMediaCard ? this._media.getState() : null;
        if (!state) {
            this._mediaCard.hide();
            return;
        }
        this._mediaTitle.set_text(state.title);
        this._mediaArtist.set_text(state.artist);
        this._mediaPlay.icon.icon_name = Widgets.resolveIcon(
            state.playing
                ? ['xsi-media-playback-pause-symbolic', 'media-playback-pause-symbolic']
                : ['xsi-media-playback-start-symbolic', 'media-playback-start-symbolic']
        );
        this._mediaPrev.btn.reactive = state.canPrev;
        this._mediaPrev.btn.opacity = state.canPrev ? 255 : 100;
        this._mediaNext.btn.reactive = state.canNext;
        this._mediaNext.btn.opacity = state.canNext ? 255 : 100;
        this._mediaCard.show();
    }

    _syncPrinters() {
        let state = this._printers.getState();
        this._panelPrinterIcon.icon_name = Widgets.resolveIcon(state.panelIcon);

        if (state.jobCount > 0) {
            this._printersTile.setLabel(`${state.jobCount} ${state.jobCount === 1 ? 'job' : 'jobs'}`);
            this._printersTile.setTooltip(
                state.warning ? state.warning.message : `Printers: ${state.jobCount} active ${state.jobCount === 1 ? 'job' : 'jobs'}`
            );
            this._printersTile.setActive(true);
            this._printersTile.setIcon(state.panelIcon);
        } else if (state.warning) {
            this._printersTile.setLabel('Printers');
            this._printersTile.setTooltip(state.warning.message);
            this._printersTile.setActive(true);
            this._printersTile.setIcon(state.warning.icon);
        } else {
            this._printersTile.setLabel('Printers');
            this._printersTile.setTooltip(
                state.printerCount > 0
                    ? `Printers (${state.printerCount} ready)`
                    : 'Printers (none configured)'
            );
            this._printersTile.setActive(false);
            this._printersTile.setIcon(['xsi-printer-symbolic', 'xsi-printer', 'printer-symbolic']);
        }

        this._syncPanelVisibility();
        this._updatePanelTooltip();
    }

    _syncConnect() {
        let state = this._connect.getState();
        this._panelConnectIcon.icon_name = Widgets.resolveIcon(state.panelIcon);

        if (state.connectedCount === 1 && state.activeDevice) {
            let d = state.activeDevice;
            let batPart = d.charge >= 0 ? ` (${d.charge}%${d.charging ? ' ⚡' : ''})` : '';
            this._connectTile.setLabel(d.name);
            this._connectTile.setTooltip(`Cinnamon Connect: ${d.name}${batPart}`);
            this._connectTile.setActive(true);
            this._connectTile.setIcon(d.icon);
        } else if (state.connectedCount > 1) {
            this._connectTile.setLabel(`${state.connectedCount} devices`);
            this._connectTile.setTooltip(`Cinnamon Connect: ${state.connectedCount} devices connected`);
            this._connectTile.setActive(true);
            this._connectTile.setIcon(['xsi-phone-apple-iphone-symbolic', 'xsi-phone-apple-iphone', 'phone-symbolic', 'smartphone-symbolic']);
        } else if (state.unpairedCount > 0) {
            this._connectTile.setLabel('Connect');
            this._connectTile.setTooltip(
                `Cinnamon Connect (${state.unpairedCount} ${state.unpairedCount === 1 ? 'device' : 'devices'} available to pair)`
            );
            this._connectTile.setActive(false);
            this._connectTile.setIcon(['xsi-phone-apple-iphone-symbolic', 'xsi-phone-apple-iphone', 'phone-symbolic', 'smartphone-symbolic']);
        } else {
            this._connectTile.setLabel('Connect');
            this._connectTile.setTooltip(
                state.devices.length > 0
                    ? 'Cinnamon Connect (No devices connected)'
                    : 'Cinnamon Connect (No devices found)'
            );
            this._connectTile.setActive(false);
            this._connectTile.setIcon(['xsi-phone-apple-iphone-symbolic', 'xsi-phone-apple-iphone', 'phone-symbolic', 'smartphone-symbolic']);
        }

        this._syncPanelVisibility();
        this._updatePanelTooltip();
    }

    /* ========================================================================
     * EVENTS & LIFECYCLE
     * ======================================================================== */
    _hasCinnamonBluetoothSettings() {
        if (GLib.file_test('/usr/share/cinnamon/cinnamon-settings/modules/cs_bluetooth.py', GLib.FileTest.EXISTS)) {
            return true;
        }
        if (GLib.file_test('/usr/share/cinnamon-settings-modern/main.py', GLib.FileTest.EXISTS)) {
            let csBin = GLib.find_program_in_path('cinnamon-settings');
            if (csBin) {
                try {
                    let [ok, bytes] = GLib.file_get_contents(csBin);
                    if (ok && bytes && ByteArray.toString(bytes).includes('cinnamon-settings-modern')) {
                        return true;
                    }
                } catch (e) {}
            }
        }
        return false;
    }

    _openBluetoothSettings() {
        if (this._hasCinnamonBluetoothSettings()) {
            Util.spawnCommandLine('cinnamon-settings bluetooth');
            return;
        }
        if (GLib.find_program_in_path('blueman-manager')) {
            Util.spawnCommandLine('blueman-manager');
            return;
        }
        Util.spawnCommandLine('cinnamon-settings bluetooth');
    }

    _launchScreenshot() {
        const candidates = [
            ['cinnamon-screenshot', '-i'],
            ['gnome-screenshot', '-i'],
            ['xfce4-screenshooter'],
            ['flameshot', 'gui']
        ];
        for (let cmd of candidates) {
            if (GLib.find_program_in_path(cmd[0])) {
                Util.spawn(cmd);
                return;
            }
        }
        Util.spawnCommandLine('cinnamon-screenshot -i');
    }

    closeQuickSettings(animate = false) {
        if (this.menu && this.menu.isOpen) {
            this.menu.close(animate);
        }
    }

    onResetIconStates() {
        if (this._tray) {
            this._tray.resetIconStates();
        }
    }

    _onPanelEditModeChanged() {
        let editMode = global.settings.get_boolean('panel-edit-mode');
        if (this._qsSlot && !this._qsSlot.is_finalized()) {
            this._qsSlot.reactive = !editMode;
            if (editMode) {
                this._qsSlot.remove_style_class_name('fqs-pressed');
            }
        }
        if (editMode) {
            this.closeQuickSettings(false);
        }
    }

    _onMenuOpenStateChanged(open) {
        if (this._qsSlot && !this._qsSlot.is_finalized()) {
            this._qsSlot.remove_style_class_name('fqs-pressed');
            if (open) {
                this._qsSlot.add_style_class_name('fqs-qs-open');
            } else {
                this._qsSlot.remove_style_class_name('fqs-qs-open');
            }
        }
        if (open) {
            if (this._externalHost) {
                getFluentExternalSlotRegistry().notifyHostMenuOpened(this._externalHost);
            }
            if (this._tray) {
                this._tray.closeOverflowMenu(false);
                this._tray.closeDrivesMenu(false);
            }
            this._brightness.refresh();
            this._keyboard.refresh();
            this._power.refresh();
            this._bluetooth.refresh();
            this._connect.refresh();
            this._accent.refresh();
            this._syncAll();
        } else {
            this._closeSubpage(false);
        }
    }

    _onPanelScroll(event) {
        let dir = event.get_scroll_direction();
        if (dir === Clutter.ScrollDirection.SMOOTH) {
            return Clutter.EVENT_PROPAGATE;
        }
        if (dir === Clutter.ScrollDirection.UP) {
            this._audio.stepVolume(1);
            return Clutter.EVENT_STOP;
        }
        if (dir === Clutter.ScrollDirection.DOWN) {
            this._audio.stepVolume(-1);
            return Clutter.EVENT_STOP;
        }
        return Clutter.EVENT_PROPAGATE;
    }

    _onQsSlotButtonPress(event) {
        if (this._qsTooltip) {
            this._qsTooltip.hide();
        }

        let button = event.get_button();
        if (button === 1) {
            this._qsSlot.add_style_class_name('fqs-pressed');
            if (this._tray) {
                this._tray.closeOverflowMenu(false);
                this._tray.closeDrivesMenu(false);
            }
            this.menu.toggle();
            return Clutter.EVENT_STOP;
        }
        if (button === 2) {
            this._audio.toggleMute();
            return Clutter.EVENT_STOP;
        }
        if (button === 3) {
            if (this._tray) {
                this._tray.prepareContextMenu();
            }
            return Clutter.EVENT_PROPAGATE;
        }
        return Clutter.EVENT_PROPAGATE;
    }

    _onButtonPressEvent(actor, event) {
        return super._onButtonPressEvent(actor, event);
    }

    on_applet_clicked() {
        // Clicks are handled per-slot by the tray icons, chevron, and Quick Settings pill
    }

    on_applet_added_to_panel() {
        this._applyThemeStyle();
        if (this._tray) {
            this._tray.attachToPanel();
            this._tray.refreshIcons();
        }
        if (this._externalHost) {
            getFluentExternalSlotRegistry().notifyHostChanged(this._externalHost);
            getFluentExternalSlotRegistry().emit('hosts-changed');
        }
    }

    on_orientation_changed(orientation) {
        this._orientation = orientation;
        let vertical = this._isVerticalPanel();
        if (this._externalSlot) {
            this._externalSlot.set_vertical(vertical);
            this._externalSlot.x_expand = vertical;
            this._externalSlot.y_expand = !vertical;
        }
        if (this._qsSlot) {
            this._qsSlot.set_vertical(vertical);
        }
        if (this._qsTooltip) {
            this._qsTooltip.orientation = orientation;
        }
        this._panelBox.set_vertical(vertical);
        this._panelBox.style_class = vertical ? 'fqs-panel-box-vertical' : 'fqs-panel-box';
        if (this._tray) {
            this._tray.setOrientation(orientation);
        }
        if (this._externalHost) {
            getFluentExternalSlotRegistry().notifyHostChanged(this._externalHost);
        }
        this._syncBattery();
    }

    on_panel_height_changed() {
        this._updatePanelIconSizes();
        if (this._tray) {
            this._tray.refreshIcons();
        }
        if (this._externalHost) {
            getFluentExternalSlotRegistry().notifyHostChanged(this._externalHost);
        }
    }

    on_panel_icon_size_changed() {
        this._updatePanelIconSizes();
        if (this._tray) {
            this._tray.refreshIcons();
        }
        if (this._externalHost) {
            getFluentExternalSlotRegistry().notifyHostChanged(this._externalHost);
        }
    }

    on_applet_removed_from_panel() {
        this._unregisterExternalSlotHost();
        try {
            Main.keybindingManager.removeXletHotKey(this, 'fluent-tray-and-controls-open');
        } catch (e) {}

        if (this._panelEditModeId) {
            try { global.settings.disconnect(this._panelEditModeId); } catch (e) {}
            this._panelEditModeId = 0;
        }

        if (this._enabledAppletsId) {
            try { global.settings.disconnect(this._enabledAppletsId); } catch (e) {}
            this._enabledAppletsId = 0;
        }

        if (this._contextMenuOpenId && this._applet_context_menu) {
            try { this._applet_context_menu.disconnect(this._contextMenuOpenId); } catch (e) {}
            this._contextMenuOpenId = 0;
        }

        for (let { ctrl, id } of this._ctrlSignals) {
            try { ctrl.disconnect(id); } catch (e) {}
        }
        this._ctrlSignals = [];

        if (this._qsTooltip) {
            try { this._qsTooltip.destroy(); } catch (e) {}
            this._qsTooltip = null;
        }

        if (this._tray) {
            try { this._tray.destroy(); } catch (e) {}
            this._tray = null;
        }

        for (let ctrl of [
            this._audio,
            this._brightness,
            this._keyboard,
            this._power,
            this._network,
            this._bluetooth,
            this._sysToggles,
            this._media,
            this._printers,
            this._connect,
            this._accent
        ]) {
            if (ctrl) {
                try { ctrl.destroy(); } catch (e) {}
            }
        }

        if (this.settings) {
            this.settings.finalize();
        }

        if (this.menu) {
            this.menuManager.removeMenu(this.menu);
            this.menu.destroy();
        }
    }
}

function main(metadata, orientation, panelHeight, instanceId) {
    return new FluentQuickSettingsApplet(metadata, orientation, panelHeight, instanceId);
}
