const Cairo = imports.cairo;
const Clutter = imports.gi.Clutter;
const GLib = imports.gi.GLib;
const Gtk = imports.gi.Gtk;
const Pango = imports.gi.Pango;
const St = imports.gi.St;
const Signals = imports.signals;
const Main = imports.ui.main;
const Tooltips = imports.ui.tooltips;

const SLIDER_SCROLL_STEP = 0.05;

/**
 * Pick the first icon name present in the active GtkIconTheme so icons work
 * seamlessly with both Mint's XApp Symbolic Icons (xsi-*) and standard themes.
 */
var resolveIcon = function(candidates) {
    if (!Array.isArray(candidates)) {
        return candidates || 'image-missing-symbolic';
    }
    try {
        let theme = Gtk.IconTheme.get_default();
        if (theme) {
            for (let name of candidates) {
                if (theme.has_icon(name) || theme.has_icon(name + '-symbolic')) {
                    return name;
                }
            }
        }
    } catch (e) {}
    return candidates[candidates.length - 1];
};

var animationsEnabled = function() {
    try {
        return Boolean(Main.wm && Main.wm.desktop_effects_menus);
    } catch (e) {
        return true;
    }
};

/**
 * Build a high-contrast accent palette from RGB (0-255) components.
 */
var buildAccentPalette = function(r, g, b) {
    r = Math.min(255, Math.max(0, Math.round(r)));
    g = Math.min(255, Math.max(0, Math.round(g)));
    b = Math.min(255, Math.max(0, Math.round(b)));

    let luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    let isBright = luminance > 0.58;

    return {
        r, g, b,
        rNorm: r / 255,
        gNorm: g / 255,
        bNorm: b / 255,
        css: `rgb(${r}, ${g}, ${b})`,
        fg: isBright ? '#111111' : '#ffffff',
        sepColor: isBright ? 'rgba(17, 17, 17, 0.20)' : 'rgba(255, 255, 255, 0.24)'
    };
};

/* ============================================================================
 * 1. WINDOWS 11 FLUENT TILE (3-column tile button + centered external label)
 *    Modes:
 *      - 'split':   left toggle button | hairline divider | right '>' button
 *      - 'subpage': single button with centered [ icon  > ] pair
 *      - 'toggle':  single button with centered icon
 * ============================================================================ */
var FluentTile = class FluentTile {
    constructor(options) {
        this._options = options || {};
        this._mode = this._options.mode || 'toggle';
        this._active = false;
        this._accent = null;

        this.actor = new St.BoxLayout({
            style_class: 'fqs-tile-cell',
            vertical: true
        });

        this._box = new St.BoxLayout({
            style_class: 'fqs-tile-box',
            vertical: false
        });

        this._sep = null;
        this._icon = new St.Icon({
            icon_name: resolveIcon(this._options.icon || 'emblem-system-symbolic'),
            icon_type: St.IconType.SYMBOLIC,
            style_class: 'fqs-tile-icon',
            icon_size: 16
        });

        if (this._mode === 'split') {
            this._leftBtn = new St.Button({
                style_class: 'fqs-tile-btn-left',
                reactive: true,
                can_focus: true,
                track_hover: true,
                x_fill: true,
                y_fill: true
            });
            this._leftBtn.set_child(this._icon);
            this._leftBtn.connect('clicked', () => {
                if (this._options.onToggle) this._options.onToggle();
            });

            this._sep = new St.Widget({ style_class: 'fqs-tile-sep' });

            this._rightBtn = new St.Button({
                style_class: 'fqs-tile-btn-right',
                reactive: true,
                can_focus: true,
                track_hover: true,
                x_fill: true,
                y_fill: true
            });
            this._chevron = new St.Icon({
                icon_name: resolveIcon(['xsi-go-next-symbolic', 'go-next-symbolic', 'pan-end-symbolic']),
                icon_type: St.IconType.SYMBOLIC,
                style_class: 'fqs-tile-chevron',
                icon_size: 13
            });
            this._rightBtn.set_child(this._chevron);
            this._rightBtn.connect('clicked', () => {
                if (this._options.onSubpage) this._options.onSubpage();
            });

            this._box.add(this._leftBtn, { expand: true, x_fill: true, y_fill: true });
            this._box.add(this._sep, { y_fill: true });
            this._box.add(this._rightBtn, { expand: true, x_fill: true, y_fill: true });
        } else if (this._mode === 'subpage') {
            this._mainBtn = new St.Button({
                style_class: 'fqs-tile-btn',
                reactive: true,
                can_focus: true,
                track_hover: true,
                x_fill: false,
                y_fill: false,
                x_align: St.Align.MIDDLE,
                y_align: St.Align.MIDDLE
            });
            let pair = new St.BoxLayout({
                style_class: 'fqs-tile-icon-pair',
                vertical: false
            });
            this._chevron = new St.Icon({
                icon_name: resolveIcon(['xsi-go-next-symbolic', 'go-next-symbolic', 'pan-end-symbolic']),
                icon_type: St.IconType.SYMBOLIC,
                style_class: 'fqs-tile-chevron',
                icon_size: 13
            });
            pair.add(this._icon, { y_align: St.Align.MIDDLE, y_fill: false });
            pair.add(this._chevron, { y_align: St.Align.MIDDLE, y_fill: false });
            this._mainBtn.set_child(pair);
            this._mainBtn.connect('clicked', () => {
                if (this._options.onSubpage) this._options.onSubpage();
            });
            this._box.add(this._mainBtn, { expand: true, x_fill: true, y_fill: true });
        } else {
            this._mainBtn = new St.Button({
                style_class: 'fqs-tile-btn',
                reactive: true,
                can_focus: true,
                track_hover: true,
                x_fill: true,
                y_fill: true
            });
            this._mainBtn.set_child(this._icon);
            this._mainBtn.connect('clicked', () => {
                if (this._options.onToggle) this._options.onToggle();
            });
            this._box.add(this._mainBtn, { expand: true, x_fill: true, y_fill: true });
        }

        this._label = new St.Label({
            text: this._options.label || '',
            style_class: 'fqs-tile-label',
            x_align: Clutter.ActorAlign.CENTER
        });
        this._label.clutter_text.ellipsize = Pango.EllipsizeMode.END;

        this.actor.add(this._box, { x_fill: true });
        this.actor.add(this._label, { x_fill: true, x_align: St.Align.MIDDLE });

        this._rightTooltip = null;
        if (this._mode === 'split' && this._options.subpageTooltip) {
            this._tooltip = new Tooltips.Tooltip(this._leftBtn, this._options.tooltip || this._options.label || '');
            this._rightTooltip = new Tooltips.Tooltip(this._rightBtn, this._options.subpageTooltip);
        } else {
            this._tooltip = new Tooltips.Tooltip(this._box, this._options.tooltip || this._options.label || '');
        }
    }

    setLabel(text) {
        this._label.set_text(text || '');
    }

    setTooltip(text) {
        this._tooltip.set_text(text || '');
    }

    setIcon(iconCandidates) {
        this._icon.icon_name = resolveIcon(iconCandidates);
    }

    setSplitVisible(showRight) {
        if (this._mode !== 'split') return;
        this._sep.visible = showRight;
        this._rightBtn.visible = showRight;
        this._leftBtn.style_class = showRight ? 'fqs-tile-btn-left' : 'fqs-tile-btn';
    }

    setActive(isActive) {
        this._active = Boolean(isActive);
        if (this._active) {
            this._box.add_style_class_name('fqs-active');
        } else {
            this._box.remove_style_class_name('fqs-active');
        }
        this._applyAccentStyle();
    }

    setAccent(accent) {
        this._accent = accent;
        this._applyAccentStyle();
    }

    _applyAccentStyle() {
        if (this._active && this._accent) {
            this._box.set_style(
                `background-color: ${this._accent.css}; border-color: ${this._accent.css}; color: ${this._accent.fg};`
            );
            if (this._sep) {
                this._sep.set_style(`background-color: ${this._accent.sepColor};`);
            }
        } else {
            this._box.set_style(null);
            if (this._sep) {
                this._sep.set_style(null);
            }
        }
    }

    destroy() {
        if (this._rightTooltip) {
            try { this._rightTooltip.destroy(); } catch (e) {}
            this._rightTooltip = null;
        }
        if (this._tooltip) {
            try { this._tooltip.destroy(); } catch (e) {}
            this._tooltip = null;
        }
        this.actor.destroy();
    }
};

