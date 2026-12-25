const ByteArray = imports.byteArray;
const Cinnamon = imports.gi.Cinnamon;
const CinnamonDesktop = imports.gi.CinnamonDesktop;
const Cvc = imports.gi.Cvc;
const Gio = imports.gi.Gio;
const GLib = imports.gi.GLib;
const GObject = imports.gi.GObject;
const NM = imports.gi.NM;
const UPowerGlib = imports.gi.UPowerGlib;
const Signals = imports.signals;

const GnomeSession = imports.misc.gnomeSession;
const Interfaces = imports.misc.interfaces;
const Util = imports.misc.util;
const Main = imports.ui.main;
const ModalDialog = imports.ui.modalDialog;

let PowerUtils = null;
try {
    PowerUtils = imports.misc.powerUtils;
} catch (e) {
    const UPDeviceKind = UPowerGlib.DeviceKind;
    const UPDeviceLevel = UPowerGlib.DeviceLevel;
    const UPDevice = UPowerGlib.Device;

    PowerUtils = {
        reportsPreciseLevels(batteryLevel) {
            return batteryLevel === UPDeviceLevel.NONE;
        },

        deviceLevelToString(level) {
            switch (level) {
                case UPDeviceLevel.FULL:
                    return 'Battery full';
                case UPDeviceLevel.HIGH:
                    return 'Battery almost full';
                case UPDeviceLevel.NORMAL:
                    return 'Battery good';
                case UPDeviceLevel.LOW:
                    return 'Low battery';
                case UPDeviceLevel.CRITICAL:
                    return 'Critically low battery';
                default:
                    return 'Unknown';
            }
        },

        deviceKindToString(kind) {
            switch (kind) {
                case UPDeviceKind.LINE_POWER:
                    return 'AC adapter';
                case UPDeviceKind.BATTERY:
                    return 'Laptop battery';
                case UPDeviceKind.UPS:
                    return 'UPS';
                case UPDeviceKind.MONITOR:
                    return 'Monitor';
                case UPDeviceKind.MOUSE:
                    return 'Mouse';
                case UPDeviceKind.KEYBOARD:
                    return 'Keyboard';
                case UPDeviceKind.PDA:
                    return 'PDA';
                case UPDeviceKind.PHONE:
                    return 'Cell phone';
                case UPDeviceKind.MEDIA_PLAYER:
                    return 'Media player';
                case UPDeviceKind.TABLET:
                    return 'Tablet';
                case UPDeviceKind.COMPUTER:
                    return 'Computer';
                case UPDeviceKind.GAMING_INPUT:
                    return 'Gaming input';
                case UPDeviceKind.PEN:
                    return 'Pen';
                case UPDeviceKind.TOUCHPAD:
                    return 'Touchpad';
                case UPDeviceKind.MODEM:
                    return 'Modem';
                case UPDeviceKind.NETWORK:
                    return 'Network';
                case UPDeviceKind.HEADSET:
                    return 'Headset';
                case UPDeviceKind.SPEAKERS:
                    return 'Speakers';
                case UPDeviceKind.HEADPHONES:
                    return 'Headphones';
                case UPDeviceKind.VIDEO:
                    return 'Video';
                case UPDeviceKind.OTHER_AUDIO:
                    return 'Audio device';
                case UPDeviceKind.REMOTE_CONTROL:
                    return 'Remote control';
                case UPDeviceKind.PRINTER:
                    return 'Printer';
                case UPDeviceKind.SCANNER:
                    return 'Scanner';
                case UPDeviceKind.CAMERA:
                    return 'Camera';
                case UPDeviceKind.WEARABLE:
                    return 'Wearable';
                case UPDeviceKind.TOY:
                    return 'Toy';
                case UPDeviceKind.BLUETOOTH_GENERIC:
                    return 'Bluetooth device';
                default: {
                    try {
                        let s = UPDevice.kind_to_string(kind).replaceAll('-', ' ');
                        return s ? s.charAt(0).toUpperCase() + s.slice(1) : 'Unknown';
                    } catch (err) {
                        return 'Unknown';
                    }
                }
            }
        },

        deviceKindToIcon(kind, icon) {
            switch (kind) {
                case UPDeviceKind.MONITOR:
                    return 'xsi-video-display';
                case UPDeviceKind.MOUSE:
                    return 'xsi-input-mouse';
                case UPDeviceKind.KEYBOARD:
                    return 'xsi-input-keyboard';
                case UPDeviceKind.PHONE:
                case UPDeviceKind.MEDIA_PLAYER:
                    return 'xsi-phone-apple-iphone';
                case UPDeviceKind.TABLET:
                    return 'xsi-input-tablet';
                case UPDeviceKind.COMPUTER:
                    return 'xsi-computer';
                case UPDeviceKind.GAMING_INPUT:
                    return 'xsi-input-gaming';
                case UPDeviceKind.TOUCHPAD:
                    return 'xsi-input-touchpad';
                case UPDeviceKind.HEADSET:
                    return 'xsi-audio-headset';
                case UPDeviceKind.SPEAKERS:
                    return 'xsi-audio-speakers';
                case UPDeviceKind.HEADPHONES:
                    return 'xsi-audio-headphones';
                case UPDeviceKind.PRINTER:
                    return 'xsi-printer';
                case UPDeviceKind.SCANNER:
                    return 'xsi-scanner';
                case UPDeviceKind.CAMERA:
                    return 'xsi-camera-photo';
                default:
                    return icon || 'xsi-battery-level-100';
            }
        }
    };
}

const INHIBIT_SLEEP_FLAG = 4;
const INHIBIT_IDLE_FLAG = 8;

const MEDIA_PLAYER_2_PATH = '/org/mpris/MediaPlayer2';
const MEDIA_PLAYER_2_NAME = 'org.mpris.MediaPlayer2';
const MEDIA_PLAYER_2_PLAYER_NAME = 'org.mpris.MediaPlayer2.Player';
const MPRIS_NAME_REGEX = /^org\.mpris\.MediaPlayer2\./;

const VOLUME_STEP = 0.05;
const SOUND_SCHEMA = 'org.cinnamon.desktop.sound';
const OVERAMPLIFICATION_KEY = 'allow-amplified-volume';
const COLOR_SCHEMA = 'org.cinnamon.settings-daemon.plugins.color';
const NOTIF_SCHEMA = 'org.cinnamon.desktop.notifications';
const INTERFACE_SCHEMA = 'org.cinnamon.desktop.interface';
const GNOME_INTERFACE_SCHEMA = 'org.gnome.desktop.interface';
const CINNAMON_THEME_SCHEMA = 'org.cinnamon.theme';
const PORTAL_SCHEMA = 'org.x.apps.portal';

const BRIGHTNESS_BUS = 'org.cinnamon.SettingsDaemon.Power.Screen';
var KEYBOARD_BRIGHTNESS_BUS = 'org.cinnamon.SettingsDaemon.Power.Keyboard';
const POWER_BUS = 'org.cinnamon.SettingsDaemon.Power';

const POWER_PROFILE_LABELS = {
    'power-saver': 'Power Saver',
    'balanced': 'Balanced',
    'performance': 'Performance'
};

const POWER_PROFILE_ICONS = {
    'power-saver': ['power-profile-power-saver-symbolic', 'xsi-battery-level-20-symbolic', 'battery-low-symbolic'],
    'balanced': ['power-profile-balanced-symbolic', 'xsi-preferences-system-power-symbolic', 'preferences-system-power-symbolic'],
    'performance': ['power-profile-performance-symbolic', 'xsi-utilities-system-monitor-symbolic', 'utilities-system-monitor-symbolic']
};

const NM80211ApFlags = NM['80211ApFlags'];
const NM80211ApSecurityFlags = NM['80211ApSecurityFlags'];
const NM80211Mode = NM['80211Mode'];

const NMAccessPointSecurity = {
    UNKNOWN: 0,
    NONE: 1,
    WEP: 2,
    WPA_PSK: 3,
    WPA2_PSK: 4,
    WPA_ENT: 5,
    WPA2_ENT: 6,
    SAE: 7,
    OWE: 8
};

function safeGetSettings(schemaId) {
    try {
        let source = Gio.SettingsSchemaSource.get_default();
        if (source && source.lookup(schemaId, true)) {
            return new Gio.Settings({ schema_id: schemaId });
        }
    } catch (e) {
        global.logWarning(`[fluent-tray-and-controls] Failed to open schema ${schemaId}: ${e.message}`);
    }
    return null;
}

function spawnAsyncIO(argv, callback) {
    if (typeof Util.spawnAsyncIO === 'function') {
        return Util.spawnAsyncIO(argv, callback);
    }
    return Util.spawnCommandLineAsyncIO(null, callback, { argv });
}

function themeExists(themeName, subDir) {
    if (!themeName) return false;
    let roots = [
        GLib.build_filenamev([GLib.get_home_dir(), '.themes']),
        GLib.build_filenamev([GLib.get_user_data_dir(), 'themes']),
        '/usr/share/themes',
        '/usr/local/share/themes'
    ];
    for (let root of roots) {
        let path = GLib.build_filenamev([root, themeName, subDir]);
        if (GLib.file_test(path, GLib.FileTest.IS_DIR)) {
            return true;
        }
    }
    return false;
}

/* ============================================================================
 * 1. AUDIO CONTROLLER (Cvc.MixerControl)
 * ============================================================================ */
var AudioController = class AudioController {
    constructor() {
        this._destroyed = false;
        this._output = null;
        this._input = null;
        this._outputSignals = [];
        this._inputSignals = [];
        this._outputs = new Map();
        this._inputs = new Map();
        this._activeOutputId = null;
        this._activeInputId = null;

        this._soundSettings = safeGetSettings(SOUND_SCHEMA);
        this._overAmpId = 0;

        this._control = new Cvc.MixerControl({ name: 'Fluent Quick Settings' });
        this._volumeNorm = this._control.get_vol_max_norm() || 65536;
        this._volumeMax = this._volumeNorm;

        this._controlSignals = [
            this._control.connect('state-changed', () => this._onStateChanged()),
            this._control.connect('output-added', (c, id) => this._onDeviceAdded(id, 'output')),
            this._control.connect('output-removed', (c, id) => this._onDeviceRemoved(id, 'output')),
            this._control.connect('active-output-update', (c, id) => this._onActiveDeviceUpdate(id, 'output')),
            this._control.connect('input-added', (c, id) => this._onDeviceAdded(id, 'input')),
            this._control.connect('input-removed', (c, id) => this._onDeviceRemoved(id, 'input')),
            this._control.connect('active-input-update', (c, id) => this._onActiveDeviceUpdate(id, 'input')),
            this._control.connect('default-sink-changed', () => this._readOutput()),
            this._control.connect('default-source-changed', () => this._readInput())
        ];

        if (this._soundSettings) {
            this._overAmpId = this._soundSettings.connect(`changed::${OVERAMPLIFICATION_KEY}`, () => {
                this._updateOverAmp();
            });
            this._updateOverAmp();
        }

        this._control.open();
    }

    _updateOverAmp() {
        if (!this._soundSettings) return;
        let allow = this._soundSettings.get_boolean(OVERAMPLIFICATION_KEY);
        this._volumeMax = allow ? Math.round(1.5 * this._volumeNorm) : this._volumeNorm;
        this.emit('changed');
    }

    _onStateChanged() {
        if (this._destroyed) return;
        if (this._control.get_state() === Cvc.MixerControlState.READY) {
            this._readOutput();
            this._readInput();
            this.emit('changed');
            this.emit('devices-changed');
        }
    }

    _disconnectStreamSignals(stream, sigIds) {
        if (stream && sigIds.length) {
            for (let id of sigIds) {
                try { stream.disconnect(id); } catch (e) {}
            }
        }
        sigIds.length = 0;
    }

    _readOutput() {
        this._disconnectStreamSignals(this._output, this._outputSignals);
        this._output = this._control.get_default_sink();
        if (this._output) {
            this._outputSignals.push(
                this._output.connect('notify::volume', () => this.emit('changed')),
                this._output.connect('notify::is-muted', () => this.emit('changed'))
            );
        }
        this.emit('changed');
    }

    _readInput() {
        this._disconnectStreamSignals(this._input, this._inputSignals);
        this._input = this._control.get_default_source();
        if (this._input) {
            this._inputSignals.push(
                this._input.connect('notify::volume', () => this.emit('changed')),
                this._input.connect('notify::is-muted', () => this.emit('changed'))
            );
        }
        this.emit('changed');
    }

    _onDeviceAdded(id, type) {
        let device = type === 'output'
            ? this._control.lookup_output_id(id)
            : this._control.lookup_input_id(id);
        if (!device) return;

        let map = type === 'output' ? this._outputs : this._inputs;
        map.set(id, {
            id,
            device,
            description: device.description || 'Audio Device',
            origin: device.origin || ''
        });
        this.emit('devices-changed');
    }

    _onDeviceRemoved(id, type) {
        let map = type === 'output' ? this._outputs : this._inputs;
        map.delete(id);
        this.emit('devices-changed');
    }

    _onActiveDeviceUpdate(id, type) {
        if (type === 'output') {
            this._activeOutputId = id;
            this._readOutput();
        } else {
            this._activeInputId = id;
            this._readInput();
        }
        this.emit('devices-changed');
    }

    getState() {
        let hasOutput = Boolean(this._output);
        let muted = !hasOutput || this._output.is_muted;
        let rawVol = muted ? 0 : this._output.volume;
        let normalized = this._volumeMax > 0 ? Math.min(1, Math.max(0, rawVol / this._volumeMax)) : 0;
        let percent = this._volumeNorm > 0 ? Math.round((rawVol / this._volumeNorm) * 100) : 0;

        let icon;
        if (muted || percent === 0) {
            icon = ['xsi-audio-volume-muted-symbolic', 'xsi-audio-volume-muted', 'audio-volume-muted-symbolic'];
        } else if (percent < 34) {
            icon = ['xsi-audio-volume-low-symbolic', 'xsi-audio-volume-low', 'audio-volume-low-symbolic'];
        } else if (percent < 67) {
            icon = ['xsi-audio-volume-medium-symbolic', 'xsi-audio-volume-medium', 'audio-volume-medium-symbolic'];
        } else {
            icon = ['xsi-audio-volume-high-symbolic', 'xsi-audio-volume-high', 'audio-volume-high-symbolic'];
        }

        let hasInput = Boolean(this._input);
        let inputMuted = !hasInput || this._input.is_muted;
        let inputRaw = inputMuted ? 0 : this._input.volume;
        let inputPercent = this._volumeNorm > 0 ? Math.round((inputRaw / this._volumeNorm) * 100) : 0;

        return {
            ready: hasOutput,
            muted,
            normalized,
            percent,
            icon,
            hasInput,
            inputMuted,
            inputPercent
        };
    }

    getOutputs() {
        return Array.from(this._outputs.values()).map(d => ({
            id: d.id,
            device: d.device,
            description: d.description,
            origin: d.origin,
            active: d.id === this._activeOutputId
        }));
    }

    getInputs() {
        return Array.from(this._inputs.values()).map(d => ({
            id: d.id,
            device: d.device,
            description: d.description,
            origin: d.origin,
            active: d.id === this._activeInputId
        }));
    }

    setVolume(normalized) {
        if (!this._output) return;
        let clamped = Math.max(0, Math.min(1, normalized));
        let vol = Math.round(clamped * this._volumeMax);
        let muted = clamped < 0.005;

        if (muted) {
            vol = 0;
        } else if (Math.abs(vol - this._volumeNorm) < this._volumeNorm * (VOLUME_STEP / 2)) {
            vol = this._volumeNorm;
        }

        this._output.volume = vol;
        this._output.push_volume();
        if (this._output.is_muted !== muted) {
            this._output.change_is_muted(muted);
        }
    }

    stepVolume(direction) {
        if (!this._output) return;
        let current = this._output.is_muted ? 0 : this._output.volume;
        let delta = Math.round(this._volumeNorm * VOLUME_STEP) * direction;
        let next = Math.max(0, Math.min(this._volumeMax, current + delta));

        if (next < 1) {
            this._output.volume = 0;
            if (!this._output.is_muted) this._output.change_is_muted(true);
        } else {
            this._output.volume = next;
            if (this._output.is_muted) this._output.change_is_muted(false);
        }
        this._output.push_volume();
        try { Main.soundManager.play('volume'); } catch (e) {}
    }

    toggleMute() {
        if (!this._output) return;
        this._output.change_is_muted(!this._output.is_muted);
    }

    toggleInputMute() {
        if (!this._input) return;
        this._input.change_is_muted(!this._input.is_muted);
    }

    setOutput(device) {
        if (device && this._control) {
            this._control.change_output(device);
        }
    }

    setInput(device) {
        if (device && this._control) {
            this._control.change_input(device);
        }
    }

    destroy() {
        this._destroyed = true;
        this._disconnectStreamSignals(this._output, this._outputSignals);
        this._disconnectStreamSignals(this._input, this._inputSignals);
        if (this._soundSettings && this._overAmpId) {
            this._soundSettings.disconnect(this._overAmpId);
            this._overAmpId = 0;
        }
        for (let id of this._controlSignals) {
            try { this._control.disconnect(id); } catch (e) {}
        }
        this._controlSignals = [];
        try { this._control.close(); } catch (e) {}
    }
};
Signals.addSignalMethods(AudioController.prototype);

