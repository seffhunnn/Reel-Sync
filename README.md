# Reel-Sync

**Enhanced playback controls for Instagram Reels, Stories, and videos.**

Reel-Sync is a lightweight Chrome Manifest V3 extension that adds native video controls, seek scrubbing, volume and speed memory, section looping, auto-scroll for Reels, HD playback preference, and keyboard shortcuts directly to Instagram on desktop.

---

## Features

### Core Video Controls
- **Seek Bar & Scrubber:** Jump to any timestamp in Feed videos, Reels, Posts, and Stories, with protection against Instagram playhead snap-back after seeking.
- **Volume Slider & Mute Persistence:** Adjust real audio volume instead of mute-only toggles, and remember your mute/unmute preference across videos.
- **Fullscreen Playback:** Enter fullscreen on any supported video, including Reels and Stories.
- **Stories Controls:** Adds native playback controls positioned above Instagram's Story UI chrome without blocking navigation or reply inputs.

### Preferences & Automation
- **HD Video Mode:** Prefers progressive HD video streams (applies on the next page load) and enables direct video download from the browser's native `⋮` menu on supported videos. Automatically falls back if a stream errors or is live.
- **Volume Memory:** Remembers your chosen non-zero volume level across videos and reloads.
- **Speed Memory:** Remembers playback speeds between `1x` and `4x` across videos (speeds below `1x` remain active for the current video without overwriting your saved speed).
- **Auto-Scroll Reels:** Automatically advances to the next Reel when the current video finishes playing.
- **Section Looping (A-B Loop):** Mark start (`[`) and end (`]`) timestamps to replay any segment continuously, with a visual loop bar overlay on the video.

### Quick Access UI
- **Toolbar Popup:** Click the Reel-Sync extension icon to toggle the controller globally, enable/disable individual features, refresh after changing HD mode, or restore the on-page corner button.
- **On-Page Quick Menu & Corner Handle:** Click the floating corner button or press `?` on Instagram to open a draggable settings & shortcuts panel. Both the corner handle and panel remember their screen positions.

### Supported Instagram Routes
- Home feed (`/`)
- Reels (`/reels/...`, `/reel/...`, `/<username>/reel/...`)
- Individual video posts (`/p/...`)
- Profile Reels tabs (`/<username>/reels/`)
- Stories (`/stories/...`)

---

## Installation (Chrome — Load Unpacked)

1. Download or clone this repository to your computer:
   ```bash
   git clone https://github.com/<your-username>/reel-sync.git
   ```
2. Open Google Chrome (or a Chromium-based browser such as Edge or Brave) and navigate to:
   ```
   chrome://extensions/
   ```
3. Enable **Developer mode** using the toggle in the top-right corner.
4. Click **Load unpacked** and select the `reel-sync` project directory (the folder containing `manifest.json`).
5. Pin **Reel-Sync** to your toolbar for quick access, then open or refresh `https://www.instagram.com/`.

---

## Usage

1. **Extension Popup:** Click the **Reel-Sync** icon in the Chrome toolbar to:
   - Turn the entire controller **Enabled / Disabled**.
   - Toggle individual features (**HD video**, **Volume memory**, **Speed memory**, **Keyboard shortcuts**, **Auto-scroll Reels**, **Loop sections**).
   - Refresh the active Instagram tab when toggling **HD video** so the change applies to all videos.
   - Restore the on-page corner button if you previously hid it.
2. **On-Page Quick Menu:**
   - Click the floating **Reel-Sync** corner button on Instagram, or press `?` anywhere outside text inputs.
   - Drag the menu header (or focus it and use arrow keys) to reposition it, or click **Hide corner button** in the menu footer.
3. **Downloading Videos:**
   - When **HD video** is enabled and native controls are active on a supported progressive video, click the `⋮` button on the video player control bar and choose **Download**.

---

## Keyboard Shortcuts

Shortcuts are active on Instagram when the extension is enabled and focus is not inside a text field (`input`, `textarea`, or `contenteditable`).

### Playback Controls
| Key | Action |
| --- | --- |
| `A` | Seek backward 5 seconds |
| `S` | Play / Pause |
| `D` | Seek forward 5 seconds |
| `M` | Mute / Unmute |
| `F` | Toggle fullscreen |