/* ============================================================================
 * 2. WINDOWS 11 FLUENT SLIDER (Custom Cairo concentric-dot thumb & 4px track)
 * ============================================================================ */
var FluentSlider = class FluentSlider {
    constructor(initialValue = 0) {
        this._value = Math.max(0, Math.min(1, initialValue));
        this._dragging = false;
        this._hovering = false;
        this._releaseId = 0;
        this._motionId = 0;
        this._isDark = true;
        this._accent = buildAccentPalette(96, 205, 255);

        this.actor = new St.DrawingArea({
            style_class: 'fqs-slider-area',
            reactive: true,
            can_focus: true
        });
        this.actor.connect('repaint', (area) => this._repaint(area));
        this.actor.connect('button-press-event', (a, ev) => this._startDragging(ev));
        this.actor.connect('scroll-event', (a, ev) => this._onScrollEvent(ev));
        this.actor.connect('key-press-event', (a, ev) => this._onKeyPressEvent(ev));
        this.actor.connect('enter-event', () => {
            this._hovering = true;
            this.actor.queue_repaint();
            return Clutter.EVENT_PROPAGATE;
        });
        this.actor.connect('leave-event', () => {
            this._hovering = false;
            this.actor.queue_repaint();
            return Clutter.EVENT_PROPAGATE;
        });
    }

    get value() {
        return this._value;
    }

    get isDragging() {
        return this._dragging;
    }

    setValue(v) {
        if (isNaN(v)) return;
        this._value = Math.max(0, Math.min(1, v));
        this.actor.queue_repaint();
    }

    setTheme(isDark, accent) {
        this._isDark = Boolean(isDark);
        if (accent) this._accent = accent;
        this.actor.queue_repaint();
    }

    _repaint(area) {
        const cr = area.get_context();
        const [width, height] = area.get_surface_size();
        if (width <= 0 || height <= 0) {
            cr.$dispose();
            return;
        }

        const scale = global.ui_scale || 1;
        const outerR = 9 * scale;
        const innerR = (this._dragging ? 4.5 : (this._hovering ? 6.2 : 5.2)) * scale;
        const trackH = 4 * scale;
        const trackR = trackH / 2;
        const cy = height / 2;
        const startX = outerR;
        const endX = Math.max(startX + 1, width - outerR);
        const span = endX - startX;
        const rtl = this.actor.get_direction() === St.TextDirection.RTL;
        const thumbX = rtl ? (endX - span * this._value) : (startX + span * this._value);
        const TAU = Math.PI * 2;

        // Background track (unfilled)
        cr.newSubPath();
        cr.arc(startX, cy, trackR, Math.PI * 0.5, Math.PI * 1.5);
        cr.arc(endX, cy, trackR, -Math.PI * 0.5, Math.PI * 0.5);
        cr.closePath();
        if (this._isDark) {
            cr.setSourceRGBA(1, 1, 1, 0.28);
        } else {
            cr.setSourceRGBA(0, 0, 0, 0.24);
        }
        cr.fill();

        // Active accent fill
        let fillStart = rtl ? thumbX : startX;
        let fillEnd = rtl ? endX : thumbX;
        if (fillEnd > fillStart + 0.5) {
            cr.newSubPath();
            cr.arc(fillStart, cy, trackR, Math.PI * 0.5, Math.PI * 1.5);
            cr.arc(fillEnd, cy, trackR, -Math.PI * 0.5, Math.PI * 0.5);
            cr.closePath();
            cr.setSourceRGBA(this._accent.rNorm, this._accent.gNorm, this._accent.bNorm, 1.0);
            cr.fill();
        }

        // Thumb outer ring (Windows 11 signature circular surface + hairline stroke)
        cr.arc(thumbX, cy, outerR, 0, TAU);
        if (this._isDark) {
            cr.setSourceRGBA(0.28, 0.28, 0.29, 1.0);
        } else {
            cr.setSourceRGBA(1.0, 1.0, 1.0, 1.0);
        }
        cr.fillPreserve();
        if (this._isDark) {
            cr.setSourceRGBA(1, 1, 1, 0.16);
        } else {
            cr.setSourceRGBA(0, 0, 0, 0.16);
        }
        cr.setLineWidth(1 * scale);
        cr.stroke();

        // Thumb inner accent dot
        cr.arc(thumbX, cy, innerR, 0, TAU);
        cr.setSourceRGBA(this._accent.rNorm, this._accent.gNorm, this._accent.bNorm, 1.0);
        cr.fill();

        cr.$dispose();
    }

    _startDragging(event) {
        if (this._dragging || event.get_button() !== 1) return Clutter.EVENT_PROPAGATE;

        this._dragging = true;
        this.emit('drag-begin');

        event.get_device().grab(this.actor);
        this._releaseId = this.actor.connect('button-release-event', (a, ev) => this._endDragging(ev));
        this._motionId = this.actor.connect('motion-event', (a, ev) => {
            let [absX] = ev.get_coords();
            this._moveTo(absX);
            return Clutter.EVENT_STOP;
        });

        let [absX] = event.get_coords();
        this._moveTo(absX);
        return Clutter.EVENT_STOP;
    }

    _endDragging(event) {
        if (!this._dragging) return Clutter.EVENT_PROPAGATE;
        if (this._releaseId) {
            this.actor.disconnect(this._releaseId);
            this._releaseId = 0;
        }
        if (this._motionId) {
            this.actor.disconnect(this._motionId);
            this._motionId = 0;
        }
        try { event.get_device().ungrab(); } catch (e) {}
        this._dragging = false;
        this.actor.queue_repaint();
        this.emit('drag-end');
        return Clutter.EVENT_STOP;
    }

    _moveTo(absX) {
        const [sliderX] = this.actor.get_transformed_position();
        const relX = absX - sliderX;
        const width = this.actor.width;
        const pad = 9 * (global.ui_scale || 1);
        const span = Math.max(1, width - 2 * pad);
        const rtl = this.actor.get_direction() === St.TextDirection.RTL;

        let frac = (relX - pad) / span;
        let next = rtl ? (1 - frac) : frac;
        this._value = Math.max(0, Math.min(1, next));
        this.actor.queue_repaint();
        this.emit('value-changed', this._value);
    }

    _onScrollEvent(event) {
        let dir = event.get_scroll_direction();
        if (dir === Clutter.ScrollDirection.UP) {
            this._value = Math.min(1, this._value + SLIDER_SCROLL_STEP);
        } else if (dir === Clutter.ScrollDirection.DOWN) {
            this._value = Math.max(0, this._value - SLIDER_SCROLL_STEP);
        } else {
            return Clutter.EVENT_PROPAGATE;
        }
        this.actor.queue_repaint();
        this.emit('value-changed', this._value);
        return Clutter.EVENT_STOP;
    }

    _onKeyPressEvent(event) {
        let key = event.get_key_symbol();
        if (key === Clutter.KEY_Right || key === Clutter.KEY_Left) {
            let delta = key === Clutter.KEY_Right ? SLIDER_SCROLL_STEP : -SLIDER_SCROLL_STEP;
            if (this.actor.get_direction() === St.TextDirection.RTL) delta = -delta;
            this._value = Math.max(0, Math.min(1, this._value + delta));
            this.actor.queue_repaint();
            this.emit('value-changed', this._value);
            this.emit('drag-end');
            return Clutter.EVENT_STOP;
        }
        return Clutter.EVENT_PROPAGATE;
    }

    destroy() {
        if (this._tooltip) {
            try { this._tooltip.destroy(); } catch (e) {}
            this._tooltip = null;
        }
        this.actor.destroy();
    }
};
Signals.addSignalMethods(FluentSlider.prototype);

