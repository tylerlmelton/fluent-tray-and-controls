const Applet = imports.ui.applet;
const Cinnamon = imports.gi.Cinnamon;
let CinnamonMountOperation = null;
try {
    CinnamonMountOperation = imports.ui.cinnamonMountOperation;
} catch (e) {}
const GdkPixbuf = imports.gi.GdkPixbuf;
const Lang = imports.lang;
const St = imports.gi.St;
const Gio = imports.gi.Gio;
const Clutter = imports.gi.Clutter;
const ByteArray = imports.byteArray;
const Main = imports.ui.main;
const Mainloop = imports.mainloop;
const SignalManager = imports.misc.signalManager;
const Gtk = imports.gi.Gtk;
const XApp = imports.gi.XApp;
const GLib = imports.gi.GLib;
const Meta = imports.gi.Meta;
const Pango = imports.gi.Pango;
const Tooltips = imports.ui.tooltips;
const PopupMenu = imports.ui.popupMenu;

const HORIZONTAL_STYLE = 'padding-left: 2px; padding-right: 0; padding-top: 0; padding-bottom: 0';
const VERTICAL_STYLE = 'padding-left: 0; padding-right: 0; padding-top: 2px; padding-bottom: 0';

const GENERIC_PROCESS_NAMES = new Set([
    'sh', 'bash', 'dash', 'zsh', 'fish', 'env',
    'python', 'python2', 'python3', 'node', 'nodejs', 'electron', 'java', 'javaw', 'ruby', 'perl', 'mono', 'dotnet',
    'bwrap', 'xdg-dbus-proxy', 'flatpak', 'flatpak-spawn', 'appimagelauncher', 'xapp-sn-watcher', 'gjs', 'gjs-console'
]);

const GENERIC_ICON_NAMES = new Set([
    'application-x-executable', 'application-default-icon', 'image-missing', 'dialog-information',
    'preferences-system', 'system-run', 'exec', 'unknown'
]);

const LIGHT_ICON_CACHE = new Map();
const LIGHT_ICON_CACHE_MAX = 64;

function resolveFullcolorIconPath(iconName, iconSize) {
    if (!iconName || typeof iconName !== 'string') return null;
    if (iconName.includes('/')) return iconName;
    try {
        let themeInfo = Gtk.IconTheme.get_default().lookup_icon(iconName, iconSize || 24, 0);
        if (themeInfo) return themeInfo.get_filename();
    } catch (e) {}
    return null;
}

function getLightAdaptedIcon(filePath, force = false) {
    if (!filePath || typeof filePath !== 'string') return null;

    let mtime = 0;
    try {
        let info = Gio.File.new_for_path(filePath).query_info(
            'time::modified,time::modified-usec',
            Gio.FileQueryInfoFlags.NONE,
            null
        );
        mtime = info.get_attribute_uint64('time::modified') * 1000000 +
            info.get_attribute_uint32('time::modified-usec');
    } catch (e) {
        return null;
    }

    let cacheKey = `${filePath}@${mtime}@${force ? 'f' : 'a'}`;
    if (LIGHT_ICON_CACHE.has(cacheKey)) {
        return LIGHT_ICON_CACHE.get(cacheKey);
    }

    const storeCache = (val) => {
        if (LIGHT_ICON_CACHE.size >= LIGHT_ICON_CACHE_MAX) {
            let firstKey = LIGHT_ICON_CACHE.keys().next().value;
            LIGHT_ICON_CACHE.delete(firstKey);
        }
        LIGHT_ICON_CACHE.set(cacheKey, val);
        return val;
    };

    try {
        let pb;
        if (/\.svgz?$/i.test(filePath)) {
            pb = GdkPixbuf.Pixbuf.new_from_file_at_scale(filePath, 64, 64, true);
        } else {
            let [format, origW, origH] = GdkPixbuf.Pixbuf.get_file_info(filePath);
            if (!format || origW <= 0 || origH <= 0) return storeCache(null);
            if (origW > 128 || origH > 128) {
                pb = GdkPixbuf.Pixbuf.new_from_file_at_scale(filePath, 64, 64, true);
            } else {
                pb = GdkPixbuf.Pixbuf.new_from_file(filePath);
            }
        }
        if (!pb) return storeCache(null);

        let w = pb.get_width();
        let h = pb.get_height();
        let n = pb.get_n_channels();
        let rs = pb.get_rowstride();
        let hasAlpha = pb.get_has_alpha();
        if (n < 3 || w <= 0 || h <= 0) return storeCache(null);

        let src = pb.get_pixels();

        // Flood-fill from transparent background, stopping at opaque colored pixels.
        // Only neutral pixels reachable from the outside (exposed to the light panel)
        // are inverted; white symbols enclosed inside colored badges (e.g. Insync's
        // white checkmark inside its green circle) stay crisp white.
        let totalPixels = w * h;
        let exposed = new Uint8Array(totalPixels);
        let queue = new Int32Array(totalPixels);
        let qHead = 0;
        let qTail = 0;

        const isColoredBarrier = (x, y) => {
            let idx = y * rs + x * n;
            let a = hasAlpha ? src[idx + 3] : 255;
            if (a < 100) return false;
            let r = src[idx];
            let g = src[idx + 1];
            let b = src[idx + 2];
            return (Math.max(r, g, b) - Math.min(r, g, b)) >= 40;
        };

        for (let y = 0; y < h; y++) {
            let row = y * rs;
            let rowIdx = y * w;
            for (let x = 0; x < w; x++) {
                let a = hasAlpha ? src[row + x * n + 3] : 255;
                if (a < 100 ||
                    ((x === 0 || y === 0 || x === w - 1 || y === h - 1) && !isColoredBarrier(x, y))) {
                    let pIdx = rowIdx + x;
                    exposed[pIdx] = 1;
                    queue[qTail++] = pIdx;
                }
            }
        }

        while (qHead < qTail) {
            let cur = queue[qHead++];
            let cx = cur % w;
            let cy = (cur / w) | 0;

            if (cx > 0) {
                let nIdx = cur - 1;
                if (!exposed[nIdx] && !isColoredBarrier(cx - 1, cy)) {
                    exposed[nIdx] = 1;
                    queue[qTail++] = nIdx;
                }
            }
            if (cx + 1 < w) {
                let nIdx = cur + 1;
                if (!exposed[nIdx] && !isColoredBarrier(cx + 1, cy)) {
                    exposed[nIdx] = 1;
                    queue[qTail++] = nIdx;
                }
            }
            if (cy > 0) {
                let nIdx = cur - w;
                if (!exposed[nIdx] && !isColoredBarrier(cx, cy - 1)) {
                    exposed[nIdx] = 1;
                    queue[qTail++] = nIdx;
                }
            }
            if (cy + 1 < h) {
                let nIdx = cur + w;
                if (!exposed[nIdx] && !isColoredBarrier(cx, cy + 1)) {
                    exposed[nIdx] = 1;
                    queue[qTail++] = nIdx;
                }
            }
        }

        if (!force) {
            let opaque = 0;
            let neutral = 0;
            let brightNeutral = 0;
            let darkNeutral = 0;
            let interiorNeutral = 0;
            let interiorBright = 0;
            let interiorDark = 0;

            for (let y = 0; y < h; y++) {
                let row = y * rs;
                let rowIdx = y * w;
                for (let x = 0; x < w; x++) {
                    let i = row + x * n;
                    let a = hasAlpha ? src[i + 3] : 255;
                    if (a < 40) continue;
                    opaque++;

                    if (!exposed[rowIdx + x]) continue;

                    let r = src[i];
                    let g = src[i + 1];
                    let b = src[i + 2];
                    let mx = Math.max(r, g, b);
                    let mn = Math.min(r, g, b);
                    let sat = mx - mn;
                    let lum = 0.299 * r + 0.587 * g + 0.114 * b;

                    if (sat < 35) {
                        neutral++;
                        if (lum > 185) brightNeutral++;
                        else if (lum < 120) darkNeutral++;

                        let isInterior = (
                            x > 0 && y > 0 && x + 1 < w && y + 1 < h &&
                            (!hasAlpha || (
                                src[(y - 1) * rs + x * n + 3] >= 128 &&
                                src[(y + 1) * rs + x * n + 3] >= 128 &&
                                src[row + (x - 1) * n + 3] >= 128 &&
                                src[row + (x + 1) * n + 3] >= 128
                            ))
                        );
                        if (isInterior) {
                            interiorNeutral++;
                            if (lum > 185) interiorBright++;
                            else if (lum < 120) interiorDark++;
                        }
                    }
                }
            }

            // Auto-invert icons whose exposed neutral body is predominantly bright/white
            // (including outlined white icons like Dropbox and Insync, where interior pixels
            // are bright white even when the 1px outer silhouette border is gray) while
            // skipping full-color icons (like Signal) and already-dark light-mode icons.
            let isBrightOverall = neutral > 0 &&
                (brightNeutral / neutral >= 0.50) &&
                (brightNeutral > darkNeutral);
            let isBrightInterior = interiorNeutral >= 12 &&
                (interiorBright / interiorNeutral >= 0.60) &&
                (interiorBright > interiorDark);

            if (opaque === 0 ||
                neutral / opaque < 0.40 ||
                (!isBrightOverall && !isBrightInterior)) {
                return storeCache(null);
            }
        }

        let dst = new Uint8Array(src);
        for (let y = 0; y < h; y++) {
            let row = y * rs;
            let rowIdx = y * w;
            for (let x = 0; x < w; x++) {
                if (!exposed[rowIdx + x]) continue;

                let i = row + x * n;
                let a = hasAlpha ? dst[i + 3] : 255;
                if (a === 0) continue;

                let r = dst[i];
                let g = dst[i + 1];
                let b = dst[i + 2];
                let mx = Math.max(r, g, b);
                let mn = Math.min(r, g, b);
                let sat = mx - mn;
                let lum = 0.299 * r + 0.587 * g + 0.114 * b;

                if (sat < 45) {
                    let satFactor = Math.max(0, Math.min(1, (45 - sat) / 25));
                    let inverted = 36 + (255 - lum) * ((242 - 36) / 255);
                    dst[i] = Math.round(r * (1 - satFactor) + inverted * satFactor);
                    dst[i + 1] = Math.round(g * (1 - satFactor) + inverted * satFactor);
                    dst[i + 2] = Math.round(b * (1 - satFactor) + inverted * satFactor);
                }
            }
        }

        let outPb = GdkPixbuf.Pixbuf.new_from_bytes(
            GLib.Bytes.new(dst),
            pb.get_colorspace(),
            hasAlpha,
            pb.get_bits_per_sample(),
            w,
            h,
            rs
        );
        let [ok, pngBytes] = outPb.save_to_bufferv('png', [], []);
        if (!ok || !pngBytes || pngBytes.length === 0) {
            return storeCache(null);
        }

        let gicon = new Gio.BytesIcon({ bytes: GLib.Bytes.new(pngBytes) });
        return storeCache(gicon);
    } catch (e) {
        return storeCache(null);
    }
}

function isBusName(name) {
    return /^:\d+\.\d+$/.test(name || '');
}

function isGenericSniName(name) {
    return /^org\.(freedesktop|kde)\.StatusNotifierItem-(\d+)(-\d+)?$/i.test(name || '');
}

function isGibberishName(name) {
    let trimmed = (name || '').trim();
    return !trimmed || isBusName(trimmed) || isGenericSniName(trimmed);
}

function isGenericProcessName(name) {
    let lower = (name || '').trim().toLowerCase();
    if (!lower) return true;
    if (GENERIC_PROCESS_NAMES.has(lower)) return true;
    if (/^python\d+(\.\d+)*$/.test(lower)) return true;
    if (/^electron\d*$/.test(lower)) return true;
    return false;
}

function readProcText(path) {
    try {
        let [ok, contents] = GLib.file_get_contents(path);
        if (!ok || !contents || contents.length === 0) return '';
        return ByteArray.toString(contents).trim();
    } catch (e) {
        return '';
    }
}

function readProcArgs(pid) {
    try {
        let [ok, contents] = GLib.file_get_contents(`/proc/${pid}/cmdline`);
        if (!ok || !contents || contents.length === 0) return [];
        let args = [];
        let start = 0;
        for (let i = 0; i <= contents.length; i++) {
            if (i === contents.length || contents[i] === 0) {
                if (i > start) {
                    args.push(ByteArray.toString(contents.slice(start, i)));
                }
                start = i + 1;
            }
        }
        return args;
    } catch (e) {
        return [];
    }
}

function prettifyAppName(raw) {
    let cleaned = (raw || '')
        .replace(/^org\.x\.StatusIcon\./i, '')
        .replace(/\.desktop$/i, '')
        .trim();
    if (!cleaned) return '';

    if (/^[a-z0-9_-]+(\.[a-z0-9_-]+){2,}$/i.test(cleaned)) {
        let parts = cleaned.split('.');
        cleaned = parts[parts.length - 1];
    }

    cleaned = cleaned.replace(/(_app|-app|-desktop|-bin|-gtk|-qt)$/i, '');
    cleaned = cleaned.replace(/[._-]+/g, ' ').trim();
    if (!cleaned) return raw.trim();

    if (cleaned === cleaned.toLowerCase()) {
        cleaned = cleaned.replace(/\b([a-z])/g, (m, c) => c.toUpperCase());
    }
    return cleaned;
}

function cleanTooltipTitle(tooltipText) {
    if (!tooltipText) return '';
    let firstLine = tooltipText
        .replace(/<[^>]*>/g, '')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .split(/\r?\n/)[0]
        .trim();
    if (!firstLine) return '';
    return firstLine.length > 36 ? `${firstLine.slice(0, 36)}…` : firstLine;
}

class AppPinSwitchMenuItem extends PopupMenu.PopupBaseMenuItem {
    _init(text, active, iconName, fallbackGIcon, params) {
        super._init.call(this, params);

        this._destroyed = false;
        this._iconLoaderHandle = null;

        this._iconBin = new St.Bin({
            style_class: 'xapp-pin-menu-icon',
            x_align: St.Align.MIDDLE,
            y_align: St.Align.MIDDLE
        });

        this.label = new St.Label({ text: text });
        this.label.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        this.actor.label_actor = this.label;

        this._switch = new PopupMenu.Switch(active);

        this.addActor(this._iconBin, { span: 0 });
        this.addActor(this.label);

        this._statusBin = new St.Bin({ x_align: St.Align.END });
        this.addActor(this._statusBin, { expand: true, span: -1, align: St.Align.END });
        this._statusBin.child = this._switch.actor;

        this._loadIcon(iconName, fallbackGIcon);
    }