/* ============================================================================
 * 2. BRIGHTNESS CONTROLLER (csd-power Screen & Keyboard Backlight D-Bus,
 *    with automatic ddcutil DDC/CI fallback for external desktop monitors)
 * ============================================================================ */
const DDC_DEBOUNCE_MS = 120;
const DDC_REDETECT_INTERVAL_US = 30 * GLib.USEC_PER_SEC;
const DDC_POST_WRITE_GRACE_US = 2 * GLib.USEC_PER_SEC;

var BrightnessController = class BrightnessController {
    constructor(busName = BRIGHTNESS_BUS, minPercent = 1) {
        this._destroyed = false;
        this._busName = busName;
        this._minPercent = minPercent;
        this._allowDdc = (busName === BRIGHTNESS_BUS);
        this._hasDdcutil = this._allowDdc && Boolean(GLib.find_program_in_path('ddcutil'));

        this._proxy = null;
        this._csdAvailable = false;
        this._available = false;
        this._backend = null; // 'csd' | 'ddcutil' | null
        this._percentage = 0;
        this._step = 5;
        this._savedPercentage = null;
        this._changedSigId = 0;
        this._ownerSigId = 0;

        // DDC/CI state (used automatically when csd-power has no screen backlight)
        this._ddcDisplays = []; // [{ bus, name, max, percentage }]
        this._ddcDetected = false;
        this._ddcDetecting = false;
        this._ddcLastDetectTime = 0;
        this._ddcBusy = false;
        this._ddcPendingPct = null;
        this._ddcLastWrittenPct = null;
        this._ddcLastWriteTime = 0;
        this._ddcDebounceId = 0;
        this._ddcActiveProc = null;

        this._initTimeoutId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 400, () => {
            this._initTimeoutId = 0;
            if (!this._destroyed) {
                Interfaces.getDBusProxyAsync(this._busName, (proxy, error) => {
                    this._onProxyAcquired(proxy, error);
                });
            }
            return GLib.SOURCE_REMOVE;
        });
    }

    _onProxyAcquired(proxy, error) {
        if (this._destroyed) return;
        if (error || !proxy) {
            if (this._hasDdcutil) {
                this._refreshDdc();
            }
            return;
        }

        this._proxy = proxy;
        this._changedSigId = proxy.connectSignal('Changed', () => this.refresh());
        this._ownerSigId = proxy.connect('notify::g-name-owner', () => this.refresh());
        this.refresh();
    }

    refresh() {
        if (this._destroyed) return;

        if (!this._proxy || this._proxy.g_name_owner == null) {
            this._csdAvailable = false;
            if (this._hasDdcutil) {
                this._refreshDdc();
            }
            return;
        }

        this._proxy.GetPercentageRemote((result, error) => {
            if (this._destroyed) return;
            if (error || result == null) {
                this._csdAvailable = false;
                if (this._hasDdcutil) {
                    this._refreshDdc();
                    return;
                }
                if (this._available) {
                    this._available = false;
                    this._backend = null;
                    this.emit('changed');
                }
                return;
            }
            let pct = Array.isArray(result) ? result[0] : result;
            if (typeof pct === 'number' && !isNaN(pct) && pct >= 0) {
                this._csdAvailable = true;
                this._available = true;
                this._backend = 'csd';
                this._percentage = Math.max(0, Math.min(100, Math.round(pct)));
                this.emit('changed');
            }
        });

        try {
            this._proxy.GetStepRemote((stepResult, error) => {
                if (this._destroyed || error || stepResult == null) return;
                let step = Array.isArray(stepResult) ? stepResult[0] : stepResult;
                if (typeof step === 'number' && step > 0 && step <= 100) {
                    this._step = step;
                }
            });
        } catch (e) {}
    }

    // --- DDC/CI (ddcutil) fallback for external desktop monitors ---
    _parseDdcDetect(output) {
        let displays = [];
        let seenBuses = new Set();
        let current = null;

        for (let rawLine of (output || '').split('\n')) {
            let trimmed = rawLine.trim();
            if (!trimmed) continue;

            if (/^Display\s+\d+/i.test(rawLine)) {
                current = { bus: null, name: '', max: 100, percentage: 0 };
                displays.push(current);
                continue;
            }
            if (!/^\s/.test(rawLine)) {
                // Non-indented header such as "Invalid display"
                current = null;
                continue;
            }
            if (!current) continue;

            let busMatch = trimmed.match(/^I2C bus:\s+\/dev\/i2c-(\d+)/i);
            if (busMatch) {
                current.bus = busMatch[1];
                continue;
            }
            let monMatch = trimmed.match(/^Monitor:\s+(.+)/i);
            if (monMatch) {
                current.name = monMatch[1].trim();
            }
        }

        return displays.filter(d => {
            if (!d.bus || seenBuses.has(d.bus)) return false;
            seenBuses.add(d.bus);
            return true;
        });
    }

    _runDdcCommand(argv, callback) {
        if (this._destroyed) return;
        try {
            let proc = spawnAsyncIO(argv, (out, err, exitCode) => {
                if (this._ddcActiveProc === proc) {
                    this._ddcActiveProc = null;
                }
                if (this._destroyed) return;
                callback(out, err, exitCode);
            });
            this._ddcActiveProc = proc;
        } catch (e) {
            callback('', e.message || String(e), -1);
        }
    }

    _refreshDdc() {
        if (this._destroyed || !this._hasDdcutil || this._csdAvailable) return;
        if (this._ddcBusy || this._ddcDetecting || this._ddcPendingPct !== null) return;

        let now = GLib.get_monotonic_time();
        if (this._ddcLastWriteTime > 0 && (now - this._ddcLastWriteTime) < DDC_POST_WRITE_GRACE_US) {
            return;
        }

        if (!this._ddcDetected || (this._ddcDisplays.length === 0 && (now - this._ddcLastDetectTime) >= DDC_REDETECT_INTERVAL_US)) {
            this._detectDdcDisplays();
        } else if (this._ddcDisplays.length > 0) {
            this._readDdcDisplays(this._ddcDisplays.slice());
        }
    }

    _detectDdcDisplays() {
        if (this._destroyed || this._ddcDetecting || this._ddcBusy) return;
        this._ddcDetecting = true;
        this._ddcLastDetectTime = GLib.get_monotonic_time();

        this._runDdcCommand(['ddcutil', 'detect', '--brief'], (out, err, exitCode) => {
            this._ddcDetecting = false;
            if (this._destroyed || this._csdAvailable) return;

            this._ddcDetected = true;
            let found = (exitCode === 0) ? this._parseDdcDetect(out) : [];
            if (found.length === 0) {
                this._ddcDisplays = [];
                if (this._backend === 'ddcutil' && this._available) {
                    this._available = false;
                    this._backend = null;
                    this.emit('changed');
                }
                return;
            }

            this._readDdcDisplays(found, true);
        });
    }

    _readDdcDisplays(candidates, isInitialDetect = false) {
        if (this._destroyed || this._ddcBusy || this._csdAvailable) return;
        this._ddcBusy = true;

        let working = [];
        let idx = 0;

        const next = () => {
            if (this._destroyed || this._csdAvailable) {
                this._ddcBusy = false;
                return;
            }
            if (idx >= candidates.length) {
                this._ddcBusy = false;
                if (isInitialDetect) {
                    this._ddcDisplays = working;
                }
                let activeList = isInitialDetect ? working : this._ddcDisplays;
                if (activeList.length > 0) {
                    this._available = true;
                    this._backend = 'ddcutil';
                    // Only overwrite displayed percentage if user hasn't started dragging/writing
                    if (this._ddcPendingPct === null) {
                        this._percentage = activeList[0].percentage;
                    }
                    this.emit('changed');
                } else if (this._backend === 'ddcutil' && this._available) {
                    this._available = false;
                    this._backend = null;
                    this.emit('changed');
                }
                if (this._ddcPendingPct !== null) {
                    this._drainDdcWrites();
                }
                return;
            }

            let disp = candidates[idx++];
            this._runDdcCommand(['ddcutil', '--bus', disp.bus, '--terse', 'getvcp', '10'], (out, err, exitCode) => {
                if (this._destroyed || this._csdAvailable) {
                    this._ddcBusy = false;
                    return;
                }
                if (exitCode === 0 && out) {
                    let match = out.match(/VCP\s+10\s+C\s+(\d+)\s+(\d+)/i);
                    if (match) {
                        let cur = parseInt(match[1], 10);
                        let max = parseInt(match[2], 10);
                        if (!isNaN(cur) && !isNaN(max) && max > 0) {
                            disp.max = max;
                            disp.percentage = Math.max(0, Math.min(100, Math.round((cur / max) * 100)));
                            working.push(disp);
                        }
                    }
                }
                next();
            });
        };

        next();
    }

    _scheduleDdcWrite(pct, immediate = false) {
        this._ddcPendingPct = pct;
        if (this._ddcDebounceId) {
            GLib.source_remove(this._ddcDebounceId);
            this._ddcDebounceId = 0;
        }
        if (immediate) {
            this._drainDdcWrites();
            return;
        }
        this._ddcDebounceId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, DDC_DEBOUNCE_MS, () => {
            this._ddcDebounceId = 0;
            this._drainDdcWrites();
            return GLib.SOURCE_REMOVE;
        });
    }

    _drainDdcWrites() {
        if (this._destroyed || this._csdAvailable || this._ddcBusy || this._ddcPendingPct === null) {
            return;
        }
        if (this._ddcDisplays.length === 0) {
            this._ddcPendingPct = null;
            return;
        }

        let targetPct = this._ddcPendingPct;
        this._ddcPendingPct = null;
        this._ddcLastWrittenPct = targetPct;
        this._ddcLastWriteTime = GLib.get_monotonic_time();
        this._ddcBusy = true;

        let displays = this._ddcDisplays.slice();
        let idx = 0;

        const writeNext = () => {
            if (this._destroyed || this._csdAvailable) {
                this._ddcBusy = false;
                return;
            }
            if (idx >= displays.length) {
                this._ddcBusy = false;
                this._ddcLastWriteTime = GLib.get_monotonic_time();
                if (this._ddcPendingPct !== null && this._ddcPendingPct !== this._ddcLastWrittenPct) {
                    this._drainDdcWrites();
                } else {
                    this._ddcPendingPct = null;
                }
                return;
            }

            let disp = displays[idx++];
            let max = disp.max || 100;
            let rawVal = Math.max(0, Math.min(max, Math.round((targetPct / 100) * max)));
            disp.percentage = targetPct;

            this._runDdcCommand(['ddcutil', '--bus', disp.bus, '--noverify', 'setvcp', '10', String(rawVal)], () => {
                writeNext();
            });
        };

        writeNext();
    }

    flush() {
        if (this._backend === 'ddcutil' && this._ddcPendingPct !== null) {
            if (this._ddcDebounceId) {
                GLib.source_remove(this._ddcDebounceId);
                this._ddcDebounceId = 0;
            }
            this._drainDdcWrites();
        }
    }

    get available() {
        return this._available;
    }

    get backend() {
        return this._backend;
    }

    get percentage() {
        return this._percentage;
    }

    get savedPercentage() {
        return this._savedPercentage;
    }

    setPercentage(pct) {
        if (!this._available) return;
        let clamped = Math.max(this._minPercent, Math.min(100, Math.round(pct)));
        // Snap to hardware backlight step when discrete (e.g. keyboard backlight levels)
        if (this._backend === 'csd' && this._step > 5) {
            clamped = Math.min(100, Math.max(this._minPercent, Math.round(clamped / this._step) * this._step));
        }
        if (clamped > this._minPercent) {
            this._savedPercentage = null;
        }
        this._percentage = clamped;

        if (this._backend === 'csd' && this._proxy) {
            this._proxy.SetPercentageRemote(clamped, () => {});
        } else if (this._backend === 'ddcutil') {
            this._scheduleDdcWrite(clamped, false);
        }
    }

    toggleDim() {
        if (!this._available) return;
        let low = this._minPercent;
        let nextPct;
        if (this._percentage <= low) {
            let fallback = low === 0 ? 100 : 50;
            let restore = (this._savedPercentage !== null && this._savedPercentage > low)
                ? this._savedPercentage
                : fallback;
            this._savedPercentage = null;
            nextPct = restore;
        } else {
            this._savedPercentage = this._percentage;
            nextPct = low;
        }
        this._percentage = nextPct;

        if (this._backend === 'csd' && this._proxy) {
            this._proxy.SetPercentageRemote(nextPct, () => {});
        } else if (this._backend === 'ddcutil') {
            this._scheduleDdcWrite(nextPct, true);
        }
        this.emit('changed');
    }

    destroy() {
        this._destroyed = true;
        if (this._initTimeoutId) {
            GLib.source_remove(this._initTimeoutId);
            this._initTimeoutId = 0;
        }
        if (this._ddcDebounceId) {
            GLib.source_remove(this._ddcDebounceId);
            this._ddcDebounceId = 0;
        }
        if (this._ddcActiveProc && this._ddcActiveProc.cancellable) {
            try { this._ddcActiveProc.cancellable.cancel(); } catch (e) {}
            this._ddcActiveProc = null;
        }
        if (this._proxy) {
            if (this._changedSigId) this._proxy.disconnectSignal(this._changedSigId);
            if (this._ownerSigId) this._proxy.disconnect(this._ownerSigId);
            this._proxy = null;
        }
    }
};
Signals.addSignalMethods(BrightnessController.prototype);