/**
 * Windows 11 Borderless Slider Row:
 * [Icon Button]  [------(●)---]  [Optional Output Subpage Button (mixer >)]
 */
var FluentSliderRow = class FluentSliderRow {
    constructor(options) {
        this._options = options || {};

        this.actor = new St.BoxLayout({
            style_class: 'fqs-slider-row',
            vertical: false
        });

        this._iconBtn = new St.Button({
            style_class: 'fqs-slider-icon-btn',
            reactive: true,
            can_focus: true,
            track_hover: true
        });
        this._icon = new St.Icon({
            icon_name: resolveIcon(this._options.icon || 'audio-volume-high-symbolic'),
            icon_type: St.IconType.SYMBOLIC,
            icon_size: 16
        });
        this._iconBtn.set_child(this._icon);
        this._iconTooltip = new Tooltips.Tooltip(this._iconBtn, this._options.tooltip || '');
        this._iconBtn.connect('clicked', () => {
            if (this._options.onIconClick) this._options.onIconClick();
        });

        this.slider = new FluentSlider(0);
        this._sliderTooltip = new Tooltips.Tooltip(this.slider.actor, '');
        this.slider.connect('value-changed', (s, val) => this.emit('value-changed', val));
        this.slider.connect('drag-begin', () => this.emit('drag-begin'));
        this.slider.connect('drag-end', () => this.emit('drag-end'));

        this.actor.add(this._iconBtn, { y_align: St.Align.MIDDLE, y_fill: false });
        this.actor.add(this.slider.actor, { expand: true, x_fill: true, y_align: St.Align.MIDDLE, y_fill: false });

        if (this._options.onSubpage) {
            this._subBtn = new St.Button({
                style_class: 'fqs-slider-output-btn',
                reactive: true,
                can_focus: true,
                track_hover: true
            });
            let pair = new St.BoxLayout({
                style_class: 'fqs-slider-output-content',
                vertical: false
            });
            let outIcon = new St.Icon({
                icon_name: resolveIcon(this._options.subpageIcon || ['xsi-multimedia-volume-control-symbolic', 'multimedia-volume-control-symbolic', 'audio-speakers-symbolic']),
                icon_type: St.IconType.SYMBOLIC,
                icon_size: 15
            });
            let chev = new St.Icon({
                icon_name: resolveIcon(['xsi-go-next-symbolic', 'go-next-symbolic', 'pan-end-symbolic']),
                icon_type: St.IconType.SYMBOLIC,
                icon_size: 12
            });
            pair.add(outIcon, { y_align: St.Align.MIDDLE, y_fill: false });
            pair.add(chev, { y_align: St.Align.MIDDLE, y_fill: false });
            this._subBtn.set_child(pair);
            this._subTooltip = new Tooltips.Tooltip(this._subBtn, this._options.subpageTooltip || 'Select sound output');
            this._subBtn.connect('clicked', () => this._options.onSubpage());
            this.actor.add(this._subBtn, { y_align: St.Align.MIDDLE, y_fill: false });
        }
    }

    get isDragging() {
        return this.slider.isDragging;
    }

    setValue(normalizedValue, displayPercent) {
        this.slider.setValue(normalizedValue);
        let pct = (typeof displayPercent === 'number')
            ? Math.round(displayPercent)
            : Math.round(normalizedValue * 100);
        let prefix = this._options.valuePrefix || '';
        this._sliderTooltip.set_text(prefix ? `${prefix}: ${pct}%` : `${pct}%`);
    }

    setIcon(iconCandidates) {
        this._icon.icon_name = resolveIcon(iconCandidates);
    }

    setTooltip(text) {
        this._iconTooltip.set_text(text || '');
    }

    setTheme(isDark, accent) {
        this.slider.setTheme(isDark, accent);
    }

    destroy() {
        if (this._tooltip) {
            try { this._tooltip.destroy(); } catch (e) {}
            this._tooltip = null;
        }
        this.actor.destroy();
    }
};
Signals.addSignalMethods(FluentSliderRow.prototype);

