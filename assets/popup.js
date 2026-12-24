import { i as interopRequire, n as reactDomFactory, r as reactFactory, t as jsxFactory } from "./jsx-runtime-CiD_SrUP.js";
import {
  APP_NAME,
  APP_TAGLINE,
  APP_VERSION,
  EVENT_TOGGLE,
  GLOBAL_ENABLED_KEY,
  INSTAGRAM_MATCH,
  INSTAGRAM_ORIGIN,
  LEGACY_STORAGE_FEATURES_KEY,
  STORAGE_ENABLED_KEY,
  STORAGE_FEATURES_KEY,
  sanitizeFeatures
} from "./constants.js";
import { ICON_PATHS } from "./icons.js";
import { POPUP_ACTION_TYPE, POPUP_STATE_PORT } from "./popupActions.js";

const React = interopRequire(reactFactory(), 1);
const ReactDOM = interopRequire(reactDomFactory(), 1);
const jsx = jsxFactory();

function SvgIcon({ name, size = 20 }) {
  return jsx.jsx("svg", {
    viewBox: "0 0 24 24",
    width: size,
    height: size,
    fill: "none",
    stroke: "currentColor",
    strokeWidth: "1.7",
    strokeLinecap: "round",
    strokeLinejoin: "round",
    "aria-hidden": "true",
    focusable: "false",
    children: jsx.jsx("path", { d: ICON_PATHS[name] ?? "" })
  });
}

function subscribeInstagramBridge(onState) {
  let disposed = false;
  let seq = 0;
  let activePort = null;
  let activeTabId = null;
  let cleanupPort = null;

  async function connect() {
    seq += 1;
    const callSeq = seq;
    cleanupPort?.();
    cleanupPort = null;
    activePort = null;
    activeTabId = null;

    try {
      const [tab] = await chrome.tabs.query({
        active: true,
        currentWindow: true,
        url: [INSTAGRAM_MATCH]
      });
      if (disposed || callSeq !== seq) return;
      if (typeof tab?.id !== "number") {
        onState({ connection: "not_instagram" });
        return;
      }

      const port = chrome.tabs.connect(tab.id, { name: POPUP_STATE_PORT, frameId: 0 });
      activePort = port;
      activeTabId = tab.id;

      const onMsg = (msg) => {
        if (!disposed && activePort === port && msg?.state) {
          onState({ connection: "available", reply: msg });
        }
      };

      const onDisc = () => {
        void chrome.runtime.lastError;
        if (!disposed && activePort === port) {
          onState({ connection: "unreachable" });
        }
      };

      port.onMessage.addListener(onMsg);
      port.onDisconnect.addListener(onDisc);
      cleanupPort = () => {
        port.onMessage.removeListener(onMsg);
        port.onDisconnect.removeListener(onDisc);
        port.disconnect();
      };
    } catch {
      if (!disposed && callSeq !== seq) return;
      onState({ connection: "unreachable" });
    }
  }

  const onActivated = () => connect();
  const onUpdated = (tabId, info) => {
    if (tabId === activeTabId && info.status === "complete") connect();
  };

  chrome.tabs.onActivated.addListener(onActivated);
  chrome.tabs.onUpdated.addListener(onUpdated);
  connect();

  return () => {
    disposed = true;
    cleanupPort?.();
    chrome.tabs.onActivated.removeListener(onActivated);
    chrome.tabs.onUpdated.removeListener(onUpdated);
  };
}

async function sendBridgeAction(action) {
  try {
    const [tab] = await chrome.tabs.query({
      active: true,
      currentWindow: true,
      url: [INSTAGRAM_MATCH]
    });
    if (typeof tab?.id !== "number") {
      return { connection: "not_instagram" };
    }
    const reply = await chrome.tabs.sendMessage(
      tab.id,
      { type: POPUP_ACTION_TYPE, action },
      { frameId: 0 }
    );
    return reply?.state
      ? { connection: "available", reply }
      : { connection: "unreachable" };
  } catch {
    return { connection: "unreachable" };
  }
}

function pushEnabledToTabs(enabled) {
  chrome.tabs.query({ url: [INSTAGRAM_MATCH] }, (tabs) => {
    tabs.forEach((tab) => {
      if (!tab.id) return;
      chrome.scripting
        .executeScript({
          target: { tabId: tab.id },
          world: "MAIN",
          func: (isEnabled, globalKey, eventName) => {
            window[globalKey] = isEnabled;
            window.dispatchEvent(new CustomEvent(eventName, { detail: { enabled: isEnabled } }));
          },
          args: [enabled, GLOBAL_ENABLED_KEY, EVENT_TOGGLE]
        })
        .catch(() => {});
    });
  });
}