/* ============================================================================
 * 3. POWER, BATTERY & PROFILES CONTROLLER
 * ============================================================================ */
var PowerController = class PowerController {
    constructor() {
        this._destroyed = false;
        this._cancellable = new Gio.Cancellable();
        this._session = new GnomeSession.SessionManager();

        this._powerProxy = null;
        this._powerPropsId = 0;
        this._powerDevicesId = 0;
        this._deviceAliasesId = 0;
        this._watchId = 0;
        this._battery = null;
        this._deviceBatteries = [];
        this._aliases = [];
        try {
            this._aliases = global.settings.get_strv('device-aliases') || [];
            this._deviceAliasesId = global.settings.connect('changed::device-aliases', () => {
                this._aliases = global.settings.get_strv('device-aliases') || [];
                this._refreshDevices();
            });
        } catch (e) {}

        this._profilesProxy = null;
        this._profilesPropsId = 0;
        this._activeProfile = null;
        this._profiles = [];

        this._sleepSubId = Gio.DBus.system.signal_subscribe(
            'org.freedesktop.login1',
            'org.freedesktop.login1.Manager',
            'PrepareForSleep',
            '/org/freedesktop/login1',
            null,
            Gio.DBusSignalFlags.NONE,
            (conn, sender, path, iface, sigName, params) => {
                if (this._destroyed) return;
                let aboutToSuspend = false;
                try {
                    [aboutToSuspend] = params.deep_unpack();
                } catch (e) {}
                if (!aboutToSuspend) {
                    this._refreshDevices();
                }
            }
        );

        this._watchPowerService();
        this._connectPowerProfiles();
    }

    _watchPowerService() {
        this._watchId = Gio.bus_watch_name(
            Gio.BusType.SESSION,
            POWER_BUS,
            0,
            () => {
                if (this._watchId) {
                    Gio.bus_unwatch_name(this._watchId);
                    this._watchId = 0;
                }
                Interfaces.getDBusProxyAsync(POWER_BUS, (proxy, error) => {
                    if (this._destroyed || error || !proxy) return;
                    this._powerProxy = proxy;
                    this._powerPropsId = proxy.connect('g-properties-changed', () => this._refreshDevices());
                    try {
                        this._powerDevicesId = proxy.connectSignal('DevicesChanged', () => this._refreshDevices());
                    } catch (e) {
                        this._powerDevicesId = 0;
                    }
                    this._refreshDevices();
                });
            },
            null
        );
    }

    refresh() {
        this._refreshDevices();
    }

    _resolveDeviceName(deviceId, vendor, model, kind, systemByKind = false) {
        let isSystem = kind === UPowerGlib.DeviceKind.BATTERY || kind === UPowerGlib.DeviceKind.UPS;
        let description = (PowerUtils && typeof PowerUtils.deviceKindToString === 'function')
            ? PowerUtils.deviceKindToString(kind)
            : 'Device';

        if (((vendor && vendor.trim()) || (model && model.trim())) && !(systemByKind && isSystem)) {
            description = [vendor, model].filter(s => s && s.trim()).join(' ').trim();
        }

        for (let alias of (this._aliases || [])) {
            try {
                let sepIdx = alias.indexOf(':=');
                if (sepIdx !== -1 && alias.slice(0, sepIdx) === deviceId) {
                    let custom = alias.slice(sepIdx + 2).trim();
                    if (custom) description = custom;
                }
            } catch (e) {}
        }

        return description || 'Device';
    }

    _formatDeviceStatus(name, state, pct, seconds, precise, levelLabel) {
        let valueStr = precise ? `${pct}%` : levelLabel;
        let mins = Math.round((seconds || 0) / 60);
        let h = Math.floor(mins / 60);
        let m = mins % 60;
        let timeStr = mins > 0 ? (h > 0 ? `${h}h ${m}m` : `${m}m`) : '';

        if (state === UPowerGlib.DeviceState.CHARGING) {
            return timeStr
                ? `${name}: Charging (${valueStr}) — ${timeStr} until full`
                : `${name}: Charging (${valueStr})`;
        }
        if (state === UPowerGlib.DeviceState.FULLY_CHARGED) {
            return `${name}: Fully charged (${valueStr})`;
        }
        if (state === UPowerGlib.DeviceState.DISCHARGING) {
            return timeStr
                ? `${name}: ${valueStr} — ${timeStr} remaining`
                : `${name}: ${valueStr}`;
        }
        if (state === UPowerGlib.DeviceState.EMPTY) {
            return `${name}: Empty (${valueStr})`;
        }
        return `${name}: ${valueStr}`;
    }

    _shortLevelLabel(batteryLevel) {
        switch (batteryLevel) {
            case UPowerGlib.DeviceLevel.FULL:
                return 'Full';
            case UPowerGlib.DeviceLevel.HIGH:
                return 'High';
            case UPowerGlib.DeviceLevel.NORMAL:
                return 'Good';
            case UPowerGlib.DeviceLevel.LOW:
                return 'Low';
            case UPowerGlib.DeviceLevel.CRITICAL:
                return 'Crit';
            default:
                return '';
        }
    }

    _refreshDevices() {
        if (this._destroyed || !this._powerProxy) return;

        const readAll = (primaryId) => {
            if (this._destroyed || !this._powerProxy) return;
            this._powerProxy.GetDevicesRemote(this._cancellable, (result, error) => {
                if (this._destroyed || error || !result || !result[0]) return;

                let devices = result[0];
                let primary = null;
                let peripherals = [];

                for (let dev of devices) {
                    let [deviceId, vendor, model, kind, icon, percentage, state, batteryLevel, seconds] = dev;
                    if (kind === UPowerGlib.DeviceKind.LINE_POWER) continue;

                    let pct = Math.round(percentage || 0);
                    let precise = (PowerUtils && typeof PowerUtils.reportsPreciseLevels === 'function')
                        ? PowerUtils.reportsPreciseLevels(batteryLevel)
                        : (batteryLevel === UPowerGlib.DeviceLevel.NONE);

                    // System batteries with UNKNOWN state are empty/absent bays;
                    // Bluetooth/HID peripherals frequently report UNKNOWN state alongside a valid percentage/level.
                    if (state === UPowerGlib.DeviceState.UNKNOWN) {
                        if (kind === UPowerGlib.DeviceKind.BATTERY) continue;
                        let hasCoarse = !precise &&
                            batteryLevel !== UPowerGlib.DeviceLevel.UNKNOWN &&
                            batteryLevel !== UPowerGlib.DeviceLevel.NONE;
                        if (!(precise && pct > 0) && !hasCoarse) continue;
                    }

                    let levelLabel = (!precise && PowerUtils && typeof PowerUtils.deviceLevelToString === 'function')
                        ? PowerUtils.deviceLevelToString(batteryLevel)
                        : `${pct}%`;
                    let shortLabel = precise ? `${pct}%` : (this._shortLevelLabel(batteryLevel) || levelLabel);

                    let isPrimaryCandidate = (kind === UPowerGlib.DeviceKind.BATTERY) &&
                        (primary === null) &&
                        (primaryId === null || primaryId === deviceId);

                    if (isPrimaryCandidate) {
                        primary = {
                            deviceId,
                            name: this._resolveDeviceName(deviceId, vendor, model, kind, true),
                            kind,
                            percentage: pct,
                            state,
                            batteryLevel,
                            precise,
                            shortLabel,
                            icon,
                            seconds,
                            statusText: this._formatBatteryStatus(state, pct, seconds)
                        };
                        continue;
                    }

                    let name = this._resolveDeviceName(deviceId, vendor, model, kind, false);
                    let resolvedKindIcon = (PowerUtils && typeof PowerUtils.deviceKindToIcon === 'function')
                        ? PowerUtils.deviceKindToIcon(kind, icon)
                        : icon;
                    let useGIcon = Boolean(icon && resolvedKindIcon === icon);

                    peripherals.push({
                        deviceId,
                        name,
                        kind,
                        percentage: pct,
                        state,
                        batteryLevel,
                        precise,
                        shortLabel,
                        icon: useGIcon ? icon : null,
                        iconName: useGIcon ? null : (resolvedKindIcon || 'battery-symbolic'),
                        seconds,
                        statusText: this._formatDeviceStatus(name, state, pct, seconds, precise, levelLabel)
                    });
                }

                // Fallback: if primaryId didn't match any entry, promote the first BATTERY device
                if (!primary) {
                    let batIdx = peripherals.findIndex(d => d.kind === UPowerGlib.DeviceKind.BATTERY);
                    if (batIdx !== -1) {
                        let [promoted] = peripherals.splice(batIdx, 1);
                        primary = {
                            deviceId: promoted.deviceId,
                            name: promoted.name,
                            kind: promoted.kind,
                            percentage: promoted.percentage,
                            state: promoted.state,
                            batteryLevel: promoted.batteryLevel,
                            precise: promoted.precise,
                            shortLabel: promoted.shortLabel,
                            icon: promoted.icon,
                            seconds: promoted.seconds,
                            statusText: this._formatBatteryStatus(promoted.state, promoted.percentage, promoted.seconds)
                        };
                    }
                }

                this._battery = primary;
                this._deviceBatteries = peripherals;
                this.emit('battery-changed');
            });
        };

        if (typeof this._powerProxy.GetPrimaryDeviceRemote === 'function') {
            this._powerProxy.GetPrimaryDeviceRemote(this._cancellable, (device, error) => {
                if (this._destroyed) return;
                let primaryId = null;
                if (!error && device) {
                    let entry = (device.length === 1 && Array.isArray(device[0])) ? device[0] : device;
                    if (entry && entry.length > 0) {
                        primaryId = entry[0];
                    }
                }
                readAll(primaryId);
            });
        } else {
            readAll(null);
        }
    }

    _formatBatteryStatus(state, pct, seconds) {
        let mins = Math.round((seconds || 0) / 60);
        let h = Math.floor(mins / 60);
        let m = mins % 60;
        let timeStr = mins > 0 ? (h > 0 ? `${h}h ${m}m` : `${m}m`) : '';

        if (state === UPowerGlib.DeviceState.CHARGING) {
            return timeStr ? `Charging (${pct}%) — ${timeStr} until full` : `Charging (${pct}%)`;
        }
        if (state === UPowerGlib.DeviceState.FULLY_CHARGED) {
            return `Fully charged (${pct}%)`;
        }
        if (state === UPowerGlib.DeviceState.DISCHARGING) {
            return timeStr ? `Battery (${pct}%) — ${timeStr} remaining` : `On battery (${pct}%)`;
        }
        return `Battery (${pct}%)`;
    }

    get battery() {
        return this._battery;
    }

    get deviceBatteries() {
        return this._deviceBatteries;
    }

    _connectPowerProfiles() {
        const candidates = [
            ['net.hadess.PowerProfiles', '/net/hadess/PowerProfiles'],
            ['org.freedesktop.UPower.PowerProfiles', '/org/freedesktop/UPower/PowerProfiles']
        ];

        const tryNext = () => {
            if (this._destroyed) return;
            const candidate = candidates.shift();
            if (!candidate) return;

            const [name, path] = candidate;
            const Iface = `<node>
                <interface name="${name}">
                    <property name="ActiveProfile" type="s" access="readwrite" />
                    <property name="Profiles" type="aa{sv}" access="read" />
                </interface>
            </node>`;
            const ProxyClass = Gio.DBusProxy.makeProxyWrapper(Iface);

            new ProxyClass(Gio.DBus.system, name, path, (proxy, error) => {
                if (this._destroyed || this._cancellable.is_cancelled()) return;
                if (error || !proxy || !proxy.Profiles || proxy.Profiles.length === 0) {
                    tryNext();
                    return;
                }

                this._profilesProxy = proxy;
                this._readProfilesFromProxy();

                this._profilesPropsId = proxy.connect('g-properties-changed', () => {
                    this._readProfilesFromProxy();
                });
            }, this._cancellable);
        };

        tryNext();
    }

    _readProfilesFromProxy() {
        if (!this._profilesProxy) return;
        this._activeProfile = this._profilesProxy.ActiveProfile || null;
        let raw = this._profilesProxy.Profiles || [];
        this._profiles = raw.map(entry => {
            let id = entry.Profile ? entry.Profile.unpack() : '';
            return {
                id,
                label: POWER_PROFILE_LABELS[id] || id,
                icon: POWER_PROFILE_ICONS[id] || POWER_PROFILE_ICONS['balanced'],
                active: id === this._activeProfile
            };
        }).filter(p => p.id.length > 0);
        this.emit('profiles-changed');
    }

    get profilesAvailable() {
        return this._profiles.length > 0;
    }

    get activeProfile() {
        return this._activeProfile;
    }

    get activeProfileLabel() {
        return POWER_PROFILE_LABELS[this._activeProfile] || this._activeProfile || 'Balanced';
    }

    get activeProfileIcon() {
        return POWER_PROFILE_ICONS[this._activeProfile] || POWER_PROFILE_ICONS['balanced'];
    }

    getProfiles() {
        return this._profiles;
    }

    setProfile(profileId) {
        if (!this._profilesProxy || !profileId) return;
        try {
            this._profilesProxy.ActiveProfile = profileId;
            this._activeProfile = profileId;
            this._readProfilesFromProxy();
        } catch (e) {
            global.logError(`[fluent-tray-and-controls] Failed to set power profile: ${e.message}`);
        }
    }

    cycleProfile() {
        if (this._profiles.length < 2) return;
        let idx = this._profiles.findIndex(p => p.id === this._activeProfile);
        let next = this._profiles[(idx + 1) % this._profiles.length];
        this.setProfile(next.id);
    }

    lockScreen() {
        if (Main.screensaverController && typeof Main.screensaverController.lockScreen === 'function') {
            try {
                Main.screensaverController.lockScreen(true);
                return;
            } catch (e) {}
        }
        Util.spawnCommandLine('cinnamon-screensaver-command --lock');
    }

    logout() {
        try {
            this._session.LogoutRemote(0);
        } catch (e) {
            Util.spawnCommandLine('cinnamon-session-quit --logout');
        }
    }

    _callLogind(method, fallbackCmd) {
        Gio.DBus.system.call(
            'org.freedesktop.login1',
            '/org/freedesktop/login1',
            'org.freedesktop.login1.Manager',
            method,
            new GLib.Variant('(b)', [true]),
            null,
            Gio.DBusCallFlags.NONE,
            -1,
            null,
            (conn, res) => {
                try {
                    conn.call_finish(res);
                } catch (e) {
                    if (fallbackCmd) {
                        Util.spawnCommandLine(fallbackCmd);
                    }
                }
            }
        );
    }

    suspend() {
        this._callLogind('Suspend', 'systemctl suspend');
    }

    restart() {
        try {
            this._session.ShutdownRemote();
        } catch (e) {
            this._callLogind('Reboot', 'systemctl reboot');
        }
    }

    rebootNow() {
        this._callLogind('Reboot', 'systemctl reboot');
    }

    powerOffDialog() {
        try {
            this._session.ShutdownRemote();
        } catch (e) {
            this._callLogind('PowerOff', 'systemctl poweroff');
        }
    }

    destroy() {
        this._destroyed = true;
        this._cancellable.cancel();
        if (this._watchId) {
            Gio.bus_unwatch_name(this._watchId);
            this._watchId = 0;
        }
        if (this._sleepSubId) {
            try { Gio.DBus.system.signal_unsubscribe(this._sleepSubId); } catch (e) {}
            this._sleepSubId = 0;
        }
        if (this._deviceAliasesId) {
            try { global.settings.disconnect(this._deviceAliasesId); } catch (e) {}
            this._deviceAliasesId = 0;
        }
        if (this._powerProxy && this._powerPropsId) {
            this._powerProxy.disconnect(this._powerPropsId);
            this._powerPropsId = 0;
        }
        if (this._powerProxy && this._powerDevicesId) {
            try { this._powerProxy.disconnectSignal(this._powerDevicesId); } catch (e) {}
            this._powerDevicesId = 0;
        }
        if (this._profilesProxy && this._profilesPropsId) {
            this._profilesProxy.disconnect(this._profilesPropsId);
            this._profilesPropsId = 0;
        }
    }
};
Signals.addSignalMethods(PowerController.prototype);

