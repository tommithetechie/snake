/**
 * CyberSnake '99 — Stage 2 Frontend Wiring (app.js)
 *
 * Connects CyberSnakeRuntime to the CRT monitor DOM, controls,
 * fullscreen API, focus indicator, and mobile touch controls.
 */
(function (global) {
  "use strict";

  function byId(id) {
    return document.getElementById(id);
  }

  function setButtonLabel(button, text) {
    if (!button) {
      return;
    }
    const labelEl = button.querySelector(".btn-label, [data-label]");
    if (labelEl) {
      labelEl.textContent = text;
    } else {
      button.textContent = text;
    }
  }

  function init() {
    const monitor = byId("crt-monitor");
    const screenFrame = byId("crt-screen-frame");
    const canvas = byId("dos-canvas");
    const overlay = byId("screen-overlay");
    const overlayTitle = byId("overlay-title");
    const overlayMessage = byId("overlay-message");
    const overlayPlayBtn = byId("overlay-play-btn");
    const powerLed = byId("power-led");
    const statusText = byId("status-text");
    const focusIndicator = byId("focus-indicator");

    const btnPlay = byId("btn-play");
    const btnRestart = byId("btn-restart");
    const btnSound = byId("btn-sound");
    const btnCrt = byId("btn-crt");
    const btnFullscreen = byId("btn-fullscreen");
    const mobileControls = byId("mobile-controls");

    if (!canvas || !global.CyberSnakeRuntime) {
      console.error("CyberSnake '99: Missing #dos-canvas or CyberSnakeRuntime.");
      return;
    }

    let lastErrorMessage = "";

    function syncOverlay(state) {
      const showOverlay = state !== "running";
      if (overlay) {
        overlay.hidden = !showOverlay;
        overlay.setAttribute("aria-hidden", showOverlay ? "false" : "true");
      }

      if (overlayPlayBtn) {
        const isLoading = state === "loading";
        overlayPlayBtn.disabled = isLoading;
        overlayPlayBtn.hidden = isLoading;
      }

      if (state === "idle") {
        if (overlayTitle) {
          overlayTitle.textContent = "CYBERSNAKE '99 READY";
        }
        if (overlayMessage) {
          overlayMessage.textContent =
            "Press Play to boot GW-BASIC and run the original SNAKE.BAS inside DOSBox.";
        }
      } else if (state === "loading") {
        if (overlayTitle) {
          overlayTitle.textContent = "BOOTING DOSBOX...";
        }
        if (overlayMessage) {
          overlayMessage.textContent =
            "Loading GWBASICA.EXE and SNAKE.BAS into memory. Please wait.";
        }
      } else if (state === "exited") {
        if (overlayTitle) {
          overlayTitle.textContent = "DOS SESSION ENDED";
        }
        if (overlayMessage) {
          overlayMessage.textContent =
            "The DOSBox session has exited. Press Play or Restart to boot again.";
        }
      } else if (state === "error") {
        if (overlayTitle) {
          overlayTitle.textContent = "RUNTIME ERROR";
        }
        if (overlayMessage) {
          overlayMessage.textContent =
            lastErrorMessage || "Unable to start the DOSBox runtime.";
        }
      }
    }

    function syncStateUI(state) {
      if (screenFrame) {
        screenFrame.setAttribute("data-state", state);
      }
      if (powerLed) {
        powerLed.setAttribute("data-state", state);
      }
      if (statusText) {
        const labels = {
          idle: "Standby — Press Play to boot",
          loading: "Booting GW-BASIC + SNAKE.BAS...",
          running: "Running SNAKE.BAS (40-col VGA)",
          exited: "DOS session exited",
          error: lastErrorMessage ? "Error: " + lastErrorMessage : "Runtime error",
        };
        statusText.textContent = labels[state] || state;
      }
      if (btnPlay) {
        btnPlay.disabled = state === "loading" || state === "running";
      }
      if (btnRestart) {
        btnRestart.disabled = state === "idle";
      }
      syncOverlay(state);
    }

    function syncFocusIndicator(isFocused) {
      if (!focusIndicator) {
        return;
      }
      focusIndicator.setAttribute("data-focused", isFocused ? "true" : "false");
      if (isFocused) {
        focusIndicator.textContent = "Keyboard: Focused on CRT";
      } else {
        focusIndicator.textContent = "Keyboard: Click screen to focus";
      }
    }

    const runtime = new global.CyberSnakeRuntime({
      canvas: canvas,
      onStateChange: function (state) {
        if (state !== "error") {
          lastErrorMessage = "";
        }
        syncStateUI(state);
      },
      onError: function (err) {
        lastErrorMessage = err && err.message ? err.message : String(err);
        syncStateUI("error");
      },
    });

    global.__cybersnakeRuntime = runtime;

    function startRuntime() {
      runtime.unlockAudio();
      runtime
        .start()
        .then(function () {
          runtime.focus();
        })
        .catch(function (err) {
          console.error("Failed to start CyberSnakeRuntime:", err);
        });
    }

    function restartRuntime() {
      runtime.unlockAudio();
      runtime
        .restart()
        .then(function () {
          runtime.focus();
        })
        .catch(function (err) {
          console.error("Failed to restart CyberSnakeRuntime:", err);
        });
    }

    if (btnPlay) {
      btnPlay.addEventListener("click", startRuntime);
    }
    if (overlayPlayBtn) {
      overlayPlayBtn.addEventListener("click", startRuntime);
    }
    if (btnRestart) {
      btnRestart.addEventListener("click", restartRuntime);
    }

    // Sound toggle
    function syncSoundButton() {
      if (!btnSound) {
        return;
      }
      const soundOn = !runtime.isMuted();
      btnSound.setAttribute("aria-pressed", soundOn ? "true" : "false");
      setButtonLabel(btnSound, soundOn ? "Sound: On" : "Sound: Off");
    }

    if (btnSound) {
      btnSound.addEventListener("click", function () {
        runtime.unlockAudio();
        runtime.setMuted(!runtime.isMuted());
        syncSoundButton();
      });
      syncSoundButton();
    }

    // CRT effect toggle (respecting prefers-reduced-motion on initial load)
    function setCrtEnabled(enabled) {
      const value = enabled ? "on" : "off";
      if (screenFrame) {
        screenFrame.setAttribute("data-crt", value);
      }
      if (btnCrt) {
        btnCrt.setAttribute("aria-pressed", enabled ? "true" : "false");
        setButtonLabel(btnCrt, enabled ? "CRT: On" : "CRT: Off");
      }
    }

    const reducedMotionQuery =
      typeof global.matchMedia === "function"
        ? global.matchMedia("(prefers-reduced-motion: reduce)")
        : null;

    if (screenFrame) {
      const initialCrt =
        reducedMotionQuery && reducedMotionQuery.matches
          ? false
          : screenFrame.getAttribute("data-crt") !== "off";
      setCrtEnabled(initialCrt);
    }

    if (btnCrt) {
      btnCrt.addEventListener("click", function () {
        const currentOn = screenFrame
          ? screenFrame.getAttribute("data-crt") !== "off"
          : btnCrt.getAttribute("aria-pressed") === "true";
        setCrtEnabled(!currentOn);
      });
    }

    // Fullscreen toggle on #crt-monitor
    function isFullscreenSupported() {
      return Boolean(
        monitor &&
          document.fullscreenEnabled &&
          typeof monitor.requestFullscreen === "function"
      );
    }

    function syncFullscreenButton() {
      if (!btnFullscreen) {
        return;
      }
      const active = Boolean(
        document.fullscreenElement &&
          (document.fullscreenElement === monitor ||
            (monitor && monitor.contains(document.fullscreenElement)))
      );
      btnFullscreen.setAttribute("aria-pressed", active ? "true" : "false");
      setButtonLabel(btnFullscreen, active ? "Exit Fullscreen" : "Fullscreen");
    }

    if (btnFullscreen) {
      if (!isFullscreenSupported()) {
        btnFullscreen.hidden = true;
        btnFullscreen.disabled = true;
      } else {
        btnFullscreen.addEventListener("click", function () {
          if (document.fullscreenElement) {
            Promise.resolve(document.exitFullscreen()).catch(function () {});
          } else if (monitor) {
            Promise.resolve(monitor.requestFullscreen()).catch(function () {});
          }
        });
        document.addEventListener("fullscreenchange", syncFullscreenButton);
        syncFullscreenButton();
      }
    }

    // Canvas focus/blur indicator
    canvas.addEventListener("focus", function () {
      syncFocusIndicator(true);
    });
    canvas.addEventListener("blur", function () {
      syncFocusIndicator(false);
    });
    syncFocusIndicator(document.activeElement === canvas);

    // Mobile / touch directional and action controls
    if (mobileControls) {
      const keyCodes = global.CyberSnakeKeyCodes || {};
      const activePointerButtons = new Map();

      function releaseButton(btn) {
        if (!activePointerButtons.has(btn)) {
          return;
        }
        const keyCode = activePointerButtons.get(btn);
        activePointerButtons.delete(btn);
        btn.classList.remove("is-active");
        if (keyCode) {
          runtime.sendKey(keyCode, false);
        }
      }

      const controlButtons = mobileControls.querySelectorAll("[data-key]");
      controlButtons.forEach(function (btn) {
        const keyName = btn.getAttribute("data-key");
        const keyCode = keyName && keyCodes[keyName];
        if (!keyCode) {
          return;
        }

        btn.addEventListener("pointerdown", function (event) {
          event.preventDefault();
          runtime.unlockAudio();
          if (activePointerButtons.has(btn)) {
            return;
          }
          activePointerButtons.set(btn, keyCode);
          btn.classList.add("is-active");
          runtime.sendKey(keyCode, true);
        });

        btn.addEventListener("pointerup", function (event) {
          event.preventDefault();
          releaseButton(btn);
        });

        btn.addEventListener("pointercancel", function (event) {
          event.preventDefault();
          releaseButton(btn);
        });

        btn.addEventListener("pointerleave", function () {
          releaseButton(btn);
        });
      });
    }

    // Initialize UI in idle state
    syncStateUI(runtime.getState());
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})(window);