    _loadIcon(iconName, fallbackGIcon) {
        const iconSize = 16;

        if (iconName) {
            let isSymbolic = /symbolic/i.test(iconName);
            let iconType = isSymbolic ? St.IconType.SYMBOLIC : St.IconType.FULLCOLOR;

            if (iconName.includes('/') && !isSymbolic) {
                this._iconLoaderHandle = St.TextureCache.get_default().load_image_from_file_async(
                    iconName,
                    iconSize,
                    iconSize,
                    (cache, handle, actor) => {
                        if (this._destroyed || handle !== this._iconLoaderHandle || this._iconBin.is_finalized()) {
                            return;
                        }
                        this._iconLoaderHandle = null;
                        this._iconBin.set_child(actor);
                    }
                );
                return;
            }

            if (iconName.includes('/')) {
                const gicon = new Gio.FileIcon({ file: Gio.File.new_for_path(iconName) });
                this._iconBin.set_child(new St.Icon({
                    gicon: gicon,
                    icon_type: iconType,
                    icon_size: iconSize
                }));
                return;
            }

            this._iconBin.set_child(new St.Icon({
                icon_name: iconName,
                icon_type: iconType,
                icon_size: iconSize
            }));
            return;
        }

        if (fallbackGIcon) {
            this._iconBin.set_child(new St.Icon({
                gicon: fallbackGIcon,
                icon_type: St.IconType.FULLCOLOR,
                icon_size: iconSize
            }));
            return;
        }

        this._iconBin.set_child(new St.Icon({
            icon_name: 'application-x-executable-symbolic',
            icon_type: St.IconType.SYMBOLIC,
            icon_size: iconSize
        }));
    }

    activate(event) {
        if (this._switch.actor.mapped) {
            this.toggle();
        }
        PopupMenu.PopupBaseMenuItem.prototype.activate.call(this, event, true);
    }

    toggle() {
        this._switch.toggle();
        this.emit('toggled', this._switch.state);
    }

    get state() {
        return this._switch.state;
    }

    setToggleState(state) {
        this._switch.setToggleState(state);
    }

    destroy() {
        this._destroyed = true;
        this._iconLoaderHandle = null;
        super.destroy();
    }
}

function createOverflowTooltip(actor, initTitle) {
    let tooltip = new Tooltips.Tooltip(actor, initTitle);
    tooltip.show = function() {
        if (this._tooltip.get_text() === '' ||
            !this.item ||
            this.item.is_finalized() ||
            !this.item.visible ||
            !this.item.mapped) {
            return;
        }

        let op = this._tooltip.get_opacity();
        this._tooltip.set_opacity(0);
        this._tooltip.show();

        let monitor = Main.layoutManager.findMonitorForActor(this.item);
        let [minW, minH, tooltipWidth, tooltipHeight] = this._tooltip.get_preferred_size();
        let box = Cinnamon.util_get_transformed_allocation(this.item);

        let gap = Math.round(6 * global.ui_scale);
        let margin = Math.round(4 * global.ui_scale);

        let tooltipLeft = box.x1 + ((box.x2 - box.x1) - tooltipWidth) / 2;
        tooltipLeft = Math.max(monitor.x + margin, tooltipLeft);
        tooltipLeft = Math.min(monitor.x + monitor.width - tooltipWidth - margin, tooltipLeft);

        let tooltipTop = box.y1 - tooltipHeight - gap;
        if (tooltipTop < monitor.y + margin) {
            tooltipTop = box.y2 + gap;
        }
        tooltipTop = Math.max(monitor.y + margin, tooltipTop);
        tooltipTop = Math.min(monitor.y + monitor.height - tooltipHeight - margin, tooltipTop);

        this._tooltip.set_position(Math.round(tooltipLeft), Math.round(tooltipTop));
        this._tooltip.set_opacity(op);
        this._tooltip.raise_top();
        this.visible = true;
    };
    return tooltip;
}

class RecorderIcon {
    constructor(tray) {
        this.tray = tray;
        this.actor = new St.BoxLayout({
            style_class: 'applet-box',
            reactive: false,
            visible: false,
            x_expand: true,
            y_expand: true
        });

        this.icon_holder = new St.Bin();
        this.iconSize = this.tray.getPanelIconSize(St.IconType.FULLCOLOR);

        this.actor.add_actor(this.icon_holder);

        this._indicator = new St.DrawingArea();
        this._indicator.connect('repaint', (area) => this._paint(area));
        this.icon_holder.add_actor(this._indicator);

        this._recordListenerId = Main.screenRecorder.connect('recording', () => this._recordingStateChanged());
        this._recordingStateChanged();

        this.refresh();
    }

    _recordingStateChanged() {
        this.actor.visible = Main.screenRecorder.recording;
        this._indicator.queue_repaint();
    }

    _paint(area) {
        let [width, height] = area.get_surface_size();
        let size = Math.max(width, height);
        let node = area.get_theme_node();
        let border = node.get_foreground_color();

        let cr = area.get_context();

        let color = new Clutter.Color({ red: 255, green: 0, blue: 0, alpha: 255 });
        Clutter.cairo_set_source_color(cr, color);

        cr.arc(
            width / 2,
            height / 2,
            size / 4.0,
            0.0,
            2.0 * Math.PI
        );

        cr.fillPreserve();
        Clutter.cairo_set_source_color(cr, border);
        cr.stroke();
        cr.$dispose();
    }

    refresh() {
        this.iconSize = this.tray.getPanelIconSize(St.IconType.FULLCOLOR);
        this.setOrientation(this.tray.orientation);
        this._indicator.set_size(this.iconSize * global.ui_scale, this.iconSize * global.ui_scale);
        this._indicator.queue_repaint();
    }

    setOrientation(orientation) {
        switch (orientation) {
            case St.Side.TOP:
            case St.Side.BOTTOM:
                this.actor.vertical = false;
                this.actor.remove_style_class_name('vertical');
                break;
            case St.Side.LEFT:
            case St.Side.RIGHT:
                this.actor.vertical = true;
                this.actor.add_style_class_name('vertical');
                break;
        }
    }

    destroy() {
        if (this._recordListenerId > 0) {
            Main.screenRecorder.disconnect(this._recordListenerId);
            this._recordListenerId = 0;
        }
        this.actor.destroy();
    }
}

class XAppStatusIcon {
    constructor(tray, proxy) {
        this.name = proxy.get_name();
        this.tray = tray;
        this._applet = tray.applet;
        this.proxy = proxy;

        this.iconName = null;
        this.icon_loader_handle = null;
        this._inOverflow = false;
        this._tooltipText = '';
        this._overflowPressInfo = null;
        this._forwardClickTimerId = 0;
        this._tooltip = null;
        this._sniMetadata = null;
        this._sniProbeKey = null;
        this._resolvedIdentity = null;

        this.actor = new St.BoxLayout({
            style_class: 'xapp-status-slot',
            reactive: !global.settings.get_boolean('panel-edit-mode'),
            track_hover: true,
            x_expand: true,
            y_expand: true
        });

        this._tile = new St.Bin({
            style_class: 'xapp-status-tile',
            x_align: St.Align.MIDDLE,
            y_align: St.Align.MIDDLE,
            x_fill: false,
            y_fill: false,
            x_expand: true,
            y_expand: true
        });
        this.actor.add(this._tile, {
            expand: true,
            x_fill: true,
            y_fill: true
        });

        this._content = new St.BoxLayout({
            style_class: 'xapp-status-content'
        });
        this._tile.set_child(this._content);

        this.icon_holder = new St.Bin({
            x_align: St.Align.MIDDLE,
            y_align: St.Align.MIDDLE
        });
        this.iconSize = this.tray.getPanelIconSize(St.IconType.FULLCOLOR);

        this.proxy.icon_size = this.iconSize;

        this.label = new St.Label({
            'y-align': St.Align.END
        });

        this._content.add(this.icon_holder, {
            x_align: St.Align.MIDDLE,
            y_align: St.Align.MIDDLE,
            x_fill: false,
            y_fill: false
        });
        this._content.add(this.label, {
            x_align: St.Align.MIDDLE,
            y_align: St.Align.MIDDLE,
            x_fill: false,
            y_fill: false
        });

        this._createTooltip(false);

        this.actor.connect('button-press-event', Lang.bind(this, this.onButtonPressEvent));
        this.actor.connect('button-release-event', Lang.bind(this, this.onButtonReleaseEvent));
        this.actor.connect('scroll-event', (...args) => this.onScrollEvent(...args));
        this.actor.connect('enter-event', Lang.bind(this, this.onEnterEvent));
        this.actor.connect('leave-event', Lang.bind(this, this.onLeaveEvent));

        this._proxy_prop_change_id = this.proxy.connect('g-properties-changed', Lang.bind(this, this.on_properties_changed));

        this.refresh();
    }

    _createTooltip(inOverflow) {
        if (this._tooltip) {
            this._tooltip.hide();
            this._tooltip.destroy();
            this._tooltip = null;
        }

        if (inOverflow) {
            this._tooltip = createOverflowTooltip(this.actor, '');
        } else {
            this._tooltip = new Tooltips.PanelItemTooltip(this, '', this.tray.orientation);
        }

        this.setTooltipText(this._tooltipText);
    }

    setInOverflow(inOverflow) {
        let wasVertical = this.actor.vertical;
        let changed = (this._inOverflow !== inOverflow);
        this._inOverflow = inOverflow;

        if (inOverflow) {
            this.actor.add_style_class_name('xapp-overflow-slot');
            this._tile.add_style_class_name('xapp-overflow-tile');
            this.actor.x_expand = false;
            this.actor.y_expand = false;
            this.actor.reactive = true;
        } else {
            this.actor.remove_style_class_name('xapp-overflow-slot');
            this._tile.remove_style_class_name('xapp-overflow-tile');
            this.actor.x_expand = true;
            this.actor.y_expand = true;
            this.actor.reactive = !global.settings.get_boolean('panel-edit-mode');
        }

        if (changed) {
            this._overflowPressInfo = null;
            this.actor.remove_style_class_name('xapp-status-pressed');
            this._createTooltip(inOverflow);
        }

        this.setOrientation(this.tray.orientation);
        this.setLabel(this.proxy.label);

        if (changed && wasVertical !== this.actor.vertical && this.iconName) {
            this.setIconName(this.iconName);
        }
    }

    _updateMenuOpenState() {
        let isOpen = Boolean(this.proxy.primary_menu_is_open || this.proxy.secondary_menu_is_open);
        if (isOpen) {
            this.actor.remove_style_class_name('xapp-status-pressed');
            this.actor.add_style_class_name('xapp-status-open');
            if (this._inOverflow && this.tray.isWatchingAppMenu(this)) {
                this.tray.markAppMenuOpened(this);
            }
        } else {
            this.actor.remove_style_class_name('xapp-status-open');
            if (this._inOverflow && this.tray.isWatchingAppMenu(this)) {
                this.tray.notifyAppMenuClosed(this);
            }
        }
    }

    on_properties_changed(proxy, changed_props) {
        let prop_names = changed_props.deep_unpack();

        if ('IconName' in prop_names) {
            this.setIconName(proxy.icon_name);
            if (isGibberishName(proxy.name)) {
                this._resolvedIdentity = null;
            }
        }
        if ('TooltipText' in prop_names) {
            this.setTooltipText(proxy.tooltip_text);
            if (isGibberishName(proxy.name)) {
                this._resolvedIdentity = null;
                this.tray.layoutIcons();
            }
        }
        if ('Label' in prop_names) {
            this.setLabel(proxy.label);
        }
        if ('Visible' in prop_names) {
            this.setVisible(proxy.visible);
            this.tray.layoutIcons();
        }
        if ('Name' in prop_names) {
            this._resolvedIdentity = null;
            this.tray.probeSniMetadataAsync(this);
            this.tray.sortIcons();
        }
        if ('PrimaryMenuIsOpen' in prop_names) {
            this._updateMenuOpenState();
            if (!proxy.primary_menu_is_open) {
                this.actor.sync_hover();
            }
        }
        if ('SecondaryMenuIsOpen' in prop_names) {
            this._updateMenuOpenState();
            if (!proxy.secondary_menu_is_open) {
                this.actor.sync_hover();
            }
        }
    }

    refresh() {
        this.setOrientation(this.tray.orientation);
        this.setIconName(this.proxy.icon_name);
        this.setLabel(this.proxy.label);
        this.setTooltipText(this.proxy.tooltip_text);
        this.setVisible(this.proxy.visible);
        this._updateMenuOpenState();

        this.actor.queue_relayout();
    }

    _updatePanelTileSize() {
        if (this._inOverflow) return;
        let isVertical = (this.tray.orientation == St.Side.LEFT || this.tray.orientation == St.Side.RIGHT);
        let tileSize = this.tray.getPanelTileSize(this.iconSize);
        if (isVertical) {
            this._tile.set_style(`min-height: ${tileSize}px; min-width: 0;`);
        } else {
            this._tile.set_style(`min-width: ${tileSize}px; min-height: 0;`);
        }
    }

    setOrientation(orientation) {
        if (this._inOverflow) {
            this.actor.vertical = false;
            this._content.vertical = false;
            this.actor.remove_style_class_name('vertical');

            let tileSize = this.tray.getOverflowTileSize();
            this._tile.set_style(`min-width: ${tileSize}px; min-height: ${tileSize}px;`);
            return;
        }

        let isVertical = (orientation == St.Side.LEFT || orientation == St.Side.RIGHT);
        if (isVertical) {
            this.actor.vertical = true;
            this._content.vertical = true;
            this.actor.add_style_class_name('vertical');
        } else {
            this.actor.vertical = false;
            this._content.vertical = false;
            this.actor.remove_style_class_name('vertical');
        }

        this._updatePanelTileSize();
    }

    setIconName(iconName) {
        if (iconName) {
            let type, icon;

            if (iconName.match(/symbolic/)) {
                type = St.IconType.SYMBOLIC;
            } else {
                type = St.IconType.FULLCOLOR;
            }

            this.iconName = iconName;
            this.iconSize = this.tray.getPanelIconSize(type);
            this.proxy.icon_size = this.iconSize;
            this._updatePanelTileSize();

            if (type != St.IconType.SYMBOLIC && !this.tray._isDark) {
                let candidatePath = resolveFullcolorIconPath(iconName, this.iconSize);
                if (candidatePath) {
                    let adaptedGIcon = getLightAdaptedIcon(candidatePath, false);
                    if (adaptedGIcon) {
                        this.icon_loader_handle = null;
                        icon = new St.Icon({ 'icon-type': St.IconType.FULLCOLOR, 'icon-size': this.iconSize, 'gicon': adaptedGIcon });
                        this.icon_holder.show();
                        this.icon_holder.child = icon;
                        return;
                    }
                }
            }

            if (iconName.includes('/') && type != St.IconType.SYMBOLIC) {
                this.icon_loader_handle = St.TextureCache.get_default().load_image_from_file_async(
                    iconName,
                    this.actor.vertical ? this.iconSize : -1,
                    this.iconSize,
                    (...args) => this._onImageLoaded(...args)
                );
                return;
            } else {
                this.icon_loader_handle = null;

                if (iconName.includes('/')) {
                    const gicon = new Gio.FileIcon({ file: Gio.File.new_for_path(iconName) });
                    icon = new St.Icon({ 'icon-type': type, 'icon-size': this.iconSize, 'gicon': gicon });
                } else {
                    icon = new St.Icon({ 'icon-type': type, 'icon-size': this.iconSize, 'icon-name': iconName });
                }
                this.icon_holder.show();
                this.icon_holder.child = icon;
            }
        } else {
            this.iconName = null;
            this.icon_loader_handle = null;
            this.icon_holder.hide();
        }
    }

    _onImageLoaded(cache, handle, actor) {
        if (handle !== this.icon_loader_handle) {
            return;
        }

        this.icon_loader_handle = null;
        this.icon_holder.child = actor;
        this.icon_holder.show();
    }