/* ============================================================================
 * 4. NETWORK CONTROLLER (NM.Client — modeled on Cinnamon's network@cinnamon.org)
 * ============================================================================ */
var NetworkController = class NetworkController {
    constructor() {
        this._destroyed = false;
        this._cancellable = new Gio.Cancellable();
        this._client = null;
        this._wifiDevice = null;
        this._wiredDevice = null;
        this._clientSignals = [];
        this._wifiSignals = [];
        this._wiredSignals = [];
        this._lastScanTime = 0;

        NM.Client.new_async(this._cancellable, (obj, res) => {
            if (this._destroyed) return;
            try {
                this._client = NM.Client.new_finish(res);
                this._attachClient();
            } catch (e) {
                if (!e.matches || !e.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED)) {
                    global.logWarning(`[fluent-tray-and-controls] NM init error: ${e.message}`);
                }
            }
        });
    }

    _attachClient() {
        this._clientSignals = [
            this._client.connect('notify::nm-running', () => this.emit('changed')),
            this._client.connect('notify::wireless-enabled', () => this.emit('changed')),
            this._client.connect('notify::wireless-hardware-enabled', () => this.emit('changed')),
            this._client.connect('notify::networking-enabled', () => this.emit('changed')),
            this._client.connect('notify::state', () => this.emit('changed')),
            this._client.connect('notify::active-connections', () => this.emit('changed')),
            this._client.connect('connection-added', () => this.emit('changed')),
            this._client.connect('connection-removed', () => this.emit('changed')),
            this._client.connect('device-added', () => this._discoverDevices()),
            this._client.connect('device-removed', () => this._discoverDevices())
        ];
        this._discoverDevices();
    }

    _clearDeviceSignals(dev, sigs) {
        if (dev && sigs.length) {
            for (let id of sigs) {
                // Must call GObject.Object.prototype.disconnect because NM.Device
                // defines its own disconnect() method (nm_device_disconnect).
                try { GObject.Object.prototype.disconnect.call(dev, id); } catch (e) {}
            }
        }
        sigs.length = 0;
    }

    _discoverDevices() {
        if (!this._client || this._destroyed) return;

        this._clearDeviceSignals(this._wifiDevice, this._wifiSignals);
        this._clearDeviceSignals(this._wiredDevice, this._wiredSignals);
        this._wifiDevice = null;
        this._wiredDevice = null;

        let devices = this._client.get_devices() || [];
        for (let dev of devices) {
            if (dev.state === NM.DeviceState.UNMANAGED) continue;
            let type = dev.get_device_type();
            if (type === NM.DeviceType.WIFI && !this._wifiDevice) {
                this._wifiDevice = dev;
                this._wifiSignals = [
                    dev.connect('state-changed', () => this.emit('changed')),
                    dev.connect('notify::active-access-point', () => this.emit('changed')),
                    dev.connect('access-point-added', () => this.emit('changed')),
                    dev.connect('access-point-removed', () => this.emit('changed'))
                ];
            } else if (type === NM.DeviceType.ETHERNET && !this._wiredDevice) {
                this._wiredDevice = dev;
                this._wiredSignals = [
                    dev.connect('state-changed', () => this.emit('changed')),
                    dev.connect('notify::active-connection', () => this.emit('changed')),
                    dev.connect('notify::carrier', () => this.emit('changed'))
                ];
            }
        }

        this.emit('changed');
    }

    _signalLevel(strength) {
        if (strength > 80) return 'excellent';
        if (strength > 55) return 'good';
        if (strength > 30) return 'ok';
        if (strength > 5) return 'weak';
        return 'none';
    }

    _getApSecurityType(ap) {
        let flags = ap.flags;
        let wpaFlags = ap.wpa_flags;
        let rsnFlags = ap.rsn_flags;

        if (rsnFlags !== NM80211ApSecurityFlags.NONE) {
            if (rsnFlags & NM80211ApSecurityFlags.KEY_MGMT_802_1X)
                return NMAccessPointSecurity.WPA2_ENT;
            if (rsnFlags & NM80211ApSecurityFlags.KEY_MGMT_PSK)
                return NMAccessPointSecurity.WPA2_PSK;
            if (rsnFlags & NM80211ApSecurityFlags.KEY_MGMT_SAE)
                return NMAccessPointSecurity.SAE;
            if (rsnFlags & (NM80211ApSecurityFlags.KEY_MGMT_OWE | NM80211ApSecurityFlags.KEY_MGMT_OWE_TM))
                return NMAccessPointSecurity.OWE;
        } else if (wpaFlags !== NM80211ApSecurityFlags.NONE) {
            if (wpaFlags & NM80211ApSecurityFlags.KEY_MGMT_802_1X)
                return NMAccessPointSecurity.WPA_ENT;
            if (wpaFlags & NM80211ApSecurityFlags.KEY_MGMT_PSK)
                return NMAccessPointSecurity.WPA_PSK;
        } else {
            if (flags & NM80211ApFlags.PRIVACY)
                return NMAccessPointSecurity.WEP;
            return NMAccessPointSecurity.NONE;
        }
        return NMAccessPointSecurity.UNKNOWN;
    }

    _defaultToPrivateConnections() {
        try {
            let perms = this._client.get_permission_result(NM.ClientPermission.SETTINGS_MODIFY_SYSTEM);
            return perms !== NM.ClientPermissionResult.YES;
        } catch (e) {
            return false;
        }
    }

    _createAutomaticConnection(network) {
        let name = network.ssid ? `Auto ${network.ssid}` : 'Auto wireless';
        let connection = new NM.SimpleConnection();
        connection.add_setting(new NM.SettingWireless());

        let settingConn = new NM.SettingConnection({
            id: name,
            autoconnect: true,
            uuid: NM.utils_uuid_generate(),
            type: NM.SETTING_WIRELESS_SETTING_NAME
        });

        if (this._defaultToPrivateConnections()) {
            settingConn.add_permission('user', GLib.get_user_name(), null);
            if (network.secType === NMAccessPointSecurity.WPA2_PSK ||
                network.secType === NMAccessPointSecurity.WPA_PSK ||
                network.secType === NMAccessPointSecurity.SAE) {
                connection.add_setting(new NM.SettingWirelessSecurity({
                    psk_flags: NM.SettingSecretFlags.AGENT_OWNED
                }));
            } else if (network.secType === NMAccessPointSecurity.WEP) {
                connection.add_setting(new NM.SettingWirelessSecurity({
                    wep_key_flags: NM.SettingSecretFlags.AGENT_OWNED
                }));
            }
        }

        connection.add_setting(settingConn);
        return connection;
    }

    getState() {
        let wifiAvailable = Boolean(this._wifiDevice);
        let hwEnabled = Boolean(this._client && this._client.wireless_hardware_enabled);
        let wifiEnabled = Boolean(this._client && this._client.wireless_enabled && hwEnabled);
        let wifiConnected = false;
        let wifiConnecting = false;
        let activeSsid = '';
        let activeStrength = 0;

        if (this._wifiDevice && wifiEnabled) {
            let state = this._wifiDevice.state;
            wifiConnected = state === NM.DeviceState.ACTIVATED;
            wifiConnecting = (
                state === NM.DeviceState.PREPARE ||
                state === NM.DeviceState.CONFIG ||
                state === NM.DeviceState.IP_CONFIG ||
                state === NM.DeviceState.IP_CHECK ||
                state === NM.DeviceState.SECONDARIES ||
                state === NM.DeviceState.NEED_AUTH
            );
            let ap = this._wifiDevice.active_access_point || this._wifiDevice.get_active_access_point();
            if (ap) {
                let ssidBytes = ap.get_ssid();
                if (ssidBytes) {
                    activeSsid = NM.utils_ssid_to_utf8(ssidBytes.get_data()) || '';
                }
                activeStrength = ap.strength || 0;
            }
        }

        let wiredAvailable = Boolean(this._wiredDevice);
        let wiredState = this._wiredDevice ? this._wiredDevice.state : NM.DeviceState.UNKNOWN;
        let wiredConnected = wiredAvailable && wiredState === NM.DeviceState.ACTIVATED;
        let wiredConnecting = wiredAvailable && (
            wiredState === NM.DeviceState.PREPARE ||
            wiredState === NM.DeviceState.CONFIG ||
            wiredState === NM.DeviceState.IP_CONFIG ||
            wiredState === NM.DeviceState.IP_CHECK ||
            wiredState === NM.DeviceState.SECONDARIES
        );
        let wiredCarrier = Boolean(this._wiredDevice && this._wiredDevice.carrier);
        let wiredSpeed = (this._wiredDevice && wiredConnected) ? (this._wiredDevice.speed || 0) : 0;
        let wiredName = '';
        if (this._wiredDevice && this._wiredDevice.active_connection) {
            wiredName = this._wiredDevice.active_connection.get_id() || '';
        }

        let wifiIcon;
        if (wifiConnected) {
            let lvl = this._signalLevel(activeStrength);
            wifiIcon = [
                `xsi-network-wireless-signal-${lvl}-symbolic`,
                `xsi-network-wireless-signal-${lvl}`,
                `network-wireless-signal-${lvl}-symbolic`
            ];
        } else if (wifiConnecting) {
            wifiIcon = ['xsi-network-wireless-acquiring-symbolic', 'network-wireless-acquiring-symbolic', 'network-wireless-signal-none-symbolic'];
        } else if (wifiEnabled) {
            wifiIcon = ['xsi-network-wireless-signal-none-symbolic', 'network-wireless-signal-none-symbolic'];
        } else {
            wifiIcon = ['xsi-network-wireless-offline-symbolic', 'network-wireless-offline-symbolic'];
        }

        let panelIcon;
        if (wiredConnected) {
            panelIcon = ['xsi-network-wired-symbolic', 'xsi-network-wired', 'network-wired-symbolic'];
        } else if (wifiConnected || wifiConnecting) {
            panelIcon = wifiIcon;
        } else {
            panelIcon = ['xsi-network-offline-symbolic', 'xsi-network-offline', 'network-offline-symbolic'];
        }

        return {
            ready: Boolean(this._client),
            wifiAvailable,
            wifiHardwareEnabled: hwEnabled,
            wifiEnabled,
            wifiConnected,
            wifiConnecting,
            activeSsid,
            activeStrength,
            wifiIcon,
            wiredAvailable,
            wiredConnected,
            wiredConnecting,
            wiredCarrier,
            wiredSpeed,
            wiredName,
            panelIcon
        };
    }

    toggleWifi() {
        if (!this._client || !this._wifiDevice) return;
        if (!this._client.wireless_hardware_enabled) return;
        let next = !this._client.wireless_enabled;
        try {
            this._client.wireless_set_enabled(next);
        } catch (e) {
            this._client.wireless_enabled = next;
        }
        if (next) {
            this.requestScan(true);
        }
    }

    toggleWired() {
        if (!this._client || !this._wiredDevice) return;
        let state = this._wiredDevice.state;
        if (state === NM.DeviceState.ACTIVATED ||
            state === NM.DeviceState.PREPARE ||
            state === NM.DeviceState.CONFIG ||
            state === NM.DeviceState.IP_CONFIG ||
            state === NM.DeviceState.IP_CHECK) {
            this._wiredDevice.disconnect_async(null, null);
            return;
        }
        if (!this._wiredDevice.carrier) {
            return;
        }
        let conns = this.getWiredConnections();
        if (conns.length > 0) {
            this.activateWiredConnection(conns[0].connection);
        } else {
            Util.spawnCommandLine('cinnamon-settings network');
        }
    }

    getWiredConnections() {
        if (!this._client || !this._wiredDevice) return [];
        let activeUuid = null;
        if (this._wiredDevice.active_connection) {
            activeUuid = this._wiredDevice.active_connection.get_uuid();
        }
        let allConns = this._client.get_connections() || [];
        let valid = allConns.filter(c => {
            try { return this._wiredDevice.connection_valid(c); } catch (e) { return false; }
        });
        return valid.map(c => {
            let uuid = c.get_uuid();
            return {
                connection: c,
                uuid,
                name: c.get_id() || 'Wired connection',
                active: Boolean(activeUuid && uuid === activeUuid && this._wiredDevice.state === NM.DeviceState.ACTIVATED)
            };
        }).sort((a, b) => {
            if (a.active !== b.active) return a.active ? -1 : 1;
            return a.name.localeCompare(b.name);
        });
    }

    activateWiredConnection(connection) {
        if (!this._client || !this._wiredDevice || !connection) return;
        this._client.activate_connection_async(connection, this._wiredDevice, null, null, (client, res) => {
            try { client.activate_connection_finish(res); } catch (e) {
                global.logWarning(`[fluent-tray-and-controls] Wired activate error: ${e.message}`);
            }
        });
    }

    disconnectWired() {
        if (!this._wiredDevice) return;
        this._wiredDevice.disconnect_async(null, null);
    }

    requestScan(force) {
        if (!this._wifiDevice || !this._client || !this._client.wireless_enabled) return;
        let now = GLib.get_monotonic_time();
        // Throttle scans to at most once every 5s unless forced
        if (!force && (now - this._lastScanTime) < 5 * GLib.USEC_PER_SEC) return;
        this._lastScanTime = now;
        try {
            this._wifiDevice.request_scan_async(null, (dev, res) => {
                try { dev.request_scan_finish(res); } catch (e) {}
                if (!this._destroyed) this.emit('changed');
            });
        } catch (e) {}
    }

    getWifiNetworks() {
        if (!this._wifiDevice || !this._client || !this._client.wireless_enabled) return [];

        let activeAp = this._wifiDevice.active_access_point || this._wifiDevice.get_active_access_point();
        let activeSsid = null;
        if (activeAp && activeAp.get_ssid()) {
            activeSsid = NM.utils_ssid_to_utf8(activeAp.get_ssid().get_data());
        }

        let devState = this._wifiDevice.state;
        let isActivated = devState === NM.DeviceState.ACTIVATED;
        let isActivating = (
            devState === NM.DeviceState.PREPARE ||
            devState === NM.DeviceState.CONFIG ||
            devState === NM.DeviceState.IP_CONFIG ||
            devState === NM.DeviceState.IP_CHECK ||
            devState === NM.DeviceState.SECONDARIES ||
            devState === NM.DeviceState.NEED_AUTH
        );

        // Gather all valid saved connections for this Wi-Fi device (exact pattern from network@cinnamon.org)
        let allConns = this._client.get_connections() || [];
        let validConns = allConns.filter(c => {
            try { return this._wifiDevice.connection_valid(c); } catch (e) { return false; }
        });

        let aps = this._wifiDevice.get_access_points() || [];
        let byKey = new Map();

        for (let ap of aps) {
            let ssidBytes = ap.get_ssid();
            if (!ssidBytes) continue;
            let ssid = NM.utils_ssid_to_utf8(ssidBytes.get_data());
            if (!ssid) continue;

            let secType = this._getApSecurityType(ap);
            let key = `${ssid}\0${ap.mode}\0${secType}`;
            let strength = ap.strength || 0;
            let secure = secType !== NMAccessPointSecurity.NONE && secType !== NMAccessPointSecurity.UNKNOWN;
            let enterprise = secType === NMAccessPointSecurity.WPA_ENT || secType === NMAccessPointSecurity.WPA2_ENT;

            let group = byKey.get(key);
            if (!group) {
                group = {
                    ssid,
                    ssidBytes,
                    mode: ap.mode,
                    secType,
                    secure,
                    enterprise,
                    strength,
                    bestAp: ap,
                    accessPoints: [ap],
                    connections: [],
                    active: ssid === activeSsid && isActivated,
                    connecting: ssid === activeSsid && isActivating
                };
                byKey.set(key, group);
            } else {
                group.accessPoints.push(ap);
                if (strength > group.strength) {
                    group.strength = strength;
                    group.bestAp = ap;
                }
            }

            for (let conn of validConns) {
                try {
                    if (ap.connection_valid(conn) && group.connections.indexOf(conn) === -1) {
                        group.connections.push(conn);
                    }
                } catch (e) {}
            }
        }

        let results = Array.from(byKey.values()).map(g => {
            let lvl = this._signalLevel(g.strength);
            let iconSuffix = g.secure ? `${lvl}-secure` : lvl;
            g.icon = (g.mode === NM80211Mode.ADHOC)
                ? ['xsi-network-workgroup-symbolic', 'xsi-network-workgroup', 'network-workgroup-symbolic']
                : [
                    `xsi-network-wireless-signal-${iconSuffix}-symbolic`,
                    `xsi-network-wireless-signal-${iconSuffix}`,
                    `network-wireless-signal-${lvl}-symbolic`
                ];
            g.saved = g.connections.length > 0;
            return g;
        });

        // Sort: Active first, then connecting, then saved/known networks, then strongest signal
        return results.sort((a, b) => {
            if (a.active !== b.active) return a.active ? -1 : 1;
            if (a.connecting !== b.connecting) return a.connecting ? -1 : 1;
            if (a.saved !== b.saved) return a.saved ? -1 : 1;
            return b.strength - a.strength;
        });
    }

    connectToNetwork(network) {
        if (!this._client || !this._wifiDevice || !network) return;

        if (network.active || network.connecting) {
            this._wifiDevice.disconnect_async(null, null);
            return;
        }

        // Sort candidate APs by strongest signal first
        let sortedAps = network.accessPoints.slice().sort((a, b) => (b.strength || 0) - (a.strength || 0));

        // 1. If a saved connection matches one of this network's APs, activate it directly
        if (network.connections && network.connections.length > 0) {
            let conn = network.connections[0];
            for (let ap of sortedAps) {
                try {
                    if (ap.connection_valid(conn)) {
                        this._client.activate_connection_async(conn, this._wifiDevice, ap.path, null, (client, res) => {
                            try { client.activate_connection_finish(res); } catch (e) {
                                global.logWarning(`[fluent-tray-and-controls] Wi-Fi activate error: ${e.message}`);
                            }
                        });
                        return;
                    }
                } catch (e) {}
            }
        }

        // 2. Enterprise 802.1X networks require full configuration in Network Settings
        if (network.enterprise) {
            Util.spawn(['cinnamon-settings', 'network']);
            return;
        }

        // 3. Create an automatic connection (matches network@cinnamon.org);
        //    NetworkManager will trigger Cinnamon's native passphrase prompt if secured.
        let connection = this._createAutomaticConnection(network);
        let bestAp = sortedAps[0];
        this._client.add_and_activate_connection_async(
            connection,
            this._wifiDevice,
            bestAp.path,
            null,
            (client, res) => {
                try { client.add_and_activate_connection_finish(res); } catch (e) {
                    global.logWarning(`[fluent-tray-and-controls] Wi-Fi add/activate error: ${e.message}`);
                }
            }
        );
    }

    destroy() {
        this._destroyed = true;
        this._cancellable.cancel();
        this._clearDeviceSignals(this._wifiDevice, this._wifiSignals);
        this._clearDeviceSignals(this._wiredDevice, this._wiredSignals);
        if (this._client) {
            for (let id of this._clientSignals) {
                try { GObject.Object.prototype.disconnect.call(this._client, id); } catch (e) {}
            }
        }
        this._clientSignals = [];
    }
};
Signals.addSignalMethods(NetworkController.prototype);