/* ============================================================================
 * 3. WINDOWS 11 FLUENT PILL TOGGLE SWITCH
 * ============================================================================ */
var FluentSwitch = class FluentSwitch {
    constructor(checked, onToggle, showStateText = false) {
        this._checked = Boolean(checked);
        this._accent = buildAccentPalette(96, 205, 255);
        this._showStateText = showStateText;

        this.actor = new St.BoxLayout({ vertical: false });

        this._stateLabel = null;
        if (showStateText) {
            this._stateLabel = new St.Label({
                text: this._checked ? 'On' : 'Off',
                style_class: 'fqs-switch-state-label',
                y_align: Clutter.ActorAlign.CENTER
            });
            this.actor.add(this._stateLabel, { y_align: St.Align.MIDDLE, y_fill: false });
        }

        this._btn = new St.Button({
            style_class: 'fqs-switch',
            reactive: true,
            can_focus: true,
            track_hover: true,
            x_align: St.Align.START,
            y_align: St.Align.MIDDLE
        });

        this._knob = new St.Widget({
            style_class: 'fqs-switch-knob'
        });
        this._btn.set_child(this._knob);

        this._btn.connect('clicked', () => {
            if (onToggle) onToggle(!this._checked);
        });

        this.actor.add(this._btn, { y_align: St.Align.MIDDLE, y_fill: false });
        this._updateVisual(false);
    }

    setChecked(checked, animate = true) {
        let next = Boolean(checked);
        if (this._checked === next && animate) return;
        this._checked = next;
        if (this._stateLabel) {
            this._stateLabel.set_text(this._checked ? 'On' : 'Off');
        }
        this._updateVisual(animate);
    }

    setAccent(accent) {
        if (accent) this._accent = accent;
        this._updateVisual(false);
    }

    _updateVisual(animate) {
        let travel = 20 * (global.ui_scale || 1);
        let targetX = this._checked ? travel : 0;

        if (this._checked) {
            this._btn.set_style(`background-color: ${this._accent.css}; border-color: ${this._accent.css};`);
            this._knob.set_style(`background-color: ${this._accent.fg};`);
        } else {
            this._btn.set_style(null);
            this._knob.set_style(null);
        }

        this._knob.remove_all_transitions();
        if (animate && animationsEnabled()) {
            this._knob.ease({
                translation_x: targetX,
                duration: 140,
                mode: Clutter.AnimationMode.EASE_OUT_QUAD
            });
        } else {
            this._knob.translation_x = targetX;
        }
    }

    destroy() {
        if (this._tooltip) {
            try { this._tooltip.destroy(); } catch (e) {}
            this._tooltip = null;
        }
        this.actor.destroy();
    }
};

