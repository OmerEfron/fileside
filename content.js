(() => {
  if (window.__filesideContent) {
    return;
  }
  window.__filesideContent = true;

  const PANEL_ID = "fileside-chooser";
  const STYLE_ID = "fileside-drop-style";
  let pending = [];
  let lastTarget = null;

  function ensureStyle() {
    if (document.getElementById(STYLE_ID)) {
      return;
    }
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent =
      ".fileside-drop-target{outline:2px solid #c45c26 !important;outline-offset:2px !important;}";
    document.documentElement.appendChild(style);
  }

  function collectInputs() {
    return [...document.querySelectorAll('input[type="file"]')];
  }

  function labelFor(input, index) {
    const parts = [
      input.getAttribute("name"),
      input.getAttribute("id"),
      input.getAttribute("accept"),
    ].filter(Boolean);
    return parts.length ? parts.join(" · ") : `File field ${index + 1}`;
  }

  function bytesFromBase64(base64) {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }

  function toFile(payload) {
    return new File([bytesFromBase64(payload.base64)], payload.name, {
      type: payload.type || "application/octet-stream",
      lastModified: payload.lastModified || Date.now(),
    });
  }

  function fillInput(input, payloads) {
    const files = payloads.map(toFile);
    const transfer = new DataTransfer();
    const max = input.multiple ? files.length : 1;
    files.slice(0, max).forEach((file) => transfer.items.add(file));
    input.files = transfer.files;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  }

  function closestInput(node) {
    if (!node || !node.closest) {
      return null;
    }
    const direct = node.closest('input[type="file"]');
    if (direct) {
      return direct;
    }
    const host = node.closest("label, form, [role='button'], button, div, section");
    return host ? host.querySelector('input[type="file"]') : null;
  }

  function mark(target) {
    if (lastTarget && lastTarget !== target) {
      lastTarget.classList.remove("fileside-drop-target");
    }
    lastTarget = target;
    if (target) {
      target.classList.add("fileside-drop-target");
    }
  }

  function clearMark() {
    if (lastTarget) {
      lastTarget.classList.remove("fileside-drop-target");
      lastTarget = null;
    }
  }

  function removeChooser() {
    document.getElementById(PANEL_ID)?.remove();
  }

  function showChooser(inputs, payloads, sendResponse) {
    removeChooser();
    const panel = document.createElement("div");
    panel.id = PANEL_ID;
    panel.style.cssText =
      "position:fixed;top:12px;right:12px;z-index:2147483647;width:280px;max-height:70vh;overflow:auto;background:#fbf7f0;color:#1c1917;border:1px solid #e4d9c8;border-radius:12px;box-shadow:0 8px 24px rgba(0,0,0,.18);font:13px/1.4 system-ui,sans-serif;padding:12px;";
    const title = document.createElement("div");
    title.textContent = "FileSide: choose a file field";
    title.style.cssText = "font-weight:600;margin-bottom:8px;";
    panel.appendChild(title);
    inputs.forEach((input, index) => {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = labelFor(input, index);
      button.style.cssText =
        "display:block;width:100%;text-align:left;margin:0 0 6px;padding:8px;border:1px solid #e4d9c8;border-radius:8px;background:#f4efe6;cursor:pointer;";
      button.addEventListener("click", () => {
        fillInput(input, payloads);
        removeChooser();
        sendResponse({ ok: true, mode: "picked", inputLabel: button.textContent });
      });
      panel.appendChild(button);
    });
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.textContent = "Cancel";
    cancel.style.cssText =
      "display:block;width:100%;margin-top:4px;padding:8px;border:0;background:transparent;color:#6f675e;cursor:pointer;";
    cancel.addEventListener("click", () => {
      removeChooser();
      sendResponse({ ok: false, error: "Cancelled." });
    });
    panel.appendChild(cancel);
    document.documentElement.appendChild(panel);
  }

  function onDragOver(event) {
    if (!pending.length) {
      return;
    }
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
    const input = closestInput(event.target) || collectInputs()[0] || event.target;
    mark(input);
  }

  function onDrop(event) {
    if (!pending.length) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const input = closestInput(event.target) || collectInputs()[0];
    clearMark();
    if (!input) {
      return;
    }
    fillInput(input, pending);
  }

  function onDragLeave(event) {
    if (event.relatedTarget) {
      return;
    }
    clearMark();
  }

  function startDrop(files) {
    ensureStyle();
    pending = files || [];
    window.addEventListener("dragover", onDragOver, true);
    window.addEventListener("drop", onDrop, true);
    window.addEventListener("dragleave", onDragLeave, true);
  }

  function endDrop() {
    pending = [];
    clearMark();
    window.removeEventListener("dragover", onDragOver, true);
    window.removeEventListener("drop", onDrop, true);
    window.removeEventListener("dragleave", onDragLeave, true);
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type === "fileside:drop-start") {
      startDrop(message.files || []);
      sendResponse({ ok: true });
      return;
    }
    if (message?.type === "fileside:drop-end") {
      endDrop();
      sendResponse({ ok: true });
      return;
    }
    if (message?.type !== "fileside:use-file") {
      return;
    }
    try {
      const payloads = message.files || (message.file ? [message.file] : []);
      const inputs = collectInputs();
      if (inputs.length === 0) {
        sendResponse({
          ok: false,
          error: "No file field was found on this page.",
        });
        return;
      }
      if (inputs.length === 1) {
        fillInput(inputs[0], payloads);
        sendResponse({ ok: true, mode: "single" });
        return;
      }
      showChooser(inputs, payloads, sendResponse);
      return true;
    } catch (error) {
      sendResponse({
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  });
})();