/* ============================================================================
 * 5. BLUETOOTH CONTROLLER (BlueZ D-Bus ObjectManager)
 * ============================================================================ */
var BluetoothController = class BluetoothController {
    constructor() {
        this._destroyed = false;
        this._available = false;
        this._powered = false;
        this._adapterPath = null;
        this._devices = [];
        this._subIds = [];

        this._subscribeSignals();
        this.refresh();
    }

    _subscribeSignals() {
        const bus = Gio.DBus.system;
        const onEvent = () => {
            if (!this._destroyed) this.refresh();
        };

        this._subIds.push(
            bus.signal_subscribe(
                'org.bluez',
                'org.freedesktop.DBus.Properties',
                'PropertiesChanged',
                null,
                null,
                Gio.DBusSignalFlags.NONE,
                onEvent
            ),
            bus.signal_subscribe(
                'org.bluez',
                'org.freedesktop.DBus.ObjectManager',
                'InterfacesAdded',
                null,
                null,
                Gio.DBusSignalFlags.NONE,
                onEvent
            ),
            bus.signal_subscribe(
                'org.bluez',
                'org.freedesktop.DBus.ObjectManager',
                'InterfacesRemoved',
                null,
                null,
                Gio.DBusSignalFlags.NONE,
                onEvent
            )
        );
    }

    refresh() {
        Gio.DBus.system.call(
            'org.bluez',
            '/',
            'org.freedesktop.DBus.ObjectManager',
            'GetManagedObjects',
            null,
            new GLib.VariantType('(a{oa{sa{sv}}})'),
            Gio.DBusCallFlags.NONE,
            2500,
            null,
            (conn, res) => {
                if (this._destroyed) return;
                try {
                    let reply = conn.call_finish(res);
                    let [objects] = reply.deep_unpack();
                    this._parseObjects(objects);
                } catch (e) {
                    this._available = false;
                    this._powered = false;
                    this._adapterPath = null;
                    this._devices = [];
                    this.emit('changed');
                }
            }
        );
    }

    _unpackVal(map, key, fallback) {
        if (!map || map[key] === undefined) return fallback;
        try {
            return map[key].unpack();
        } catch (e) {
            return map[key];
        }
    }

    _parseObjects(objects) {
        let adapterPath = null;
        let powered = false;
        let devices = [];

        for (let [path, ifaces] of Object.entries(objects)) {
            if (ifaces['org.bluez.Adapter1'] && !adapterPath) {
                adapterPath = path;
                powered = Boolean(this._unpackVal(ifaces['org.bluez.Adapter1'], 'Powered', false));
            }
            if (ifaces['org.bluez.Device1']) {
                let d = ifaces['org.bluez.Device1'];
                let paired = Boolean(this._unpackVal(d, 'Paired', false));
                let connected = Boolean(this._unpackVal(d, 'Connected', false));
                if (paired || connected) {
                    let alias = this._unpackVal(d, 'Alias', '');
                    let name = this._unpackVal(d, 'Name', '');
                    let address = this._unpackVal(d, 'Address', '');
                    let icon = this._unpackVal(d, 'Icon', 'bluetooth-active-symbolic');
                    devices.push({
                        path,
                        name: alias || name || address || 'Bluetooth Device',
                        address,
                        icon: [`${icon}-symbolic`, icon, 'bluetooth-active-symbolic'],
                        connected
                    });
                }
            }
        }

        devices.sort((a, b) => {
            if (a.connected !== b.connected) return a.connected ? -1 : 1;
            return a.name.localeCompare(b.name);
        });

        this._available = Boolean(adapterPath);
        this._adapterPath = adapterPath;
        this._powered = powered;
        this._devices = devices;
        this.emit('changed');
    }

    getState() {
        let connected = this._devices.filter(d => d.connected);
        let subtitle = '';
        if (!this._powered) {
            subtitle = 'Off';
        } else if (connected.length === 1) {
            subtitle = connected[0].name;
        } else if (connected.length > 1) {
            subtitle = `${connected.length} connected`;
        } else {
            subtitle = 'On';
        }

        return {
            available: this._available,
            powered: this._powered,
            connectedCount: connected.length,
            subtitle,
            devices: this._devices
        };
    }

    togglePower() {
        if (!this._adapterPath) return;
        let next = !this._powered;
        Gio.DBus.system.call(
            'org.bluez',
            this._adapterPath,
            'org.freedesktop.DBus.Properties',
            'Set',
            new GLib.Variant('(ssv)', ['org.bluez.Adapter1', 'Powered', new GLib.Variant('b', next)]),
            null,
            Gio.DBusCallFlags.NONE,
            3000,
            null,
            (conn, res) => {
                try { conn.call_finish(res); } catch (e) {
                    global.logWarning(`[fluent-tray-and-controls] Bluetooth toggle error: ${e.message}`);
                }
                this.refresh();
            }
        );
    }

    toggleDevice(devicePath, isConnected) {
        if (!devicePath) return;
        let method = isConnected ? 'Disconnect' : 'Connect';
        Gio.DBus.system.call(
            'org.bluez',
            devicePath,
            'org.bluez.Device1',
            method,
            null,
            null,
            Gio.DBusCallFlags.NONE,
            15000,
            null,
            (conn, res) => {
                try { conn.call_finish(res); } catch (e) {
                    global.logWarning(`[fluent-tray-and-controls] Bluetooth ${method} error: ${e.message}`);
                }
                this.refresh();
            }
        );
    }

    destroy() {
        this._destroyed = true;
        for (let id of this._subIds) {
            try { Gio.DBus.system.signal_unsubscribe(id); } catch (e) {}
        }
        this._subIds = [];
    }
};
Signals.addSignalMethods(BluetoothController.prototype);

/* ============================================================================
 * 6. SYSTEM TOGGLES CONTROLLER (Night Light, Dark Mode, DND, Keep Awake)
 * ============================================================================ */