/* ============================================================================
 * 4. FOOTER CONTROLS (Ghost Icon Button & Battery Chip)
 * ============================================================================ */
var FooterButton = class FooterButton {
    constructor(iconCandidates, tooltipText, onClick) {
        this.actor = new St.Button({
            style_class: 'fqs-footer-btn',
            reactive: true,
            can_focus: true,
            track_hover: true
        });
        this._icon = new St.Icon({
            icon_name: resolveIcon(iconCandidates),
            icon_type: St.IconType.SYMBOLIC,
            icon_size: 15
        });
        this.actor.set_child(this._icon);
        this._tooltip = new Tooltips.Tooltip(this.actor, tooltipText || '');
        if (onClick) {
            this.actor.connect('clicked', () => onClick());
        }
    }

    setTooltip(text) {
        this._tooltip.set_text(text || '');
    }

    destroy() {
        if (this._tooltip) {
            try { this._tooltip.destroy(); } catch (e) {}
            this._tooltip = null;
        }
        this.actor.destroy();
    }
};

var FooterBatteryChip = class FooterBatteryChip {
    constructor(onClick, extraClass = '') {
        this.actor = new St.Button({
            style_class: extraClass ? `fqs-footer-battery ${extraClass}` : 'fqs-footer-battery',
            reactive: true,
            can_focus: true,
            track_hover: true
        });

        let box = new St.BoxLayout({
            style_class: 'fqs-footer-battery-box',
            vertical: false
        });
        this._icon = new St.Icon({
            icon_name: resolveIcon(['xsi-battery-level-100-symbolic', 'battery-full-symbolic']),
            icon_type: St.IconType.SYMBOLIC,
            icon_size: 16
        });
        this._label = new St.Label({
            text: '',
            style_class: 'fqs-footer-battery-label',
            y_align: Clutter.ActorAlign.CENTER
        });
        box.add(this._icon, { y_align: St.Align.MIDDLE, y_fill: false });
        box.add(this._label, { y_align: St.Align.MIDDLE, y_fill: false });
        this.actor.set_child(box);

        this._tooltip = new Tooltips.Tooltip(this.actor, '');
        if (onClick) {
            this.actor.connect('clicked', () => onClick());
        }
    }

    setGIcon(gicon) {
        this._icon.gicon = gicon;
        this._icon.show();
    }

    setIcon(candidates) {
        this._icon.gicon = null;
        this._icon.icon_name = resolveIcon(candidates);
        this._icon.show();
    }

    setIconVisible(visible) {
        this._icon.visible = Boolean(visible);
    }

    setLabel(text) {
        this._label.set_text(text || '');
    }

    setTooltip(text) {
        this._tooltip.set_text(text || '');
    }

    destroy() {
        if (this._tooltip) {
            try { this._tooltip.destroy(); } catch (e) {}
            this._tooltip = null;
        }
        this.actor.destroy();
    }
};

/* ============================================================================
 * 5. WINDOWS 11 FULL-FLYOUT SUBPAGE VIEW (Wi-Fi, Bluetooth, Power, Sound)
 * ============================================================================ */
