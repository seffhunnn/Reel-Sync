import {
  EVENT_HANDLE_CHANGED,
  EVENT_RESTORE_HANDLE,
  HANDLE_ID,
  INSTAGRAM_ORIGIN,
  LEGACY_STORAGE_FEATURES_KEY,
  MSG_SET_FEATURES,
  MSG_SYNC_STATE,
  STORAGE_ENABLED_KEY,
  STORAGE_FEATURES_KEY,
  sanitizeFeatures
} from "./constants.js";
import { POPUP_ACTION_TYPE, POPUP_STATE_PORT } from "./popupActions.js";

function isPopupSender(sender) {
  return (
    sender?.id === chrome.runtime.id &&
    !sender.tab &&
    sender.url === chrome.runtime.getURL("src/popup/index.html")
  );
}

function getBridgeState() {
  return {
    cornerButtonHidden: document.getElementById(HANDLE_ID) === null
  };
}

function initPopupBridge() {
  let disposed = false;
  const cleanupFns = new Set();

  chrome.runtime.onConnect.addListener((port) => {
    if (port.name !== POPUP_STATE_PORT) return;
    if (!isPopupSender(port.sender)) {
      port.disconnect();
      return;
    }

    let closed = false;
    let scheduled = false;
    let lastSerialized = "";

    const teardown = () => {
      if (closed) return;
      closed = true;
      document.removeEventListener(EVENT_HANDLE_CHANGED, scheduleUpdate);
      document.removeEventListener("fullscreenchange", scheduleUpdate);
      port.onDisconnect.removeListener(teardown);
      cleanupFns.delete(teardown);
      try {
        port.disconnect();
      } catch {}
    };

    const sendState = () => {
      scheduled = false;
      if (closed || disposed) return;
      const state = getBridgeState();
      const serialized = JSON.stringify(state);
      if (serialized !== lastSerialized) {
        lastSerialized = serialized;
        try {
          port.postMessage({ ok: true, state });
        } catch {
          teardown();
        }
      }
    };

    const scheduleUpdate = () => {
      if (!closed && !scheduled) {
        scheduled = true;
        queueMicrotask(sendState);
      }
    };

    document.addEventListener(EVENT_HANDLE_CHANGED, scheduleUpdate);
    document.addEventListener("fullscreenchange", scheduleUpdate);
    port.onDisconnect.addListener(teardown);
    cleanupFns.add(teardown);
    scheduleUpdate();
  });

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (
      disposed ||
      !isPopupSender(sender) ||
      !message ||
      typeof message !== "object" ||
      message.type !== POPUP_ACTION_TYPE ||
      typeof message.action !== "string"
    ) {
      return false;
    }

    if (message.action === "get-state") {
      sendResponse({ ok: true, state: getBridgeState() });
      return false;
    }

    if (message.action === "restore-corner-button") {
      document.dispatchEvent(new Event(EVENT_RESTORE_HANDLE));
      const state = getBridgeState();
      sendResponse({ ok: !state.cornerButtonHidden, state });
      return false;
    }

    return false;
  });

  return () => {
    disposed = true;
    for (const fn of cleanupFns) fn();
  };
}

initPopupBridge();

// Push initial state from chrome.storage.local in case tabs.onUpdated races at document_start
chrome.storage.local
  .get([STORAGE_ENABLED_KEY, STORAGE_FEATURES_KEY, LEGACY_STORAGE_FEATURES_KEY])
  .then((data) => {
    const enabled =
      typeof data[STORAGE_ENABLED_KEY] === "boolean" ? data[STORAGE_ENABLED_KEY] : true;
    const features =
      sanitizeFeatures(data[STORAGE_FEATURES_KEY]) ??
      sanitizeFeatures(data[LEGACY_STORAGE_FEATURES_KEY]) ??
      {};
    window.postMessage(
      { type: MSG_SYNC_STATE, payload: { enabled, features } },
      window.location.origin
    );
  })
  .catch(() => {});

window.addEventListener("message", (event) => {
  if (
    event.source !== window ||
    event.origin !== INSTAGRAM_ORIGIN ||
    !event.data ||
    typeof event.data !== "object"
  ) {
    return;
  }

  if (event.data.type === MSG_SET_FEATURES) {
    const clean = sanitizeFeatures(event.data.payload);
    if (!clean) return;
    try {
      chrome.storage.local.set({ [STORAGE_FEATURES_KEY]: clean });
    } catch {}
  }
});