    setTooltipText(tooltipText) {
        this._tooltipText = tooltipText || '';
        if (!this._tooltip) return;

        this._tooltip.preventShow = !this._tooltipText;
        this._tooltip.set_markup(this._tooltipText);
        if (this._tooltip.visible) {
            this._tooltip.hide();
            this._tooltip.show();
        }
    }

    setLabel(label) {
        this.label.set_text(label || '');

        let hasLabel = (label != null && label.length > 0);
        if (this._inOverflow) {
            this.show_label = (!this.iconName && hasLabel);
        } else {
            this.show_label = (this.tray.orientation == St.Side.TOP || this.tray.orientation == St.Side.BOTTOM) && hasLabel;
        }

        this.label.visible = this.show_label;
    }

    setVisible(visible) {
        if (visible) this.actor.show();
        else this.actor.hide();
    }

    onEnterEvent() {
        if (this._tooltip && this._tooltipText) {
            this._tooltip.preventShow = false;
        }
    }

    onLeaveEvent() {
        this.actor.remove_style_class_name('xapp-status-pressed');
        this._overflowPressInfo = null;
    }

    getEventPositionInfo(actor) {
        let allocation = Cinnamon.util_get_transformed_allocation(actor);

        let x = Math.round(allocation.x1 / global.ui_scale);
        let y = Math.round(allocation.y1 / global.ui_scale);
        let w = Math.round((allocation.x2 - allocation.x1) / global.ui_scale);
        let h = Math.round((allocation.y2 - allocation.y1) / global.ui_scale);

        let final_x, final_y, final_o;

        switch (this.tray.orientation) {
            case St.Side.TOP:
                final_x = x;
                final_y = y + h;
                final_o = Gtk.PositionType.TOP;
                break;
            case St.Side.BOTTOM:
            default:
                final_x = x;
                final_y = y;
                final_o = Gtk.PositionType.BOTTOM;
                break;
            case St.Side.LEFT:
                final_x = x + w;
                final_y = y;
                final_o = Gtk.PositionType.LEFT;
                break;
            case St.Side.RIGHT:
                final_x = x;
                final_y = y;
                final_o = Gtk.PositionType.RIGHT;
                break;
        }

        return [final_x, final_y, final_o];
    }

    onButtonPressEvent(actor, event) {
        if (this._tooltip) {
            this._tooltip.hide();
            this._tooltip.preventShow = true;
        }

        let button = event.get_button();
        let state = event.get_state();

        if (this.tray.enableCollapse &&
            button == Clutter.BUTTON_PRIMARY &&
            (state & Clutter.ModifierType.SHIFT_MASK)) {
            this.tray.togglePinIcon(this.proxy);
            return Clutter.EVENT_STOP;
        }

        if (button == Clutter.BUTTON_SECONDARY && (state & Clutter.ModifierType.CONTROL_MASK)) {
            if (this._inOverflow) {
                this.tray.openContextMenu();
                return Clutter.EVENT_STOP;
            }
            this.tray.prepareContextMenu();
            return Clutter.EVENT_PROPAGATE;
        }

        this.actor.add_style_class_name('xapp-status-pressed');

        let [x, y, o] = this.getEventPositionInfo(actor);

        if (this._inOverflow) {
            this._overflowPressInfo = { x, y, o, button };
            return Clutter.EVENT_STOP;
        }

        this.tray.applet.closeQuickSettings(false);
        this.tray.closeDrivesMenu(false);
        global.stage.set_key_focus(null);

        this.proxy.call_button_press(x, y, button, event.get_time(), o, null, null);

        return Clutter.EVENT_STOP;
    }

    onButtonReleaseEvent(actor, event) {
        this.actor.remove_style_class_name('xapp-status-pressed');

        let [x, y, o] = this.getEventPositionInfo(actor);

        if (this._inOverflow) {
            let pressInfo = this._overflowPressInfo;
            this._overflowPressInfo = null;
            if (!pressInfo) {
                return Clutter.EVENT_STOP;
            }

            let button = event.get_button();
            let releaseTime = event.get_time();

            if (button == Clutter.BUTTON_PRIMARY || button == Clutter.BUTTON_SECONDARY) {
                this.tray.suspendOverflowForAppMenu(this, button);
            } else {
                this.tray.closeOverflowMenu(false);
            }
            global.stage.set_key_focus(null);

            if (this._forwardClickTimerId > 0) {
                Mainloop.source_remove(this._forwardClickTimerId);
                this._forwardClickTimerId = 0;
            }

            this._forwardClickTimerId = Mainloop.timeout_add(30, () => {
                this._forwardClickTimerId = 0;
                if (this.tray._destroyed || !this.proxy) {
                    return GLib.SOURCE_REMOVE;
                }
                let ts = releaseTime || global.get_current_time();
                this.proxy.call_button_press(x, y, button, ts, o, null, null);
                this.proxy.call_button_release(x, y, button, ts, o, null, null);
                return GLib.SOURCE_REMOVE;
            });

            return Clutter.EVENT_STOP;
        }

        this.proxy.call_button_release(x, y, event.get_button(), event.get_time(), o, null, null);

        return Clutter.EVENT_STOP;
    }

    onScrollEvent(actor, event) {
        let direction = event.get_scroll_direction();

        if (direction != Clutter.ScrollDirection.SMOOTH) {
            let x_dir = XApp.ScrollDirection.UP;
            let delta = 0;

            if (direction == Clutter.ScrollDirection.UP) {
                x_dir = XApp.ScrollDirection.UP;
                delta = -1;
            } else if (direction == Clutter.ScrollDirection.DOWN) {
                x_dir = XApp.ScrollDirection.DOWN;
                delta = 1;
            } else if (direction == Clutter.ScrollDirection.LEFT) {
                x_dir = XApp.ScrollDirection.LEFT;
                delta = -1;
            } else if (direction == Clutter.ScrollDirection.RIGHT) {
                x_dir = XApp.ScrollDirection.RIGHT;
                delta = 1;
            }

            this.proxy.call_scroll(delta, x_dir, event.get_time(), null, null);
        }

        return Clutter.EVENT_STOP;
    }

    destroy() {
        this._overflowPressInfo = null;
        if (this._forwardClickTimerId > 0) {
            Mainloop.source_remove(this._forwardClickTimerId);
            this._forwardClickTimerId = 0;
        }
        if (this._proxy_prop_change_id > 0) {
            this.proxy.disconnect(this._proxy_prop_change_id);
            this._proxy_prop_change_id = 0;
        }
        this.icon_loader_handle = null;
        if (this._tooltip) {
            this._tooltip.destroy();
            this._tooltip = null;
        }
        this.actor.destroy();
    }
}

function resolveSymbolicIcon(candidates) {
    let list = Array.isArray(candidates) ? candidates : [candidates];
    let theme = Gtk.IconTheme.get_default();
    if (theme) {
        for (let name of list) {
            if (name && theme.has_icon(name)) {
                return name;
            }
        }
    }
    return list[0] || 'drive-removable-media-symbolic';
}

/* ============================================================================
 * INTEGRATED REMOVABLE DRIVES TRAY ICON & FLUENT FLYOUT
 * ============================================================================ */
class RemovableDrivesTrayIcon {
    constructor(tray) {
        this.tray = tray;
        this._applet = tray.applet;
        this._destroyed = false;
        this._inOverflow = false;
        this._isDark = tray._isDark;
        this._mounts = [];
        this._tooltip = null;
        this._openIdleId = 0;
        this._lastMenuStyleClass = '';
        this._driveTooltips = [];

        this.iconName = resolveSymbolicIcon([
            'xsi-media-removable-symbolic',
            'xsi-media-removable',
            'drive-removable-media-symbolic'
        ]);

        this.actor = new St.BoxLayout({
            style_class: 'xapp-status-slot xapp-drives-slot',
            reactive: !global.settings.get_boolean('panel-edit-mode'),
            track_hover: true,
            x_expand: true,
            y_expand: true,
            visible: false
        });

        this._tile = new St.Bin({
            style_class: 'xapp-status-tile xapp-drives-tile',
            x_align: St.Align.MIDDLE,
            y_align: St.Align.MIDDLE,
            x_fill: false,
            y_fill: false,
            x_expand: true,
            y_expand: true
        });
        this.actor.add(this._tile, {
            expand: true,
            x_fill: true,
            y_fill: true
        });

        this._icon = new St.Icon({
            icon_name: this.iconName,
            icon_type: St.IconType.SYMBOLIC,
            icon_size: this.tray.getPanelIconSize(St.IconType.SYMBOLIC)
        });
        this._tile.set_child(this._icon);

        this._createTooltip(false);
        this._initMenu();

        this._pressId = this.actor.connect('button-press-event', (a, ev) => this._onButtonPress(ev));
        this._releaseId = this.actor.connect('button-release-event', () => {
            this.actor.remove_style_class_name('xapp-status-pressed');
            return Clutter.EVENT_STOP;
        });
        this._leaveId = this.actor.connect('leave-event', () => {
            this.actor.remove_style_class_name('xapp-status-pressed');
        });

        // Listen directly to Gio.VolumeMonitor (80ms debounce) instead of
        // Main.placesManager (which waits a hardcoded 3000ms before updating).
        this._volumeMonitor = Gio.VolumeMonitor.get();
        this._vmSignalIds = [];
        this._syncDebounceId = 0;
        const scheduleSync = () => this._scheduleSyncMounts();
        for (let sig of [
            'mount-added',
            'mount-removed',
            'mount-changed',
            'volume-added',
            'volume-removed',
            'volume-changed',
            'drive-connected',
            'drive-disconnected',
            'drive-changed'
        ]) {
            this._vmSignalIds.push(this._volumeMonitor.connect(sig, scheduleSync));
        }

        this._syncMounts(false);
        this.refresh();
    }

    get hasDrives() {
        return this._mounts.length > 0;
    }

    _initMenu() {
        this._menuManager = new PopupMenu.PopupMenuManager(this.tray.applet);
        this._panelMenu = new Applet.AppletPopupMenu(
            { actor: this.actor, _applet: this.tray.applet },
            this.tray.orientation
        );
        this._lastMenuStyleClass = 'xapp-drives-menu xapp-panel-dark';
        this._panelMenu.setCustomStyleClass(this._lastMenuStyleClass);
        this._panelMenu.box.add_style_class_name('xapp-drives-box');
        this._panelMenu.box.add_style_class_name('xapp-drives-box-dark');
        this._menuManager.addMenu(this._panelMenu);

        // Child popup used when clicked inside the ^ overflow flyout so the
        // overflow flyout stays open (and keeps its Blur Cinnamon backdrop).
        this._overflowChildMenu = new PopupMenu.PopupMenu(this.actor, this.tray.orientation);
        this._overflowChildMenu.setCustomStyleClass(this._lastMenuStyleClass);
        this._overflowChildMenu.box.add_style_class_name('xapp-drives-box');
        this._overflowChildMenu.box.add_style_class_name('xapp-drives-box-dark');
        this._installOverflowChildPositioning();
        Main.uiGroup.add_actor(this._overflowChildMenu.actor);
        this._overflowChildMenu.actor.hide();
        if (this.tray.overflowMenu) {
            this.tray.overflowMenu.addChildMenu(this._overflowChildMenu);
        }

        this._root = new St.BoxLayout({
            style_class: 'xapp-drives-root',
            vertical: true
        });

        let header = new St.BoxLayout({
            style_class: 'xapp-drives-header',
            vertical: false
        });
        header.add(new St.Label({
            text: 'Removable drives',
            style_class: 'xapp-drives-title',
            y_align: Clutter.ActorAlign.CENTER
        }), { expand: true, x_fill: true, y_align: St.Align.MIDDLE });
        this._root.add(header, { x_fill: true });

        this._listBox = new St.BoxLayout({
            style_class: 'xapp-drives-list',
            vertical: true
        });
        this._root.add(this._listBox, { x_fill: true });

        let footer = new St.BoxLayout({
            style_class: 'xapp-drives-footer',
            vertical: false
        });
        let fmBtn = new St.Button({
            style_class: 'xapp-drives-footer-btn',
            reactive: true,
            can_focus: true,
            track_hover: true,
            x_align: St.Align.START
        });
        fmBtn.set_child(new St.Label({
            text: 'Open file manager',
            style_class: 'xapp-drives-footer-label'
        }));
        fmBtn.connect('clicked', () => {
            this.closeMenu(false);
            this.tray.closeOverflowMenu(false);
            try {
                let homeUri = Gio.file_new_for_path(GLib.get_home_dir()).get_uri();
                Gio.app_info_launch_default_for_uri(homeUri, null);
            } catch (e) {}
        });
        footer.add(fmBtn, { y_align: St.Align.MIDDLE, y_fill: false });
        this._root.add(footer, { x_fill: true });

        this._panelMenu.addActor(this._root);
        this._panelMenuOpenId = this._panelMenu.connect('open-state-changed', (menu, open) => this._onMenuOpenStateChanged(open));
        this._childMenuOpenId = this._overflowChildMenu.connect('open-state-changed', (menu, open) => this._onMenuOpenStateChanged(open));
    }

    _installOverflowChildPositioning() {
        const menu = this._overflowChildMenu;
        const origCalcPos = menu._calculatePosition.bind(menu);
        menu._calculatePosition = () => {
            let [xPos, yPos] = origCalcPos();
            if (!this.actor || this.actor.is_finalized()) return [xPos, yPos];

            let monitor = Main.layoutManager.findMonitorForActor(this.actor);
            let [, , natWidth, natHeight] = menu.actor.get_preferred_size();
            if (!monitor || natWidth <= 0 || natHeight <= 0) return [xPos, yPos];

            let iconBox = Cinnamon.util_get_transformed_allocation(this.actor);

            let orientation = this.tray.orientation;
            if (orientation === St.Side.BOTTOM) {
                let iconCenterX = iconBox.x1 + (iconBox.x2 - iconBox.x1) / 2;
                xPos = Math.round(iconCenterX - natWidth / 2);
                yPos = Math.round(iconBox.y1 - natHeight);
                menu.sideFlipped = true;
            } else if (orientation === St.Side.TOP) {
                let iconCenterX = iconBox.x1 + (iconBox.x2 - iconBox.x1) / 2;
                xPos = Math.round(iconCenterX - natWidth / 2);
                yPos = Math.round(iconBox.y2);
                menu.sideFlipped = false;
            } else if (orientation === St.Side.LEFT) {
                xPos = Math.round(iconBox.x2);
                yPos = Math.round(iconBox.y1);
                menu.sideFlipped = false;
            } else if (orientation === St.Side.RIGHT) {
                xPos = Math.round(iconBox.x1 - natWidth);
                yPos = Math.round(iconBox.y1);
                menu.sideFlipped = true;
            }

            // Keep cleanly inside the current monitor bounds
            if (xPos < monitor.x) xPos = monitor.x;
            else if (xPos + natWidth > monitor.x + monitor.width) xPos = monitor.x + monitor.width - natWidth;

            if (yPos < monitor.y) yPos = monitor.y;
            else if (yPos + natHeight > monitor.y + monitor.height) yPos = monitor.y + monitor.height - natHeight;

            return [xPos, yPos];
        };
    }

    _attachRootToMenu(targetMenu) {
        if (!targetMenu || !this._root || this._root.is_finalized()) return;
        let currentParent = this._root.get_parent();
        if (currentParent === targetMenu.box) return;
        if (currentParent) {
            currentParent.remove_child(this._root);
        }
        targetMenu.addActor(this._root);
    }