var SystemTogglesController = class SystemTogglesController {
    constructor() {
        this._signals = [];

        this._colorSettings = safeGetSettings(COLOR_SCHEMA);
        this._notifSettings = safeGetSettings(NOTIF_SCHEMA);
        this._interfaceSettings = safeGetSettings(INTERFACE_SCHEMA);
        this._gnomeInterfaceSettings = safeGetSettings(GNOME_INTERFACE_SCHEMA);
        this._cinnamonThemeSettings = safeGetSettings(CINNAMON_THEME_SCHEMA);
        this._portalSettings = safeGetSettings(PORTAL_SCHEMA);

        this._bindSetting(this._colorSettings, 'changed::night-light-enabled');
        this._bindSetting(this._notifSettings, 'changed::display-notifications');
        this._bindSetting(this._interfaceSettings, 'changed::gtk-theme');
        this._bindSetting(this._cinnamonThemeSettings, 'changed::name');
        this._bindSetting(this._portalSettings, 'changed::color-scheme');

        this._destroyed = false;
        this._inhibitCancellable = new Gio.Cancellable();
        this._sessionProxy = null;
        this._inhibitCookie = null;
        this._inhibitPending = false;
        this._inhibitAddedId = 0;
        this._inhibitRemovedId = 0;

        try {
            GnomeSession.SessionManager((proxy, error) => {
                if (this._destroyed || error || !proxy) return;
                this._sessionProxy = proxy;
                this._inhibitAddedId = proxy.connectSignal('InhibitorAdded', () => {
                    if (!this._destroyed) this.emit('changed');
                });
                this._inhibitRemovedId = proxy.connectSignal('InhibitorRemoved', () => {
                    if (!this._destroyed) this.emit('changed');
                });
                this.emit('changed');
            }, this._inhibitCancellable);
        } catch (e) {
            this._sessionProxy = null;
        }
    }

    _bindSetting(settingsObj, signal) {
        if (!settingsObj) return;
        let id = settingsObj.connect(signal, () => this.emit('changed'));
        this._signals.push({ obj: settingsObj, id });
    }

    // --- Night Light ---
    get nightLightAvailable() {
        return Boolean(this._colorSettings);
    }

    get nightLightEnabled() {
        return this._colorSettings ? this._colorSettings.get_boolean('night-light-enabled') : false;
    }

    toggleNightLight() {
        if (!this._colorSettings) return;
        this._colorSettings.set_boolean('night-light-enabled', !this.nightLightEnabled);
    }

    // --- Do Not Disturb ---
    get dndEnabled() {
        return this._notifSettings ? !this._notifSettings.get_boolean('display-notifications') : false;
    }

    toggleDnd() {
        if (!this._notifSettings) return;
        this._notifSettings.set_boolean('display-notifications', this.dndEnabled);
    }

    // --- Keep Awake (Caffeine / Power Inhibitor) ---
    get caffeineAvailable() {
        return Boolean(this._sessionProxy);
    }

    get caffeineEnabled() {
        return this._inhibitCookie !== null;
    }

    toggleCaffeine() {
        if (!this._sessionProxy || this._inhibitPending) return;
        if (this._inhibitCookie !== null) {
            let cookie = this._inhibitCookie;
            this._inhibitCookie = null;
            this._sessionProxy.UninhibitRemote(cookie, () => {
                if (!this._destroyed) this.emit('changed');
            });
            this.emit('changed');
        } else {
            this._inhibitPending = true;
            this._sessionProxy.InhibitRemote(
                'fluent-tray-and-controls@tylerlmelton',
                0,
                'Prevent idle and sleep via Fluent Tray & Controls',
                INHIBIT_IDLE_FLAG | INHIBIT_SLEEP_FLAG,
                (result, error) => {
                    this._inhibitPending = false;
                    let cookie = (!error && result != null)
                        ? (Array.isArray(result) ? result[0] : result)
                        : null;
                    if (this._destroyed) {
                        if (cookie !== null && this._sessionProxy) {
                            try { this._sessionProxy.UninhibitRemote(cookie); } catch (e) {}
                        }
                        return;
                    }
                    if (cookie !== null) {
                        this._inhibitCookie = cookie;
                    }
                    this.emit('changed');
                }
            );
        }
    }

    // --- Dark Style ---
    get darkModeEnabled() {
        if (this._portalSettings) {
            try {
                let scheme = this._portalSettings.get_enum('color-scheme');
                if (scheme === 1) return true;
                if (scheme === 2) return false;
            } catch (e) {}
        }
        let gtk = this._interfaceSettings ? this._interfaceSettings.get_string('gtk-theme') : '';
        return /dark/i.test(gtk);
    }

    _resolveVariantTheme(current, toDark, subDir, customLight, customDark) {
        if (toDark && customDark && customDark.trim()) return customDark.trim();
        if (!toDark && customLight && customLight.trim()) return customLight.trim();
        if (!current) return null;

        let candidates = [];
        const addCandidate = (name) => {
            if (name && name !== current && candidates.indexOf(name) === -1) {
                candidates.push(name);
            }
        };

        if (toDark) {
            // Already a dark variant (but not "Darker" mixed variant)
            if (/(^|[-_\s])dark($|[-_\s])/i.test(current)) return current;

            // 1. Replace "Light" or "Darker" token (middle or end, e.g. Mint-Y-Light-Aqua -> Mint-Y-Dark-Aqua)
            if (/(^|[-_\s])(light|darker)($|[-_\s])/i.test(current)) {
                addCandidate(current.replace(/(^|[-_\s])(light|darker)(?=$|[-_\s])/i, '$1Dark'));
                addCandidate(current.replace(/(^|[-_\s])(light|darker)(?=$|[-_\s])/i, '$1dark'));
            }

            // 2. Append Dark suffix (e.g. Mint-Y -> Mint-Y-Dark, Arc -> Arc-Dark)
            addCandidate(`${current}-Dark`);
            addCandidate(`${current}-dark`);
            addCandidate(`${current} Dark`);

            // 3. Insert -Dark before trailing accent/modifier segments (e.g. Mint-Y-Aqua -> Mint-Y-Dark-Aqua)
            let parts = current.split('-');
            for (let i = parts.length - 1; i >= 1; i--) {
                let insertedCap = parts.slice(0, i).concat(['Dark'], parts.slice(i)).join('-');
                let insertedLow = parts.slice(0, i).concat(['dark'], parts.slice(i)).join('-');
                addCandidate(insertedCap);
                addCandidate(insertedLow);
            }
        } else {
            // 1. Strip Dark/Darker token at end (e.g. Mint-Y-Dark -> Mint-Y)
            addCandidate(current.replace(/[-_\s](dark|darker)$/i, ''));

            // 2. Strip Dark/Darker token in middle (e.g. Mint-Y-Dark-Aqua -> Mint-Y-Aqua)
            addCandidate(current.replace(/([-_\s])(dark|darker)(?=[-_\s])/i, ''));

            // 3. Replace Dark/Darker token with Light (e.g. Fluent-Dark-Compact -> Fluent-Light-Compact)
            if (/(^|[-_\s])(dark|darker)($|[-_\s])/i.test(current)) {
                addCandidate(current.replace(/(^|[-_\s])(dark|darker)(?=$|[-_\s])/i, '$1Light'));
                addCandidate(current.replace(/(^|[-_\s])(dark|darker)(?=$|[-_\s])/i, '$1light'));
            }

            // 4. Append -Light to stripped name
            let strippedEnd = current.replace(/[-_\s](dark|darker)$/i, '');
            let strippedMid = current.replace(/([-_\s])(dark|darker)(?=[-_\s])/i, '');
            for (let base of [strippedEnd, strippedMid]) {
                if (base && base !== current) {
                    addCandidate(`${base}-Light`);
                    addCandidate(`${base}-light`);
                }
            }
        }

        for (let c of candidates) {
            if (themeExists(c, subDir)) return c;
        }
        return null;
    }

    toggleDarkMode(customThemes) {
        let toDark = !this.darkModeEnabled;
        let opts = customThemes || {};

        if (this._portalSettings) {
            try {
                // 1 = prefer-dark, 2 = prefer-light
                this._portalSettings.set_enum('color-scheme', toDark ? 1 : 2);
            } catch (e) {}
        }

        if (this._gnomeInterfaceSettings) {
            try {
                if (this._gnomeInterfaceSettings.settings_schema &&
                    this._gnomeInterfaceSettings.settings_schema.has_key('color-scheme')) {
                    this._gnomeInterfaceSettings.set_string('color-scheme', toDark ? 'prefer-dark' : 'prefer-light');
                }
            } catch (e) {}
        }

        let resolvedGtk = null;
        if (this._interfaceSettings) {
            let currentGtk = this._interfaceSettings.get_string('gtk-theme');
            let nextGtk = this._resolveVariantTheme(
                currentGtk, toDark, 'gtk-3.0', opts.lightGtk, opts.darkGtk
            );
            if (nextGtk && nextGtk !== currentGtk) {
                this._interfaceSettings.set_string('gtk-theme', nextGtk);
                resolvedGtk = nextGtk;
            }
        }

        if (resolvedGtk && this._gnomeInterfaceSettings) {
            try {
                if (this._gnomeInterfaceSettings.settings_schema &&
                    this._gnomeInterfaceSettings.settings_schema.has_key('gtk-theme')) {
                    this._gnomeInterfaceSettings.set_string('gtk-theme', resolvedGtk);
                }
            } catch (e) {}
        }

        if (this._cinnamonThemeSettings) {
            let currentCinn = this._cinnamonThemeSettings.get_string('name');
            let nextCinn = this._resolveVariantTheme(
                currentCinn, toDark, 'cinnamon', opts.lightCinnamon, opts.darkCinnamon
            );
            if (nextCinn && nextCinn !== currentCinn) {
                this._cinnamonThemeSettings.set_string('name', nextCinn);
            }
        }

        this.emit('changed');
    }

    destroy() {
        this._destroyed = true;
        if (this._inhibitCancellable) {
            this._inhibitCancellable.cancel();
            this._inhibitCancellable = null;
        }

        for (let { obj, id } of this._signals) {
            try { obj.disconnect(id); } catch (e) {}
        }
        this._signals = [];

        if (this._sessionProxy) {
            if (this._inhibitCookie !== null) {
                try { this._sessionProxy.UninhibitRemote(this._inhibitCookie); } catch (e) {}
                this._inhibitCookie = null;
            }
            if (this._inhibitAddedId) {
                try { this._sessionProxy.disconnectSignal(this._inhibitAddedId); } catch (e) {}
                this._inhibitAddedId = 0;
            }
            if (this._inhibitRemovedId) {
                try { this._sessionProxy.disconnectSignal(this._inhibitRemovedId); } catch (e) {}
                this._inhibitRemovedId = 0;
            }
            this._sessionProxy = null;
        }
    }
};
Signals.addSignalMethods(SystemTogglesController.prototype);

/* ============================================================================
 * 7. MEDIA CONTROLLER (MPRIS2 via D-Bus Interfaces, matching sound@cinnamon.org)
 * ============================================================================ */
var MediaController = class MediaController {
    constructor() {
        this._destroyed = false;
        this._dbus = null;
        this._ownerChangedId = 0;
        this._players = new Map(); // owner -> entry

        Interfaces.getDBusAsync((proxy, error) => {
            if (this._destroyed || error || !proxy) return;
            this._dbus = proxy;

            this._dbus.ListNamesRemote((result, err) => {
                if (this._destroyed || err || !result || !result[0]) return;
                for (let name of result[0]) {
                    if (MPRIS_NAME_REGEX.test(name)) {
                        this._dbus.GetNameOwnerRemote(name, (ownerRes, ownerErr) => {
                            if (this._destroyed || ownerErr || !ownerRes || !ownerRes[0]) return;
                            this._addPlayer(name, ownerRes[0]);
                        });
                    }
                }
            });

            this._ownerChangedId = this._dbus.connectSignal(
                'NameOwnerChanged',
                (p, sender, [name, oldOwner, newOwner]) => {
                    if (this._destroyed || !MPRIS_NAME_REGEX.test(name)) return;
                    if (newOwner && !oldOwner) {
                        this._addPlayer(name, newOwner);
                    } else if (oldOwner && !newOwner) {
                        this._removePlayer(name, oldOwner);
                    } else if (oldOwner && newOwner) {
                        this._changePlayerOwner(name, oldOwner, newOwner);
                    }
                }
            );
        });
    }

    _isInstance(busName) {
        return busName.split('.').length > 4 ||
            /^org\.mpris\.MediaPlayer2\.vlc-\d+$/.test(busName);
    }

    _unpackValue(val) {
        if (val instanceof GLib.Variant) {
            try { return val.deep_unpack(); } catch (e) { return null; }
        }
        return val;
    }

    _addPlayer(busName, owner) {
        if (!owner || this._destroyed) return;

        let existing = this._players.get(owner);
        if (existing) {
            if (this._isInstance(busName) && !this._isInstance(existing.busName)) {
                existing.busName = busName;
            }
            return;
        }

        let fallbackName = busName.replace(MPRIS_NAME_REGEX, '');
        fallbackName = fallbackName.split('.')[0] || 'Media Player';
        fallbackName = fallbackName.charAt(0).toUpperCase() + fallbackName.slice(1);

        let entry = {
            busName,
            owner,
            mediaServer: null,
            player: null,
            prop: null,
            propSigId: 0,
            ready: false,
            destroyed: false,
            identity: fallbackName,
            playbackStatus: 'Stopped',
            metadata: null,
            canGoNext: false,
            canGoPrevious: false,
            canRaise: false
        };
        this._players.set(owner, entry);

        const onProxy = (field, proxy, error) => {
            if (this._destroyed || entry.destroyed || error || !proxy) return;
            entry[field] = proxy;
            this._checkPlayerReady(entry);
        };

        Interfaces.getDBusProxyWithOwnerAsync(
            MEDIA_PLAYER_2_NAME,
            busName,
            (p, e) => onProxy('mediaServer', p, e)
        );
        Interfaces.getDBusProxyWithOwnerAsync(
            MEDIA_PLAYER_2_PLAYER_NAME,
            busName,
            (p, e) => onProxy('player', p, e)
        );
        Interfaces.getDBusPropertiesAsync(
            busName,
            MEDIA_PLAYER_2_PATH,
            (p, e) => onProxy('prop', p, e)
        );
    }

    _checkPlayerReady(entry) {
        if (entry.ready || entry.destroyed || !entry.mediaServer || !entry.player || !entry.prop) {
            return;
        }

        if (entry.mediaServer.Identity) {
            entry.identity = entry.mediaServer.Identity;
        }
        entry.canRaise = Boolean(entry.mediaServer.CanRaise);
        entry.playbackStatus = entry.player.PlaybackStatus || 'Stopped';
        entry.metadata = entry.player.Metadata || null;
        entry.canGoNext = Boolean(entry.player.CanGoNext);
        entry.canGoPrevious = Boolean(entry.player.CanGoPrevious);

        entry.propSigId = entry.prop.connectSignal(
            'PropertiesChanged',
            (proxy, sender, [iface, props]) => {
                if (this._destroyed || entry.destroyed || !props) return;
                let changed = false;
                if (iface === MEDIA_PLAYER_2_PLAYER_NAME) {
                    if ('PlaybackStatus' in props) {
                        entry.playbackStatus = this._unpackValue(props['PlaybackStatus']) || 'Stopped';
                        changed = true;
                    }
                    if ('Metadata' in props) {
                        entry.metadata = this._unpackValue(props['Metadata']) || null;
                        changed = true;
                    }
                    if ('CanGoNext' in props) {
                        entry.canGoNext = Boolean(this._unpackValue(props['CanGoNext']));
                        changed = true;
                    }
                    if ('CanGoPrevious' in props) {
                        entry.canGoPrevious = Boolean(this._unpackValue(props['CanGoPrevious']));
                        changed = true;
                    }
                } else if (iface === MEDIA_PLAYER_2_NAME) {
                    if ('Identity' in props) {
                        let id = this._unpackValue(props['Identity']);
                        if (id) {
                            entry.identity = id;
                            changed = true;
                        }
                    }
                    if ('CanRaise' in props) {
                        entry.canRaise = Boolean(this._unpackValue(props['CanRaise']));
                        changed = true;
                    }
                }
                if (changed) {
                    this.emit('changed');
                }
            }
        );

        entry.ready = true;
        this.emit('changed');
    }

    _removePlayer(busName, owner) {
        let entry = this._players.get(owner);
        if (!entry || entry.busName !== busName) return;
        entry.destroyed = true;
        if (entry.prop && entry.propSigId) {
            try { entry.prop.disconnectSignal(entry.propSigId); } catch (e) {}
            entry.propSigId = 0;
        }
        this._players.delete(owner);
        this.emit('changed');
    }

    _changePlayerOwner(busName, oldOwner, newOwner) {
        let entry = this._players.get(oldOwner);
        if (!entry || entry.busName !== busName) return;
        this._players.delete(oldOwner);
        entry.owner = newOwner;
        this._players.set(newOwner, entry);
    }

    _getActivePlayer() {
        let playing = null;
        let paused = null;
        for (let entry of this._players.values()) {
            if (!entry.ready || entry.destroyed) continue;
            if (entry.playbackStatus === 'Playing') {
                playing = entry;
                break;
            }
            if (entry.playbackStatus === 'Paused' && !paused) {
                paused = entry;
            }
        }
        return playing || paused;
    }

    _extractTrackInfo(entry) {
        let title = '';
        let artist = '';
        let md = entry.metadata;
        if (md && typeof md === 'object') {
            if (md['xesam:title'] !== undefined) {
                let t = this._unpackValue(md['xesam:title']);
                if (typeof t === 'string') title = t;
            }
            if (md['xesam:artist'] !== undefined) {
                let a = this._unpackValue(md['xesam:artist']);
                if (Array.isArray(a)) {
                    artist = a.filter(Boolean).join(', ');
                } else if (typeof a === 'string') {
                    artist = a;
                }
            }
        }
        return {
            title: title || entry.identity || 'Playing Media',
            artist: artist || entry.identity || ''
        };
    }

    getState() {
        let entry = this._getActivePlayer();
        if (!entry) return null;
        let { title, artist } = this._extractTrackInfo(entry);
        return {
            title,
            artist,
            playing: entry.playbackStatus === 'Playing',
            canNext: entry.canGoNext,
            canPrev: entry.canGoPrevious,
            canRaise: entry.canRaise
        };
    }

    playPause() {
        let entry = this._getActivePlayer();
        if (entry && entry.player) {
            try { entry.player.PlayPauseRemote(() => {}); } catch (e) {}
        }
    }

    next() {
        let entry = this._getActivePlayer();
        if (entry && entry.player) {
            try { entry.player.NextRemote(() => {}); } catch (e) {}
        }
    }

    previous() {
        let entry = this._getActivePlayer();
        if (entry && entry.player) {
            try { entry.player.PreviousRemote(() => {}); } catch (e) {}
        }
    }

    raise() {
        let entry = this._getActivePlayer();
        if (entry && entry.mediaServer && entry.canRaise) {
            try { entry.mediaServer.RaiseRemote(() => {}); } catch (e) {}
        }
    }

    destroy() {
        this._destroyed = true;
        if (this._dbus && this._ownerChangedId) {
            try { this._dbus.disconnectSignal(this._ownerChangedId); } catch (e) {}
            this._ownerChangedId = 0;
        }
        this._dbus = null;
        for (let entry of this._players.values()) {
            entry.destroyed = true;
            if (entry.prop && entry.propSigId) {
                try { entry.prop.disconnectSignal(entry.propSigId); } catch (e) {}
                entry.propSigId = 0;
            }
        }
        this._players.clear();
    }
};
Signals.addSignalMethods(MediaController.prototype);