var SubpageView = class SubpageView {
    constructor(onBack) {
        this._onBack = onBack;
        this._accent = buildAccentPalette(96, 205, 255);
        this._headerSwitch = null;

        this.actor = new St.BoxLayout({
            vertical: true,
            clip_to_allocation: true
        });
        this.actor.hide();
        this._scrollRestoreId = 0;

        // Header: [<-] [Title]        [Optional Toggle Switch]
        this._header = new St.BoxLayout({
            style_class: 'fqs-subpage-header',
            vertical: false
        });

        this._backBtn = new St.Button({
            style_class: 'fqs-back-btn',
            reactive: true,
            can_focus: true,
            track_hover: true
        });
        this._backBtn.set_child(new St.Icon({
            icon_name: resolveIcon(['xsi-go-previous-symbolic', 'go-previous-symbolic', 'pan-start-symbolic']),
            icon_type: St.IconType.SYMBOLIC,
            icon_size: 15
        }));
        this._backBtn.connect('clicked', () => {
            if (this._onBack) this._onBack();
        });

        this._titleLabel = new St.Label({
            text: '',
            style_class: 'fqs-subpage-title',
            y_align: Clutter.ActorAlign.CENTER
        });

        this._switchBin = new St.Bin({ y_align: St.Align.MIDDLE });

        this._header.add(this._backBtn, { y_align: St.Align.MIDDLE, y_fill: false });
        this._header.add(this._titleLabel, { expand: true, x_align: St.Align.START, y_align: St.Align.MIDDLE, y_fill: false });
        this._header.add(this._switchBin, { y_align: St.Align.MIDDLE, y_fill: false });
        this.actor.add(this._header, { x_fill: true });

        // Thin scanning accent line (shown when Wi-Fi/Bluetooth scanning)
        this._progressBar = new St.Widget({ style_class: 'fqs-subpage-progress' });
        this._progressBar.hide();
        this.actor.add(this._progressBar, { x_fill: true });

        // Scrollable body
        this._scroll = new St.ScrollView({
            style_class: 'fqs-subpage-scroll',
            x_fill: true,
            y_fill: true,
            clip_to_allocation: true,
            overlay_scrollbars: true
        });
        this._scroll.set_policy(St.PolicyType.NEVER, St.PolicyType.AUTOMATIC);

        // Keep the direct StScrollable child of St.ScrollView free of CSS padding:
        // Cinnamon's StBoxLayout.get_paint_volume() truncates scrollable paint
        // volumes by horizontal padding, leaving an un-redrawn vertical strip
        // along the right edge during clipped redraws (scrolling & hover).
        this._scrollViewport = new St.BoxLayout({
            vertical: true
        });
        this._body = new St.BoxLayout({
            style_class: 'fqs-subpage-body',
            vertical: true
        });
        this._scrollViewport.add(this._body, { x_fill: true });
        this._scroll.add_actor(this._scrollViewport);
        this.actor.add(this._scroll, { expand: true, x_fill: true, y_fill: true });

        let vbar = this._scroll.get_vscroll_bar();
        let vadj = vbar ? vbar.get_adjustment() : null;
        if (vadj) {
            this._vadj = vadj;
            this._vadjChangedId = vadj.connect('notify::value', () => {
                if (this.actor && !this.actor.is_finalized()) {
                    this.actor.queue_redraw();
                }
            });
        }

        // Dedicated Footer Strip ("More ... settings" + optional refresh icon)
        this._footer = new St.BoxLayout({
            style_class: 'fqs-footer',
            vertical: false
        });
        this.actor.add(this._footer, { x_fill: true });
    }

    setAccent(accent) {
        if (!accent) return;
        this._accent = accent;
        this._progressBar.set_style(`background-color: ${accent.css};`);
        if (this._headerSwitch) {
            this._headerSwitch.setAccent(accent);
        }
    }

    configureHeader(title, switchOptions) {
        this._titleLabel.set_text(title || '');
        this._switchBin.set_child(null);
        this._headerSwitch = null;

        if (switchOptions) {
            this._headerSwitch = new FluentSwitch(switchOptions.checked, switchOptions.onToggle, false);
            this._headerSwitch.setAccent(this._accent);
            this._switchBin.set_child(this._headerSwitch.actor);
        }
    }

    setProgressVisible(visible) {
        this._progressBar.set_style(`background-color: ${this._accent.css};`);
        this._progressBar.visible = Boolean(visible);
    }

    clearBody() {
        this._cancelScrollRestore();
        this._body.destroy_all_children();
    }

    _cancelScrollRestore() {
        if (this._scrollRestoreId) {
            GLib.source_remove(this._scrollRestoreId);
            this._scrollRestoreId = 0;
        }
    }

    getScrollValue() {
        let vbar = this._scroll ? this._scroll.get_vscroll_bar() : null;
        let adj = vbar ? vbar.get_adjustment() : null;
        return adj ? adj.value : 0;
    }

    resetScroll() {
        this._cancelScrollRestore();
        let vbar = this._scroll ? this._scroll.get_vscroll_bar() : null;
        let adj = vbar ? vbar.get_adjustment() : null;
        if (adj) adj.value = 0;
    }

    restoreScroll(value) {
        this._cancelScrollRestore();
        if (!value || value <= 0) return;
        this._scrollRestoreId = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            this._scrollRestoreId = 0;
            if (!this._scroll || this._scroll.is_finalized()) return GLib.SOURCE_REMOVE;
            let vbar = this._scroll.get_vscroll_bar();
            let adj = vbar ? vbar.get_adjustment() : null;
            if (adj) {
                let maxVal = Math.max(0, adj.upper - adj.page_size);
                adj.value = Math.min(value, maxVal);
            }
            this._scroll.queue_redraw();
            return GLib.SOURCE_REMOVE;
        });
    }

    clearFooter() {
        this._footer.destroy_all_children();
    }

    addSectionHeading(text) {
        let lbl = new St.Label({
            text: text,
            style_class: 'fqs-subpage-section-label'
        });
        this._body.add(lbl, { x_fill: true, x_align: St.Align.START });
    }

    /**
     * Windows 11 Selectable Row with left-edge vertical accent indicator bar.
     */
    addSelectableRow(options) {
        let btn = new St.Button({
            style_class: options.active ? 'fqs-list-item fqs-item-active' : 'fqs-list-item',
            reactive: true,
            can_focus: true,
            track_hover: true,
            x_fill: true
        });

        let row = new St.BoxLayout({
            style_class: 'fqs-list-row-inner',
            vertical: false
        });

        let pillSlot = new St.Bin({
            style_class: 'fqs-accent-pill-slot',
            y_align: St.Align.MIDDLE
        });
        if (options.active) {
            let pill = new St.Widget({ style_class: 'fqs-accent-pill' });
            pill.set_style(`background-color: ${this._accent.css};`);
            pillSlot.set_child(pill);
        }
        row.add(pillSlot, { y_align: St.Align.MIDDLE, y_fill: false });

        if (options.icon) {
            let icon = new St.Icon({
                icon_name: resolveIcon(options.icon),
                icon_type: St.IconType.SYMBOLIC,
                style_class: 'fqs-list-icon',
                icon_size: 18
            });
            row.add(icon, { y_align: St.Align.MIDDLE, y_fill: false });
        }

        let labels = new St.BoxLayout({ style_class: 'fqs-list-labels', vertical: true });
        let title = new St.Label({
            text: options.label || '',
            style_class: options.active ? 'fqs-list-title-active' : 'fqs-list-title'
        });
        title.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        labels.add(title, { x_fill: true, x_align: St.Align.START });

        if (options.subtitle) {
            let sub = new St.Label({
                text: options.subtitle,
                style_class: 'fqs-list-sub'
            });
            sub.clutter_text.ellipsize = Pango.EllipsizeMode.END;
            labels.add(sub, { x_fill: true, x_align: St.Align.START });
        }

        row.add(labels, { expand: true, x_fill: true, y_align: St.Align.MIDDLE, y_fill: false });

        if (options.trailingIcon) {
            let tIcon = new St.Icon({
                icon_name: resolveIcon(options.trailingIcon),
                icon_type: St.IconType.SYMBOLIC,
                icon_size: 14
            });
            row.add(tIcon, { y_align: St.Align.MIDDLE, y_fill: false });
        }

        btn.set_child(row);
        if (options.onClick) {
            btn.connect('clicked', () => options.onClick());
        }
        this._body.add(btn, { x_fill: true });
        return btn;
    }

    /**
     * Windows 11 Expanded Active Card (matches Image 2: tall left accent pill +
     * icon/title/status + right-aligned "Disconnect" / "Connect" Fluent button).
     */
    addExpandedCard(options) {
        let card = new St.BoxLayout({
            style_class: 'fqs-list-item-card',
            vertical: true
        });

        let topRow = new St.BoxLayout({
            style_class: 'fqs-list-row-inner',
            vertical: false
        });

        let pillSlot = new St.Bin({
            style_class: 'fqs-accent-pill-slot',
            y_align: St.Align.MIDDLE
        });
        if (options.active) {
            let pill = new St.Widget({ style_class: 'fqs-accent-pill-tall' });
            pill.set_style(`background-color: ${this._accent.css};`);
            pillSlot.set_child(pill);
        }
        topRow.add(pillSlot, { y_align: St.Align.MIDDLE, y_fill: false });

        if (options.icon) {
            let icon = new St.Icon({
                icon_name: resolveIcon(options.icon),
                icon_type: St.IconType.SYMBOLIC,
                style_class: 'fqs-list-icon',
                icon_size: 20
            });
            topRow.add(icon, { y_align: St.Align.MIDDLE, y_fill: false });
        }

        let labels = new St.BoxLayout({ style_class: 'fqs-list-labels', vertical: true });
        let title = new St.Label({
            text: options.label || '',
            style_class: 'fqs-list-title-active'
        });
        title.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        labels.add(title, { x_fill: true, x_align: St.Align.START });

        if (options.subtitle) {
            let sub = new St.Label({
                text: options.subtitle,
                style_class: 'fqs-list-sub'
            });
            sub.clutter_text.ellipsize = Pango.EllipsizeMode.END;
            labels.add(sub, { x_fill: true, x_align: St.Align.START });
            card._subtitleLabel = sub;
        }
        topRow.add(labels, { expand: true, x_fill: true, y_align: St.Align.MIDDLE, y_fill: false });

        if (options.onInfo) {
            let infoBtn = new FooterButton(
                ['xsi-dialog-information-symbolic', 'dialog-information-symbolic', 'help-about-symbolic'],
                options.infoTooltip || 'Properties',
                options.onInfo
            );
            topRow.add(infoBtn.actor, { y_align: St.Align.MIDDLE, y_fill: false });
        }

        card.add(topRow, { x_fill: true });

        if (options.actionLabel && options.onAction) {
            let btnRow = new St.BoxLayout({
                style_class: 'fqs-action-btn-row',
                vertical: false
            });
            btnRow.add(new St.Widget(), { expand: true });

            let actBtn = new St.Button({
                style_class: 'fqs-action-btn',
                reactive: true,
                can_focus: true,
                track_hover: true
            });
            actBtn.set_child(new St.Label({
                text: options.actionLabel,
                style_class: 'fqs-action-btn-label'
            }));
            actBtn.connect('clicked', () => options.onAction());
            btnRow.add(actBtn, { y_align: St.Align.MIDDLE, y_fill: false });
            card.add(btnRow, { x_fill: true });
        }

        this._body.add(card, { x_fill: true });
        return card;
    }

    /**
     * Windows 11 Setting Row with right-aligned FluentSwitch (matches Image 4 Energy saver).
     */
    addSwitchRow(options) {
        let row = new St.BoxLayout({
            style_class: 'fqs-list-item',
            vertical: false
        });
        row.set_style('padding-left: 10px; padding-right: 10px; spacing: 10px;');

        if (options.icon) {
            let icon = new St.Icon({
                icon_name: resolveIcon(options.icon),
                icon_type: St.IconType.SYMBOLIC,
                style_class: 'fqs-list-icon',
                icon_size: 18
            });
            row.add(icon, { y_align: St.Align.START, y_fill: false });
        }

        let labels = new St.BoxLayout({ style_class: 'fqs-list-labels', vertical: true });
        let title = new St.Label({
            text: options.label || '',
            style_class: 'fqs-list-title'
        });
        labels.add(title, { x_fill: true, x_align: St.Align.START });

        if (options.subtitle) {
            let sub = new St.Label({
                text: options.subtitle,
                style_class: 'fqs-list-sub'
            });
            sub.clutter_text.line_wrap = true;
            labels.add(sub, { x_fill: true, x_align: St.Align.START });
        }
        row.add(labels, { expand: true, x_fill: true, y_align: St.Align.MIDDLE, y_fill: false });

        let sw = new FluentSwitch(options.checked, options.onToggle, true);
        sw.setAccent(this._accent);
        row.add(sw.actor, { y_align: St.Align.MIDDLE, y_fill: false });

        this._body.add(row, { x_fill: true });
        return sw;
    }

    /**
     * Windows 11 List Row with clickable main area + optional trailing icon buttons
     * (used for printers with Properties button and print jobs with Prioritize / Cancel).
     */
    addActionRow(options) {
        let container = new St.BoxLayout({
            style_class: options.active ? 'fqs-list-item fqs-item-active' : 'fqs-list-item',
            vertical: false
        });
        container.set_style('padding-right: 6px;');

        let pillSlot = new St.Bin({
            style_class: 'fqs-accent-pill-slot',
            y_align: St.Align.MIDDLE
        });
        if (options.active) {
            let pill = new St.Widget({ style_class: 'fqs-accent-pill' });
            pill.set_style(`background-color: ${this._accent.css};`);
            pillSlot.set_child(pill);
        }
        container.add(pillSlot, { y_align: St.Align.MIDDLE, y_fill: false });

        let mainContent = new St.BoxLayout({
            style_class: 'fqs-list-row-inner',
            vertical: false
        });
        if (options.indent) {
            mainContent.set_style(`padding-left: ${options.indent}px;`);
        }

        if (options.gicon) {
            let icon = new St.Icon({
                gicon: options.gicon,
                icon_type: St.IconType.SYMBOLIC,
                style_class: 'fqs-list-icon',
                icon_size: options.iconSize || 16
            });
            mainContent.add(icon, { y_align: St.Align.MIDDLE, y_fill: false });
        } else if (options.icon) {
            let icon = new St.Icon({
                icon_name: resolveIcon(options.icon),
                icon_type: St.IconType.SYMBOLIC,
                style_class: 'fqs-list-icon',
                icon_size: options.iconSize || 16
            });
            mainContent.add(icon, { y_align: St.Align.MIDDLE, y_fill: false });
        }

        let labels = new St.BoxLayout({ style_class: 'fqs-list-labels', vertical: true });
        let title = new St.Label({
            text: options.label || '',
            style_class: options.active ? 'fqs-list-title-active' : 'fqs-list-title'
        });
        title.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        labels.add(title, { x_fill: true, x_align: St.Align.START });

        if (options.subtitle) {
            let sub = new St.Label({
                text: options.subtitle,
                style_class: 'fqs-list-sub'
            });
            sub.clutter_text.ellipsize = Pango.EllipsizeMode.END;
            labels.add(sub, { x_fill: true, x_align: St.Align.START });
        }

        mainContent.add(labels, { expand: true, x_fill: true, y_align: St.Align.MIDDLE, y_fill: false });

        if (options.onClick) {
            let mainBtn = new St.Button({
                reactive: true,
                can_focus: true,
                x_fill: true,
                x_align: St.Align.START
            });
            mainBtn.set_child(mainContent);
            mainBtn.connect('clicked', () => options.onClick());
            container.add(mainBtn, { expand: true, x_fill: true, y_align: St.Align.MIDDLE, y_fill: false });
        } else {
            container.add(mainContent, { expand: true, x_fill: true, y_align: St.Align.MIDDLE, y_fill: false });
        }

        if (options.rightLabel) {
            let rLbl = new St.Label({
                text: options.rightLabel,
                style_class: 'fqs-list-right-label',
                y_align: Clutter.ActorAlign.CENTER
            });
            container.add(rLbl, { y_align: St.Align.MIDDLE, y_fill: false });
        }

        if (options.buttons && options.buttons.length) {
            let actions = new St.BoxLayout({ style_class: 'fqs-footer-actions', vertical: false });
            for (let b of options.buttons) {
                let btn = new FooterButton(b.icon, b.tooltip, b.onClick);
                actions.add(btn.actor, { y_align: St.Align.MIDDLE, y_fill: false });
            }
            container.add(actions, { y_align: St.Align.MIDDLE, y_fill: false });
        }

        this._body.add(container, { x_fill: true });
        return container;
    }

    addEmptyMessage(text) {
        let lbl = new St.Label({
            text: text,
            style_class: 'fqs-list-empty'
        });
        this._body.add(lbl, { x_fill: true });
    }

    setFooter(linkLabel, onLinkClick, trailingButtons) {
        this.clearFooter();

        if (linkLabel) {
            let linkBtn = new St.Button({
                style_class: 'fqs-footer-link',
                reactive: true,
                can_focus: true,
                track_hover: true
            });
            linkBtn.set_child(new St.Label({
                text: linkLabel,
                style_class: 'fqs-footer-link-label'
            }));
            if (onLinkClick) {
                linkBtn.connect('clicked', () => onLinkClick());
            }
            this._footer.add(linkBtn, { y_align: St.Align.MIDDLE, y_fill: false });
        }

        this._footer.add(new St.Widget(), { expand: true });

        if (trailingButtons && trailingButtons.length) {
            let actBox = new St.BoxLayout({ style_class: 'fqs-footer-actions', vertical: false });
            for (let b of trailingButtons) {
                let btn = new FooterButton(b.icon, b.tooltip, b.onClick);
                actBox.add(btn.actor, { y_align: St.Align.MIDDLE, y_fill: false });
            }
            this._footer.add(actBox, { y_align: St.Align.MIDDLE, y_fill: false });
        }
        if (this._scroll && !this._scroll.is_finalized()) {
            this._scroll.queue_redraw();
        }
    }

    destroy() {
        this._cancelScrollRestore();
        if (this._vadj && this._vadjChangedId) {
            try { this._vadj.disconnect(this._vadjChangedId); } catch (e) {}
            this._vadjChangedId = 0;
            this._vadj = null;
        }
        if (this._tooltip) {
            try { this._tooltip.destroy(); } catch (e) {}
            this._tooltip = null;
        }
        this.actor.destroy();
    }
};