### Section Looping
| Key | Action |
| --- | --- |
| `[` | Set loop start point (`A`) at current time |
| `]` | Set loop end point (`B`) at current time |
| `\` | Clear active loop (or click `✕` on the video's loop bar) |

### Quick Menu
| Key | Action |
| --- | --- |
| `?` | Open / close the on-page Reel-Sync menu |
| `Esc` | Close the on-page Reel-Sync menu |

---

## Project Structure

```text
reel-sync/
├── manifest.json                         # Chrome Manifest V3 extension configuration
├── service-worker-loader.js              # Service worker module entry point
├── assets/
│   ├── bridge-loader.js                  # Content script loader (ISOLATED world)
│   ├── bridge.js                         # Popup <-> page state bridge & storage sync
│   ├── constants.js                      # App metadata, storage keys, DOM/event constants
│   ├── icons.js                          # SVG icon paths and brand glyph helpers
│   ├── jsx-runtime-CiD_SrUP.js           # Bundled React / ReactDOM runtime for popup UI
│   ├── main-loader.js                    # Content script loader (MAIN world)
│   ├── main.js                           # Core video patcher, controls, shortcuts & menu
│   ├── popup.css                         # Toolbar popup styles
│   ├── popup.js                          # Toolbar popup React UI
│   ├── popupActions.js                   # Popup messaging constants
│   └── worker.js                         # Background service worker (tab sync & storage)
├── icons/
│   ├── icon16.png
│   ├── icon32.png
│   ├── icon48.png
│   └── icon128.png
├── src/
│   ├── content/
│   │   └── styles/
│   │       └── featureMenu.css           # On-page quick menu and corner handle styles
│   └── popup/
│       └── index.html                    # Toolbar popup HTML entry
├── .gitignore
├── CHANGELOG.md
├── CONTRIBUTING.md
└── README.md
```

---

## Permissions & Privacy

Reel-Sync requests only the permissions required for its playback controls on Instagram:

| Permission / Host | Purpose |
| --- | --- |
| `storage` | Saves your extension enabled state and feature toggles locally in `chrome.storage.local`. |
| `scripting` | Synchronizes enabled state and feature settings into open Instagram tabs and injects scripts on initial install. |
| `https://www.instagram.com/*` | Restricts content scripts and host access exclusively to `www.instagram.com`. |

### Data & Network Behavior
- **Local Preferences:** Feature toggles are stored in `chrome.storage.local`. Playback preferences (mute state, volume, playback speed, HD toggle, corner button visibility, and menu layout positions) are stored locally in browser storage (`localStorage` / `sessionStorage`) on `www.instagram.com`.
- **No Third-Party Telemetry or External Servers:** Reel-Sync contains no analytics, telemetry, licensing checks, remote configuration, or third-party API calls.
- **First-Party Instagram Request (HD Mode):** When **HD video** is enabled on individual post pages (`/p/...`), the extension requests `https://www.instagram.com/api/v1/media/<mediaId>/info/` using your existing Instagram browser session (`credentials: "include"`) solely to locate the highest-resolution video stream URL.

---

## Screenshots

> Add screenshots in a `docs/screenshots/` folder before publishing or attaching them to GitHub Releases.

- **Toolbar Popup:** _Placeholder — add screenshot showing the Reel-Sync popup with controller toggle and feature list._
- **Instagram Reels / Feed Native Controls:** _Placeholder — add screenshot showing the seek bar, volume slider, and loop markers on a video._
- **On-Page Quick Menu (`?`):** _Placeholder — add screenshot showing the draggable Reel-Sync panel and corner handle._

---

## Known Limitations

- **HD Mode Reload Requirement:** Toggling **HD video** applies to subsequent page loads; already-loaded video elements require refreshing Instagram to switch stream mode.
- **Live Streams & Fallback:** HD MediaSource interception does not apply to live streams (`duration === Infinity`) and automatically falls back if a media load error occurs.
- **Instagram DOM Changes:** Because Reel-Sync interacts with Instagram's web player DOM, overlays, and routing, future Instagram web UI updates may affect specific selectors (such as Stories chrome or auto-scroll triggers).
- **Desktop Chromium Browsers:** Built for Chrome / Chromium-based browsers supporting Manifest V3 (`world: "MAIN"` content scripts and `chrome.scripting`).
- **Active Instagram Session:** Requires network access to `www.instagram.com` for Instagram video playback and first-party post HD resolution lookup.