/* ============================================================================
 * 8. SYSTEM ACCENT COLOR CONTROLLER
 *    Reads the FreeDesktop portal accent color (org.freedesktop.appearance ->
 *    accent-color) with live D-Bus updates, falling back to the active Cinnamon
 *    theme's CSS accent color if the portal is unavailable.
 * ============================================================================ */
var AccentColorController = class AccentColorController {
    constructor(themeProbeFn) {
        this._destroyed = false;
        this._themeProbeFn = themeProbeFn || null;
        this._color = null; // { r, g, b }
        this._portalSubId = 0;
        this._themeSigId = 0;
        this._gtkThemeSigId = 0;
        this._interfaceSettings = safeGetSettings(INTERFACE_SCHEMA);

        this._portalSubId = Gio.DBus.session.signal_subscribe(
            'org.freedesktop.portal.Desktop',
            'org.freedesktop.portal.Settings',
            'SettingChanged',
            '/org/freedesktop/portal/desktop',
            null,
            Gio.DBusSignalFlags.NONE,
            (conn, sender, path, iface, signal, params) => {
                if (this._destroyed) return;
                try {
                    let ns = params.get_child_value(0).get_string()[0];
                    let key = params.get_child_value(1).get_string()[0];
                    if (ns === 'org.freedesktop.appearance' && key === 'accent-color') {
                        let parsed = this._unpackPortalAccent(params.get_child_value(2));
                        if (parsed) {
                            this._setColor(parsed);
                        } else {
                            this._applyThemeFallback();
                        }
                    }
                } catch (e) {}
            }
        );

        if (Main.themeManager) {
            this._themeSigId = Main.themeManager.connect('theme-set', () => {
                if (!this._destroyed) this.refresh();
            });
        }

        if (this._interfaceSettings) {
            this._gtkThemeSigId = this._interfaceSettings.connect('changed::gtk-theme', () => {
                if (!this._destroyed) this.refresh();
            });
        }

        this.refresh();
    }

    _unpackPortalAccent(variant) {
        let cur = variant;
        for (let depth = 0; depth < 6 && cur instanceof GLib.Variant; depth++) {
            let type = cur.get_type_string();
            if (type === '(ddd)') {
                let [r, g, b] = cur.deep_unpack();
                if (r >= 0 && r <= 1 && g >= 0 && g <= 1 && b >= 0 && b <= 1) {
                    return {
                        r: Math.round(r * 255),
                        g: Math.round(g * 255),
                        b: Math.round(b * 255)
                    };
                }
                return null;
            }
            if (type === 'v' || type.startsWith('(')) {
                cur = cur.get_child_value(0);
            } else {
                return null;
            }
        }
        return null;
    }

    _setColor(rgb) {
        if (!rgb) return;
        if (this._color &&
            this._color.r === rgb.r &&
            this._color.g === rgb.g &&
            this._color.b === rgb.b) {
            return;
        }
        this._color = rgb;
        this.emit('changed');
    }

    _applyThemeFallback() {
        if (this._themeProbeFn) {
            try {
                let probed = this._themeProbeFn();
                if (probed) {
                    this._setColor(probed);
                    return;
                }
            } catch (e) {}
        }
        if (!this._color) {
            this._setColor({ r: 53, g: 132, b: 228 });
        }
    }

    refresh() {
        Gio.DBus.session.call(
            'org.freedesktop.portal.Desktop',
            '/org/freedesktop/portal/desktop',
            'org.freedesktop.portal.Settings',
            'Read',
            new GLib.Variant('(ss)', ['org.freedesktop.appearance', 'accent-color']),
            new GLib.VariantType('(v)'),
            Gio.DBusCallFlags.NONE,
            2000,
            null,
            (conn, res) => {
                if (this._destroyed) return;
                try {
                    let reply = conn.call_finish(res);
                    let parsed = this._unpackPortalAccent(reply);
                    if (parsed) {
                        this._setColor(parsed);
                        return;
                    }
                } catch (e) {
                    // Portal unavailable or accent-color unsupported — fall back to Cinnamon theme
                }
                this._applyThemeFallback();
            }
        );
    }

    get color() {
        return this._color;
    }

    destroy() {
        this._destroyed = true;
        if (this._portalSubId) {
            try { Gio.DBus.session.signal_unsubscribe(this._portalSubId); } catch (e) {}
            this._portalSubId = 0;
        }
        if (this._themeSigId && Main.themeManager) {
            try { Main.themeManager.disconnect(this._themeSigId); } catch (e) {}
            this._themeSigId = 0;
        }
        if (this._gtkThemeSigId && this._interfaceSettings) {
            try { this._interfaceSettings.disconnect(this._gtkThemeSigId); } catch (e) {}
            this._gtkThemeSigId = 0;
        }
    }
};
Signals.addSignalMethods(AccentColorController.prototype);

/* ============================================================================
 * 9. PRINTERS CONTROLLER (CUPS D-Bus + lpstat/lp/cancel, matching
 *    Cinnamon's built-in printers@cinnamon.org)
 * ============================================================================ */
const PRINTER_CONFIG_TOOL = 'system-config-printer';

const CONNECT_BUS = 'org.cinnamon.Connect';
const CONNECT_PATH = '/org/cinnamon/Connect';
const CONNECT_SERVICE_IFACE = 'org.cinnamon.Connect.Service';
const CONNECT_DEVICE_IFACE = 'org.cinnamon.Connect.Device';
const PRINTER_STATE_STOPPED = 5;
const JOB_STATE_PROCESSING = 5;
const JOB_STATE_CANCELED = 7;

const PRINTER_STATE_REASON_WARNINGS = {
    'media-empty': 'Out of paper',
    'media-needed': 'Out of paper',
    'media-jam': 'Paper jam',
    'media-low': 'Low on paper',
    'toner-empty': 'Out of toner or ink',
    'toner-low': 'Low toner or ink',
    'marker-supply-empty': 'Out of toner or ink',
    'marker-supply-low': 'Low toner or ink',
    'marker-supply-missing': 'Ink cartridge missing',
    'cover-open': 'Cover open',
    'door-open': 'Cover open',
    'offline': 'Offline',
    'connecting-to-device': 'Connecting...',
    'cups-missing-filter': 'Missing print filter',
    'paused': 'Paused',
    'other': 'Printer error'
};

function _getPrinterWarning(stateReasons) {
    if (!stateReasons || stateReasons === 'none') return null;

    for (let raw of stateReasons.split(',')) {
        let trimmed = raw.trim();
        if (!trimmed || trimmed === 'none') continue;

        let match = trimmed.match(/-(warning|error|report)$/);
        let base = match ? trimmed.slice(0, -match[0].length) : trimmed;
        let suffix = match ? match[1] : 'warning';
        let message = PRINTER_STATE_REASON_WARNINGS[base];
        if (message) {
            let icon = suffix === 'error'
                ? ['xsi-printer-error-symbolic', 'xsi-printer-error', 'printer-error-symbolic']
                : ['xsi-printer-warning-symbolic', 'xsi-printer-warning', 'printer-warning-symbolic'];
            return { message, icon, isError: suffix === 'error' };
        }
    }
    return null;
}

var PrintersController = class PrintersController {
    constructor() {
        this._destroyed = false;
        this._cancellable = new Gio.Cancellable();
        this._printers = new Map();
        this._hasConfigTool = false;
        this._hasPrinterConfig = false;
        this._cupsSubId = 0;

        try {
            this._wallClock = new CinnamonDesktop.WallClock();
        } catch (e) {
            this._wallClock = null;
        }

        // Check if system-config-printer is installed
        if (typeof Cinnamon.find_program_in_path === 'function') {
            Cinnamon.find_program_in_path(PRINTER_CONFIG_TOOL, (path) => {
                if (this._destroyed || this._cancellable.is_cancelled()) return;
                this._hasConfigTool = Boolean(path);
                this.emit('changed');
            });
        } else {
            this._hasConfigTool = Boolean(GLib.find_program_in_path(PRINTER_CONFIG_TOOL));
        }

        // Check org.fedoraproject.Config.Printing D-Bus availability, then subscribe to CUPS
        Gio.DBus.session.call(
            'org.freedesktop.DBus',
            '/org/freedesktop/DBus',
            'org.freedesktop.DBus',
            'ListActivatableNames',
            null,
            null,
            Gio.DBusCallFlags.NONE,
            -1,
            this._cancellable,
            (bus, result) => {
                if (this._destroyed) return;
                try {
                    let [names] = bus.call_finish(result).deep_unpack();
                    this._hasPrinterConfig = names.includes('org.fedoraproject.Config.Printing');
                } catch (e) {
                    if (e.matches && e.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED)) return;
                }

                this._cupsSubId = Gio.DBus.system.signal_subscribe(
                    null,
                    'org.cups.cupsd.Notifier',
                    null,
                    '/org/cups/cupsd/Notifier',
                    null,
                    Gio.DBusSignalFlags.NONE,
                    (conn, sender, path, iface, sigName, params) => {
                        this._onCupsSignal(sigName, params);
                    }
                );

                this.refresh();
            }
        );
    }

    _getOrCreatePrinter(name) {
        let p = this._printers.get(name);
        if (!p) {
            p = {
                name,
                displayName: name.replace(/_/g, ' '),
                uri: '',
                state: 0,
                stateReasons: 'none',
                accepting: true,
                jobs: new Map()
            };
            this._printers.set(name, p);
        }
        return p;
    }

    _runAsyncIO(argv, callback) {
        return spawnAsyncIO(argv, callback);
    }

    refresh() {
        if (this._destroyed) return;
        try {
            this._runAsyncIO(['lpstat', '-e'], (out, err, exitCode) => {
                if (this._destroyed || this._cancellable.is_cancelled()) return;
                if (exitCode === 0 && out) {
                    let seen = new Set();
                    for (let line of out.trim().split('\n')) {
                        let name = line.trim();
                        if (name) {
                            seen.add(name);
                            this._getOrCreatePrinter(name);
                        }
                    }
                    // Drop printers that were deleted while we weren't subscribed
                    for (let existing of Array.from(this._printers.keys())) {
                        if (!seen.has(existing)) {
                            this._printers.delete(existing);
                        }
                    }
                }
                this._bootstrapJobs();
            });
        } catch (e) {
            this.emit('changed');
        }
    }

    _bootstrapJobs() {
        if (this._destroyed) return;
        try {
            this._runAsyncIO(['lpstat', '-o'], (out, err, exitCode) => {
                if (this._destroyed || this._cancellable.is_cancelled()) return;
                if (exitCode === 0 && out && out.trim().length > 0) {
                    for (let line of out.trim().split('\n')) {
                        // Format: "<printer>-<jobId> <user> <size> <date...>"
                        let firstTok = line.trim().split(/\s+/)[0];
                        if (!firstTok) continue;
                        let dashIdx = firstTok.lastIndexOf('-');
                        if (dashIdx <= 0) continue;
                        let printerName = firstTok.slice(0, dashIdx);
                        let jobId = parseInt(firstTok.slice(dashIdx + 1), 10);
                        if (isNaN(jobId)) continue;
                        let printer = this._getOrCreatePrinter(printerName);
                        if (!printer.jobs.has(jobId)) {
                            printer.jobs.set(jobId, {
                                id: jobId,
                                name: `Job #${jobId}`,
                                state: JOB_STATE_PROCESSING,
                                stateReasons: 'none',
                                timeCreated: GLib.DateTime.new_now_local()
                            });
                        }
                    }
                }
                this.emit('changed');
            });
        } catch (e) {
            this.emit('changed');
        }
    }

    _updatePrinterState(printer, uri, state, stateReasons, accepting) {
        if (printer.state === state &&
            printer.stateReasons === stateReasons &&
            printer.accepting === accepting) {
            return false;
        }
        printer.uri = uri || printer.uri;
        printer.state = state;
        printer.stateReasons = stateReasons;
        printer.accepting = accepting;
        return true;
    }

    _onCupsSignal(signalName, params) {
        if (this._destroyed) return;
        let values;
        try {
            values = params.deep_unpack();
        } catch (e) {
            return;
        }

        let changed = false;
        switch (signalName) {
            case 'PrinterAdded':
            case 'PrinterModified':
            case 'PrinterRestarted':
            case 'PrinterStopped':
            case 'PrinterShutdown':
            case 'PrinterStateChanged':
            case 'PrinterFinishingsChanged':
            case 'PrinterMediaChanged': {
                let [, uri, name, state, stateReasons, accepting] = values;
                if (name) {
                    let printer = this._getOrCreatePrinter(name);
                    changed = this._updatePrinterState(printer, uri, state, stateReasons, accepting);
                }
                break;
            }
            case 'PrinterDeleted': {
                let [, , name] = values;
                if (name) changed = this._printers.delete(name);
                break;
            }
            case 'JobCreated':
            case 'JobState':
            case 'JobConfigChanged':
            case 'JobProgress': {
                let [, uri, printerName, pState, pReasons, accepting, jobId, jState, jReasons, jName] = values;
                if (printerName) {
                    let printer = this._getOrCreatePrinter(printerName);
                    if (this._updatePrinterState(printer, uri, pState, pReasons, accepting)) {
                        changed = true;
                    }
                    if (jState >= JOB_STATE_CANCELED) {
                        if (printer.jobs.delete(jobId)) changed = true;
                    } else {
                        let existing = printer.jobs.get(jobId);
                        if (!existing || existing.state !== jState || existing.name !== (jName || '')) {
                            printer.jobs.set(jobId, {
                                id: jobId,
                                name: jName || `Job #${jobId}`,
                                state: jState,
                                stateReasons: jReasons,
                                timeCreated: existing ? existing.timeCreated : GLib.DateTime.new_now_local()
                            });
                            changed = true;
                        }
                    }
                }
                break;
            }
            case 'JobCompleted':
            case 'JobStopped': {
                let [, uri, printerName, pState, pReasons, accepting, jobId] = values;
                if (printerName) {
                    let printer = this._printers.get(printerName);
                    if (printer) {
                        if (this._updatePrinterState(printer, uri, pState, pReasons, accepting)) {
                            changed = true;
                        }
                        if (printer.jobs.delete(jobId)) changed = true;
                    }
                }
                break;
            }
            case 'ServerStarted':
            case 'ServerRestarted':
                this._printers.clear();
                this.refresh();
                changed = true;
                break;
            case 'ServerStopped':
                this._printers.clear();
                changed = true;
                break;
        }

        if (changed) {
            this.emit('changed');
        }
    }

    formatJobTime(dateTime) {
        if (!dateTime) return '';
        try {
            if (this._wallClock) {
                return dateTime.format(this._wallClock.get_default_time_format()) || '';
            }
            return dateTime.format('%H:%M') || '';
        } catch (e) {
            return '';
        }
    }

    getState() {
        let totalJobs = 0;
        let worstWarning = null;
        let hasStopped = false;
        let printers = [];

        for (let [, printer] of this._printers) {
            let warning = _getPrinterWarning(printer.stateReasons);
            let stopped = printer.state === PRINTER_STATE_STOPPED;
            let jobs = Array.from(printer.jobs.values());
            totalJobs += jobs.length;

            if (stopped && !hasStopped) {
                worstWarning = {
                    message: `${printer.displayName}: ${warning ? warning.message : 'Stopped'}`,
                    icon: ['xsi-printer-error-symbolic', 'xsi-printer-error', 'printer-error-symbolic'],
                    isError: true
                };
                hasStopped = true;
            } else if (warning && !hasStopped) {
                if (!worstWarning || warning.isError) {
                    worstWarning = {
                        message: `${printer.displayName}: ${warning.message}`,
                        icon: warning.icon,
                        isError: warning.isError
                    };
                }
            }

            let icon = ['xsi-printer-symbolic', 'xsi-printer', 'printer-symbolic'];
            if (stopped) {
                icon = ['xsi-printer-error-symbolic', 'xsi-printer-error', 'printer-error-symbolic'];
            } else if (warning) {
                icon = warning.icon;
            } else if (jobs.length > 0) {
                icon = ['xsi-printer-printing-symbolic', 'xsi-printer-printing', 'printer-printing-symbolic'];
            }

            printers.push({
                name: printer.name,
                displayName: printer.displayName,
                stopped,
                warning,
                icon,
                jobs: jobs.map(j => ({
                    id: j.id,
                    name: j.name,
                    processing: j.state === JOB_STATE_PROCESSING,
                    timeText: this.formatJobTime(j.timeCreated)
                }))
            });
        }

        let panelIcon = ['xsi-printer-symbolic', 'xsi-printer', 'printer-symbolic'];
        if (worstWarning) {
            panelIcon = worstWarning.icon;
        } else if (totalJobs > 0) {
            panelIcon = ['xsi-printer-printing-symbolic', 'xsi-printer-printing', 'printer-printing-symbolic'];
        }

        return {
            printers,
            printerCount: printers.length,
            jobCount: totalJobs,
            warning: worstWarning,
            panelIcon,
            hasConfigTool: this._hasConfigTool,
            hasPrinterConfig: this._hasPrinterConfig
        };
    }

    _hasModernSettingsApp() {
        if (!GLib.file_test('/usr/share/cinnamon-settings-modern/main.py', GLib.FileTest.EXISTS)) {
            return false;
        }
        let csBin = GLib.find_program_in_path('cinnamon-settings');
        if (!csBin) return false;
        try {
            let [ok, bytes] = GLib.file_get_contents(csBin);
            if (ok && bytes && ByteArray.toString(bytes).includes('cinnamon-settings-modern')) {
                return true;
            }
        } catch (e) {}
        return false;
    }

    openSettings() {
        if (this._hasModernSettingsApp()) {
            Util.spawnCommandLine('cinnamon-settings printers');
        } else if (this._hasConfigTool) {
            Util.spawn([PRINTER_CONFIG_TOOL]);
        } else {
            Util.spawnCommandLine('cinnamon-settings');
        }
    }

    openQueue(printerName) {
        if (this._hasConfigTool && printerName) {
            Util.spawn([PRINTER_CONFIG_TOOL, '--show-jobs', printerName]);
        }
    }

    openProperties(printerName) {
        if (!this._hasPrinterConfig || !printerName) return;
        Gio.DBus.session.call(
            'org.fedoraproject.Config.Printing',
            '/org/fedoraproject/Config/Printing',
            'org.fedoraproject.Config.Printing',
            'PrinterPropertiesDialog',
            new GLib.Variant('(us)', [0, printerName]),
            null,
            Gio.DBusCallFlags.NONE,
            -1,
            null,
            null
        );
    }

    sendJobToFront(printerName, jobId) {
        if (!printerName || jobId == null) return;
        let fullId = `${printerName}-${jobId}`;
        Util.spawn(['lp', '-i', fullId, '-q', '100']);

        let printer = this._printers.get(printerName);
        if (!printer) return;
        let entries = [...printer.jobs.entries()];
        let idx = entries.findIndex(([id]) => id === jobId);
        if (idx < 0) return;

        let targetIdx = (entries.length > 0 && entries[0][1].state === JOB_STATE_PROCESSING) ? 1 : 0;
        if (idx > targetIdx) {
            let [entry] = entries.splice(idx, 1);
            entries.splice(targetIdx, 0, entry);
            printer.jobs = new Map(entries);
            this.emit('changed');
        }
    }

    cancelJob(jobId, jobName) {
        let dialog = new ModalDialog.ConfirmDialog(
            `Do you want to cancel printing of '${jobName}'?`,
            () => { Util.spawn(['cancel', String(jobId)]); }
        );
        dialog.open();
    }

    cancelAllJobs(jobIds) {
        if (!jobIds || jobIds.length === 0) return;
        let dialog = new ModalDialog.ConfirmDialog(
            'Do you really want to cancel all print jobs?',
            () => {
                for (let id of jobIds) {
                    Util.spawn(['cancel', String(id)]);
                }
            }
        );
        dialog.open();
    }

    destroy() {
        this._destroyed = true;
        if (this._cancellable) {
            this._cancellable.cancel();
            this._cancellable = null;
        }
        if (this._cupsSubId) {
            try { Gio.DBus.system.signal_unsubscribe(this._cupsSubId); } catch (e) {}
            this._cupsSubId = 0;
        }
        this._wallClock = null;
        this._printers.clear();
    }
};
Signals.addSignalMethods(PrintersController.prototype);

