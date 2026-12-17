import Gio from 'gi://Gio';
import St from 'gi://St';
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

export default class NativeOSKLayout extends Extension {
    enable() {
        this._lines = [];
        this._pending = 0;
        this._touch = null;
        this._filename = GLib.build_filenamev([this.path, 'diagnostic.log']);
        this._eventId = global.stage.connect('captured-event', (_stage, event) => {
            try { this._event(event); }
            catch (e) { this._log({error: String(e)}); }
            return Clutter.EVENT_PROPAGATE;
        });
        this._space = null;
        this._patch = null;
        this._lastLayout = '';
        this._numericState = null;
        this._lastKeyboardInfo = '';
        this._scrollWindow = null;
        this._scrollTimer = 0;
        this._scrollProc = null;
        this._enabled = true;
        this._compactMode = null;
        this._layoutTick();
        this._layoutTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 120, () => {
            this._layoutTick();
            return GLib.SOURCE_CONTINUE;
        });
        this._log({version: 11, enabled: true, ...this._state()});
    }

    _isChromium(window) {
        if (!window || window.fullscreen || Main.sessionMode.isLocked)
            return false;
        return Shell.WindowTracker.get_default().get_window_app(window)?.get_id() === 'chromium-browser.desktop';
    }

    _needsResize(window) {
        if (!window || window.fullscreen || Main.sessionMode.isLocked)
            return false;
        const app = Shell.WindowTracker.get_default().get_window_app(window)?.get_id();
        return app === 'chromium-browser.desktop' || (app === 'chatgpt.desktop' && window.get_client_type() === 0);
    }

    _chatgptCompact(window) {
        return !!(window && !window.fullscreen && !Main.sessionMode.isLocked &&
            Shell.WindowTracker.get_default().get_window_app(window)?.get_id() === 'chatgpt.desktop');
    }

    _limitChatgptKeyboard(actor) {
        if (!this._chatgptCompact(global.display.focus_window)) return;
        const layout = Main.layoutManager;
        const monitor = layout.keyboardMonitor;
        if (!monitor) return;
        // This installation's manually verified minimum ChatGPT height is 600.
        const panel = layout.panelBox.height || 32;
        const maxHeight = Math.floor(monitor.height - panel - 600 - 8);
        // Do not create an unusably tiny keyboard on a smaller monitor.
        if (maxHeight >= 160 && actor.height > maxHeight) {
            actor.height = maxHeight;
            this._log({chatgptCompactHeight: maxHeight, appMinHeight: 600});
        }
    }

    _patchKeyboard() {
        const actor = Main.keyboard?.keyboardActor;
        if (!actor) return;
        const proto = Object.getPrototypeOf(actor);
        if (this._patch?.proto === proto) return;
        this._unpatchKeyboard();
        const original = proto._setFocusWindow;
        if (typeof original !== 'function') return;
        const extension = this;
        const replacement = function(window) {
            // Chromium will be resized by the temporary work area instead.
            // Never run the native whole-window slide for this app.
            if (extension._needsResize(window))
                return original.call(this, null);
            return original.call(this, window);
        };
        proto._setFocusWindow = replacement;
        const originalRelayout = proto._relayout;
        const replacementRelayout = function(...args) {
            const result = originalRelayout.apply(this, args);
            extension._limitChatgptKeyboard(this);
            return result;
        };
        if (typeof originalRelayout === 'function')
            proto._relayout = replacementRelayout;
        this._patch = {proto, original, replacement, originalRelayout, replacementRelayout};
        this._log({chromiumSlidePatched: true});
    }

    _unpatchKeyboard() {
        const patch = this._patch;
        if (patch && patch.proto._setFocusWindow === patch.replacement)
            patch.proto._setFocusWindow = patch.original;
        if (patch && patch.proto._relayout === patch.replacementRelayout)
            patch.proto._relayout = patch.originalRelayout;
        this._patch = null;
    }

    _removeSpace() {
        if (!this._space) return;
        const space = this._space;
        this._space = null;
        this._geometry = null;
        try { Main.layoutManager.removeChrome(space); }
        finally { space.destroy(); }
    }

    _rect(r) {
        return r ? [r.x, r.y, r.width, r.height] : null;
    }

    _refreshNumeric(actor, chromium) {
        if (!chromium || !Main.keyboard?.visible || !actor?.mapped) {
            this._numericState = null;
            return;
        }
        const purpose = Main.inputMethod.content_purpose;
        const p = Clutter.InputContentPurpose;
        const numeric = [p.DIGITS, p.NUMBER, p.PHONE].includes(purpose);
        if (!numeric) {
            this._numericState = null;
            return;
        }
        if (this._numericState?.actor === actor && this._numericState?.purpose === purpose)
            return;
        this._numericState = {actor, purpose};
        // Rebuild the numeric layer once after the keyboard is actually mapped.
        // No synthetic keystroke or text is sent to the application.
        const controller = actor._keyboardController;
        if (controller?.purpose !== purpose)
            controller?._onPurposeHintsChanged(Main.inputMethod);
        actor._updateKeys();
        actor._setEmojiActive(false);
        actor._relayout();
        actor.queue_relayout();
        this._log({numericRefresh: true, purpose, pageVisible: actor._currentPage?.visible ?? null});
    }

    _cancelScroll() {
        if (this._scrollTimer) {
            GLib.source_remove(this._scrollTimer);
            this._scrollTimer = 0;
        }
        if (this._scrollProc) {
            const proc = this._scrollProc;
            this._scrollProc = null;
            try { proc.force_exit(); } catch (_) {}
        }
        this._scrollWindow = null;
    }

    _scheduleScroll(window) {
        if (!window || this._scrollTimer || this._scrollProc)
            return;
        this._scrollTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 75, () => {
            this._scrollTimer = 0;
            if (!this._enabled || global.display.focus_window !== window ||
                !this._isChromium(window) || !Main.keyboard?.visible || !this._space ||
                !Main.inputMethod?.currentFocus?.is_focused?.())
                return GLib.SOURCE_REMOVE;
            try {
                const pid = window.get_pid();
                if (!Number.isInteger(pid) || pid <= 0)
                    return GLib.SOURCE_REMOVE;
                const path = GLib.build_filenamev([this.path, 'scroll-focused.py']);
                const proc = Gio.Subprocess.new(['/usr/bin/python3', path, String(pid)],
                    Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_SILENCE);
                this._scrollProc = proc;
                proc.communicate_utf8_async(null, null, (obj, result) => {
                    if (this._scrollProc !== obj) return;
                    this._scrollProc = null;
                    if (!this._enabled) return;
                    try {
                        const [ok, stdout] = obj.communicate_utf8_finish(result);
                        this._log({systemScroll: ok && stdout ? stdout.trim() : 'no-result'});
                    } catch (_) {
                        this._log({systemScroll: 'subprocess-error'});
                    }
                });
            } catch (e) {
                this._log({systemScroll: 'start-failed', error: String(e)});
            }
            return GLib.SOURCE_REMOVE;
        });
    }

    _layoutTick() {
        try {
            this._patchKeyboard();
            const w = global.display.focus_window;
            const actor = Main.keyboard?.keyboardActor;
            const monitor = Main.layoutManager.keyboardMonitor;
            const chromium = this._isChromium(w);
            const resizeApp = this._needsResize(w);
            const compact = this._chatgptCompact(w);
            if (actor && this._compactMode !== compact) {
                this._compactMode = compact;
                if (Main.keyboard?.visible)
                    actor._relayout();
            }
            this._refreshNumeric(actor, chromium);
            const appId = w ? Shell.WindowTracker.get_default().get_window_app(w)?.get_id() : null;
            if (chromium || appId === 'chatgpt.desktop') {
                const keyboardInfo = JSON.stringify({
                    app: appId,
                    visible: !!Main.keyboard?.visible,
                    mapped: !!actor?.mapped,
                    opacity: actor?.opacity ?? null,
                    boxMapped: !!Main.layoutManager.keyboardBox.mapped,
                    pageMapped: !!actor?._currentPage?.mapped,
                    pageVisible: !!actor?._currentPage?.visible,
                    purpose: Main.inputMethod.content_purpose,
                    controllerPurpose: actor?._keyboardController?.purpose ?? null,
                    keyboardY: actor?.get_transformed_position()?.[1] ?? null
                });
                if (keyboardInfo !== this._lastKeyboardInfo) {
                    this._lastKeyboardInfo = keyboardInfo;
                    this._log({keyboard: JSON.parse(keyboardInfo)});
                }
            }
            if (!this._patch || !resizeApp || !Main.keyboard?.visible ||
                !actor?.mapped || !monitor || Main.overview.visible) {
                this._removeSpace();
            } else {
                const [, y] = actor.get_transformed_position();
                const [width, height] = actor.get_transformed_size();
                const bottom = monitor.y + monitor.height;
                if (height > 40 && height < monitor.height * 0.65 &&
                    width > monitor.width * 0.8 &&
                    (Math.abs(y + height - bottom) <= 4 || this._space)) {
                    const h = Math.round(height);
                    const top = bottom - h;
                    const geometry = [monitor.x, top, monitor.width, h].join(':');
                    if (!this._space) {
                        const space = new St.Widget({reactive: false, visible: true});
                        space.set_position(monitor.x, top);
                        space.set_size(monitor.width, h);
                        this._space = space;
                        Main.layoutManager.addChrome(space, {affectsStruts: true, trackFullscreen: false});
                    } else if (geometry !== this._geometry) {
                        this._space.set_position(monitor.x, top);
                        this._space.set_size(monitor.width, h);
                    }
                    this._geometry = geometry;
                }
            }
            const workArea = monitor ? global.workspace_manager.get_active_workspace().get_work_area_for_monitor(monitor.index) : null;
            const readyForScroll = !!(this._space && workArea && actor &&
                workArea.y + workArea.height <= monitor.y + monitor.height - actor.height + 4);
            if (chromium && readyForScroll && Main.keyboard?.visible &&
                Main.inputMethod?.currentFocus?.is_focused?.()) {
                if (this._scrollWindow !== w) {
                    this._cancelScroll();
                    this._scrollWindow = w;
                    this._scheduleScroll(w);
                }
            } else if (this._scrollWindow || this._scrollProc || this._scrollTimer) {
                this._cancelScroll();
            }
            if (resizeApp || this._lastLayout) {
                const info = resizeApp ? JSON.stringify({
                    app: appId,
                    reserved: !!this._space, visible: !!Main.keyboard?.visible,
                    frame: this._rect(w?.get_frame_rect()),
                    actorY: w?.get_compositor_private()?.y ?? null,
                    work: monitor ? this._rect(global.workspace_manager.get_active_workspace().get_work_area_for_monitor(monitor.index)) : null
                }) : '';
                if (info !== this._lastLayout) {
                    this._lastLayout = info;
                    if (info) this._log({layout: JSON.parse(info)});
                }
            }
        } catch (e) {
            this._removeSpace();
            this._log({layoutError: String(e)});
        }
    }

    _state() {
        const w = global.display.focus_window;
        const focus = Main.inputMethod?.currentFocus;
        let focused = null;
        try {
            if (typeof focus?.is_focused === 'function')
                focused = focus.is_focused();
        } catch (_) {}
        return {
            app: w ? Shell.WindowTracker.get_default().get_window_app(w)?.get_id() ?? null : null,
            clientType: w?.get_client_type?.() ?? null,
            inputFocus: !!focus,
            focused,
            visible: !!Main.keyboard?.visible,
        };
    }

    _log(data) {
        this._lines.push(new Date().toISOString() + ' ' + JSON.stringify(data));
        if (this._lines.length > 80) this._lines.shift();
        try {
            GLib.file_set_contents(this._filename, this._lines.join('\n') + '\n');
        } catch (e) { console.warn('[NativeOSK]', e); }
    }

    _event(event) {
        const type = event.type();
        const E = Clutter.EventType;
        if (![E.TOUCH_BEGIN, E.TOUCH_END, E.TOUCH_CANCEL, E.BUTTON_RELEASE].includes(type))
            return;
        if (type === E.TOUCH_CANCEL) {
            this._touch = null;
            this._cancel();
            return;
        }
        const dev = event.get_source_device?.() ?? event.get_device?.();
        const device = dev?.get_device_type?.();
        const D = Clutter.InputDeviceType;
        const pen = device !== undefined && device !== null &&
            [D.PEN_DEVICE, D.ERASER_DEVICE, D.TABLET_DEVICE].filter(v => v !== undefined).includes(device);
        const finger = device === D.TOUCHSCREEN_DEVICE;
        if (type === E.TOUCH_BEGIN) {
            this._touch = event.get_coords();
            this._cancel();
            return;
        }
        if (type === E.TOUCH_END) {
            const [x, y] = event.get_coords();
            const start = this._touch;
            this._touch = null;
            if (start && Math.hypot(x - start[0], y - start[1]) > 25)
                return;
        } else if (!pen && !finger) {
            return;
        }

        // Do not interfere with taps on the keyboard itself, the lock screen,
        // the overview or gestures handled by GNOME.
        if (Main.keyboard?.visible || Main.overview.visible || Main.sessionMode.isLocked)
            return;
        this._cancel();
        const window = global.display.focus_window;
        if (!window) return;
        this._log({event: type === E.TOUCH_END ? 'touch-end' : pen ? 'pen-release' : 'touch-button', ...this._state()});
        this._schedule(160, window, true, event.get_coords());
    }

    _schedule(delay, window, retry, point) {
        this._pending = GLib.timeout_add(GLib.PRIORITY_DEFAULT, delay, () => {
            this._pending = 0;
            try {
                if (global.display.focus_window !== window ||
                    Main.keyboard?.visible || Main.overview.visible || Main.sessionMode.isLocked)
                    return GLib.SOURCE_REMOVE;
                const state = this._state();
                this._log({check: retry ? 1 : 2, ...state});
                if (state.focused === true) {
                    Main.keyboard.open(Main.layoutManager.focusIndex);
                    this._log({requestedOpen: true, ...this._state()});
                } else if (retry) {
                    this._schedule(320, window, false, point);
                }
            } catch (e) { this._log({error: String(e)}); }
            return GLib.SOURCE_REMOVE;
        });
    }

    _cancel() {
        if (this._pending) {
            GLib.source_remove(this._pending);
            this._pending = 0;
        }
    }

    disable() {
        this._enabled = false;
        this._cancelScroll();
        this._cancel();
        if (this._layoutTimer) {
            GLib.source_remove(this._layoutTimer);
            this._layoutTimer = 0;
        }
        this._removeSpace();
        this._unpatchKeyboard();
        if (Main.keyboard?.visible)
            Main.keyboard.keyboardActor?._relayout();
        if (this._eventId) {
            global.stage.disconnect(this._eventId);
            this._eventId = 0;
        }
        this._touch = null;
    }
}
