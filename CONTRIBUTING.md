# Contributing to Reel-Sync

Thank you for your interest in contributing to **Reel-Sync**!

## Reporting Issues

Before opening an issue, please check whether a similar report already exists. When reporting a bug, include:

- Chrome / Chromium browser version and OS
- Reel-Sync version (from `chrome://extensions/` or the popup footer)
- The Instagram page type where the issue occurred (Home feed, Reels, Post `/p/...`, Profile Reels, or Stories)
- Steps to reproduce and any relevant browser DevTools console errors

## Local Development & Testing

Reel-Sync runs directly as an unpacked Chrome Manifest V3 extension without a build step required to test edits:

1. Clone the repository and open `chrome://extensions/`.
2. Enable **Developer mode**, click **Load unpacked**, and select the repository root.
3. After making changes:
   - Click the **Reload** button on the Reel-Sync card in `chrome://extensions/`.
   - Refresh any open `https://www.instagram.com/` tabs.
4. Verify popup behavior, content script injection, and console logs on both Feed/Reels and Stories routes.

## Pull Request Guidelines

- **Keep changes focused:** Avoid unrelated formatting churn or unnecessary refactoring.
- **Respect privacy & minimal permissions:** Do not introduce external network requests, telemetry, analytics, or unneeded Chrome permissions.
- **Preserve storage continuity:** Keep existing `chrome.storage.local` and `localStorage` key names compatible so user preferences are not lost across updates.
- **Test before submitting:** Validate `manifest.json` and confirm the unpacked extension loads cleanly without errors in Chrome.