    _isAnyMenuOpen() {
        return Boolean(
            (this._panelMenu && this._panelMenu.isOpen) ||
            (this._overflowChildMenu && this._overflowChildMenu.isOpen)
        );
    }

    _createTooltip(inOverflow) {
        if (this._tooltip) {
            try {
                this._tooltip.hide();
                this._tooltip.destroy();
            } catch (e) {}
            this._tooltip = null;
        }

        if (inOverflow) {
            this._tooltip = createOverflowTooltip(this.actor, 'Removable drives');
        } else {
            this._tooltip = new Tooltips.PanelItemTooltip(
                { actor: this.actor, _applet: this.tray.applet },
                'Removable drives',
                this.tray.orientation
            );
        }
        this._updateTooltip();
    }

    _updateTooltip() {
        if (!this._tooltip) return;
        if (this._mounts.length === 0) {
            this._tooltip.set_text('Removable drives');
            return;
        }
        let header = this._mounts.length === 1
            ? 'Removable drives (1 drive)'
            : `Removable drives (${this._mounts.length} drives)`;
        let names = this._mounts.map(m => m.name).filter(Boolean);
        this._tooltip.set_text(names.length > 0 ? `${header}\n${names.join('\n')}` : header);
    }

    _scheduleSyncMounts() {
        if (this._destroyed) return;
        if (this._syncDebounceId > 0) {
            Mainloop.source_remove(this._syncDebounceId);
            this._syncDebounceId = 0;
        }
        this._syncDebounceId = Mainloop.timeout_add(80, () => {
            this._syncDebounceId = 0;
            if (!this._destroyed) {
                this._syncMounts(true);
            }
            return GLib.SOURCE_REMOVE;
        });
    }

    _wrapMount(mount) {
        let uri = '';
        try { uri = mount.get_root().get_uri(); } catch (e) {}
        let icon = null;
        try { icon = mount.get_symbolic_icon ? mount.get_symbolic_icon() : mount.get_icon(); } catch (e) {}
        if (!icon) {
            try { icon = mount.get_icon(); } catch (e) {}
        }

        return {
            mount,
            uri,
            name: mount.get_name() || 'Removable Drive',
            icon,
            launch: (params) => {
                if (!uri) return;
                let ctx = global.create_app_launch_context();
                if (params && params.timestamp) {
                    ctx.set_timestamp(params.timestamp);
                }
                Gio.app_info_launch_default_for_uri(uri, ctx);
            },
            remove: () => {
                if (!mount.can_unmount()) return;
                let mountOp = (CinnamonMountOperation && CinnamonMountOperation.CinnamonMountOperation)
                    ? (new CinnamonMountOperation.CinnamonMountOperation()).mountOp
                    : new Gio.MountOperation();
                let drive = mount.get_drive();
                let volume = mount.get_volume();

                if (drive &&
                    drive.get_start_stop_type() === Gio.DriveStartStopType.SHUTDOWN &&
                    drive.can_stop()) {
                    drive.stop(0, mountOp, null, null);
                } else if (drive && drive.can_eject()) {
                    drive.eject_with_operation(0, mountOp, null, null);
                } else if (volume && volume.can_eject()) {
                    volume.eject_with_operation(0, mountOp, null, null);
                } else if (mount.can_eject()) {
                    mount.eject_with_operation(0, mountOp, null, null);
                } else if (mount.can_unmount()) {
                    mount.unmount_with_operation(0, mountOp, null, null);
                }
            }
        };
    }

    _syncMounts(triggerLayout = true) {
        let mounts = [];
        let seenUris = new Set();

        const considerMount = (mount) => {
            if (!mount) return;
            try {
                if (typeof mount.is_shadowed === 'function' && mount.is_shadowed()) return;
                if (!mount.can_unmount()) return;
                let uri = mount.get_root().get_uri();
                if (uri && seenUris.has(uri)) return;
                if (uri) seenUris.add(uri);
                mounts.push(this._wrapMount(mount));
            } catch (e) {}
        };

        try {
            if (this._volumeMonitor) {
                for (let drive of (this._volumeMonitor.get_connected_drives() || [])) {
                    for (let vol of (drive.get_volumes() || [])) {
                        considerMount(vol.get_mount());
                    }
                }
                for (let vol of (this._volumeMonitor.get_volumes() || [])) {
                    if (vol.get_drive() != null) continue;
                    considerMount(vol.get_mount());
                }
                for (let mount of (this._volumeMonitor.get_mounts() || [])) {
                    if (mount.get_volume() != null) continue;
                    considerMount(mount);
                }
            }
        } catch (e) {}

        this._mounts = mounts;
        this._updateTooltip();

        if (this._mounts.length === 0) {
            this.closeMenu(false);
        } else if (this._isAnyMenuOpen()) {
            this._populateMenu();
        }

        if (triggerLayout && !this._destroyed) {
            this.tray.layoutIcons();
        }
    }

    _clearDriveTooltips() {
        for (let tip of this._driveTooltips) {
            try { tip.destroy(); } catch (e) {}
        }
        this._driveTooltips = [];
    }

    _populateMenu() {
        if (!this._listBox || this._listBox.is_finalized()) return;
        this._clearDriveTooltips();
        this._listBox.destroy_all_children();

        let ejectIconName = resolveSymbolicIcon([
            'xsi-media-eject-symbolic',
            'xsi-media-eject',
            'media-eject-symbolic'
        ]);

        if (this._mounts.length === 0) {
            this._listBox.add(new St.Label({
                text: 'No removable drives connected',
                style_class: 'xapp-drives-empty'
            }), { x_fill: true });
            return;
        }

        for (let place of this._mounts) {
            let row = new St.BoxLayout({
                style_class: 'xapp-drive-row',
                vertical: false
            });

            let openBtn = new St.Button({
                style_class: 'xapp-drive-open-btn',
                reactive: true,
                can_focus: true,
                track_hover: true,
                x_fill: true,
                x_align: St.Align.START
            });
            let openContent = new St.BoxLayout({
                style_class: 'xapp-drive-open-content',
                vertical: false
            });

            let driveIcon;
            if (place.icon) {
                driveIcon = new St.Icon({
                    gicon: place.icon,
                    icon_type: St.IconType.SYMBOLIC,
                    style_class: 'xapp-drive-icon',
                    icon_size: 16
                });
            } else {
                driveIcon = new St.Icon({
                    icon_name: this.iconName,
                    icon_type: St.IconType.SYMBOLIC,
                    style_class: 'xapp-drive-icon',
                    icon_size: 16
                });
            }

            let nameLabel = new St.Label({
                text: place.name || 'Removable Drive',
                style_class: 'xapp-drive-label',
                y_align: Clutter.ActorAlign.CENTER
            });
            nameLabel.clutter_text.ellipsize = Pango.EllipsizeMode.END;

            openContent.add(driveIcon, { y_align: St.Align.MIDDLE, y_fill: false });
            openContent.add(nameLabel, { expand: true, x_fill: true, y_align: St.Align.MIDDLE, y_fill: false });
            openBtn.set_child(openContent);

            openBtn.connect('clicked', () => {
                this.closeMenu(false);
                this.tray.closeOverflowMenu(false);
                try {
                    place.launch({ timestamp: global.get_current_time() });
                } catch (e) {}
            });

            let ejectBtn = new St.Button({
                style_class: 'xapp-drive-eject-btn',
                reactive: true,
                can_focus: true,
                track_hover: true
            });
            ejectBtn.set_child(new St.Icon({
                icon_name: ejectIconName,
                icon_type: St.IconType.SYMBOLIC,
                icon_size: 14
            }));
            let ejectTip = new Tooltips.Tooltip(ejectBtn, `Eject ${place.name || 'drive'}`);
            this._driveTooltips.push(ejectTip);

            ejectBtn.connect('clicked', () => {
                this.closeMenu(false);
                try {
                    place.remove();
                } catch (e) {}
            });

            row.add(openBtn, { expand: true, x_fill: true, y_align: St.Align.MIDDLE, y_fill: false });
            row.add(ejectBtn, { y_align: St.Align.MIDDLE, y_fill: false });
            this._listBox.add(row, { x_fill: true });
        }
    }

    _onButtonPress(event) {
        if (this._tooltip) {
            this._tooltip.hide();
        }

        let button = event.get_button();
        let state = event.get_state();

        if (this.tray.enableCollapse &&
            button === Clutter.BUTTON_PRIMARY &&
            (state & Clutter.ModifierType.SHIFT_MASK)) {
            this.closeMenu(false);
            this.tray.toggleRemovableDrivesPinned();
            return Clutter.EVENT_STOP;
        }

        if (button === Clutter.BUTTON_SECONDARY) {
            if (this._inOverflow) {
                if (state & Clutter.ModifierType.CONTROL_MASK) {
                    this.tray.openContextMenu();
                    return Clutter.EVENT_STOP;
                }
                this.toggleMenu();
                return Clutter.EVENT_STOP;
            }
            this.closeMenu(false);
            this.tray.prepareContextMenu();
            return Clutter.EVENT_PROPAGATE;
        }

        if (button === Clutter.BUTTON_PRIMARY) {
            this.actor.add_style_class_name('xapp-status-pressed');
            this.toggleMenu();
            return Clutter.EVENT_STOP;
        }

        return Clutter.EVENT_STOP;
    }

    _onMenuOpenStateChanged(open) {
        if (this._destroyed) return;
        this.actor.remove_style_class_name('xapp-status-pressed');

        if (open) {
            this.tray.applet.closeQuickSettings(false);
            this.actor.add_style_class_name('xapp-status-open');
        } else if (!this._isAnyMenuOpen()) {
            this.actor.remove_style_class_name('xapp-status-open');
            this._clearDriveTooltips();
        }
    }

    toggleMenu() {
        if (this._isAnyMenuOpen()) {
            this.closeMenu(true);
            return;
        }

        this.tray.applet.closeQuickSettings(false);
        if (this.tray.applet._applet_context_menu && this.tray.applet._applet_context_menu.isOpen) {
            this.tray.applet._applet_context_menu.close(false);
        }

        let fromOverflow = this._inOverflow && this.tray.overflowMenu && this.tray.overflowMenu.isOpen;
        this._populateMenu();

        if (fromOverflow && this._overflowChildMenu) {
            this.tray.overflowMenu.addChildMenu(this._overflowChildMenu);
            this._overflowChildMenu.sourceActor = this.actor;
            this._attachRootToMenu(this._overflowChildMenu);
            this._overflowChildMenu.open(true);
            if (this._overflowChildMenu.actor && !this._overflowChildMenu.actor.is_finalized()) {
                this._overflowChildMenu.actor.raise_top();
            }
        } else if (this._panelMenu) {
            this.tray.closeOverflowMenu(false);
            this._panelMenu.sourceActor = this._inOverflow ? this.tray._chevronActor : this.actor;
            this._attachRootToMenu(this._panelMenu);
            this._panelMenu.open(true);
        }
    }

    closeMenu(animate = false) {
        if (this._openIdleId > 0) {
            Mainloop.source_remove(this._openIdleId);
            this._openIdleId = 0;
        }
        if (this._overflowChildMenu && this._overflowChildMenu.isOpen) {
            this._overflowChildMenu.close(animate);
        }
        if (this._panelMenu && this._panelMenu.isOpen) {
            this._panelMenu.close(animate);
        }
    }

    setInOverflow(inOverflow) {
        let changed = (this._inOverflow !== inOverflow);
        this._inOverflow = inOverflow;

        if (inOverflow) {
            this.actor.add_style_class_name('xapp-overflow-slot');
            this._tile.add_style_class_name('xapp-overflow-tile');
            this.actor.x_expand = false;
            this.actor.y_expand = false;
            this.actor.reactive = true;
        } else {
            this.actor.remove_style_class_name('xapp-overflow-slot');
            this._tile.remove_style_class_name('xapp-overflow-tile');
            this.actor.x_expand = true;
            this.actor.y_expand = true;
            this.actor.reactive = !global.settings.get_boolean('panel-edit-mode');
        }

        if (changed) {
            this.actor.remove_style_class_name('xapp-status-pressed');
            this.actor.remove_style_class_name('xapp-status-open');
            this._createTooltip(inOverflow);
        }

        this.setOrientation(this.tray.orientation);
    }

    setDarkMode(isDark) {
        this._isDark = Boolean(isDark);
        let themeClass = this._isDark ? 'xapp-panel-dark' : 'xapp-panel-light';
        let desired = `xapp-drives-menu ${themeClass}`;
        let classChanged = (this._lastMenuStyleClass !== desired);
        this._lastMenuStyleClass = desired;

        for (let menu of [this._panelMenu, this._overflowChildMenu]) {
            if (!menu || !menu.actor || menu.actor.is_finalized()) continue;
            if (classChanged) {
                menu.setCustomStyleClass(desired);
            }
            if (menu.box && !menu.box.is_finalized()) {
                menu.box.remove_style_class_name('xapp-drives-box-dark');
                menu.box.remove_style_class_name('xapp-drives-box-light');
                menu.box.add_style_class_name(this._isDark ? 'xapp-drives-box-dark' : 'xapp-drives-box-light');
            }
        }
    }

    setOrientation(orientation) {
        if (this._panelMenu) {
            this._panelMenu.setOrientation(orientation);
        }
        if (this._overflowChildMenu) {
            this._overflowChildMenu.setOrientation(orientation);
        }

        if (this._inOverflow) {
            this.actor.vertical = false;
            this.actor.remove_style_class_name('vertical');
            let tileSize = this.tray.getOverflowTileSize();
            this._tile.set_style(`min-width: ${tileSize}px; min-height: ${tileSize}px;`);
            return;
        }

        let isVertical = (orientation == St.Side.LEFT || orientation == St.Side.RIGHT);
        if (isVertical) {
            this.actor.vertical = true;
            this.actor.add_style_class_name('vertical');
        } else {
            this.actor.vertical = false;
            this.actor.remove_style_class_name('vertical');
        }

        let symbolicSize = this.tray.getPanelIconSize(St.IconType.SYMBOLIC) || 16;
        let tileSize = this.tray.getPanelTileSize(symbolicSize);
        if (isVertical) {
            this._tile.set_style(`min-height: ${tileSize}px; min-width: 0;`);
        } else {
            this._tile.set_style(`min-width: ${tileSize}px; min-height: 0;`);
        }
    }

    refresh() {
        if (this._destroyed || !this.actor || this.actor.is_finalized()) return;
        this.iconName = resolveSymbolicIcon([
            'xsi-media-removable-symbolic',
            'xsi-media-removable',
            'drive-removable-media-symbolic'
        ]);
        this._icon.set_icon_name(this.iconName);
        this._icon.set_icon_size(this.tray.getPanelIconSize(St.IconType.SYMBOLIC));
        this.setOrientation(this.tray.orientation);
    }