/* ============================================================================
 * 10. CINNAMON CONNECT CONTROLLER (org.cinnamon.Connect D-Bus ObjectManager)
 *     Strictly gated on active daemon presence (never D-Bus auto-activates).
 * ============================================================================ */
function _connectDeviceIcon(type) {
    switch ((type || '').toLowerCase()) {
        case 'tablet':
            return ['xsi-input-tablet-symbolic', 'xsi-input-tablet', 'tablet-symbolic', 'phone-symbolic'];
        case 'laptop':
        case 'desktop':
            return ['xsi-computer-symbolic', 'xsi-computer', 'computer-symbolic'];
        case 'tv':
            return ['xsi-video-display-symbolic', 'xsi-video-display', 'video-display-symbolic'];
        case 'phone':
        case 'smartphone':
        default:
            return ['xsi-phone-apple-iphone-symbolic', 'xsi-phone-apple-iphone', 'phone-symbolic', 'smartphone-symbolic'];
    }
}

var CinnamonConnectController = class CinnamonConnectController {
    constructor() {
        this._destroyed = false;
        this._available = false;
        this._devices = [];
        this._subIds = [];
        this._cancellable = new Gio.Cancellable();
        this._watchId = 0;

        try {
            this._watchId = Gio.bus_watch_name(
                Gio.BusType.SESSION,
                CONNECT_BUS,
                Gio.BusNameWatcherFlags.NONE,
                () => this._onNameAppeared(),
                () => this._onNameVanished()
            );
        } catch (e) {
            global.logWarning(`[fluent-tray-and-controls] Cinnamon Connect bus watch failed: ${e.message}`);
            this._watchId = 0;
        }
    }

    get available() {
        return this._available;
    }

    _onNameAppeared() {
        if (this._destroyed) return;
        let wasAvailable = this._available;
        this._available = true;
        this._subscribeSignals();
        if (!wasAvailable) {
            this.emit('changed');
        }
        this.refresh();
    }

    _onNameVanished() {
        if (this._destroyed) return;
        this._unsubscribeSignals();
        let hadState = this._available || this._devices.length > 0;
        this._available = false;
        this._devices = [];
        if (hadState) {
            this.emit('changed');
        }
    }

    _subscribeSignals() {
        if (this._subIds.length > 0) return;
        const bus = Gio.DBus.session;
        const onEvent = () => {
            if (!this._destroyed && this._available) {
                this.refresh();
            }
        };

        this._subIds.push(
            bus.signal_subscribe(
                CONNECT_BUS,
                'org.freedesktop.DBus.Properties',
                'PropertiesChanged',
                null,
                CONNECT_DEVICE_IFACE,
                Gio.DBusSignalFlags.NONE,
                onEvent
            ),
            bus.signal_subscribe(
                CONNECT_BUS,
                'org.freedesktop.DBus.ObjectManager',
                'InterfacesAdded',
                CONNECT_PATH,
                null,
                Gio.DBusSignalFlags.NONE,
                onEvent
            ),
            bus.signal_subscribe(
                CONNECT_BUS,
                'org.freedesktop.DBus.ObjectManager',
                'InterfacesRemoved',
                CONNECT_PATH,
                null,
                Gio.DBusSignalFlags.NONE,
                onEvent
            )
        );
    }

    _unsubscribeSignals() {
        for (let id of this._subIds) {
            try { Gio.DBus.session.signal_unsubscribe(id); } catch (e) {}
        }
        this._subIds = [];
    }

    _unpack(props, key, fallback) {
        if (!props || props[key] === undefined) return fallback;
        try {
            return props[key].deep_unpack();
        } catch (e) {
            try {
                return props[key].unpack();
            } catch (_e) {
                return props[key];
            }
        }
    }

    refresh() {
        if (this._destroyed || !this._available) return;

        Gio.DBus.session.call(
            CONNECT_BUS,
            CONNECT_PATH,
            'org.freedesktop.DBus.ObjectManager',
            'GetManagedObjects',
            null,
            new GLib.VariantType('(a{oa{sa{sv}}})'),
            Gio.DBusCallFlags.NO_AUTO_START,
            2500,
            this._cancellable,
            (conn, res) => {
                if (this._destroyed || !this._available) return;
                try {
                    let reply = conn.call_finish(res);
                    let [objects] = reply.deep_unpack();
                    this._parseObjects(objects);
                } catch (e) {
                    if (!this._destroyed && this._available && this._devices.length > 0) {
                        this._devices = [];
                        this.emit('changed');
                    }
                }
            }
        );
    }

    _parseObjects(objects) {
        let devices = [];
        for (let [objPath, ifaces] of Object.entries(objects || {})) {
            if (!ifaces || !ifaces[CONNECT_DEVICE_IFACE]) continue;
            let props = ifaces[CONNECT_DEVICE_IFACE];
            let type = String(this._unpack(props, 'Type', 'phone') || 'phone');
            let chargeVal = this._unpack(props, 'BatteryCharge', -1);
            let charge = (typeof chargeVal === 'number' && chargeVal >= 0) ? Math.round(chargeVal) : -1;

            devices.push({
                objPath,
                id: String(this._unpack(props, 'Id', objPath) || objPath),
                name: String(this._unpack(props, 'Name', 'Unknown Device') || 'Unknown Device'),
                type,
                icon: _connectDeviceIcon(type),
                connected: Boolean(this._unpack(props, 'Connected', false)),
                paired: Boolean(this._unpack(props, 'Paired', false)),
                charge,
                charging: Boolean(this._unpack(props, 'BatteryCharging', false))
            });
        }

        // Sort: connected+paired first, connected+unpaired second, offline last, then alphabetical
        devices.sort((a, b) => {
            let rank = (d) => (d.connected && d.paired) ? 0 : (d.connected ? 1 : 2);
            let ra = rank(a);
            let rb = rank(b);
            if (ra !== rb) return ra - rb;
            return a.name.localeCompare(b.name);
        });

        let prevSig = this._devicesSignature(this._devices);
        let nextSig = this._devicesSignature(devices);
        this._devices = devices;
        if (prevSig !== nextSig) {
            this.emit('changed');
        }
    }

    _devicesSignature(devices) {
        return (devices || []).map(d =>
            `${d.objPath}|${d.id}|${d.name}|${d.type}|${d.connected ? 1 : 0}|${d.paired ? 1 : 0}|${d.charge}|${d.charging ? 1 : 0}`
        ).join('\n');
    }

    getState() {
        let connectedPaired = this._devices.filter(d => d.connected && d.paired);
        let connectedUnpaired = this._devices.filter(d => d.connected && !d.paired);
        let activeDevice = connectedPaired.length > 0 ? connectedPaired[0] : null;
        let panelIcon = activeDevice
            ? activeDevice.icon
            : ['xsi-phone-apple-iphone-symbolic', 'xsi-phone-apple-iphone', 'phone-symbolic', 'smartphone-symbolic'];

        return {
            available: this._available,
            devices: this._devices,
            connectedCount: connectedPaired.length,
            unpairedCount: connectedUnpaired.length,
            activeDevice,
            panelIcon
        };
    }

    _callDeviceMethod(objPath, method, params = null) {
        if (this._destroyed || !this._available || !objPath) return;
        Gio.DBus.session.call(
            CONNECT_BUS,
            objPath,
            CONNECT_DEVICE_IFACE,
            method,
            params,
            null,
            Gio.DBusCallFlags.NO_AUTO_START,
            5000,
            this._cancellable,
            (conn, res) => {
                try { conn.call_finish(res); } catch (e) {
                    global.logWarning(`[fluent-tray-and-controls] Cinnamon Connect ${method} error: ${e.message}`);
                }
            }
        );
    }

    ping(objPath) {
        this._callDeviceMethod(objPath, 'Ping', new GLib.Variant('(s)', ['Hello from Cinnamon!']));
    }

    ring(objPath) {
        this._callDeviceMethod(objPath, 'Ring');
    }

    pair(objPath) {
        this._callDeviceMethod(objPath, 'Pair');
    }

    unpair(objPath) {
        this._callDeviceMethod(objPath, 'Unpair');
    }

    browseFiles(objPath) {
        this._callDeviceMethod(objPath, 'BrowseFiles');
    }

    openSms(objPath) {
        this._callDeviceMethod(objPath, 'OpenSmsWindow');
    }

    sendFile(objPath, deviceName) {
        if (this._destroyed || !this._available || !objPath) return;
        try {
            let proc = Gio.Subprocess.new(
                ['zenity', '--file-selection', '--title', `Send file to ${deviceName || 'Device'}`],
                Gio.SubprocessFlags.STDOUT_PIPE
            );
            proc.communicate_utf8_async(null, null, (p, res) => {
                try {
                    let [, stdout] = p.communicate_utf8_finish(res);
                    let selected = stdout ? stdout.trim() : '';
                    if (p.get_successful() && selected && !this._destroyed && this._available) {
                        this._callDeviceMethod(objPath, 'SendFile', new GLib.Variant('(s)', [selected]));
                    }
                } catch (e) {
                    global.logWarning(`[fluent-tray-and-controls] Cinnamon Connect file picker error: ${e.message}`);
                }
            });
        } catch (e) {
            Main.notify('Cinnamon Connect', 'Install zenity or use Nemo right-click to send files.');
        }
    }

    openSettings() {
        if (this._destroyed || !this._available) return;
        Gio.DBus.session.call(
            CONNECT_BUS,
            CONNECT_PATH,
            CONNECT_SERVICE_IFACE,
            'OpenSettings',
            null,
            null,
            Gio.DBusCallFlags.NO_AUTO_START,
            5000,
            this._cancellable,
            (conn, res) => {
                try { conn.call_finish(res); } catch (e) {
                    global.logWarning(`[fluent-tray-and-controls] Cinnamon Connect OpenSettings error: ${e.message}`);
                }
            }
        );
    }

    destroy() {
        this._destroyed = true;
        if (this._watchId) {
            try { Gio.bus_unwatch_name(this._watchId); } catch (e) {}
            this._watchId = 0;
        }
        if (this._cancellable) {
            this._cancellable.cancel();
            this._cancellable = null;
        }
        this._unsubscribeSignals();
        this._devices = [];
        this._available = false;
    }
};
Signals.addSignalMethods(CinnamonConnectController.prototype);
