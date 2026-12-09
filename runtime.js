/**
 * CyberSnakeRuntime
 *
 * Clean, headless browser runtime wrapper around emulators@8.5.3 (DOSBox WASM)
 * + GWBASICA.EXE executing the original SNAKE.BAS unmodified on disk.
 *
 * Designed for Stage 1 PoC and direct reuse by the Stage 2 CRT frontend.
 */
(function (global) {
  "use strict";

  const KEYCODE_BY_CODE = {
    Backspace: 259,
    Tab: 258,
    Enter: 257,
    NumpadEnter: 335,
    Escape: 256,
    Space: 32,
    ArrowRight: 262,
    ArrowLeft: 263,
    ArrowDown: 264,
    ArrowUp: 265,
    ShiftLeft: 340,
    ShiftRight: 344,
    ControlLeft: 341,
    ControlRight: 345,
    AltLeft: 342,
    AltRight: 346,
    Pause: 284,
    Minus: 45,
    Equal: 61,
    BracketLeft: 91,
    BracketRight: 93,
    Backslash: 92,
    Semicolon: 59,
    Quote: 39,
    Comma: 44,
    Period: 46,
    Slash: 47,
  };

  for (let i = 0; i < 26; i++) {
    const ch = String.fromCharCode(65 + i);
    KEYCODE_BY_CODE["Key" + ch] = 65 + i;
  }
  for (let i = 0; i <= 9; i++) {
    KEYCODE_BY_CODE["Digit" + i] = 48 + i;
  }
  for (let i = 1; i <= 12; i++) {
    KEYCODE_BY_CODE["F" + i] = 289 + i;
  }

  const KEYCODE_BY_KEY = {
    Backspace: 259,
    Tab: 258,
    Enter: 257,
    Escape: 256,
    " ": 32,
    ArrowRight: 262,
    ArrowLeft: 263,
    ArrowDown: 264,
    ArrowUp: 265,
  };

  function mapKeyboardEventToKeyCode(event) {
    if (!event) {
      return 0;
    }
    if (event.code && Object.prototype.hasOwnProperty.call(KEYCODE_BY_CODE, event.code)) {
      return KEYCODE_BY_CODE[event.code];
    }
    if (event.key) {
      if (Object.prototype.hasOwnProperty.call(KEYCODE_BY_KEY, event.key)) {
        return KEYCODE_BY_KEY[event.key];
      }
      if (event.key.length === 1) {
        const upper = event.key.toUpperCase();
        const ch = upper.charCodeAt(0);
        if ((ch >= 65 && ch <= 90) || (ch >= 48 && ch <= 57)) {
          return ch;
        }
      }
    }
    return 0;
  }

  function isScrollKey(event) {
    const k = event.code || event.key;
    return (
      k === "ArrowUp" ||
      k === "ArrowDown" ||
      k === "ArrowLeft" ||
      k === "ArrowRight" ||
      k === "Space" ||
      k === " "
    );
  }

  function normalizeCrLfInMemory(bytes) {
    const out = [];
    for (let i = 0; i < bytes.length; i++) {
      const b = bytes[i];
      if (b === 0x0a && (i === 0 || bytes[i - 1] !== 0x0d)) {
        out.push(0x0d, 0x0a);
      } else {
        out.push(b);
      }
    }
    return new Uint8Array(out);
  }

  function buildDosboxConf(cycles) {
    return [
      "[sdl]",
      "autolock=false",
      "usescancodes=true",
      "",
      "[dosbox]",
      "machine=svga_s3",
      "memsize=16",
      "",
      "[cpu]",
      "core=auto",
      "cputype=auto",
      "cycles=" + cycles,
      "",
      "[mixer]",
      "nosound=false",
      "rate=22050",
      "blocksize=512",
      "prebuffer=10",
      "",
      "[speaker]",
      "pcspeaker=true",
      "pcrate=22050",
      "",
      "[render]",
      "frameskip=0",
      "aspect=false",
      "scaler=none",
      "",
      "[autoexec]",
      "@echo off",
      "mount c .",
      "c:",
      "GWBASICA.EXE SNAKE.BAS",
      "",
    ].join("\n");
  }

  class CyberSnakeRuntime {
    constructor(options) {
      if (!options || !options.canvas) {
        throw new Error("CyberSnakeRuntime requires a { canvas } option.");
      }

      this.canvas = options.canvas;
      this.ctx = this.canvas.getContext("2d", { alpha: false });
      this.snakeUrl = options.snakeUrl || "./SNAKE.BAS";
      this.gwbasicUrl = options.gwbasicUrl || "./vendor/gwbasic/GWBASICA.EXE";
      this.emulatorsPrefix = options.emulatorsPrefix || "./vendor/emulators/";
      this.cycles = options.cycles || "fixed 3000";
      this.normalizeLineEndings = options.normalizeLineEndings !== false;

      this.onStateChange = typeof options.onStateChange === "function" ? options.onStateChange : null;
      this.onError = typeof options.onError === "function" ? options.onError : null;
      this.onStdout = typeof options.onStdout === "function" ? options.onStdout : null;

      this.state = "idle";
      this.muted = false;
      this.focused = false;
      this.ci = null;
      this.imageData = null;
      this.frameWidth = 0;
      this.frameHeight = 0;

      this.audioCtx = null;
      this.gainNode = null;
      this.nextAudioTime = 0;
      this.sampleRate = 22050;

      this._startPromise = null;
      this._destroyPromise = null;
      this._restartPromise = null;
      this._sessionToken = 0;
      this._pressedKeys = new Set();
      this._boundKeyDown = this._handleKeyDown.bind(this);
      this._boundKeyUp = this._handleKeyUp.bind(this);
      this._boundFocus = this._handleFocus.bind(this);
      this._boundBlur = this._handleBlur.bind(this);
      this._boundPointerDown = this._handlePointerDown.bind(this);
    }

    getState() {
      return this.state;
    }

    isMuted() {
      return this.muted;
    }

    isFocused() {
      return this.focused;
    }

    _setState(nextState, detail) {
      this.state = nextState;
      if (this.onStateChange) {
        try {
          this.onStateChange(nextState, detail);
        } catch (err) {
          console.error("onStateChange callback error:", err);
        }
      }
    }

    _reportError(err) {
      const error = err instanceof Error ? err : new Error(String(err));
      this._setState("error", error.message);
      if (this.onError) {
        try {
          this.onError(error);
        } catch (cbErr) {
          console.error("onError callback error:", cbErr);
        }
      }
    }

    async _fetchBytes(url) {
      const res = await fetch(url, { cache: "no-store" });
      if (!res.ok) {
        throw new Error("Failed to fetch " + url + " (HTTP " + res.status + ")");
      }
      return new Uint8Array(await res.arrayBuffer());
    }

    unlockAudio() {
      const AudioCtx = global.AudioContext || global.webkitAudioContext;
      if (!AudioCtx) {
        return;
      }
      if (this.audioCtx && this.audioCtx.state === "closed") {
        this.audioCtx = null;
        this.gainNode = null;
      }
      if (!this.audioCtx) {
        this.audioCtx = new AudioCtx();
        this.gainNode = this.audioCtx.createGain();
        this.gainNode.gain.value = this.muted ? 0 : 1;
        this.gainNode.connect(this.audioCtx.destination);
        this.nextAudioTime = this.audioCtx.currentTime;
      }
      if (this.audioCtx.state === "suspended") {
        this.audioCtx.resume().catch(function () {});
      }
    }

    setMuted(muted) {
      this.muted = Boolean(muted);
      if (this.gainNode && this.audioCtx) {
        this.gainNode.gain.setValueAtTime(this.muted ? 0 : 1, this.audioCtx.currentTime);
      }
      if (this.ci) {
        if (this.muted) {
          this.ci.mute();
        } else {
          this.ci.unmute();
        }
      }
    }

    focus() {
      if (this.canvas && typeof this.canvas.focus === "function") {
        this.canvas.focus();
      }
    }

    blur() {
      if (this.canvas && typeof this.canvas.blur === "function") {
        this.canvas.blur();
      }
    }

    sendKey(keyCode, pressed) {
      if (this.ci && keyCode) {
        this.ci.sendKeyEvent(keyCode, Boolean(pressed));
      }
    }

    simulateKeyPress() {
      if (this.ci) {
        this.ci.simulateKeyPress.apply(this.ci, arguments);
      }
    }

    async start() {
      if (this._restartPromise) {
        await this._restartPromise;
        return;
      }
      if (this._startPromise) {
        return this._startPromise;
      }
      if (this.state === "running" && this.ci) {
        return;
      }

      const token = ++this._sessionToken;
      this._startPromise = this._startInternal(token);
      try {
        await this._startPromise;
      } finally {
        this._startPromise = null;
      }
    }

    async _startInternal(token) {
      if (!global.emulators || typeof global.emulators.dosboxWorker !== "function") {
        const err = new Error("emulators.js is not loaded or dosboxWorker is unavailable.");
        this._reportError(err);
        throw err;
      }

      await this._cleanupSessionOnly();
      if (token !== this._sessionToken) {
        return;
      }
      this._setState("loading");

      try {
        const resolvedPrefix = new URL(this.emulatorsPrefix, global.location.href).href;
        global.emulators.pathPrefix = resolvedPrefix.endsWith("/") ? resolvedPrefix : resolvedPrefix + "/";

        const [rawSnakeBytes, gwbasicBytes] = await Promise.all([
          this._fetchBytes(this.snakeUrl),
          this._fetchBytes(this.gwbasicUrl),
        ]);

        if (token !== this._sessionToken) {
          return;
        }

        const snakeBytes = this.normalizeLineEndings
          ? normalizeCrLfInMemory(rawSnakeBytes)
          : rawSnakeBytes;

        const dosboxConf = buildDosboxConf(this.cycles);
        const initFs = [
          dosboxConf,
          { path: "GWBASICA.EXE", contents: gwbasicBytes },
          { path: "SNAKE.BAS", contents: snakeBytes },
        ];

        const ci = await global.emulators.dosboxWorker(initFs);
        if (token !== this._sessionToken) {
          try {
            await ci.exit();
          } catch (_) {}
          return;
        }
        this.ci = ci;

        const initialWidth = ci.width();
        const initialHeight = ci.height();
        if (initialWidth && initialHeight) {
          this._handleFrameSize(initialWidth, initialHeight);
        }

        const freq = ci.soundFrequency();
        if (freq && freq > 0) {
          this.sampleRate = freq;
        }

        const sessionCi = ci;
        const events = ci.events();
        events.onFrameSize((width, height) => {
          if (this.ci === sessionCi) {
            this._handleFrameSize(width, height);
          }
        });
        events.onFrame((rgb, rgba) => {
          if (this.ci === sessionCi) {
            this._handleFrame(rgb, rgba);
          }
        });
        events.onSoundPush((samples) => {
          if (this.ci === sessionCi) {
            this._handleSoundPush(samples);
          }
        });
        events.onStdout((msg) => {
          if (this.ci === sessionCi && this.onStdout) {
            this.onStdout(msg);
          }
        });
        events.onMessage((msgType, ...args) => {
          if (msgType === "error") {
            const first = typeof args[0] === "string" ? args[0].trimStart() : "";
            if (/^\[LOG_[A-Z0-9_]+\]/.test(first)) {
              return;
            }
            console.error("[dosbox]", ...args);
          }
        });
        events.onExit(() => {
          if (this.ci !== sessionCi) {
            return;
          }
          this._detachListeners();
          this.ci = null;
          if (this.state !== "error") {
            this._setState("exited");
          }
        });

        if (this.muted) {
          ci.mute();
        } else {
          ci.unmute();
        }

        this._attachListeners();
        this._setState("running");
        this.focus();
      } catch (err) {
        await this._cleanupSessionOnly();
        if (token !== this._sessionToken) {
          return;
        }
        this._reportError(err);
        throw err;
      }
    }

    async restart() {
      const token = ++this._sessionToken;
      const run = async () => {
        if (this._destroyPromise) {
          try {
            await this._destroyPromise;
          } catch (_) {}
        }
        if (this._startPromise) {
          try {
            await this._startPromise;
          } catch (_) {}
        }
        if (token !== this._sessionToken) {
          return;
        }
        await this._cleanupSessionOnly();
        if (this.audioCtx) {
          this.nextAudioTime = this.audioCtx.currentTime;
        }
        if (token !== this._sessionToken) {
          return;
        }
        this._startPromise = this._startInternal(token);
        try {
          await this._startPromise;
        } finally {
          this._startPromise = null;
        }
      };

      const promise = run();
      this._restartPromise = promise;
      try {
        await promise;
      } finally {
        if (this._restartPromise === promise) {
          this._restartPromise = null;
        }
      }
    }

    async destroy() {
      const token = ++this._sessionToken;
      if (this._destroyPromise) {
        return this._destroyPromise;
      }
      const run = async () => {
        if (this._startPromise) {
          try {
            await this._startPromise;
          } catch (_) {}
        }
        await this._cleanupSessionOnly();
        if (this.audioCtx) {
          try {
            await this.audioCtx.close();
          } catch (_) {}
          this.audioCtx = null;
          this.gainNode = null;
          this.nextAudioTime = 0;
        }
        if (token === this._sessionToken) {
          this._setState("idle");
        }
      };

      this._destroyPromise = run();
      try {
        await this._destroyPromise;
      } finally {
        this._destroyPromise = null;
      }
    }

    async _cleanupSessionOnly() {
      this._detachListeners();
      if (this.ci) {
        const ci = this.ci;
        this.ci = null;
        try {
          await ci.exit();
        } catch (err) {
          console.warn("Error during ci.exit():", err);
        }
      }
      this.imageData = null;
      this.frameWidth = 0;
      this.frameHeight = 0;
    }

    _handleFrameSize(width, height) {
      if (!width || !height || !this.ctx) {
        return;
      }
      this.frameWidth = width;
      this.frameHeight = height;
      this.canvas.width = width;
      this.canvas.height = height;
      this.imageData = this.ctx.createImageData(width, height);
    }

    _handleFrame(rgb, rgba) {
      if (!this.imageData || !this.ctx) {
        return;
      }
      const dst = this.imageData.data;
      if (rgba && rgba.length === dst.length) {
        dst.set(rgba);
        for (let i = 3; i < dst.length; i += 4) {
          dst[i] = 255;
        }
      } else if (rgb) {
        let s = 0;
        let d = 0;
        const len = dst.length;
        while (d < len) {
          dst[d++] = rgb[s++];
          dst[d++] = rgb[s++];
          dst[d++] = rgb[s++];
          dst[d++] = 255;
        }
      } else {
        return;
      }
      this.ctx.putImageData(this.imageData, 0, 0);
    }

    _handleSoundPush(samples) {
      if (!samples || !samples.length || !this.audioCtx || !this.gainNode) {
        return;
      }
      if (this.audioCtx.state !== "running") {
        return;
      }
      const rate = (this.ci && this.ci.soundFrequency()) || this.sampleRate || 22050;
      const buffer = this.audioCtx.createBuffer(1, samples.length, rate);
      buffer.copyToChannel(samples, 0);

      const source = this.audioCtx.createBufferSource();
      source.buffer = buffer;
      source.connect(this.gainNode);

      const now = this.audioCtx.currentTime;
      if (this.nextAudioTime < now || this.nextAudioTime > now + 0.15) {
        this.nextAudioTime = now + 0.015;
      }
      source.start(this.nextAudioTime);
      this.nextAudioTime += buffer.duration;
    }

    _attachListeners() {
      this._detachListeners();
      this.canvas.addEventListener("keydown", this._boundKeyDown);
      this.canvas.addEventListener("keyup", this._boundKeyUp);
      this.canvas.addEventListener("focus", this._boundFocus);
      this.canvas.addEventListener("blur", this._boundBlur);
      this.canvas.addEventListener("pointerdown", this._boundPointerDown);
    }

    _detachListeners() {
      this._releaseAllKeys();
      this.canvas.removeEventListener("keydown", this._boundKeyDown);
      this.canvas.removeEventListener("keyup", this._boundKeyUp);
      this.canvas.removeEventListener("focus", this._boundFocus);
      this.canvas.removeEventListener("blur", this._boundBlur);
      this.canvas.removeEventListener("pointerdown", this._boundPointerDown);
      this.focused = false;
    }

    _releaseAllKeys() {
      if (this.ci && this._pressedKeys.size > 0) {
        for (const code of this._pressedKeys) {
          this.ci.sendKeyEvent(code, false);
        }
      }
      this._pressedKeys.clear();
    }

    _handlePointerDown() {
      this.unlockAudio();
      this.focus();
    }

    _handleFocus() {
      this.focused = true;
    }

    _handleBlur() {
      this._releaseAllKeys();
      this.focused = false;
    }

    _handleKeyDown(event) {
      if (event.metaKey) {
        return;
      }
      this.unlockAudio();
      const code = mapKeyboardEventToKeyCode(event);
      if (!code) {
        return;
      }
      if (isScrollKey(event)) {
        event.preventDefault();
      }
      if (!event.repeat && this.ci) {
        this._pressedKeys.add(code);
        this.ci.sendKeyEvent(code, true);
      }
    }

    _handleKeyUp(event) {
      const code = mapKeyboardEventToKeyCode(event);
      if (!code || !this.ci) {
        return;
      }
      this._pressedKeys.delete(code);
      this.ci.sendKeyEvent(code, false);
    }
  }

  global.CyberSnakeRuntime = CyberSnakeRuntime;
  global.CyberSnakeKeyCodes = KEYCODE_BY_CODE;
})(window);