    destroy() {
        this._destroyed = true;
        this.closeMenu(false);
        this._clearDriveTooltips();

        if (this._syncDebounceId > 0) {
            Mainloop.source_remove(this._syncDebounceId);
            this._syncDebounceId = 0;
        }
        if (this._volumeMonitor && this._vmSignalIds) {
            for (let id of this._vmSignalIds) {
                try { this._volumeMonitor.disconnect(id); } catch (e) {}
            }
            this._vmSignalIds = [];
        }
        this._volumeMonitor = null;
        if (this._panelMenuOpenId > 0 && this._panelMenu) {
            try { this._panelMenu.disconnect(this._panelMenuOpenId); } catch (e) {}
            this._panelMenuOpenId = 0;
        }
        if (this._childMenuOpenId > 0 && this._overflowChildMenu) {
            try { this._overflowChildMenu.disconnect(this._childMenuOpenId); } catch (e) {}
            this._childMenuOpenId = 0;
        }
        if (this.tray && this.tray.overflowMenu && this._overflowChildMenu) {
            try { this.tray.overflowMenu.removeChildMenu(this._overflowChildMenu); } catch (e) {}
        }
        if (this._overflowChildMenu) {
            try { this._overflowChildMenu.destroy(); } catch (e) {}
            this._overflowChildMenu = null;
        }
        if (this._menuManager && this._panelMenu) {
            try { this._menuManager.removeMenu(this._panelMenu); } catch (e) {}
        }
        if (this._panelMenu) {
            try { this._panelMenu.destroy(); } catch (e) {}
            this._panelMenu = null;
        }
        this._menuManager = null;

        if (this._tooltip) {
            try { this._tooltip.destroy(); } catch (e) {}
            this._tooltip = null;
        }

        if (this.actor && !this.actor.is_finalized()) {
            let parent = this.actor.get_parent();
            if (parent) parent.remove_child(this.actor);
            this.actor.destroy();
        }
    }
}

/* ============================================================================
 * FLUENT TRAY CONTROLLER (Merged XApp Status Icons + Collapsible Overflow)
 * ============================================================================ */