const FEATURE_ITEMS = [
  {
    key: "hd",
    icon: "hd",
    label: "HD video",
    note: "Applies on the next page load"
  },
  {
    readOnly: true,
    icon: "download",
    label: "Download videos",
    includedLabel: "With HD",
    note: "In the video's ⋮ menu. Included with HD"
  },
  {
    key: "volume",
    icon: "volume",
    label: "Volume memory"
  },
  {
    key: "speed",
    icon: "speed",
    label: "Speed memory"
  },
  {
    key: "shortcuts",
    icon: "keyboard",
    label: "Keyboard shortcuts",
    keys: [
      { combo: "A", action: "Back 5 seconds" },
      { combo: "S", action: "Play / Pause" },
      { combo: "D", action: "Forward 5 seconds" },
      { combo: "M", action: "Mute / Unmute" },
      { combo: "F", action: "Fullscreen" }
    ]
  },
  {
    key: "autoScroll",
    icon: "next",
    label: "Auto-scroll Reels"
  },
  {
    key: "loop",
    icon: "loop",
    label: "Loop sections",
    keys: [
      { combo: "[", action: "Set loop start" },
      { combo: "]", action: "Set loop end" },
      { combo: "\\", action: "Clear loop (or click ✕ on the bar)" }
    ]
  }
];

