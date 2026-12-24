import {
  EVENT_TOGGLE,
  GLOBAL_ENABLED_KEY,
  GLOBAL_FEATURES_KEY,
  INSTAGRAM_MATCH,
  INSTAGRAM_ORIGIN,
  LEGACY_STORAGE_FEATURES_KEY,
  OBSOLETE_STORAGE_KEYS,
  STORAGE_ENABLED_KEY,
  STORAGE_FEATURES_KEY,
  sanitizeFeatures
} from "./constants.js";

function isInstagramUrl(url) {
  if (typeof url !== "string") return false;
  try {
    return new URL(url).origin === INSTAGRAM_ORIGIN;
  } catch {
    return false;
  }
}

async function getStoredState() {
  const data = await chrome.storage.local.get([
    STORAGE_ENABLED_KEY,
    STORAGE_FEATURES_KEY,
    LEGACY_STORAGE_FEATURES_KEY
  ]);

  const enabled = typeof data[STORAGE_ENABLED_KEY] === "boolean"
    ? data[STORAGE_ENABLED_KEY]
    : true;

  let features = sanitizeFeatures(data[STORAGE_FEATURES_KEY]);
  if (!features) {
    const legacy = sanitizeFeatures(data[LEGACY_STORAGE_FEATURES_KEY]);
    features = legacy ?? {};
    if (legacy && Object.keys(legacy).length > 0) {
      await chrome.storage.local.set({ [STORAGE_FEATURES_KEY]: legacy });
    }
  }

  return { enabled, features };
}

async function initializeStorage() {
  const current = await chrome.storage.local.get(null);
  const updates = {};

  if (typeof current[STORAGE_ENABLED_KEY] !== "boolean") {
    updates[STORAGE_ENABLED_KEY] = true;
  }

  if (!sanitizeFeatures(current[STORAGE_FEATURES_KEY])) {
    const legacy = sanitizeFeatures(current[LEGACY_STORAGE_FEATURES_KEY]);
    if (legacy) {
      updates[STORAGE_FEATURES_KEY] = legacy;
    }
  }

  if (Object.keys(updates).length > 0) {
    await chrome.storage.local.set(updates);
  }

  const keysToRemove = OBSOLETE_STORAGE_KEYS.filter((key) => key in current);
  for (const key of Object.keys(current)) {
    if (key.startsWith("reels_scrubber_transcript_request_")) {
      keysToRemove.push(key);
    }
  }
  if (keysToRemove.length > 0) {
    await chrome.storage.local.remove(keysToRemove);
  }
}

function pushStateToTab(tabId, enabled, features) {
  chrome.scripting.executeScript({
    target: { tabId },
    world: "MAIN",
    func: (isEnabled, feat, enabledKey, featuresKey, toggleEvent) => {
      window[enabledKey] = isEnabled;
      window[featuresKey] = feat;
      window.dispatchEvent(new CustomEvent(toggleEvent, { detail: { enabled: isEnabled } }));
    },
    args: [enabled, features, GLOBAL_ENABLED_KEY, GLOBAL_FEATURES_KEY, EVENT_TOGGLE]
  }).catch(() => {});
}

async function syncAllInstagramTabs() {
  try {
    const { enabled, features } = await getStoredState();
    const tabs = await chrome.tabs.query({ url: [INSTAGRAM_MATCH] });
    for (const tab of tabs) {
      if (tab.id && isInstagramUrl(tab.url)) {
        pushStateToTab(tab.id, enabled, features);
      }
    }
  } catch {}
}

function injectIntoExistingTabs() {
  if (!chrome.scripting) return;
  chrome.tabs.query({ url: [INSTAGRAM_MATCH] }, (tabs) => {
    const contentScripts = chrome.runtime.getManifest().content_scripts ?? [];
    for (const tab of tabs) {
      const tabId = tab.id;
      if (!tabId) continue;
      const jobs = contentScripts.map(async (entry) => {
        if (entry.js?.length) {
          await chrome.scripting.executeScript({
            target: { tabId, allFrames: entry.all_frames === true },
            files: entry.js,
            world: entry.world === "MAIN" ? "MAIN" : "ISOLATED"
          });
        }
        if (entry.css?.length) {
          await chrome.scripting.insertCSS({
            target: { tabId, allFrames: entry.all_frames === true },
            files: entry.css
          });
        }
      });
      Promise.all(jobs).catch(() => {});
    }
  });
}

chrome.runtime.onInstalled.addListener((details) => {
  initializeStorage()
    .then(() => syncAllInstagramTabs())
    .catch(() => {});
  if (details.reason === "install") {
    injectIntoExistingTabs();
  }
});

chrome.runtime.onStartup.addListener(() => {
  initializeStorage()
    .then(() => syncAllInstagramTabs())
    .catch(() => {});
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status === "loading" && isInstagramUrl(tab.url)) {
    getStoredState()
      .then(({ enabled, features }) => {
        pushStateToTab(tabId, enabled, features);
      })
      .catch(() => {});
  }
});

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === "local" && (STORAGE_ENABLED_KEY in changes || STORAGE_FEATURES_KEY in changes)) {
    syncAllInstagramTabs();
  }
});

chrome.action.setBadgeText({ text: "" });