var FluentTrayController = class FluentTrayController {
    constructor(applet, orientation) {
        this.applet = applet;
        this.settings = applet.settings;
        this.orientation = orientation;
        this._destroyed = false;
        this._layingOut = false;
        this._visibleOverflowCount = 0;
        this._contextMenuPrepared = false;
        this._appMenuStartTimerId = 0;
        this._appMenuPollId = 0;
        this._appMenuWindowCreatedId = 0;
        this._appMenuFocusWindowId = 0;
        this._watchedAppMenuIcon = null;
        this._watchedAppMenuButton = 0;
        this._sawAppMenu = false;
        this._appIndex = null;
        this._busPidCache = {};
        this._isDark = true;

        this.settings.bind('showSystemTray', 'showSystemTray', () => this._onSettingsChanged());
        this.settings.bind('enable-collapse', 'enableCollapse', () => this._onSettingsChanged());
        this.settings.bind('new-icons-default', 'newIconsDefault', () => this._onSettingsChanged());
        this.settings.bind('always-show-chevron', 'alwaysShowChevron', () => this._onSettingsChanged());
        this.settings.bind('grid-columns', 'gridColumns', () => this._onSettingsChanged());
        this.settings.bind('showRemovableDrives', 'showRemovableDrives', () => this._onSettingsChanged());
        this.settings.bind('removableDrivesLocation', 'removableDrivesLocation', () => this._onSettingsChanged());
        this.settings.bind('icon-states', 'iconStates', () => this._onSettingsChanged());

        if (!this.iconStates || typeof this.iconStates !== 'object' || Array.isArray(this.iconStates)) {
            this.iconStates = {};
        }

        // One-time migration of pinned/collapsed choices from standalone fluent-xapp-status@tylerlmelton
        this._migrateLegacyPinStates();

        let isHorizontal = (this.orientation == St.Side.TOP || this.orientation == St.Side.BOTTOM);
        this.manager_container = new St.BoxLayout({
            vertical: !isHorizontal,
            style: isHorizontal ? HORIZONTAL_STYLE : VERTICAL_STYLE
        });
        this.actor = this.manager_container;

        this.signalManager = new SignalManager.SignalManager(null);
        this._scaleUpdateId = 0;
        this._panelConnected = false;

        this._initChevronButton();
        this._initOverflowMenu();
        this._initContextMenu();

        this._drivesIcon = new RemovableDrivesTrayIcon(this);
        this.manager_container.add_actor(this._drivesIcon.actor);

        this._recording_indicator = new RecorderIcon(this);
        this.manager_container.add_actor(this._recording_indicator.actor);

        this.statusIcons = {};
        this.ignoredProxies = {};

        this.monitor = new XApp.StatusIconMonitor();
        this.signalManager.connect(this.monitor, 'icon-added', this.onMonitorIconAdded, this);
        this.signalManager.connect(this.monitor, 'icon-removed', this.onMonitorIconRemoved, this);

        this.signalManager.connect(Gtk.IconTheme.get_default(), 'changed', this.on_icon_theme_changed, this);
        this.signalManager.connect(Cinnamon.AppSystem.get_default(), 'installed-changed', this._invalidateAppIndex, this);
        this.signalManager.connect(global.settings, 'changed::panel-edit-mode', this.on_panel_edit_mode_changed, this);
        this.signalManager.connect(Main.systrayManager, 'changed', this.onSystrayRolesChanged, this);

        this.attachToPanel();
        this.signalManager.connect(global, 'scale-changed', this.ui_scale_changed, this);

        this._refreshChevron();
        this.layoutIcons();
    }

    get showSystemTray() {
        return this.applet.showSystemTray !== false;
    }

    get enableCollapse() {
        return this.applet.enableCollapse !== false;
    }

    get newIconsDefault() {
        return this.applet.newIconsDefault || 'overflow';
    }

    get alwaysShowChevron() {
        return Boolean(this.applet.alwaysShowChevron);
    }

    get gridColumns() {
        return this.applet.gridColumns || 4;
    }

    get iconStates() {
        return this.applet.iconStates;
    }

    set iconStates(val) {
        this.applet.iconStates = val;
    }

    get showRemovableDrives() {
        return this.applet.showRemovableDrives !== false;
    }

    get removableDrivesLocation() {
        return this.applet.removableDrivesLocation || 'overflow';
    }

    isRemovableDrivesPinned() {
        if (!this.enableCollapse) return true;
        return this.removableDrivesLocation === 'pinned';
    }

    setRemovableDrivesPinned(pinned) {
        let next = pinned ? 'pinned' : 'overflow';
        this.applet.removableDrivesLocation = next;
        this.settings.setValue('removableDrivesLocation', next);
        this.layoutIcons();
    }

    toggleRemovableDrivesPinned() {
        this.setRemovableDrivesPinned(!this.isRemovableDrivesPinned());
    }

    attachToPanel() {
        if (!this._panelConnected && this.applet.panel) {
            this._panelConnected = true;
            this.signalManager.connect(this.applet.panel, 'icon-size-changed', this.icon_size_changed, this);
        }
    }

    _migrateLegacyPinStates() {
        try {
            if (Object.keys(this.iconStates || {}).length > 0) return;

            let legacyDir = GLib.build_filenamev([
                GLib.get_user_config_dir(),
                'cinnamon',
                'spices',
                'fluent-xapp-status@tylerlmelton'
            ]);
            let dirFile = Gio.File.new_for_path(legacyDir);
            if (!dirFile.query_exists(null)) return;

            let enumerator = dirFile.enumerate_children('standard::name', Gio.FileQueryInfoFlags.NONE, null);
            let info;
            while ((info = enumerator.next_file(null)) !== null) {
                let name = info.get_name();
                if (!name.endsWith('.json')) continue;
                let filePath = GLib.build_filenamev([legacyDir, name]);
                let [ok, bytes] = GLib.file_get_contents(filePath);
                if (!ok || !bytes) continue;
                let parsed = JSON.parse(ByteArray.toString(bytes));
                let legacyStates = parsed && parsed['icon-states'] ? parsed['icon-states'].value : null;
                if (legacyStates && typeof legacyStates === 'object' && Object.keys(legacyStates).length > 0) {
                    this._saveIconStates(legacyStates);
                    global.log('[fluent-tray-and-controls] Migrated tray pin states from fluent-xapp-status@tylerlmelton');
                    break;
                }
            }
            enumerator.close(null);
        } catch (e) {
            // Non-fatal if legacy config is absent or unreadable
        }
    }

    getPanelIconSize(iconType) {
        return this.applet.getPanelIconSize(iconType) || 16;
    }

    setDarkMode(isDark) {
        let nextDark = Boolean(isDark);
        let modeChanged = (this._isDark !== nextDark);
        this._isDark = nextDark;
        let themeClass = this._isDark ? 'xapp-panel-dark' : 'xapp-panel-light';

        if (this.applet.actor && !this.applet.actor.is_finalized()) {
            this.applet.actor.remove_style_class_name('xapp-panel-dark');
            this.applet.actor.remove_style_class_name('xapp-panel-light');
            this.applet.actor.add_style_class_name(themeClass);
        }

        if (this.overflowMenu && this.overflowMenu.actor && !this.overflowMenu.actor.is_finalized()) {
            let desiredClass = `xapp-overflow-menu ${themeClass}`;
            if (this._lastOverflowStyleClass !== desiredClass) {
                this._lastOverflowStyleClass = desiredClass;
                this.overflowMenu.setCustomStyleClass(desiredClass);
            }
            if (this.overflowMenu.box && !this.overflowMenu.box.is_finalized()) {
                this.overflowMenu.box.remove_style_class_name('xapp-overflow-box-dark');
                this.overflowMenu.box.remove_style_class_name('xapp-overflow-box-light');
                this.overflowMenu.box.add_style_class_name(this._isDark ? 'xapp-overflow-box-dark' : 'xapp-overflow-box-light');
            }
        }

        if (this._drivesIcon) {
            this._drivesIcon.setDarkMode(this._isDark);
        }

        if (modeChanged && this.statusIcons) {
            this.refreshIcons();
        }
    }

    _initChevronButton() {
        this._chevronActor = new St.BoxLayout({
            style_class: 'xapp-status-slot xapp-chevron-slot',
            reactive: !global.settings.get_boolean('panel-edit-mode'),
            track_hover: true,
            x_expand: true,
            y_expand: true,
            visible: false
        });

        this._chevronTile = new St.Bin({
            style_class: 'xapp-status-tile xapp-chevron-tile',
            x_align: St.Align.MIDDLE,
            y_align: St.Align.MIDDLE,
            x_fill: false,
            y_fill: false,
            x_expand: true,
            y_expand: true
        });
        this._chevronActor.add(this._chevronTile, {
            expand: true,
            x_fill: true,
            y_fill: true
        });

        this._chevronIcon = new St.Icon({
            style_class: 'xapp-chevron-icon',
            icon_type: St.IconType.SYMBOLIC,
            icon_name: this._resolveChevronIconName(false)
        });
        this._chevronTile.set_child(this._chevronIcon);

        this._chevronTooltip = new Tooltips.PanelItemTooltip(
            { actor: this._chevronActor, _applet: this.applet },
            'Show hidden icons',
            this.orientation
        );

        this.signalManager.connect(this._chevronActor, 'button-press-event', this._onChevronButtonPress, this);
        this.signalManager.connect(this._chevronActor, 'button-release-event', this._onChevronButtonRelease, this);
        this.signalManager.connect(this._chevronActor, 'leave-event', this._onChevronLeave, this);

        this.manager_container.add_actor(this._chevronActor);
    }

    _initOverflowMenu() {
        this._overflowMenuManager = new PopupMenu.PopupMenuManager(this.applet);
        this.overflowMenu = new Applet.AppletPopupMenu(
            { actor: this._chevronActor, _applet: this.applet },
            this.orientation
        );
        this._lastOverflowStyleClass = 'xapp-overflow-menu xapp-panel-dark';
        this.overflowMenu.setCustomStyleClass(this._lastOverflowStyleClass);
        this.overflowMenu.box.add_style_class_name('xapp-overflow-box-dark');
        this._overflowMenuManager.addMenu(this.overflowMenu);

        this._overflowGrid = new St.BoxLayout({
            vertical: true,
            style_class: 'xapp-overflow-grid'
        });
        this.overflowMenu.addActor(this._overflowGrid);

        this._overflowEmptyLabel = new St.Label({
            text: 'No hidden icons',
            style_class: 'xapp-overflow-empty-label'
        });
        this._overflowEmptyBin = new St.Bin({
            child: this._overflowEmptyLabel,
            x_align: St.Align.MIDDLE,
            y_align: St.Align.MIDDLE,
            style_class: 'xapp-overflow-empty-bin',
            visible: false
        });
        this.overflowMenu.addActor(this._overflowEmptyBin);

        this.signalManager.connect(this.overflowMenu, 'open-state-changed', this._onOverflowOpenStateChanged, this);
    }

    _initContextMenu() {
        this._contextMenuSection = new PopupMenu.PopupMenuSection();
        this._contextMenuSeparator = new PopupMenu.PopupSeparatorMenuItem();

        this.applet._applet_context_menu.addMenuItem(this._contextMenuSection);
        this.applet._applet_context_menu.addMenuItem(this._contextMenuSeparator);

        this.signalManager.connect(this.applet._applet_context_menu, 'open-state-changed', (menu, open) => {
            if (open) {
                this.closeOverflowMenu(false);
                this.closeDrivesMenu(false);
                if (!this._contextMenuPrepared) {
                    this._rebuildContextMenu();
                }
                this._contextMenuPrepared = false;
            }
        }, this);
    }

    _resolveChevronIconName(isOpen) {
        let dir;
        switch (this.orientation) {
            case St.Side.TOP:
                dir = isOpen ? 'up' : 'down';
                break;
            case St.Side.LEFT:
                dir = isOpen ? 'left' : 'right';
                break;
            case St.Side.RIGHT:
                dir = isOpen ? 'right' : 'left';
                break;
            case St.Side.BOTTOM:
            default:
                dir = isOpen ? 'down' : 'up';
                break;
        }

        const candidates = {
            up: ['pan-up-symbolic', 'xsi-pan-up', 'go-up-symbolic'],
            down: ['pan-down-symbolic', 'xsi-pan-down', 'go-down-symbolic'],
            left: ['pan-start-symbolic', 'xsi-pan-start', 'go-previous-symbolic'],
            right: ['pan-end-symbolic', 'xsi-pan-end', 'go-next-symbolic']
        };

        let iconTheme = Gtk.IconTheme.get_default();
        if (iconTheme) {
            for (let name of candidates[dir]) {
                if (iconTheme.has_icon(name)) {
                    return name;
                }
            }
        }
        return candidates[dir][0];
    }

    _refreshChevron() {
        if (!this._chevronActor || this._chevronActor.is_finalized()) return;

        let isVertical = (this.orientation == St.Side.LEFT || this.orientation == St.Side.RIGHT);
        if (isVertical) {
            this._chevronActor.vertical = true;
            this._chevronActor.add_style_class_name('vertical');
        } else {
            this._chevronActor.vertical = false;
            this._chevronActor.remove_style_class_name('vertical');
        }

        let symbolicSize = this.getPanelIconSize(St.IconType.SYMBOLIC) || 16;
        let chevronIconSize = Math.max(12, Math.round(symbolicSize * 0.85));
        let chevronTileSize = this.getPanelTileSize(chevronIconSize);
        if (isVertical) {
            this._chevronTile.set_style(`min-height: ${chevronTileSize}px; min-width: 0;`);
        } else {
            this._chevronTile.set_style(`min-width: ${chevronTileSize}px; min-height: 0;`);
        }

        this._chevronIcon.set_icon_size(chevronIconSize);
        this._chevronIcon.set_icon_name(this._resolveChevronIconName(Boolean(this.overflowMenu && this.overflowMenu.isOpen)));

        this._updateChevronTooltip();
    }

    _updateChevronTooltip() {
        if (!this._chevronTooltip) return;

        let isOpen = Boolean(this.overflowMenu && this.overflowMenu.isOpen);
        if (isOpen) {
            this._chevronTooltip.set_text('Hide hidden icons');
        } else if (this._visibleOverflowCount > 0) {
            let count = this._visibleOverflowCount;
            let noun = count === 1 ? 'icon' : 'icons';
            this._chevronTooltip.set_text(`Show hidden icons (${count} ${noun})`);
        } else {
            this._chevronTooltip.set_text('Hidden icons (Right-click to manage)');
        }
    }

    _onChevronButtonPress(actor, event) {
        if (this._chevronTooltip) {
            this._chevronTooltip.hide();
        }

        let button = event.get_button();
        if (button === Clutter.BUTTON_PRIMARY) {
            this._chevronActor.add_style_class_name('xapp-status-pressed');
            this.toggleOverflowMenu();
            return Clutter.EVENT_STOP;
        }

        if (button === Clutter.BUTTON_SECONDARY) {
            this.closeOverflowMenu(false);
            this.prepareContextMenu();
            return Clutter.EVENT_PROPAGATE;
        }

        return Clutter.EVENT_STOP;
    }

    _onChevronButtonRelease() {
        this._chevronActor.remove_style_class_name('xapp-status-pressed');
        return Clutter.EVENT_STOP;
    }

    _onChevronLeave() {
        this._chevronActor.remove_style_class_name('xapp-status-pressed');
    }

    _onOverflowOpenStateChanged(menu, open) {
        if (this._destroyed) return;

        if (open) {
            this.applet.closeQuickSettings(false);
            this._chevronActor.remove_style_class_name('xapp-status-pressed');
            this._chevronActor.add_style_class_name('xapp-status-open');
            this.setDarkMode(this._isDark);
        } else {
            this._cancelAppMenuWatch();
            this.closeDrivesMenu(false);
            this._chevronActor.remove_style_class_name('xapp-status-open');
            this._chevronActor.remove_style_class_name('xapp-status-pressed');
            for (let key in this.statusIcons) {
                let icon = this.statusIcons[key];
                icon._overflowPressInfo = null;
                if (icon._inOverflow && icon._tooltip) {
                    icon._tooltip._hide();
                }
            }
        }

        this._chevronIcon.set_icon_name(this._resolveChevronIconName(open));
        this._updateChevronTooltip();
    }

    toggleOverflowMenu() {
        if (!this.showSystemTray || !this.enableCollapse || !this.overflowMenu) return;

        this.applet.closeQuickSettings(false);
        this.closeDrivesMenu(false);
        if (this.applet._applet_context_menu.isOpen) {
            this.applet._applet_context_menu.close(false);
        }

        if (this.overflowMenu.isOpen) {
            this.overflowMenu.close(true);
        } else {
            this.overflowMenu.open(true);
        }
    }

    closeOverflowMenu(animate = false) {
        this._cancelAppMenuWatch();
        if (this.overflowMenu && this.overflowMenu.isOpen) {
            this.overflowMenu.close(animate);
        }
    }

    closeDrivesMenu(animate = false) {
        if (this._drivesIcon) {
            this._drivesIcon.closeMenu(animate);
        }
    }

    isWatchingAppMenu(icon) {
        return Boolean(this._watchedAppMenuIcon && this._watchedAppMenuIcon === icon);
    }

    markAppMenuOpened(icon) {
        if (this.isWatchingAppMenu(icon)) {
            this._sawAppMenu = true;
        }
    }

    notifyAppMenuClosed(icon) {
        if (!this.isWatchingAppMenu(icon)) return;
        this._sawAppMenu = true;
        if (this._appMenuStartTimerId > 0) {
            Mainloop.source_remove(this._appMenuStartTimerId);
            this._appMenuStartTimerId = 0;
        }
        this._appMenuStartTimerId = Mainloop.timeout_add(90, () => {
            this._appMenuStartTimerId = 0;
            if (this._destroyed || !this.overflowMenu || !this.overflowMenu.isOpen) {
                return GLib.SOURCE_REMOVE;
            }
            this._startAppMenuRegrabPoll();
            return GLib.SOURCE_REMOVE;
        });
    }

    _isRealAppWindow(win) {
        if (!win) return false;
        if (win.is_override_redirect && win.is_override_redirect()) return false;
        let type = win.get_window_type ? win.get_window_type() : Meta.WindowType.NORMAL;
        return (
            type === Meta.WindowType.NORMAL ||
            type === Meta.WindowType.DIALOG ||
            type === Meta.WindowType.MODAL_DIALOG ||
            type === Meta.WindowType.UTILITY
        );
    }

    suspendOverflowForAppMenu(icon, button) {
        this._cancelAppMenuWatch();
        this._watchedAppMenuIcon = icon;
        this._watchedAppMenuButton = button;
        this._sawAppMenu = false;

        let initialFocusWindow = global.display ? global.display.focus_window : null;

        if (this._overflowMenuManager && this._overflowMenuManager.grabbed) {
            this._overflowMenuManager._ungrab();
        }

        if (global.display) {
            this._appMenuWindowCreatedId = global.display.connect('window-created', (display, win) => {
                if (this._isRealAppWindow(win)) {
                    this.closeOverflowMenu(false);
                }
            });
            this._appMenuFocusWindowId = global.display.connect('notify::focus-window', () => {
                let focusWin = global.display.focus_window;
                if (focusWin && focusWin !== initialFocusWindow && this._isRealAppWindow(focusWin)) {
                    this.closeOverflowMenu(false);
                }
            });
        }

        this._appMenuStartTimerId = Mainloop.timeout_add(220, () => {
            this._appMenuStartTimerId = 0;
            this._startAppMenuRegrabPoll();
            return GLib.SOURCE_REMOVE;
        });
    }

    _startAppMenuRegrabPoll() {
        if (this._destroyed || !this.overflowMenu || !this.overflowMenu.isOpen) {
            this._cancelAppMenuWatch();
            return;
        }

        const attemptRegrab = () => {
            if (this._destroyed || !this.overflowMenu || !this.overflowMenu.isOpen) {
                this._cancelAppMenuWatch();
                return GLib.SOURCE_REMOVE;
            }

            if (this._overflowMenuManager && this._overflowMenuManager.grabbed) {
                this._cancelAppMenuWatch();
                return GLib.SOURCE_REMOVE;
            }

            let watched = this._watchedAppMenuIcon;
            if (watched && !watched.actor.is_finalized() && watched.proxy &&
                (watched.proxy.secondary_menu_is_open || watched.proxy.primary_menu_is_open)) {
                this._sawAppMenu = true;
                return GLib.SOURCE_CONTINUE;
            }

            let acquired = (typeof Main.tryPushModal === 'function' && Cinnamon.ActionMode)
                ? Main.tryPushModal(this.applet.actor, undefined, 0, Cinnamon.ActionMode.POPUP, () => this.closeOverflowMenu(true))
                : Main.pushModal(this.applet.actor);
            if (acquired) {
                Main.popModal(this.applet.actor);
                let shouldClose = (!this._sawAppMenu && this._watchedAppMenuButton === Clutter.BUTTON_PRIMARY);
                this._cancelAppMenuWatch();
                if (shouldClose) {
                    this.closeOverflowMenu(false);
                } else {
                    this._regrabOverflowMenu();
                }
                return GLib.SOURCE_REMOVE;
            }

            this._sawAppMenu = true;
            return GLib.SOURCE_CONTINUE;
        };

        if (this._appMenuPollId > 0) {
            Mainloop.source_remove(this._appMenuPollId);
            this._appMenuPollId = 0;
        }

        if (attemptRegrab() === GLib.SOURCE_CONTINUE) {
            this._appMenuPollId = Mainloop.timeout_add(100, attemptRegrab);
        }
    }

    _regrabOverflowMenu() {
        this._cancelAppMenuWatch();
        if (this._destroyed || !this.overflowMenu || !this.overflowMenu.isOpen) return;

        if (this._overflowMenuManager && !this._overflowMenuManager.grabbed) {
            this._overflowMenuManager._grab();
            if (this._overflowMenuManager.grabbed &&
                this.overflowMenu.actor &&
                !this.overflowMenu.actor.is_finalized()) {
                this.overflowMenu.actor.grab_key_focus();
            }
        }
        for (let key in this.statusIcons) {
            let icon = this.statusIcons[key];
            if (icon._inOverflow && !icon.actor.is_finalized()) {
                icon._updateMenuOpenState();
                icon.actor.sync_hover();
            }
        }
    }

    _cancelAppMenuWatch() {
        if (this._appMenuStartTimerId > 0) {
            Mainloop.source_remove(this._appMenuStartTimerId);
            this._appMenuStartTimerId = 0;
        }
        if (this._appMenuPollId > 0) {
            Mainloop.source_remove(this._appMenuPollId);
            this._appMenuPollId = 0;
        }
        if (this._appMenuWindowCreatedId > 0 && global.display) {
            global.display.disconnect(this._appMenuWindowCreatedId);
            this._appMenuWindowCreatedId = 0;
        }
        if (this._appMenuFocusWindowId > 0 && global.display) {
            global.display.disconnect(this._appMenuFocusWindowId);
            this._appMenuFocusWindowId = 0;
        }
        this._watchedAppMenuIcon = null;
        this._watchedAppMenuButton = 0;
        this._sawAppMenu = false;
    }

    prepareContextMenu() {
        this._rebuildContextMenu();
        this._contextMenuPrepared = true;
    }

    openContextMenu() {
        this.closeOverflowMenu(false);
        this.prepareContextMenu();
        if (this.applet._applet_context_menu && this.applet._applet_context_menu._getMenuItems().length > 0) {
            this.applet._applet_context_menu.open(true);
        }
    }

    _invalidateAppIndex() {
        this._appIndex = null;
        for (let key in this.statusIcons) {
            this.statusIcons[key]._resolvedIdentity = null;
        }
    }

    _ensureAppIndex() {
        if (this._appIndex) return this._appIndex;

        let byId = {};
        let byWmClass = {};
        let byExec = {};
        let byLoose = {};

        const addEntry = (map, rawKey, appInfo) => {
            if (!rawKey) return;
            let key = rawKey.trim().toLowerCase();
            if (!key) return;
            let existing = map[key];
            if (!existing || (!existing.should_show() && appInfo.should_show())) {
                map[key] = appInfo;
            }
        };

        try {
            let allApps = Gio.AppInfo.get_all();
            for (let appInfo of allApps) {
                if (!appInfo) continue;

                let id = (appInfo.get_id() || '').replace(/\.desktop$/i, '');
                if (id) {
                    addEntry(byId, id, appInfo);

                    if (id.includes('.')) {
                        let lastSeg = id.split('.').pop();
                        addEntry(byLoose, lastSeg, appInfo);
                        let strippedSeg = lastSeg.replace(/(_app|-app|-desktop|-bin)$/i, '');
                        if (strippedSeg && strippedSeg !== lastSeg) {
                            addEntry(byLoose, strippedSeg, appInfo);
                        }
                    }

                    let strippedId = id.replace(/(_app|-app|-desktop|-bin)$/i, '');
                    if (strippedId && strippedId !== id) {
                        addEntry(byLoose, strippedId, appInfo);
                    }
                }

                if (typeof appInfo.get_startup_wm_class === 'function') {
                    let wmClass = appInfo.get_startup_wm_class();
                    if (wmClass) addEntry(byWmClass, wmClass, appInfo);
                }

                let exec = appInfo.get_executable ? appInfo.get_executable() : null;
                if (exec) {
                    let execBase = GLib.path_get_basename(exec).toLowerCase();
                    if (!isGenericProcessName(execBase)) {
                        addEntry(byExec, execBase, appInfo);
                        let strippedExec = execBase.replace(/(_app|-app|-desktop|-bin)$/i, '');
                        if (strippedExec && strippedExec !== execBase) {
                            addEntry(byLoose, strippedExec, appInfo);
                        }
                    }
                }

                if (typeof appInfo.get_string === 'function') {
                    let iconKey = appInfo.get_string('Icon');
                    if (iconKey) {
                        let iconBase = GLib.path_get_basename(iconKey)
                            .replace(/\.(png|svg|xpm|ico)$/i, '')
                            .replace(/-symbolic$/i, '')
                            .toLowerCase();
                        if (iconBase && !GENERIC_ICON_NAMES.has(iconBase)) {
                            addEntry(byLoose, iconBase, appInfo);
                        }
                    }
                }

                let name = appInfo.get_name ? appInfo.get_name() : null;
                if (name) {
                    addEntry(byLoose, name, appInfo);
                    addEntry(byLoose, name.replace(/\s+/g, '-'), appInfo);
                }
            }
        } catch (e) {
            global.logError(`[fluent-tray-and-controls] Failed to index desktop apps: ${e.message}`);
        }

        this._appIndex = { byId, byWmClass, byExec, byLoose };
        return this._appIndex;
    }

    _lookupAppInfo(candidates) {
        if (!candidates || candidates.length === 0) return null;

        let index = this._ensureAppIndex();
        let normalized = [];
        let seen = new Set();

        const pushVariant = (token) => {
            if (!token) return;
            let clean = token.trim().toLowerCase().replace(/\.desktop$/i, '');
            if (!clean || isGibberishName(clean) || isGenericProcessName(clean) || seen.has(clean)) {
                return;
            }
            seen.add(clean);
            normalized.push(clean);
        };

        for (let raw of candidates) {
            if (!raw) continue;
            let trimmed = raw.trim();
            if (!trimmed || isGibberishName(trimmed)) continue;
            pushVariant(trimmed);

            let strippedPrefix = trimmed.replace(/^org\.x\.StatusIcon\./i, '');
            pushVariant(strippedPrefix);

            if (strippedPrefix.includes('.')) {
                let lastSeg = strippedPrefix.split('.').pop();
                pushVariant(lastSeg);
            }

            let strippedSuffix = strippedPrefix.replace(/(_app|-app|-desktop|-bin|-tray|-indicator)$/i, '');
            pushVariant(strippedSuffix);
        }

        for (let token of normalized) { if (index.byId[token]) return index.byId[token]; }
        for (let token of normalized) { if (index.byWmClass[token]) return index.byWmClass[token]; }
        for (let token of normalized) { if (index.byExec[token]) return index.byExec[token]; }
        for (let token of normalized) { if (index.byLoose[token]) return index.byLoose[token]; }

        return null;
    }

    _getPidForBusName(busName) {
        if (!busName) return 0;
        if (busName in this._busPidCache) return this._busPidCache[busName];

        let pid = 0;
        try {
            let reply = Gio.DBus.session.call_sync(
                'org.freedesktop.DBus',
                '/org/freedesktop/DBus',
                'org.freedesktop.DBus',
                'GetConnectionUnixProcessID',
                new GLib.Variant('(s)', [busName]),
                new GLib.VariantType('(u)'),
                Gio.DBusCallFlags.NONE,
                250,
                null
            );
            if (reply) pid = reply.get_child_value(0).get_uint32();
        } catch (e) {
            pid = 0;
        }

        this._busPidCache[busName] = pid;
        return pid;
    }

    _extractPidForIcon(icon_proxy) {
        let rawName = (icon_proxy.name || '').trim();
        let sniMatch = rawName.match(/^org\.(?:freedesktop|kde)\.StatusNotifierItem-(\d+)(?:-\d+)?$/i);
        if (sniMatch) return parseInt(sniMatch[1], 10);

        if (isBusName(rawName)) {
            let pid = this._getPidForBusName(rawName);
            if (pid > 0) return pid;
        }

        let proxyBusName = icon_proxy.get_name ? icon_proxy.get_name() : '';
        if (proxyBusName) {
            let pid = this._getPidForBusName(proxyBusName);
            if (pid > 0) {
                let comm = readProcText(`/proc/${pid}/comm`).toLowerCase();
                if (comm && comm !== 'xapp-sn-watcher') return pid;
            }
        }
        return 0;
    }

    _findWindowAppForPid(pid) {
        if (!pid) return null;
        try {
            let tracker = Cinnamon.WindowTracker.get_default();
            let actors = global.get_window_actors();
            for (let actor of actors) {
                let win = actor.get_meta_window ? actor.get_meta_window() : null;
                if (!win || win.get_pid() !== pid) continue;
                let app = tracker.get_window_app(win);
                if (app && !app.is_window_backed()) return app;
            }
        } catch (e) {}
        return null;
    }

    _extractProcessInfo(pid) {
        let result = { flatpakId: null, comm: null, cmdCandidates: [] };
        if (!pid || pid <= 0) return result;

        let cgroup = readProcText(`/proc/${pid}/cgroup`);
        if (cgroup) {
            let flatpakMatch = cgroup.match(/app-flatpak-([A-Za-z0-9_.-]+?)-\d+\.scope/);
            if (flatpakMatch) {
                result.flatpakId = flatpakMatch[1];
                result.cmdCandidates.push(flatpakMatch[1]);
            }
        }

        let comm = readProcText(`/proc/${pid}/comm`);
        if (comm && !isGenericProcessName(comm)) {
            result.comm = comm;
            result.cmdCandidates.push(comm);
        }

        let args = readProcArgs(pid);
        if (args.length > 0) {
            let exePath = args[0];
            let exeBase = GLib.path_get_basename(exePath);

            let mountMatch = exePath.match(/\/\.mount_([A-Za-z0-9._-]+?)(?:[A-Za-z0-9]{6})?\//);
            if (mountMatch && !isGenericProcessName(mountMatch[1])) {
                result.cmdCandidates.push(mountMatch[1]);
            }

            if (exeBase && !isGenericProcessName(exeBase)) {
                result.cmdCandidates.push(exeBase);
            }

            for (let i = 1; i < Math.min(args.length, 8); i++) {
                let arg = args[i];
                if (!arg) continue;

                let appIdFlag = arg.match(/^--app-id=([A-Za-z0-9_.-]+)$/);
                if (appIdFlag) {
                    result.cmdCandidates.push(appIdFlag[1]);
                    continue;
                }

                if (arg.startsWith('-')) continue;

                let asarMatch = arg.match(/\/([^/]+)\/resources\/app\.asar/i);
                if (asarMatch && !isGenericProcessName(asarMatch[1])) {
                    result.cmdCandidates.push(asarMatch[1]);
                    continue;
                }

                if (/\.(py|js|jar|sh)$/i.test(arg)) {
                    let scriptBase = GLib.path_get_basename(arg).replace(/\.(py|js|jar|sh)$/i, '');
                    if (scriptBase && !isGenericProcessName(scriptBase) && scriptBase !== 'main' && scriptBase !== 'app') {
                        result.cmdCandidates.push(scriptBase);
                    }
                }
            }
        }

        return result;
    }

    probeSniMetadataAsync(statusIcon) {
        if (!statusIcon || !statusIcon.proxy) return;

        let rawName = (statusIcon.proxy.name || '').trim();
        if (!isBusName(rawName) && !isGenericSniName(rawName)) return;
        if (statusIcon._sniProbeKey === rawName) return;
        statusIcon._sniProbeKey = rawName;

        const tryInterface = (iface, fallbackIface) => {
            try {
                Gio.DBus.session.call(
                    rawName,
                    '/StatusNotifierItem',
                    'org.freedesktop.DBus.Properties',
                    'GetAll',
                    new GLib.Variant('(s)', [iface]),
                    new GLib.VariantType('(a{sv})'),
                    Gio.DBusCallFlags.NONE,
                    1000,
                    null,
                    (conn, res) => {
                        if (this._destroyed || statusIcon.actor.is_finalized()) return;
                        try {
                            let reply = conn.call_finish(res);
                            let props = reply.get_child_value(0).deep_unpack();
                            const unpack = (v) => (v && typeof v.deep_unpack === 'function') ? v.deep_unpack() : v;
                            let rawId = unpack(props.Id);
                            let rawTitle = unpack(props.Title);
                            let rawToolTip = unpack(props.ToolTip);

                            let sniId = (typeof rawId === 'string') ? rawId.trim() : '';
                            let sniTitle = (typeof rawTitle === 'string') ? rawTitle.trim() : '';
                            let sniTooltip = '';
                            if (Array.isArray(rawToolTip) && typeof rawToolTip[2] === 'string') {
                                sniTooltip = rawToolTip[2].trim();
                            }

                            if (sniId || sniTitle || sniTooltip) {
                                statusIcon._sniMetadata = { id: sniId, title: sniTitle, tooltip: sniTooltip };
                                statusIcon._resolvedIdentity = null;
                                this.layoutIcons();
                            }
                        } catch (e) {
                            if (fallbackIface) tryInterface(fallbackIface, null);
                        }
                    }
                );
            } catch (e) {
                if (fallbackIface) tryInterface(fallbackIface, null);
            }
        };

        tryInterface('org.kde.StatusNotifierItem', 'org.freedesktop.StatusNotifierItem');
    }

    _findStatusIconForProxy(icon_proxy) {
        if (!icon_proxy) return null;
        return this.statusIcons[this.getKey(icon_proxy)] || null;
    }

    resolveIconIdentity(icon_proxy, statusIcon = null) {
        if (!statusIcon) statusIcon = this._findStatusIconForProxy(icon_proxy);
        if (statusIcon && statusIcon._resolvedIdentity) return statusIcon._resolvedIdentity;

        let rawName = (icon_proxy.name || '').trim();
        let cleanRawName = rawName.replace(/^org\.x\.StatusIcon\./i, '').trim();
        let rawIsGibberish = isGibberishName(cleanRawName);

        let sni = statusIcon ? statusIcon._sniMetadata : null;
        let sniId = (sni && sni.id && !isGibberishName(sni.id)) ? sni.id : '';
        let sniTitle = (sni && sni.title && !isGibberishName(sni.title)) ? sni.title : '';

        let pid = this._extractPidForIcon(icon_proxy);
        let windowApp = pid ? this._findWindowAppForPid(pid) : null;
        let procInfo = pid ? this._extractProcessInfo(pid) : { flatpakId: null, comm: null, cmdCandidates: [] };

        let iconName = (icon_proxy.icon_name || '').trim();
        let iconToken = '';
        if (iconName) {
            let base = GLib.path_get_basename(iconName)
                .replace(/\.(png|svg|xpm|ico)$/i, '')
                .replace(/-symbolic$/i, '');
            if (base && !iconName.startsWith('/tmp/') && !GENERIC_ICON_NAMES.has(base.toLowerCase())) {
                iconToken = base;
            }
        }

        let tooltipTitle = cleanTooltipTitle(icon_proxy.tooltip_text || (sni ? sni.tooltip : ''));

        let lookupCandidates = [];
        if (procInfo.flatpakId) lookupCandidates.push(procInfo.flatpakId);
        if (sniId) lookupCandidates.push(sniId);
        if (!rawIsGibberish) lookupCandidates.push(cleanRawName);
        for (let c of procInfo.cmdCandidates) lookupCandidates.push(c);
        if (sniTitle) lookupCandidates.push(sniTitle);
        if (iconToken) lookupCandidates.push(iconToken);

        let appInfo = null;
        if (windowApp && windowApp.get_app_info) appInfo = windowApp.get_app_info();
        if (!appInfo) appInfo = this._lookupAppInfo(lookupCandidates);

        let persistentId = '';
        if (!rawIsGibberish) {
            persistentId = cleanRawName.toLowerCase();
        } else if (appInfo && appInfo.get_id()) {
            persistentId = appInfo.get_id().replace(/\.desktop$/i, '').toLowerCase();
        } else if (procInfo.flatpakId) {
            persistentId = procInfo.flatpakId.toLowerCase();
        } else if (sniId) {
            persistentId = sniId.toLowerCase();
        } else if (procInfo.cmdCandidates.length > 0) {
            persistentId = procInfo.cmdCandidates[0].toLowerCase();
        } else if (iconToken) {
            persistentId = `icon:${iconToken.toLowerCase()}`;
        } else if (sniTitle) {
            persistentId = `title:${sniTitle.toLowerCase()}`;
        } else if (tooltipTitle) {
            persistentId = `tooltip:${tooltipTitle.toLowerCase()}`;
        } else {
            persistentId = `path:${icon_proxy.get_object_path() || rawName || 'unknown'}`;
        }

        let displayName = '';
        if (windowApp && windowApp.get_name && windowApp.get_name()) {
            displayName = windowApp.get_name();
        } else if (appInfo && appInfo.get_name && appInfo.get_name()) {
            displayName = appInfo.get_name();
        } else if (sniTitle) {
            displayName = sniTitle;
        } else if (!rawIsGibberish) {
            displayName = prettifyAppName(cleanRawName);
        } else if (tooltipTitle) {
            displayName = tooltipTitle;
        } else if (sniId) {
            displayName = prettifyAppName(sniId);
        } else if (procInfo.cmdCandidates.length > 0) {
            displayName = prettifyAppName(procInfo.cmdCandidates[0]);
        } else if (iconToken) {
            displayName = prettifyAppName(iconToken);
        } else {
            displayName = rawName || persistentId;
        }

        let appIcon = (appInfo && appInfo.get_icon) ? appInfo.get_icon() : null;
        let identity = { persistentId, displayName, appInfo, appIcon };

        if (statusIcon && !isGibberishName(displayName)) {
            statusIcon._resolvedIdentity = identity;
        }
        return identity;
    }

    getPersistentId(icon_proxy) {
        return this.resolveIconIdentity(icon_proxy).persistentId;
    }

    isIconPinned(icon_proxy) {
        if (!this.enableCollapse) return true;

        let id = this.getPersistentId(icon_proxy);
        let state = this.iconStates ? this.iconStates[id] : undefined;
        if (state === 'pinned') return true;
        if (state === 'overflow') return false;
        return (this.newIconsDefault === 'pinned');
    }

    _saveIconStates(nextStates) {
        this.iconStates = nextStates;
        this.settings.setValue('icon-states', nextStates);
    }

    setIconPinned(icon_proxy, pinned) {
        let id = this.getPersistentId(icon_proxy);
        let nextStates = Object.assign({}, this.iconStates || {});
        nextStates[id] = pinned ? 'pinned' : 'overflow';
        this._saveIconStates(nextStates);
        this.layoutIcons();
    }

    togglePinIcon(icon_proxy) {
        this.setIconPinned(icon_proxy, !this.isIconPinned(icon_proxy));
    }

    setAllIconsPinned(pinned) {
        let nextStates = Object.assign({}, this.iconStates || {});
        for (let key in this.statusIcons) {
            let id = this.getPersistentId(this.statusIcons[key].proxy);
            nextStates[id] = pinned ? 'pinned' : 'overflow';
        }
        this._saveIconStates(nextStates);
        if (this._drivesIcon && this._drivesIcon.hasDrives && this.showRemovableDrives) {
            let nextLoc = pinned ? 'pinned' : 'overflow';
            this.applet.removableDrivesLocation = nextLoc;
            this.settings.setValue('removableDrivesLocation', nextLoc);
        }
        this.layoutIcons();
    }

    resetIconStates() {
        this._saveIconStates({});
        this.layoutIcons();
    }

    _onSettingsChanged() {
        if (!this.iconStates || typeof this.iconStates !== 'object' || Array.isArray(this.iconStates)) {
            this.iconStates = {};
        }

        this.manager_container.visible = Boolean(this.showSystemTray);

        if (!this.showSystemTray || !this.enableCollapse) {
            this.closeOverflowMenu(false);
        }
        if (!this.showSystemTray || !this.showRemovableDrives) {
            this.closeDrivesMenu(false);
        }

        this._refreshChevron();
        this.layoutIcons();
    }

    _rebuildContextMenu() {
        this._contextMenuSection.removeAll();

        if (!this.showSystemTray || !this.enableCollapse) {
            this._contextMenuSeparator.actor.hide();
            this._unlockContextMenuWidth();
            return;
        }

        this._contextMenuSeparator.actor.show();

        if (this._visibleOverflowCount > 0) {
            let showItem = new PopupMenu.PopupIconMenuItem(
                `Show hidden icons (${this._visibleOverflowCount})`,
                this._resolveChevronIconName(false),
                St.IconType.SYMBOLIC
            );
            showItem.connect('activate', () => {
                Mainloop.idle_add(() => {
                    if (!this._destroyed && this.overflowMenu && !this.overflowMenu.isOpen) {
                        this.overflowMenu.open(true);
                    }
                    return GLib.SOURCE_REMOVE;
                });
            });
            this._contextMenuSection.addMenuItem(showItem);
        }

        let pinSubMenu = new PopupMenu.PopupSubMenuMenuItem('Pin icons to panel');

        let activeIcons = [];
        let seenIds = {};
        for (let key in this.statusIcons) {
            let icon = this.statusIcons[key];
            if (!icon.proxy.visible) continue;
            let identity = this.resolveIconIdentity(icon.proxy, icon);
            let id = identity.persistentId;
            if (seenIds[id]) continue;
            seenIds[id] = true;
            activeIcons.push({
                icon,
                id,
                label: identity.displayName,
                appIcon: identity.appIcon
            });
        }

        if (this._drivesIcon && this.showRemovableDrives && this._drivesIcon.hasDrives) {
            activeIcons.push({
                isDrives: true,
                icon: this._drivesIcon,
                id: '__removable_drives__',
                label: 'Removable Drives',
                appIcon: null
            });
        }

        activeIcons.sort((a, b) => GLib.utf8_collate(a.label.toLowerCase(), b.label.toLowerCase()));

        if (activeIcons.length === 0) {
            let emptyItem = new PopupMenu.PopupMenuItem('No active tray icons', { reactive: false });
            pinSubMenu.menu.addMenuItem(emptyItem);
        } else {
            for (let entry of activeIcons) {
                let isPinned = entry.isDrives
                    ? this.isRemovableDrivesPinned()
                    : this.isIconPinned(entry.icon.proxy);
                let switchItem = new AppPinSwitchMenuItem(
                    entry.label,
                    isPinned,
                    entry.icon.iconName,
                    entry.appIcon
                );
                switchItem.connect('toggled', (item, state) => {
                    if (entry.isDrives) {
                        this.setRemovableDrivesPinned(state);
                    } else {
                        this.setIconPinned(entry.icon.proxy, state);
                    }
                });
                pinSubMenu.menu.addMenuItem(switchItem);
            }

            pinSubMenu.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());

            let pinAllItem = new PopupMenu.PopupMenuItem('Pin all to panel');
            pinAllItem.connect('activate', () => this.setAllIconsPinned(true));
            pinSubMenu.menu.addMenuItem(pinAllItem);

            let collapseAllItem = new PopupMenu.PopupMenuItem('Collapse all to overflow');
            collapseAllItem.connect('activate', () => this.setAllIconsPinned(false));
            pinSubMenu.menu.addMenuItem(collapseAllItem);
        }

        this._contextMenuSection.addMenuItem(pinSubMenu);
        this._lockContextMenuWidth([pinSubMenu]);
    }

    _unlockContextMenuWidth() {
        let contextMenu = this.applet && this.applet._applet_context_menu;
        if (contextMenu && contextMenu.box && !contextMenu.box.is_finalized()) {
            contextMenu.box.set_width(-1);
        }
    }

    _ensureStyleRecursive(actor) {
        if (!actor || actor.is_finalized()) return;
        if (actor instanceof St.Widget) {
            actor.ensure_style();
        }
        if (typeof actor.get_children === 'function') {
            for (let child of actor.get_children()) {
                this._ensureStyleRecursive(child);
            }
        }
    }

    _lockContextMenuWidth(subMenus) {
        let contextMenu = this.applet && this.applet._applet_context_menu;
        if (!contextMenu || !contextMenu.box || contextMenu.box.is_finalized()) return;

        let menuBox = contextMenu.box;
        menuBox.set_width(-1);

        let list = Array.isArray(subMenus) ? subMenus : [subMenus];
        let maxW = 0;

        for (let subMenu of list) {
            if (!subMenu || !subMenu.menu || !subMenu.menu.actor || subMenu.menu.actor.is_finalized()) {
                continue;
            }

            let subActor = subMenu.menu.actor;
            let wasVisible = subActor.visible;
            let origPolicy = subActor.vscrollbar_policy;

            try {
                subActor.show();
                if (contextMenu.actor && !contextMenu.actor.is_finalized()) {
                    this._ensureStyleRecursive(contextMenu.actor);
                }
                if (typeof contextMenu.setMaxHeight === 'function') {
                    contextMenu.setMaxHeight();
                }

                let topCols = contextMenu.getColumnWidths();
                contextMenu.setColumnWidths(topCols);

                if (typeof subMenu.menu._needsScrollbar === 'function' && subMenu.menu._needsScrollbar()) {
                    subActor.vscrollbar_policy = St.PolicyType.AUTOMATIC;
                    this._ensureStyleRecursive(subActor);
                }

                menuBox.queue_relayout();
                let [, expandedNatW] = menuBox.get_preferred_width(-1);
                if (expandedNatW > maxW) {
                    maxW = expandedNatW;
                }
            } catch (e) {
            } finally {
                subActor.vscrollbar_policy = origPolicy;
                if (!wasVisible) {
                    subActor.hide();
                }
            }
        }

        if (maxW > 0) {
            menuBox.set_width(Math.ceil(maxW));
        }
        contextMenu.setColumnWidths(contextMenu.getColumnWidths());
    }

    getKey(icon_proxy) {
        return icon_proxy.get_name() + icon_proxy.get_object_path();
    }

    onMonitorIconAdded(monitor, icon_proxy) {
        let key = this.getKey(icon_proxy);
        if (this.statusIcons[key]) return;

        if (this.shouldIgnoreStatusIcon(icon_proxy)) {
            this.ignoreStatusIcon(icon_proxy);
            return;
        }

        this.addStatusIcon(icon_proxy);
    }

    onMonitorIconRemoved(monitor, icon_proxy) {
        let key = this.getKey(icon_proxy);
        if (!this.statusIcons[key]) {
            if (this.ignoredProxies[key]) delete this.ignoredProxies[key];
            return;
        }

        this.removeStatusIcon(icon_proxy);
    }

    onSystrayRolesChanged() {
        for (let i in this.statusIcons) {
            let icon_proxy = this.statusIcons[i].proxy;
            if (this.shouldIgnoreStatusIcon(icon_proxy)) {
                this.removeStatusIcon(icon_proxy);
                this.ignoreStatusIcon(icon_proxy);
            }
        }

        for (let i in this.ignoredProxies) {
            let icon_proxy = this.ignoredProxies[i];
            if (!this.shouldIgnoreStatusIcon(icon_proxy)) {
                delete this.ignoredProxies[i];
                this.addStatusIcon(icon_proxy);
            }
        }
    }

    addStatusIcon(icon_proxy) {
        let key = this.getKey(icon_proxy);
        let statusIcon = new XAppStatusIcon(this, icon_proxy);

        this.manager_container.insert_child_at_index(statusIcon.actor, 0);
        this.statusIcons[key] = statusIcon;

        this.probeSniMetadataAsync(statusIcon);
        this.sortIcons();
    }

    removeStatusIcon(icon_proxy) {
        let key = this.getKey(icon_proxy);
        if (!this.statusIcons[key]) return;

        let icon = this.statusIcons[key];
        let rawName = (icon.proxy && icon.proxy.name) ? icon.proxy.name.trim() : '';
        if (rawName && (rawName in this._busPidCache)) {
            delete this._busPidCache[rawName];
        }
        let parent = icon.actor.get_parent();
        if (parent) parent.remove_child(icon.actor);
        icon.destroy();
        delete this.statusIcons[key];

        this.sortIcons();
    }

    ignoreStatusIcon(icon_proxy) {
        let key = this.getKey(icon_proxy);
        if (!this.ignoredProxies[key]) {
            this.ignoredProxies[key] = icon_proxy;
        }
    }

    shouldIgnoreStatusIcon(icon_proxy) {
        let hiddenIcons = Main.systrayManager.getRoles();
        let name = (icon_proxy.name || '').toLowerCase();
        return hiddenIcons.indexOf(name) !== -1;
    }

    _sortFunc(a, b) {
        let aname = a.proxy.name || '';
        let bname = b.proxy.name || '';

        let asym = (a.proxy.icon_name || '').includes('-symbolic');
        let bsym = (b.proxy.icon_name || '').includes('-symbolic');

        if (asym && !bsym) return 1;
        if (bsym && !asym) return -1;

        return GLib.utf8_collate(
            aname.replace('org.x.StatusIcon.', '').toLowerCase(),
            bname.replace('org.x.StatusIcon.', '').toLowerCase()
        );
    }

    sortIcons() {
        if (this._layingOut || this._destroyed) return;
        this._layingOut = true;
        try {
            this.onSystrayRolesChanged();
            this._layoutIconsInternal();
        } finally {
            this._layingOut = false;
        }
    }

    layoutIcons() {
        if (this._layingOut || this._destroyed) return;
        this._layingOut = true;
        try {
            this._layoutIconsInternal();
        } finally {
            this._layingOut = false;
        }
    }

    _layoutIconsInternal() {
        this.manager_container.visible = Boolean(this.showSystemTray);

        let iconList = [];
        for (let key in this.statusIcons) {
            iconList.push(this.statusIcons[key]);
        }

        iconList.sort(this._sortFunc);

        let panelIcons = [];
        let visibleOverflowIcons = [];
        let hiddenOverflowIcons = [];

        for (let icon of iconList) {
            if (!this.enableCollapse || this.isIconPinned(icon.proxy)) {
                panelIcons.push(icon);
            } else if (icon.proxy.visible) {
                visibleOverflowIcons.push(icon);
            } else {
                hiddenOverflowIcons.push(icon);
            }
        }

        for (let icon of iconList) {
            let parent = icon.actor.get_parent();
            if (parent) parent.remove_child(icon.actor);
        }

        let drivesActive = Boolean(
            this._drivesIcon &&
            this.showSystemTray &&
            this.showRemovableDrives &&
            this._drivesIcon.hasDrives
        );
        let drivesPinned = drivesActive && (!this.enableCollapse || this.isRemovableDrivesPinned());
        let drivesInOverflow = drivesActive && !drivesPinned;

        if (this._drivesIcon && this._drivesIcon.actor && !this._drivesIcon.actor.is_finalized()) {
            let dParent = this._drivesIcon.actor.get_parent();
            if (dParent) dParent.remove_child(this._drivesIcon.actor);
            if (!drivesActive) {
                this._drivesIcon.closeMenu(false);
            }
        }

        let oldRows = this._overflowGrid.get_children();
        for (let row of oldRows) {
            this._overflowGrid.remove_child(row);
            row.destroy();
        }

        if (this._chevronActor.get_parent() !== this.manager_container) {
            this.manager_container.insert_child_at_index(this._chevronActor, 0);
        } else {
            this.manager_container.set_child_at_index(this._chevronActor, 0);
        }

        let insertIndex = 1;
        for (let icon of panelIcons) {
            icon.setInOverflow(false);
            this.manager_container.insert_child_at_index(icon.actor, insertIndex++);
            icon.setVisible(icon.proxy.visible);
        }

        if (this._drivesIcon && !drivesInOverflow) {
            this._drivesIcon.setInOverflow(false);
            this.manager_container.insert_child_at_index(this._drivesIcon.actor, insertIndex++);
            this._drivesIcon.actor.visible = drivesPinned;
        }

        for (let icon of hiddenOverflowIcons) {
            icon.setInOverflow(false);
            this.manager_container.insert_child_at_index(icon.actor, insertIndex++);
            icon.actor.hide();
        }

        this.manager_container.set_child_at_index(this._recording_indicator.actor, -1);

        let allOverflowItems = visibleOverflowIcons.slice();
        if (drivesInOverflow && this._drivesIcon) {
            allOverflowItems.push(this._drivesIcon);
        }

        let cols = Math.max(2, Math.min(8, Math.round(this.gridColumns || 4)));
        let currentRow = null;

        for (let i = 0; i < allOverflowItems.length; i++) {
            if (i % cols === 0) {
                currentRow = new St.BoxLayout({
                    vertical: false,
                    style_class: 'xapp-overflow-row'
                });
                this._overflowGrid.add_actor(currentRow);
            }

            let icon = allOverflowItems[i];
            icon.setInOverflow(true);
            currentRow.add_actor(icon.actor);
            icon.actor.show();
        }

        this._visibleOverflowCount = allOverflowItems.length;
        this._overflowGrid.visible = (allOverflowItems.length > 0);
        this._overflowEmptyBin.visible = (allOverflowItems.length === 0);

        let editMode = global.settings.get_boolean('panel-edit-mode');
        let showChevron = this.showSystemTray && this.enableCollapse &&
            (allOverflowItems.length > 0 || this.alwaysShowChevron || editMode);
        this._chevronActor.visible = showChevron;

        if ((!this.showSystemTray || !this.enableCollapse || (allOverflowItems.length === 0 && !this.alwaysShowChevron)) &&
            this.overflowMenu && this.overflowMenu.isOpen) {
            this.closeOverflowMenu(false);
        }

        this._updateChevronTooltip();
    }

    refreshIcons() {
        for (let owner in this.statusIcons) {
            this.statusIcons[owner].refresh();
        }
        if (this._drivesIcon) {
            this._drivesIcon.refresh();
        }
        this._refreshChevron();
        this._recording_indicator.refresh();
    }

    getPanelTileSize(iconSize) {
        let size = iconSize || this.getPanelIconSize(St.IconType.FULLCOLOR) || 16;
        return size + 8;
    }

    getUniformTileSize() {
        let fullcolorSize = this.getPanelIconSize(St.IconType.FULLCOLOR) || 16;
        let symbolicSize = this.getPanelIconSize(St.IconType.SYMBOLIC) || 16;
        return Math.max(fullcolorSize, symbolicSize) + 8;
    }

    getOverflowTileSize() {
        let fullcolorSize = this.getPanelIconSize(St.IconType.FULLCOLOR) || 16;
        let symbolicSize = this.getPanelIconSize(St.IconType.SYMBOLIC) || 16;
        return Math.max(36, Math.max(fullcolorSize, symbolicSize) + 14);
    }

    icon_size_changed() {
        this.refreshIcons();
    }

    on_icon_theme_changed() {
        this.refreshIcons();
    }

    ui_scale_changed() {
        if (this._scaleUpdateId > 0) {
            Mainloop.source_remove(this._scaleUpdateId);
        }
        this._scaleUpdateId = Mainloop.timeout_add(1500, () => {
            this.refreshIcons();
            this._scaleUpdateId = 0;
            return GLib.SOURCE_REMOVE;
        });
    }

    on_panel_edit_mode_changed() {
        let editMode = global.settings.get_boolean('panel-edit-mode');
        let reactive = !editMode;

        if (editMode) {
            this.closeOverflowMenu(false);
            this.closeDrivesMenu(false);
        }

        if (this._chevronActor && !this._chevronActor.is_finalized()) {
            this._chevronActor.reactive = reactive;
            if (!reactive) {
                this._chevronActor.remove_style_class_name('xapp-status-pressed');
            }
        }

        if (this._drivesIcon && this._drivesIcon.actor && !this._drivesIcon.actor.is_finalized()) {
            if (!this._drivesIcon._inOverflow) {
                this._drivesIcon.actor.reactive = reactive;
            }
            if (!reactive) {
                this._drivesIcon.actor.remove_style_class_name('xapp-status-pressed');
            }
        }

        for (let owner in this.statusIcons) {
            let icon = this.statusIcons[owner];
            if (!icon._inOverflow) {
                icon.actor.reactive = reactive;
            }
            if (!reactive) {
                icon.actor.remove_style_class_name('xapp-status-pressed');
            }
        }

        this.layoutIcons();
    }

    setOrientation(newOrientation) {
        this.orientation = newOrientation;
        let isHorizontal = (newOrientation == St.Side.TOP || newOrientation == St.Side.BOTTOM);
        this.manager_container.vertical = !isHorizontal;
        this.manager_container.style = isHorizontal ? HORIZONTAL_STYLE : VERTICAL_STYLE;

        if (this.overflowMenu) {
            this.overflowMenu.setOrientation(newOrientation);
        }
        if (this._drivesIcon) {
            this._drivesIcon.setOrientation(newOrientation);
        }

        this.refreshIcons();
    }

    destroy() {
        this._destroyed = true;

        if (this._scaleUpdateId > 0) {
            Mainloop.source_remove(this._scaleUpdateId);
            this._scaleUpdateId = 0;
        }

        this._unlockContextMenuWidth();
        this.closeOverflowMenu(false);
        this.closeDrivesMenu(false);
        this.signalManager.disconnectAllSignals();

        if (this._drivesIcon) {
            this._drivesIcon.destroy();
            this._drivesIcon = null;
        }

        for (let key in this.statusIcons) {
            let icon = this.statusIcons[key];
            let parent = icon.actor.get_parent();
            if (parent) parent.remove_child(icon.actor);
            icon.destroy();
            delete this.statusIcons[key];
        }

        this.ignoredProxies = {};

        if (this._overflowMenuManager && this.overflowMenu) {
            this._overflowMenuManager.removeMenu(this.overflowMenu);
        }
        if (this.overflowMenu) {
            this.overflowMenu.destroy();
            this.overflowMenu = null;
        }
        this._overflowMenuManager = null;

        if (this._chevronTooltip) {
            this._chevronTooltip.destroy();
            this._chevronTooltip = null;
        }

        if (this._recording_indicator) {
            this._recording_indicator.destroy();
            this._recording_indicator = null;
        }

        this.monitor = null;
        this._appIndex = null;
        this._busPidCache = {};
    }
};
