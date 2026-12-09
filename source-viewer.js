(function () {
  "use strict";

  var SNAKE_BAS_URL = "./SNAKE.BAS";

  var BASIC_KEYWORDS = new Set([
    "AND",
    "ASC",
    "CHR$",
    "CLS",
    "COLOR",
    "DEFINT",
    "DIM",
    "END",
    "FOR",
    "GOSUB",
    "GOTO",
    "IF",
    "INKEY$",
    "INT",
    "KEY",
    "LEFT$",
    "LEN",
    "LOCATE",
    "MID$",
    "MOD",
    "NEXT",
    "NOT",
    "OFF",
    "OR",
    "PRINT",
    "RANDOMIZE",
    "REM",
    "RETURN",
    "RND",
    "SCREEN",
    "SOUND",
    "STRING$",
    "THEN",
    "TIMER",
    "TO",
    "WIDTH"
  ]);

  function makeSpan(className, text) {
    var span = document.createElement("span");
    if (className) {
      span.className = className;
    }
    span.textContent = text;
    return span;
  }

  function appendHighlightedCode(parent, codeText) {
    var tokenRe = /("(?:[^"]*)")|(\b[A-Z]+\$?)|((?:\b\d+(?:\.\d*)?|\.\d+)[!#%]?)/gi;
    var lastIndex = 0;
    var match;

    while ((match = tokenRe.exec(codeText)) !== null) {
      if (match.index > lastIndex) {
        parent.appendChild(document.createTextNode(codeText.slice(lastIndex, match.index)));
      }

      if (match[1]) {
        parent.appendChild(makeSpan("bas-str", match[1]));
      } else if (match[2]) {
        var upper = match[2].toUpperCase();
        if (upper === "REM") {
          parent.appendChild(makeSpan("bas-kw", match[2]));
          var rest = codeText.slice(tokenRe.lastIndex);
          if (rest.length > 0) {
            parent.appendChild(makeSpan("bas-rem", rest));
          }
          return;
        }
        if (BASIC_KEYWORDS.has(upper)) {
          parent.appendChild(makeSpan("bas-kw", match[2]));
        } else {
          parent.appendChild(document.createTextNode(match[2]));
        }
      } else if (match[3]) {
        parent.appendChild(makeSpan("bas-num", match[3]));
      }

      lastIndex = tokenRe.lastIndex;
    }

    if (lastIndex < codeText.length) {
      parent.appendChild(document.createTextNode(codeText.slice(lastIndex)));
    }
  }

  function renderBasicSource(codeEl, rawText) {
    var lines = rawText.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
    if (lines.length > 0 && lines[lines.length - 1] === "") {
      lines.pop();
    }

    var frag = document.createDocumentFragment();
    for (var i = 0; i < lines.length; i += 1) {
      var line = lines[i];
      var lineEl = document.createElement("span");
      lineEl.className = "bas-line";

      var lineMatch = /^(\d+)(\s+)(.*)$/.exec(line);
      if (lineMatch) {
        lineEl.appendChild(makeSpan("bas-linenum", lineMatch[1]));
        lineEl.appendChild(document.createTextNode(lineMatch[2]));
        appendHighlightedCode(lineEl, lineMatch[3]);
      } else {
        appendHighlightedCode(lineEl, line);
      }

      frag.appendChild(lineEl);
    }

    codeEl.textContent = "";
    codeEl.appendChild(frag);
  }

  function copyWithFallback(text) {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      return navigator.clipboard.writeText(text);
    }

    return new Promise(function (resolve, reject) {
      var area = document.createElement("textarea");
      area.value = text;
      area.setAttribute("readonly", "");
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      try {
        var ok = document.execCommand("copy");
        document.body.removeChild(area);
        if (ok) {
          resolve();
        } else {
          reject(new Error("Copy command failed"));
        }
      } catch (err) {
        document.body.removeChild(area);
        reject(err);
      }
    });
  }

  function triggerDownload(rawText) {
    var link = document.createElement("a");
    if (typeof rawText === "string" && rawText.length > 0) {
      var blob = new Blob([rawText], { type: "text/plain;charset=utf-8" });
      var url = URL.createObjectURL(blob);
      link.href = url;
      link.download = "SNAKE.BAS";
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(function () {
        URL.revokeObjectURL(url);
      }, 1000);
      return;
    }

    link.href = SNAKE_BAS_URL;
    link.download = "SNAKE.BAS";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }

  function initSourceViewer() {
    var detailsEl = document.getElementById("source-viewer");
    var codeEl = document.getElementById("source-code");
    var copyBtn = document.getElementById("btn-copy-source");
    var downloadBtn = document.getElementById("btn-download-source");

    if (!detailsEl || !codeEl || !copyBtn || !downloadBtn) {
      return;
    }

    var cachedSource = null;
    var loadingPromise = null;
    var copyResetTimer = null;

    function loadSource() {
      if (cachedSource !== null) {
        return Promise.resolve(cachedSource);
      }
      if (loadingPromise) {
        return loadingPromise;
      }

      codeEl.textContent = "Loading SNAKE.BAS...";
      loadingPromise = fetch(SNAKE_BAS_URL)
        .then(function (response) {
          if (!response.ok) {
            throw new Error("HTTP " + response.status + " loading SNAKE.BAS");
          }
          return response.text();
        })
        .then(function (text) {
          cachedSource = text;
          renderBasicSource(codeEl, text);
          return text;
        })
        .catch(function (err) {
          loadingPromise = null;
          codeEl.textContent = "Could not load SNAKE.BAS: " + (err && err.message ? err.message : String(err));
          throw err;
        });

      return loadingPromise;
    }

    detailsEl.addEventListener("toggle", function () {
      if (detailsEl.open) {
        loadSource().catch(function () {});
      }
    });

    copyBtn.addEventListener("click", function () {
      loadSource()
        .then(function (text) {
          return copyWithFallback(text);
        })
        .then(function () {
          copyBtn.textContent = "Copied!";
          if (copyResetTimer) {
            clearTimeout(copyResetTimer);
          }
          copyResetTimer = setTimeout(function () {
            copyBtn.textContent = "Copy Code";
          }, 1800);
        })
        .catch(function () {
          copyBtn.textContent = "Copy Failed";
          if (copyResetTimer) {
            clearTimeout(copyResetTimer);
          }
          copyResetTimer = setTimeout(function () {
            copyBtn.textContent = "Copy Code";
          }, 1800);
        });
    });

    downloadBtn.addEventListener("click", function () {
      if (cachedSource !== null) {
        triggerDownload(cachedSource);
        return;
      }
      loadSource()
        .then(function (text) {
          triggerDownload(text);
        })
        .catch(function () {
          triggerDownload(null);
        });
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initSourceViewer);
  } else {
    initSourceViewer();
  }
})();