function PopupApp() {
  const [enabled, setEnabled] = React.useState(true);
  const [features, setFeatures] = React.useState({});
  const [hdChanged, setHdChanged] = React.useState(false);
  const [expandedKey, setExpandedKey] = React.useState(null);
  const [bridgeState, setBridgeState] = React.useState(null);
  const [restoringCorner, setRestoringCorner] = React.useState(false);
  const [cornerFeedback, setCornerFeedback] = React.useState("");

  React.useEffect(() => subscribeInstagramBridge(setBridgeState), []);

  React.useEffect(() => {
    chrome.storage.local.get(
      [STORAGE_ENABLED_KEY, STORAGE_FEATURES_KEY, LEGACY_STORAGE_FEATURES_KEY],
      (data) => {
        if (typeof data[STORAGE_ENABLED_KEY] === "boolean") {
          setEnabled(data[STORAGE_ENABLED_KEY]);
        }
        const stored =
          sanitizeFeatures(data[STORAGE_FEATURES_KEY]) ??
          sanitizeFeatures(data[LEGACY_STORAGE_FEATURES_KEY]);
        if (stored) setFeatures(stored);
      }
    );
  }, []);

  const toggleExtension = () => {
    const next = !enabled;
    setEnabled(next);
    chrome.storage.local.set({ [STORAGE_ENABLED_KEY]: next });
    pushEnabledToTabs(next);
  };

  const toggleFeature = (key) => {
    const currentlyOn = features[key] !== false;
    const next = { ...features, [key]: !currentlyOn };
    setFeatures(next);
    chrome.storage.local.set({ [STORAGE_FEATURES_KEY]: next });
    if (key === "hd") setHdChanged(true);
  };

  const reloadInstagramTab = () => {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const tab = tabs[0];
      if (tab?.id && tab.url?.startsWith(`${INSTAGRAM_ORIGIN}/`)) {
        chrome.tabs.reload(tab.id);
        setHdChanged(false);
      }
    });
  };

  const cornerHidden = bridgeState?.connection === "available"
    ? bridgeState.reply.state.cornerButtonHidden === true
    : false;

  const canRestoreCorner = enabled && bridgeState?.connection === "available" && cornerHidden;

  const handleRestoreCorner = async () => {
    if (!canRestoreCorner || restoringCorner) return;
    setRestoringCorner(true);
    setCornerFeedback("");
    try {
      const res = await sendBridgeAction("restore-corner-button");
      setBridgeState(res);
      if (res.connection === "available" && !res.reply.ok) {
        setCornerFeedback("Couldn't show the corner button. Refresh Instagram and try again.");
      }
    } finally {
      setRestoringCorner(false);
    }
  };

  let cornerLabel = "Show corner button";
  let cornerActionLabel = "Show";
  if (bridgeState?.connection === "not_instagram") {
    cornerLabel = "Corner button (open Instagram)";
    cornerActionLabel = "—";
  } else if (bridgeState?.connection === "unreachable") {
    cornerLabel = "Corner button (refresh Instagram)";
    cornerActionLabel = "—";
  } else if (bridgeState?.connection === "available" && !cornerHidden) {
    cornerLabel = "Corner button is visible";
    cornerActionLabel = "Shown";
  } else if (restoringCorner) {
    cornerLabel = "Showing corner button…";
  }

  return jsx.jsxs("main", {
    className: "popup-root",
    children: [
      jsx.jsxs("header", {
        className: "brand-header",
        children: [
          jsx.jsx("img", { src: "/icons/icon48.png", alt: "", className: "brand-logo" }),
          jsx.jsxs("div", {
            className: "brand-text",
            children: [
              jsx.jsxs("div", {
                className: "brand-name-row",
                children: [
                  jsx.jsx("span", { className: "brand-name", children: APP_NAME }),
                  jsx.jsx("span", {
                    className: `status-dot ${enabled ? "on" : "off"}`,
                    "aria-hidden": "true"
                  })
                ]
              }),
              jsx.jsx("span", { className: "brand-tagline", children: APP_TAGLINE })
            ]
          })
        ]
      }),
      jsx.jsx("section", {
        className: `toggle-panel ${enabled ? "on" : "off"}`,
        children: jsx.jsxs("div", {
          className: "toggle-row",
          children: [
            jsx.jsx("span", { className: "toggle-label", children: "Controller" }),
            jsx.jsx("button", {
              className: `switch ${enabled ? "on" : "off"}`,
              onClick: toggleExtension,
              "aria-pressed": enabled,
              "aria-label": "Enable or disable extension",
              children: jsx.jsx("span", { className: "thumb" })
            }),
            jsx.jsx("span", {
              className: `toggle-state ${enabled ? "on" : "off"}`,
              children: enabled ? "Enabled" : "Disabled"
            })
          ]
        })
      }),
      jsx.jsxs("ul", {
        className: "features-list",
        "aria-label": "Controls and preferences",
        children: [
          FEATURE_ITEMS.map(({ key, readOnly, icon, label, note, includedLabel, keys }) => {
            const isOn = key ? features[key] !== false : true;
            const isExpanded = key ? expandedKey === key : false;
            return jsx.jsxs(
              "li",
              {
                className: `feature-row${enabled ? "" : " disabled"}`,
                children: [
                  jsx.jsxs("div", {
                    className: `feature-info${keys ? " expandable" : ""}`,
                    onClick: keys && enabled ? () => setExpandedKey(isExpanded ? null : key ?? null) : undefined,
                    role: keys ? "button" : undefined,
                    "aria-expanded": keys ? isExpanded : undefined,
                    children: [
                      jsx.jsx("span", {
                        className: "feature-icon",
                        children: jsx.jsx(SvgIcon, { name: icon, size: 18 })
                      }),
                      jsx.jsxs("span", {
                        className: "feature-label",
                        children: [
                          label,
                          note && jsx.jsx("span", { className: "feature-note", children: note })
                        ]
                      }),
                      keys &&
                        jsx.jsx("span", {
                          className: `feature-chevron${isExpanded ? " open" : ""}`,
                          children: jsx.jsx("svg", {
                            width: "8",
                            height: "8",
                            viewBox: "0 0 8 8",
                            fill: "none",
                            children: jsx.jsx("path", {
                              d: "M2.5 1.5 5.5 4 2.5 6.5",
                              stroke: "currentColor",
                              strokeWidth: "1.5",
                              strokeLinecap: "round",
                              strokeLinejoin: "round"
                            })
                          })
                        })
                    ]
                  }),
                  readOnly || !key
                    ? jsx.jsx("span", { className: "feature-included", children: includedLabel })
                    : jsx.jsx("button", {
                        className: `mini-switch${isOn ? " on" : " off"}`,
                        onClick: () => toggleFeature(key),
                        disabled: !enabled,
                        "aria-pressed": isOn,
                        "aria-label": `Toggle ${label}`,
                        children: jsx.jsx("span", { className: "mini-thumb" })
                      }),
                  keys &&
                    isExpanded &&
                    jsx.jsx("ul", {
                      className: "feature-keys",
                      children: keys.map(({ combo, action }) =>
                        jsx.jsxs(
                          "li",
                          {
                            children: [
                              jsx.jsx("kbd", { children: combo }),
                              jsx.jsx("span", { children: action })
                            ]
                          },
                          combo
                        )
                      )
                    }),
                  key === "hd" &&
                    hdChanged &&
                    jsx.jsxs("div", {
                      className: "hd-refresh",
                      role: "status",
                      children: [
                        jsx.jsx("span", {
                          children: isOn
                            ? "HD is on. Refresh Instagram to apply it to all videos."
                            : "HD is off. Refresh Instagram to apply it to all videos."
                        }),
                        jsx.jsx("button", {
                          type: "button",
                          onClick: reloadInstagramTab,
                          children: "Refresh page"
                        }),
                        jsx.jsx("button", {
                          type: "button",
                          onClick: () => setHdChanged(false),
                          children: "Later"
                        })
                      ]
                    })
                ]
              },
              key ?? label
            );
          }),
          jsx.jsx("li", {
            className: `feature-row corner-action-row${enabled ? "" : " disabled"}`,
            children: jsx.jsxs("button", {
              className: "corner-action-btn",
              type: "button",
              "aria-disabled": !canRestoreCorner || restoringCorner,
              onClick: handleRestoreCorner,
              children: [
                jsx.jsx("span", {
                  className: "feature-icon",
                  children: jsx.jsx(SvgIcon, { name: "corner", size: 18 })
                }),
                jsx.jsx("span", { className: "feature-label", children: cornerLabel }),
                jsx.jsx("span", {
                  className: "feature-included",
                  "aria-hidden": "true",
                  children: cornerActionLabel
                })
              ]
            })
          }),
          cornerFeedback &&
            jsx.jsx("li", {
              className: "feature-row",
              children: jsx.jsx("p", {
                className: "corner-feedback",
                role: "status",
                children: cornerFeedback
              })
            })
        ]
      }),
      jsx.jsxs("footer", {
        className: "footer",
        children: [APP_NAME, " · v", APP_VERSION, " · Press ? on Instagram for quick menu"]
      })
    ]
  });
}

ReactDOM.createRoot(document.getElementById("root")).render(
  jsx.jsx(React.StrictMode, { children: jsx.jsx(PopupApp, {}) })
);
