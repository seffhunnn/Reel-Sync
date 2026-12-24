import {
  ACTIVE_ATTR,
  APP_NAME,
  EVENT_HANDLE_CHANGED,
  EVENT_RESTORE_HANDLE,
  EVENT_TOGGLE,
  GLOBAL_ENABLED_KEY,
  GLOBAL_FEATURES_KEY,
  HANDLE_ID,
  LEGACY_PREF_HANDLE_POS_KEY,
  LEGACY_PREF_MENU_POS_KEY,
  MENU_ID,
  MSG_SET_FEATURES,
  MSG_SYNC_STATE,
  OBSOLETE_LOCALSTORAGE_KEYS,
  PREF_FEED_MUTED_KEY,
  PREF_HANDLE_HIDDEN_KEY,
  PREF_HD_MODE_KEY,
  PREF_MENU_LAYOUT_KEY,
  PREF_SPEED_KEY,
  PREF_VOLUME_KEY,
  PREV_STYLE_ATTR,
  STYLE_TOUCHED_ATTR,
  sanitizeFeatures
} from "./constants.js";
import { createBrandGlyph, createIconElement } from "./icons.js";

const ROUTES = {
  HOME_FEED: /^\/$/,
  REELS_VIEWER: /^\/reels(?:\/[^/]+)?\/?$/,
  REEL_VIEWER: /^\/reel\/[^/]+\/?$/,
  USER_REEL_VIEWER: /^\/[^/]+\/reel\/[^/]+\/?$/,
  POST: /^\/p\/[^/]+\/?$/,
  PROFILE_REELS_TAB: /^\/[^/]+\/reels\/?$/,
  STORIES: /^\/stories\/[^/]+\/[^/]+\/?$/,
  STORIES_FALLBACK: /^\/stories\/[^/]+\/?$/
};

function isReelOrPostRoute(pathname) {
  return (
    ROUTES.REELS_VIEWER.test(pathname) ||
    ROUTES.REEL_VIEWER.test(pathname) ||
    ROUTES.USER_REEL_VIEWER.test(pathname) ||
    ROUTES.POST.test(pathname)
  );
}

function isStoryRoute(pathname) {
  return ROUTES.STORIES.test(pathname) || ROUTES.STORIES_FALLBACK.test(pathname);
}

function isSupportedRoute(pathname) {
  return (
    ROUTES.HOME_FEED.test(pathname) ||
    isReelOrPostRoute(pathname) ||
    ROUTES.PROFILE_REELS_TAB.test(pathname) ||
    isStoryRoute(pathname)
  );
}

function isPostRoute(pathname) {
  return ROUTES.POST.test(pathname);
}

function isAudioLockRoute(pathname) {
  return (
    ROUTES.HOME_FEED.test(pathname) ||
    isReelOrPostRoute(pathname) ||
    ROUTES.PROFILE_REELS_TAB.test(pathname)
  );
}

function snapshotVideo(video) {
  return {
    parent: video.parentElement,
    nextSibling: video.nextSibling,
    inlineStyle: video.getAttribute("style") ?? "",
    controls: video.controls,
    muted: video.muted
  };
}

function restoreVideoSnapshot(video, snap) {
  if (snap.parent) {
    if (snap.nextSibling !== null && snap.nextSibling.parentNode === snap.parent) {
      snap.parent.insertBefore(video, snap.nextSibling);
    } else {
      snap.parent.appendChild(video);
    }
  }
  if (snap.inlineStyle.length > 0) {
    video.setAttribute("style", snap.inlineStyle);
  } else {
    video.removeAttribute("style");
  }
  video.controls = snap.controls;
  video.muted = snap.muted;
}

function initialPatchEntry() {
  return { state: "idle", attempts: 0, updatedAt: Date.now() };
}

class PatchStateMachine {
  store = new WeakMap();

  get(video) {
    let entry = this.store.get(video);
    if (entry) return entry;
    entry = initialPatchEntry();
    this.store.set(video, entry);
    return entry;
  }

  markPatching(video, snapshot) {
    const prev = this.get(video);
    const next = {
      ...prev,
      state: "patching",
      attempts: prev.attempts + 1,
      updatedAt: Date.now(),
      snapshot,
      reason: undefined,
      errorMessage: undefined
    };
    this.store.set(video, next);
    return next;
  }

  markPatched(video) {
    const next = {
      ...this.get(video),
      state: "patched",
      updatedAt: Date.now(),
      reason: undefined,
      errorMessage: undefined
    };
    this.store.set(video, next);
    return next;
  }

  markSkipped(video, reason) {
    const next = { ...this.get(video), state: "skipped", updatedAt: Date.now(), reason };
    this.store.set(video, next);
    return next;
  }

  markFailed(video, reason, errorMessage) {
    const next = {
      ...this.get(video),
      state: "failed",
      updatedAt: Date.now(),
      reason,
      errorMessage
    };
    this.store.set(video, next);
    return next;
  }

  markRollbackInProgress(video) {
    const next = { ...this.get(video), state: "rollback_in_progress", updatedAt: Date.now() };
    this.store.set(video, next);
    return next;
  }

  markRolledBack(video) {
    const next = { ...this.get(video), state: "rolled_back", updatedAt: Date.now() };
    this.store.set(video, next);
    return next;
  }
}

const SHIELD_SELECTOR = '[aria-label="Video player"], [data-instancekey]';
const STORY_CONTROLS_OFFSET_PX = 55;
const NATIVE_CONTROLS_STYLE_ID = "instacontrols-native-controls";
const STORY_LAYOUT_ATTR = "data-instacontrols-story-layout";
const STORY_Z_INDEX = 10;
const STORY_INTERACTIVE_Z_INDEX = 10001;
const STORY_AUDIO_SYNC_ATTR = "data-instacontrols-story-audio-syncing";
const REEL_VIDEO_Z_INDEX = 9999;
const TAGS_SVG_SELECTOR = 'svg[aria-label="Tags"]';
const TAGS_LIFT_X = 3;
const TAGS_LIFT_Y = 55;
const TAGS_LIFT_ATTR = "data-instacontrols-tags-lift";
const TAGS_SCOPE_ATTR = "data-instacontrols-tags-scope";
const TAGS_LIFT_STYLE_ID = "instacontrols-tags-lift-style";

function getVideoContext(video) {
  if (isStoryRoute(location.pathname)) return "story-viewer";
  if (isReelOrPostRoute(location.pathname)) return "reel-viewer";
  if (video.closest('li[style*="translateX("]')) return "feed-carousel";
  if (video.closest("article")) return "feed-inline";
  return "unknown";
}

function getPatchContainer(video) {
  if (isPostRoute(location.pathname) && video.parentElement instanceof HTMLElement) {
    return video.parentElement;
  }
  const candidates = [
    video.closest("[style*='--x-height']"),
    video.closest("article"),
    video.parentElement
  ];
  for (const el of candidates) {
    if (el instanceof HTMLElement) return el;
  }
  return null;
}

function disableShieldOverlays(video, mode, context) {
  if (context === "story-viewer") return;
  const scope =
    video.closest('[style*="--x-height"]') ??
    video.closest("article") ??
    video.parentElement;
  if (!scope) return;
  const shields = scope.querySelectorAll(SHIELD_SELECTOR);
  if (shields.length === 0) return;
  shields.forEach((el) => {
    backupElementStyle(el);
    if (mode === "disable") {
      el.style.setProperty("pointer-events", "none", "important");
      return;
    }
    if (mode === "hide") {
      el.style.setProperty("visibility", "hidden", "important");
      el.style.setProperty("pointer-events", "none", "important");
      return;
    }
    el.style.setProperty("pointer-events", "none", "important");
    el.style.setProperty("visibility", "hidden", "important");
  });
}

function disablePlayOverlays(container, context) {
  const selector =
    context === "story-viewer"
      ? '[aria-label="Press to play"]'
      : '[aria-label="Press to play"], [aria-label="Play"], [aria-label="Toggle audio"], [aria-label="Adjust volume"]';
  container.querySelectorAll(selector).forEach((el) => {
    if (
      context === "story-viewer" &&
      (el.closest('[aria-label="Previous"]') || el.closest('[aria-label="Next"]'))
    ) {
      return;
    }
    backupElementStyle(el);
    el.style.setProperty("pointer-events", "none", "important");
  });
}

function ensureRelativePosition(el) {
  if (window.getComputedStyle(el).position === "static") {
    el.style.position = "relative";
  }
}

function hasZeroSize(video) {
  const rect = video.getBoundingClientRect();
  return rect.width <= 0 || rect.height <= 0;
}

function isFullscreenVideo(video) {
  const fsEl = getFullscreenElement();
  return fsEl ? fsEl === video || fsEl.contains(video) : false;
}

function getFullscreenElement() {
  return document.fullscreenElement ?? document.webkitFullscreenElement ?? null;
}

function promoteInteractiveElement(el) {
  backupElementStyle(el);
  el.style.setProperty("pointer-events", "auto", "important");
  el.style.setProperty("z-index", String(STORY_INTERACTIVE_Z_INDEX), "important");
  if (window.getComputedStyle(el).position === "static") {
    el.style.setProperty("position", "relative", "important");
  }
}

function promoteControlWrapper(el) {
  const target = el.closest("button") ?? el.closest('[role="button"]') ?? el;
  promoteInteractiveElement(target);
  const parent = target.parentElement;
  if (parent instanceof HTMLElement && !parent.querySelector("video")) {
    promoteInteractiveElement(parent);
  }
}

function patchStoryChrome(video) {
  const scope = getStoryScope(video);
  if (!scope) return;
  scope
    .querySelectorAll(
      '[data-instancekey] > [aria-label="Video player"], [aria-label="Video player"][data-visualcompletion="ignore"]'
    )
    .forEach((el) => {
      backupElementStyle(el);
      el.style.setProperty("pointer-events", "none", "important");
    });
  scope
    .querySelectorAll(
      '[aria-label="Toggle audio"], [aria-label="Audio is muted"], [aria-label="Audio is playing"], [aria-label="Adjust volume"], [aria-label="Pause"], [aria-label="Play"], [aria-label="Menu"], [aria-label="Next"], [aria-label="Previous"], textarea, [placeholder^="Reply to "]'
    )
    .forEach((el) => promoteControlWrapper(el));
}

function hideNativeAudioButtons(container) {
  container
    .querySelectorAll(
      'button[aria-label="Toggle audio"], [aria-label="Audio is muted"], [aria-label="Audio is playing"], [aria-label="Adjust volume"]'
    )
    .forEach((el) => {
      const btn = el.closest("button") ?? el.closest('[role="button"]') ?? el;
      backupElementStyle(btn);
      btn.style.setProperty("display", "none", "important");
      btn.style.setProperty("pointer-events", "none", "important");
    });
}

function passThroughIgnoredOverlays(container, context) {
  const selector =
    context === "story-viewer"
      ? '[aria-label="Press to play"]'
      : '[aria-label="Press to play"], [data-visualcompletion="ignore"]';
  container.querySelectorAll(selector).forEach((el) => {
    if (el.querySelector("a[href]")) return;
    backupElementStyle(el);
    el.style.removeProperty("opacity");
    el.style.setProperty("pointer-events", "none", "important");
  });
}

function ensureTagsLiftStyle() {
  if (document.getElementById(TAGS_LIFT_STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = TAGS_LIFT_STYLE_ID;
  style.textContent = `[${TAGS_LIFT_ATTR}]{transition:transform 1.2s ease-in-out 2s;}[${TAGS_SCOPE_ATTR}]:has(video[${ACTIVE_ATTR}]:hover) [${TAGS_LIFT_ATTR}],[${TAGS_SCOPE_ATTR}]:has(video[${ACTIVE_ATTR}]) [${TAGS_LIFT_ATTR}]:hover{transform:translate(-${TAGS_LIFT_X}px,-${TAGS_LIFT_Y}px) !important;transition:transform 0.2s ease 0s;}`;
  document.head.appendChild(style);
}

function setupTagsLift(video, context) {
  if (context === "story-viewer") return;
  const scope =
    video.closest('[style*="--x-height"]') ??
    video.closest("article") ??
    video.parentElement;
  if (!scope) return;
  ensureTagsLiftStyle();
  scope.setAttribute(TAGS_SCOPE_ATTR, "true");
  scope.querySelectorAll(TAGS_SVG_SELECTOR).forEach((svg) => {
    const btn = svg.closest("button");
    if (!btn || !scope.contains(btn)) return;
    const target = btn.parentElement instanceof HTMLElement ? btn.parentElement : btn;
    backupElementStyle(target);
    target.style.setProperty("visibility", "visible", "important");
    target.style.setProperty("pointer-events", "auto", "important");
    target.style.removeProperty("transform");
    target.setAttribute(TAGS_LIFT_ATTR, "true");
  });
}

function refreshPatchedVideo(video, container) {
  const context = getVideoContext(video);
  video.controls = true;
  if (context === "feed-inline" || context === "feed-carousel") {
    attachFeedLinkHandlers(video);
  }
  disableShieldOverlays(video, "remove", context);
  disablePlayOverlays(container, context);
  hideNativeAudioButtons(container);
  passThroughIgnoredOverlays(container, context);
  applyMutePreferenceForContext(video, context);
  stylePatchedVideo(video, context);
  setupTagsLift(video, context);
  if (context === "story-viewer") {
    patchStoryChrome(video);
    const scope = getStoryScope(video);
    if (scope) hideNativeAudioButtons(scope);
  }
}

function resetVideoElement(video) {
  video.removeAttribute(ACTIVE_ATTR);
  video.controls = false;
  video.muted = true;
  video.style.removeProperty("position");
  video.style.removeProperty("top");
  video.style.removeProperty("left");
  video.style.removeProperty("width");
  video.style.removeProperty("height");
  video.style.removeProperty("z-index");
  video.style.removeProperty("pointer-events");
  video.style.removeProperty("object-fit");
  video.style.removeProperty("display");
  video.style.removeProperty("max-width");
  video.style.removeProperty("max-height");
  video.style.removeProperty("padding-bottom");
  video.style.removeProperty("box-sizing");
  video.style.removeProperty("overflow");
  video.removeAttribute(STORY_LAYOUT_ATTR);
}

function backupElementStyle(el) {
  if (!el.hasAttribute(STYLE_TOUCHED_ATTR)) {
    const prev = el.getAttribute("style");
    if (prev === null) {
      el.removeAttribute(PREV_STYLE_ATTR);
    } else {
      el.setAttribute(PREV_STYLE_ATTR, prev);
    }
    el.setAttribute(STYLE_TOUCHED_ATTR, "true");
  }
}

function restoreTouchedStyles(video) {
  const scope =
    video.closest('[style*="--x-height"]') ??
    video.closest("article") ??
    video.parentElement;
  if (!scope) return;
  scope.querySelectorAll(`[${STYLE_TOUCHED_ATTR}]`).forEach((el) => {
    const prev = el.getAttribute(PREV_STYLE_ATTR);
    if (prev === null) {
      el.removeAttribute("style");
    } else {
      el.setAttribute("style", prev);
    }
    el.removeAttribute(PREV_STYLE_ATTR);
    el.removeAttribute(STYLE_TOUCHED_ATTR);
  });
}

function getStoryScope(video) {
  const inst = video.closest("[data-instancekey]");
  if (inst?.parentElement instanceof HTMLElement) return inst.parentElement;
  let parent = video.parentElement;
  while (parent && parent.tagName !== "BODY") {
    if (
      (parent.querySelector("[data-instancekey]") &&
        parent.querySelector(
          '[aria-label="Toggle audio"], [aria-label="Adjust volume"], [aria-label="Audio is muted"], [aria-label="Audio is playing"]'
        )) ||
      parent.tagName === "SECTION" ||
      parent.tagName === "ARTICLE"
    ) {
      return parent;
    }
    parent = parent.parentElement;
  }
  return video.closest('[style*="position: absolute"]') ?? video.parentElement;
}

function applyVideoMute(video, muted) {
  if (video.muted === muted) return;
  if (!window.__INSTACONTROLS_APPLYING_MUTE__) {
    window.__INSTACONTROLS_APPLYING_MUTE__ = true;
    video.defaultMuted = muted;
    video.muted = muted;
    queueMicrotask(() => {
      window.__INSTACONTROLS_APPLYING_MUTE__ = false;
    });
  }
}

function readStoryMuteButtonState(scope) {
  const btn = scope.querySelector(
    '[aria-label="Audio is muted"], [aria-label="Audio is playing"]'
  );
  if (!btn) return null;
  const label = btn.getAttribute("aria-label") ?? "";
  return /muted/i.test(label);
}

const storyPreviousVolumeMap = new WeakMap();

function syncStoryVolumeWithMute(video, muted) {
  if (muted) {
    if (video.volume > 0) storyPreviousVolumeMap.set(video, video.volume);
    if (video.volume !== 0) video.volume = 0;
  } else {
    const prev = storyPreviousVolumeMap.get(video) ?? 1;
    storyPreviousVolumeMap.delete(video);
    if (video.volume !== prev) video.volume = prev;
  }
}

function syncStoryAudio(video, muted) {
  if (video.hasAttribute(STORY_AUDIO_SYNC_ATTR) || window.__INSTACONTROLS_APPLYING_MUTE__) {
    return;
  }
  const scope = getStoryScope(video);
  if (!scope) {
    applyVideoMute(video, muted);
    return;
  }
  const rawBtn = scope.querySelector(
    '[aria-label="Toggle audio"], [aria-label="Audio is muted"], [aria-label="Audio is playing"]'
  );
  const toggleBtn = rawBtn
    ? rawBtn.closest('[role="button"]') ?? rawBtn.closest("button") ?? rawBtn
    : null;
  const currentlyMuted = readStoryMuteButtonState(scope);
  if (currentlyMuted === null || !toggleBtn) {
    applyVideoMute(video, muted);
    return;
  }
  if (currentlyMuted !== muted) {
    video.setAttribute(STORY_AUDIO_SYNC_ATTR, "true");
    toggleBtn.click();
    syncStoryVolumeWithMute(video, muted);
    applyVideoMute(video, muted);
    queueMicrotask(() => {
      video.removeAttribute(STORY_AUDIO_SYNC_ATTR);
    });
    return;
  }
  applyVideoMute(video, muted);
}

function applyMutePreferenceForContext(video, context) {
  const muted = window.__INSTACONTROLS_FEED_MUTED__ ?? true;
  if (context === "story-viewer") {
    syncStoryAudio(video, muted);
    return;
  }
  applyVideoMute(video, muted);
}

function ensureNativeControlsStyle() {
  if (document.getElementById(NATIVE_CONTROLS_STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = NATIVE_CONTROLS_STYLE_ID;
  style.textContent = `
    video[${ACTIVE_ATTR}]::-webkit-media-controls-enclosure,
    video[${ACTIVE_ATTR}]::-webkit-media-controls-panel {
      background: transparent !important;
    }
    video[${ACTIVE_ATTR}]::-webkit-media-controls-timeline {
      opacity: 1 !important;
      filter: brightness(2) drop-shadow(0 1px 0 rgb(0 0 0 / 0.9))
        drop-shadow(0 -1px 0 rgb(0 0 0 / 0.9));
    }
    video[${ACTIVE_ATTR}]::-webkit-media-controls-current-time-display,
    video[${ACTIVE_ATTR}]::-webkit-media-controls-time-remaining-display,
    video[${ACTIVE_ATTR}]::-webkit-media-controls-play-button,
    video[${ACTIVE_ATTR}]::-webkit-media-controls-mute-button {
      opacity: 1 !important;
      filter: brightness(2) drop-shadow(0 0 1px rgb(0 0 0 / 0.9))
        drop-shadow(0 1px 1px rgb(0 0 0 / 0.7));
    }
    video[${ACTIVE_ATTR}]::-webkit-media-controls-fullscreen-button {
      opacity: 1 !important;
      filter: drop-shadow(0 0 1px rgb(0 0 0 / 0.9))
        drop-shadow(0 1px 1px rgb(0 0 0 / 0.7));
    }
    video[${ACTIVE_ATTR}]::-webkit-media-controls-fullscreen-button:hover {
      filter: brightness(2) drop-shadow(0 0 1px rgb(0 0 0 / 0.9))
        drop-shadow(0 1px 1px rgb(0 0 0 / 0.7));
    }
    video[${ACTIVE_ATTR}][${STORY_LAYOUT_ATTR}]::-webkit-media-controls-enclosure {
      transform: translateY(-${STORY_CONTROLS_OFFSET_PX}px);
    }
  `;
  document.head.appendChild(style);
}

function styleStoryVideo(video, fullscreen) {
  if (fullscreen) {
    video.removeAttribute(STORY_LAYOUT_ATTR);
  } else {
    video.setAttribute(STORY_LAYOUT_ATTR, "true");
  }
  video.style.setProperty("object-fit", fullscreen ? "contain" : "cover", "important");
  video.style.setProperty("display", "block", "important");
  video.style.setProperty("pointer-events", "auto", "important");
  video.style.removeProperty("padding-bottom");
  video.style.removeProperty("box-sizing");
  video.style.removeProperty("width");
  video.style.removeProperty("height");
  video.style.removeProperty("position");
  video.style.removeProperty("top");
  video.style.removeProperty("left");
  if (fullscreen) {
    video.style.removeProperty("z-index");
  } else {
    video.style.setProperty("z-index", String(STORY_Z_INDEX), "important");
  }
}

function stylePatchedVideo(video, context) {
  const fullscreen = isFullscreenVideo(video);
  ensureNativeControlsStyle();
  if (context === "story-viewer") {
    video.removeAttribute(STORY_LAYOUT_ATTR);
    styleStoryVideo(video, fullscreen);
    return;
  }
  video.removeAttribute(STORY_LAYOUT_ATTR);
  video.style.setProperty("position", "relative");
  video.style.removeProperty("top");
  video.style.removeProperty("left");
  video.style.setProperty("width", "100%");
  video.style.setProperty("height", "100%");
  video.style.setProperty("pointer-events", "auto", "important");
  video.style.setProperty("display", "block");
  video.style.removeProperty("padding-bottom");
  video.style.removeProperty("box-sizing");
  const isFeed = context === "feed-inline" || context === "feed-carousel";
  video.style.setProperty("object-fit", !fullscreen && isFeed ? "cover" : "contain", "important");
  if (fullscreen) {
    video.style.removeProperty("z-index");
  } else {
    video.style.setProperty("z-index", String(REEL_VIDEO_Z_INDEX), "important");
  }
}

const feedLinkHandlerMap = new WeakMap();

function attachFeedLinkHandlers(video) {
  if (feedLinkHandlerMap.has(video)) return;
  const link = video.closest("a[href]");
  if (!link) return;

  const onDragStart = (e) => e.preventDefault();
  const onClick = (e) => {
    const target = e.target;
    if (!(target instanceof Node) || (target !== video && !video.contains(target))) return;
    e.preventDefault();
    const interactable = link.querySelector('[data-interactable*="|click|"]');
    if (interactable) {
      interactable.click();
      return;
    }
    setTimeout(() => {
      const delayed = (link.closest("article") ?? link).querySelector(
        '[data-interactable*="|click|"]'
      );
      if (delayed) delayed.click();
    }, 200);
  };

  link.addEventListener("dragstart", onDragStart);
  link.addEventListener("click", onClick);
  feedLinkHandlerMap.set(video, { link, dragListener: onDragStart, clickListener: onClick });
}

function detachFeedLinkHandlers(video) {
  const entry = feedLinkHandlerMap.get(video);
  if (!entry) return;
  entry.link.removeEventListener("dragstart", entry.dragListener);
  entry.link.removeEventListener("click", entry.clickListener);
  feedLinkHandlerMap.delete(video);
}

class VideoPatcher {
  stateMachine = new PatchStateMachine();

  patch(video) {
    if (video.hasAttribute(ACTIVE_ATTR)) {
      const container = getPatchContainer(video);
      if (container) {
        refreshPatchedVideo(video, container);
        return this.stateMachine.markPatched(video);
      }
      return this.stateMachine.markSkipped(video, "already_patched");
    }

    const snap = snapshotVideo(video);
    this.stateMachine.markPatching(video, snap);

    try {
      const container = getPatchContainer(video);
      if (!container) return this.stateMachine.markFailed(video, "container_not_found");

      ensureRelativePosition(container);
      const context = getVideoContext(video);
      video.controls = true;

      if (context === "feed-inline" || context === "feed-carousel") {
        attachFeedLinkHandlers(video);
      }

      applyMutePreferenceForContext(video, context);
      disableShieldOverlays(video, "remove", context);
      disablePlayOverlays(container, context);
      hideNativeAudioButtons(container);
      passThroughIgnoredOverlays(container, context);
      stylePatchedVideo(video, context);
      setupTagsLift(video, context);
      container.style.setProperty("pointer-events", "auto", "important");

      if (hasZeroSize(video)) {
        throw Error("Video size is invalid after patch");
      }

      if (context === "story-viewer") {
        patchStoryChrome(video);
        const scope = getStoryScope(video);
        if (scope) hideNativeAudioButtons(scope);
      }

      video.setAttribute(ACTIVE_ATTR, "true");
      return this.stateMachine.markPatched(video);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Unknown error";
      this.stateMachine.markFailed(video, "dom_error", msg);
      return this.rollback(video);
    }
  }

  rollback(video) {
    const snap = this.stateMachine.get(video).snapshot;
    if (!snap) {
      detachFeedLinkHandlers(video);
      restoreTouchedStyles(video);
      resetVideoElement(video);
      return this.stateMachine.markRolledBack(video);
    }
    this.stateMachine.markRollbackInProgress(video);
    try {
      detachFeedLinkHandlers(video);
      restoreTouchedStyles(video);
      video.removeAttribute(ACTIVE_ATTR);
      restoreVideoSnapshot(video, snap);
      return this.stateMachine.markRolledBack(video);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Unknown error";
      return this.stateMachine.markFailed(video, "unknown", msg);
    }
  }

  getState(video) {
    return this.stateMachine.get(video);
  }
}

// =========================================================================
// Feature Menu & Draggable Corner Handle
// =========================================================================

let currentFeatures = {};
const MENU_EDGE_RIGHT = 24;
const MENU_EDGE_BOTTOM = 120;
const VIEWPORT_PADDING = 8;

const STATIC_CONTROL_ROWS = [
  { icon: "seek", label: "Seek bar", detail: "Jump to any moment" },
  { icon: "volume", label: "Volume slider", detail: "Real volume, not just mute" },
  { icon: "fullscreen", label: "Fullscreen", detail: "Fullscreen any video, even Reels" },
  { icon: "stories", label: "Stories controls", detail: "Same controls on Stories" }
];

const FEATURE_ROWS = [
  {
    keys: ["hd"],
    icon: "hd",
    label: "HD video",
    detail: "Enforces HD quality · Applies on the next page load"
  },
  {
    keys: ["hd"],
    readOnly: true,
    icon: "download",
    label: "Download videos",
    detail: "Save reels or posts in the video's ⋮ menu"
  },
  {
    keys: ["shortcuts"],
    icon: "keyboard",
    label: "Keyboard shortcuts",
    detail: "A / D skip 5s · S pause · M mute · F fullscreen"
  },
  {
    keys: ["autoScroll"],
    icon: "next",
    label: "Auto-scroll Reels",
    detail: "Plays the next Reel automatically"
  },
  {
    keys: ["speed", "volume"],
    icon: "speed",
    label: "Speed & volume memory",
    detail: "Set once for every video"
  },
  {
    keys: ["loop"],
    icon: "loop",
    label: "Loop sections",
    detail: "[ start · ] end · \\ clear. Replay any part on repeat"
  }
];

function isHandleHidden() {
  try {
    return localStorage.getItem(PREF_HANDLE_HIDDEN_KEY) === "true";
  } catch {
    return true;
  }
}

function markHandleHidden() {
  try {
    localStorage.setItem(PREF_HANDLE_HIDDEN_KEY, "true");
  } catch {}
}

function isValidPos(pos) {
  return (
    typeof pos === "object" &&
    pos !== null &&
    typeof pos.left === "number" &&
    Number.isFinite(pos.left) &&
    typeof pos.top === "number" &&
    Number.isFinite(pos.top)
  );
}

function readMenuLayout() {
  try {
    const raw = localStorage.getItem(PREF_MENU_LAYOUT_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return typeof parsed === "object" && parsed !== null ? parsed : {};
  } catch {
    return {};
  }
}

function writeMenuLayout(layout) {
  try {
    localStorage.setItem(PREF_MENU_LAYOUT_KEY, JSON.stringify(layout));
  } catch {}
}

let layoutMigrated = false;

function migrateLegacyLayoutKeys() {
  if (layoutMigrated) return;
  layoutMigrated = true;
  [
    [LEGACY_PREF_HANDLE_POS_KEY, "handle"],
    [LEGACY_PREF_MENU_POS_KEY, "panel"]
  ].forEach(([oldKey, slot]) => {
    try {
      const raw = localStorage.getItem(oldKey);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (isValidPos(parsed)) saveSlotPosition(slot, parsed);
      localStorage.removeItem(oldKey);
    } catch {}
  });
}

function getSlotPosition(slot) {
  migrateLegacyLayoutKeys();
  const pos = readMenuLayout()[slot];
  return isValidPos(pos) ? pos : null;
}

function saveSlotPosition(slot, pos) {
  writeMenuLayout({ ...readMenuLayout(), [slot]: pos });
}

function clampToViewport(pos, el) {
  const maxLeft = window.innerWidth - el.offsetWidth - VIEWPORT_PADDING;
  const maxTop = window.innerHeight - el.offsetHeight - VIEWPORT_PADDING;
  return {
    left: Math.min(Math.max(VIEWPORT_PADDING, pos.left), Math.max(VIEWPORT_PADDING, maxLeft)),
    top: Math.min(Math.max(VIEWPORT_PADDING, pos.top), Math.max(VIEWPORT_PADDING, maxTop))
  };
}

function createStatusBadge(kind) {
  const badge = document.createElement("span");
  badge.className = `rs-fm-badge rs-fm-badge-${kind}`;
  if (kind === "free" || kind === "on") {
    badge.setAttribute("aria-label", kind === "on" ? "On" : "Included");
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("width", "12");
    svg.setAttribute("height", "12");
    svg.setAttribute("viewBox", "0 0 12 12");
    svg.setAttribute("fill", "none");
    svg.setAttribute("aria-hidden", "true");
    const path = document.createElementNS(ns, "path");
    path.setAttribute("d", "M2.5 6.2 5 8.7 9.5 3.5");
    path.setAttribute("stroke", "currentColor");
    path.setAttribute("stroke-width", "1.8");
    path.setAttribute("stroke-linecap", "round");
    path.setAttribute("stroke-linejoin", "round");
    svg.appendChild(path);
    badge.appendChild(svg);
  } else {
    badge.textContent = "Off";
    badge.setAttribute("aria-label", "Turned off in settings");
  }
  return badge;
}

let hdNeedsReloadNotice = false;

function toggleFeaturesFromMenu(keys, enabled) {
  const next = { ...currentFeatures };
  keys.forEach((k) => {
    next[k] = enabled;
  });
  currentFeatures = next;
  if (keys.includes("hd")) hdNeedsReloadNotice = true;
  window[GLOBAL_FEATURES_KEY] = next;
  window.postMessage({ type: MSG_SET_FEATURES, payload: next }, window.location.origin);
  updateFeatureMenuIfOpen(next);
}

function createFeatureSwitch(row, isOn) {
  const btn = document.createElement("button");
  btn.className = `rs-fm-switch${isOn ? " rs-on" : ""}`;
  btn.type = "button";
  btn.setAttribute("role", "switch");
  btn.setAttribute("aria-checked", String(isOn));
  btn.setAttribute("aria-label", `Toggle ${row.label}`);

  const thumb = document.createElement("span");
  thumb.className = "rs-fm-switch-thumb";
  btn.appendChild(thumb);

  btn.addEventListener("click", (e) => {
    e.stopPropagation();
    toggleFeaturesFromMenu(row.keys ?? [], !isOn);
  });
  return btn;
}

function createFeatureRow(item, state) {
  const li = document.createElement("li");
  li.className = `rs-fm-row rs-fm-row-${state}`;

  const iconWrap = document.createElement("span");
  iconWrap.className = "rs-fm-icon";
  iconWrap.append(createIconElement(item.icon, 20));

  const textWrap = document.createElement("span");
  textWrap.className = "rs-fm-text";

  const label = document.createElement("span");
  label.className = "rs-fm-label";
  label.textContent = item.label;

  const detail = document.createElement("span");
  detail.className = "rs-fm-detail";
  detail.textContent = item.detail;
  textWrap.append(label, detail);

  const interactive = (state === "on" || state === "off") && !item.readOnly && (item.keys?.length ?? 0) > 0;
  li.append(iconWrap, textWrap, interactive ? createFeatureSwitch(item, state === "on") : createStatusBadge(state));
  return li;
}

function createMenuSection(headingText, rows, variant) {
  const section = document.createElement("section");
  section.className = `rs-fm-section rs-fm-section-${variant}`;

  const heading = document.createElement("h3");
  heading.className = "rs-fm-heading";
  heading.textContent = headingText;

  const ul = document.createElement("ul");
  ul.className = "rs-fm-list";
  ul.append(...rows);

  section.append(heading, ul);
  return section;
}

const DRAG_THRESHOLD_PX = 4;

function isInteractiveTarget(target) {
  return target instanceof Element && target.closest("button, a, input, select, textarea") !== null;
}

function makeDraggable(container, dragHandle, slot, ignoreInteractive) {
  let startX = 0;
  let startY = 0;
  let origLeft = 0;
  let origTop = 0;
  let dragging = false;
  let moved = false;
  let activePointerId = null;

  function onPointerMove(e) {
    if (!dragging || e.pointerId !== activePointerId) return;
    const dx = e.clientX - startX;
    const dy = e.clientY - startY;
    if (!moved && Math.abs(dx) + Math.abs(dy) < DRAG_THRESHOLD_PX) return;
    moved = true;
    const clamped = clampToViewport({ left: origLeft + dx, top: origTop + dy }, container);
    container.style.left = `${clamped.left}px`;
    container.style.top = `${clamped.top}px`;
    container.style.right = "auto";
    container.style.bottom = "auto";
  }

  function stopDragListeners() {
    dragging = false;
    activePointerId = null;
    dragHandle.classList.remove("rs-fm-dragging");
    window.removeEventListener("pointermove", onPointerMove, true);
    window.removeEventListener("pointerup", onPointerUp, true);
    window.removeEventListener("pointercancel", onPointerCancel, true);
    window.removeEventListener("blur", onPointerCancel);
  }

  function onPointerUp(e) {
    if (dragging && e.pointerId === activePointerId) {
      stopDragListeners();
      if (moved) {
        saveSlotPosition(slot, {
          left: parseFloat(container.style.left) || 0,
          top: parseFloat(container.style.top) || 0
        });
      }
    }
  }

  function onPointerCancel() {
    stopDragListeners();
    moved = false;
  }

  function onPointerDown(e) {
    if (
      e.button !== 0 ||
      e.isPrimary === false ||
      (ignoreInteractive && isInteractiveTarget(e.target)) ||
      (slot === "panel" && (!(e.target instanceof Element) || !e.target.closest(".rs-fm-brand")))
    ) {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    const rect = container.getBoundingClientRect();
    dragging = true;
    activePointerId = e.pointerId;
    moved = false;
    startX = e.clientX;
    startY = e.clientY;
    origLeft = rect.left;
    origTop = rect.top;
    dragHandle.classList.add("rs-fm-dragging");
    window.addEventListener("pointermove", onPointerMove, true);
    window.addEventListener("pointerup", onPointerUp, true);
    window.addEventListener("pointercancel", onPointerCancel, true);
    window.addEventListener("blur", onPointerCancel);
  }

  function onKeyDown(e) {
    if (slot !== "panel" || !(e.target instanceof Element) || !e.target.closest(".rs-fm-brand")) return;
    const rect = container.getBoundingClientRect();
    const pos = { left: rect.left, top: rect.top };
    switch (e.key) {
      case "ArrowLeft":
        pos.left -= 15;
        break;
      case "ArrowRight":
        pos.left += 15;
        break;
      case "ArrowUp":
        pos.top -= 15;
        break;
      case "ArrowDown":
        pos.top += 15;
        break;
      default:
        return;
    }
    e.preventDefault();
    e.stopPropagation();
    applyClampedPosition(container, pos);
    saveSlotPosition(slot, {
      left: parseFloat(container.style.left),
      top: parseFloat(container.style.top)
    });
  }

  dragHandle.addEventListener("pointerdown", onPointerDown);
  dragHandle.addEventListener("keydown", onKeyDown);

  return {
    wasDragged: () => moved,
    dispose: () => {
      stopDragListeners();
      dragHandle.removeEventListener("pointerdown", onPointerDown);
      dragHandle.removeEventListener("keydown", onKeyDown);
    }
  };
}

function applyClampedPosition(el, pos) {
  const clamped = clampToViewport(pos, el);
  el.style.left = `${clamped.left}px`;
  el.style.top = `${clamped.top}px`;
  el.style.right = "auto";
  el.style.bottom = "auto";
}

function restoreSavedPosition(el, slot) {
  const saved = getSlotPosition(slot);
  if (!saved) return false;
  applyClampedPosition(el, saved);
  return true;
}

function resolveFeatureState(item, features) {
  return (item.keys ?? []).some((key) => features[key] !== false) ? "on" : "off";
}

let disposeMenuListeners = null;
let disposeHandleListeners = null;
let previousFocusedEl = null;

function closeFeatureMenu(restoreFocus) {
  const panel = document.getElementById(MENU_ID);
  const hadFocus = panel?.contains(document.activeElement) === true;
  disposeMenuListeners?.();
  disposeMenuListeners = null;
  panel?.remove();
  document.querySelector(".rs-fm-handle")?.setAttribute("aria-expanded", "false");
  if (restoreFocus && hadFocus && previousFocusedEl?.isConnected) {
    previousFocusedEl.focus({ preventScroll: true });
  }
  previousFocusedEl = null;
}

function closeMenuWithFocus() {
  closeFeatureMenu(true);
}

function attachMenuListeners(panel) {
  const ac = new AbortController();
  const drag = makeDraggable(panel, panel, "panel", true);
  let outsidePointerId = null;

  function isOutsideClick(e) {
    const path = e.composedPath();
    if (path.includes(panel)) return false;
    const handle = document.getElementById(HANDLE_ID);
    return !handle || !path.includes(handle);
  }

  function onPointerDown(e) {
    outsidePointerId = null;
    if (e.button === 0 && e.isPrimary !== false && isOutsideClick(e)) {
      outsidePointerId = e.pointerId;
    }
  }

  function onPointerUp(e) {
    const matching = outsidePointerId === e.pointerId;
    outsidePointerId = null;
    if (matching && isOutsideClick(e)) closeFeatureMenu(false);
  }

  function onCancelPointer() {
    outsidePointerId = null;
  }

  function onKeyDown(e) {
    if (e.key !== "Escape" || e.defaultPrevented || document.querySelector(":modal")) return;
    const active = document.activeElement;
    const dialog = active?.closest('[role="dialog"]');
    if (dialog && dialog !== panel) return;
    e.preventDefault();
    e.stopPropagation();
    closeMenuWithFocus();
  }

  function onResize() {
    const rect = panel.getBoundingClientRect();
    applyClampedPosition(panel, getSlotPosition("panel") ?? { left: rect.left, top: rect.top });
  }

  document.addEventListener("pointerdown", onPointerDown, { capture: true, signal: ac.signal });
  document.addEventListener("pointerup", onPointerUp, { capture: true, signal: ac.signal });
  document.addEventListener("pointercancel", onCancelPointer, { capture: true, signal: ac.signal });
  document.addEventListener("keydown", onKeyDown, { capture: true, signal: ac.signal });
  window.addEventListener("blur", onCancelPointer, { signal: ac.signal });
  window.addEventListener("resize", onResize, { signal: ac.signal });

  let ro = null;
  if (typeof ResizeObserver !== "undefined") {
    ro = new ResizeObserver(onResize);
    ro.observe(panel);
  }

  return () => {
    ac.abort();
    drag.dispose();
    ro?.disconnect();
  };
}

function isMenuOpen() {
  return document.getElementById(MENU_ID) !== null;
}

let lastMenuRenderKey = "";

function renderFeatureMenuContents(panel, features) {
  const header = document.createElement("div");
  header.className = "rs-fm-header";

  const brand = document.createElement("div");
  brand.className = "rs-fm-brand";
  brand.tabIndex = 0;
  brand.setAttribute("role", "group");
  brand.setAttribute("aria-label", "Move feature menu with arrow keys");
  brand.title = "Drag to move, or focus and use arrow keys";

  const logoWrap = document.createElement("div");
  logoWrap.className = "rs-fm-brand-logo";
  logoWrap.appendChild(createBrandGlyph(20));

  const brandText = document.createElement("div");
  brandText.className = "rs-fm-brand-text";

  const title = document.createElement("span");
  title.className = "rs-fm-title";
  title.id = "instacontrols-feature-menu-title";
  title.textContent = APP_NAME;

  const subtitle = document.createElement("span");
  subtitle.className = "rs-fm-subtitle";
  subtitle.textContent = "Video controls & preferences";

  brandText.append(title, subtitle);
  brand.append(logoWrap, brandText);

  const closeBtn = document.createElement("button");
  closeBtn.className = "rs-fm-close";
  closeBtn.type = "button";
  closeBtn.setAttribute("aria-label", "Close");
  closeBtn.textContent = "✕";
  closeBtn.addEventListener("click", closeMenuWithFocus);

  header.append(brand, closeBtn);

  const staticRows = STATIC_CONTROL_ROWS.map((item) => createFeatureRow(item, "free"));
  const toggleRows = FEATURE_ROWS.map((item) =>
    createFeatureRow(item, resolveFeatureState(item, features))
  );

  if (hdNeedsReloadNotice) {
    const notice = document.createElement("li");
    notice.className = "rs-fm-refresh-notice";
    notice.setAttribute("role", "status");

    const text = document.createElement("span");
    text.textContent =
      features.hd === false
        ? "HD is off. Refresh Instagram to apply it to all videos."
        : "HD is on. Refresh Instagram to apply it to all videos.";

    const refreshBtn = document.createElement("button");
    refreshBtn.type = "button";
    refreshBtn.textContent = "Refresh page";
    refreshBtn.addEventListener("click", () => window.location.reload());

    const laterBtn = document.createElement("button");
    laterBtn.type = "button";
    laterBtn.textContent = "Later";
    laterBtn.addEventListener("click", () => {
      hdNeedsReloadNotice = false;
      notice.remove();
    });

    notice.append(text, refreshBtn, laterBtn);
    toggleRows.splice(1, 0, notice);
  }

  const footer = document.createElement("div");
  footer.className = "rs-fm-footer";

  const hint = document.createElement("span");
  hint.className = "rs-fm-hint";
  hint.append("Press ");
  const kbd = document.createElement("kbd");
  kbd.className = "rs-fm-key";
  kbd.textContent = "?";
  hint.append(kbd, " to open this menu");
  footer.appendChild(hint);

  if (!isHandleHidden()) {
    const hideBtn = document.createElement("button");
    hideBtn.className = "rs-fm-hide-handle";
    hideBtn.type = "button";
    hideBtn.textContent = "Hide corner button";
    hideBtn.addEventListener("click", () => {
      markHandleHidden();
      disposeHandleListeners?.();
      disposeHandleListeners = null;
      document.getElementById(HANDLE_ID)?.remove();
      hideBtn.remove();
      document.dispatchEvent(new Event(EVENT_HANDLE_CHANGED));
    });
    footer.appendChild(hideBtn);
  }

  const listWrap = document.createElement("div");
  listWrap.className = "rs-fm-feature-list";
  listWrap.append(
    createMenuSection("Core controls", staticRows, "free"),
    createMenuSection("Preferences & shortcuts", toggleRows, "pro")
  );

  panel.append(header, listWrap, footer);
}

function updateFeatureMenuIfOpen(features) {
  const panel = document.getElementById(MENU_ID);
  if (!panel) return;
  const renderKey = JSON.stringify([features, hdNeedsReloadNotice]);
  if (renderKey === lastMenuRenderKey) return;
  lastMenuRenderKey = renderKey;

  const focusedEl = panel.contains(document.activeElement) ? document.activeElement : null;
  const focusedAriaLabel = focusedEl?.getAttribute("aria-label");
  const focusedId = focusedEl?.id;
  const scrollTop = panel.querySelector(".rs-fm-feature-list")?.scrollTop ?? 0;

  panel.replaceChildren();
  renderFeatureMenuContents(panel, features);

  const listWrap = panel.querySelector(".rs-fm-feature-list");
  if (listWrap) listWrap.scrollTop = scrollTop;

  if (focusedEl) {
    Array.from(panel.querySelectorAll("button, a, [tabindex]"))
      .find((el) =>
        focusedId
          ? el.id === focusedId
          : Boolean(focusedAriaLabel) && el.getAttribute("aria-label") === focusedAriaLabel
      )
      ?.focus({ preventScroll: true });
  }
}

function openFeatureMenu(features) {
  if (!isMenuOpen()) {
    lastMenuRenderKey = JSON.stringify([features, hdNeedsReloadNotice]);
    const panel = document.createElement("div");
    panel.id = MENU_ID;
    panel.className = "rs-fm-panel";
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-labelledby", "instacontrols-feature-menu-title");

    previousFocusedEl = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    renderFeatureMenuContents(panel, features);
    document.body.appendChild(panel);

    if (!restoreSavedPosition(panel, "panel")) {
      applyClampedPosition(panel, {
        left: window.innerWidth - panel.offsetWidth - MENU_EDGE_RIGHT,
        top: window.innerHeight - panel.offsetHeight - MENU_EDGE_BOTTOM
      });
    }

    disposeMenuListeners = attachMenuListeners(panel);
    document.querySelector(".rs-fm-handle")?.setAttribute("aria-expanded", "true");
    panel.querySelector(".rs-fm-close")?.focus({ preventScroll: true });
    requestAnimationFrame(() => panel.classList.add("rs-visible"));
  }
}

function toggleFeatureMenu(features) {
  if (isMenuOpen()) {
    closeMenuWithFocus();
    return;
  }
  openFeatureMenu(features);
}

let waitingForDomReady = false;

function scheduleHandleWhenReady() {
  if (waitingForDomReady) return;
  waitingForDomReady = true;
  document.addEventListener(
    "DOMContentLoaded",
    () => {
      waitingForDomReady = false;
      ensureFeatureHandle(currentFeatures);
    },
    { once: true }
  );
}

function ensureFeatureHandle(features) {
  currentFeatures = features;
  updateFeatureMenuIfOpen(features);
  if (isHandleHidden() || document.getElementById(HANDLE_ID)) return;
  if (!document.body) {
    scheduleHandleWhenReady();
    return;
  }

  const wrap = document.createElement("div");
  wrap.id = HANDLE_ID;
  wrap.className = "rs-fm-handle-wrap";

  const handleBtn = document.createElement("button");
  handleBtn.className = "rs-fm-handle";
  handleBtn.type = "button";
  handleBtn.title = `${APP_NAME}: controls & shortcuts (?)`;
  handleBtn.setAttribute("aria-label", `${APP_NAME} features`);
  handleBtn.setAttribute("aria-haspopup", "dialog");
  handleBtn.setAttribute("aria-controls", MENU_ID);
  handleBtn.setAttribute("aria-expanded", String(isMenuOpen()));

  const logoWrap = document.createElement("span");
  logoWrap.className = "rs-fm-handle-logo";
  logoWrap.appendChild(createBrandGlyph(22));
  handleBtn.appendChild(logoWrap);

  const dismissBtn = document.createElement("button");
  dismissBtn.className = "rs-fm-handle-dismiss";
  dismissBtn.type = "button";
  dismissBtn.title = "Hide this button (? still opens the menu)";
  dismissBtn.setAttribute("aria-label", "Hide this button");
  dismissBtn.textContent = "✕";
  dismissBtn.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    markHandleHidden();
    disposeHandleListeners?.();
    disposeHandleListeners = null;
    wrap.remove();
    document.dispatchEvent(new Event(EVENT_HANDLE_CHANGED));
  });

  wrap.append(handleBtn, dismissBtn);
  document.body.appendChild(wrap);
  restoreSavedPosition(wrap, "handle");

  const drag = makeDraggable(wrap, handleBtn, "handle", false);
  const onResize = () => {
    const saved = getSlotPosition("handle");
    if (saved) applyClampedPosition(wrap, saved);
  };
  window.addEventListener("resize", onResize);

  disposeHandleListeners = () => {
    drag.dispose();
    window.removeEventListener("resize", onResize);
  };

  handleBtn.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (!drag.wasDragged()) {
      handleBtn.focus({ preventScroll: true });
      toggleFeatureMenu(currentFeatures);
    }
  });

  document.dispatchEvent(new Event(EVENT_HANDLE_CHANGED));
}

function teardownFeatureMenuAndHandle() {
  closeMenuWithFocus();
  disposeHandleListeners?.();
  disposeHandleListeners = null;
  document.getElementById(HANDLE_ID)?.remove();
  document.dispatchEvent(new Event(EVENT_HANDLE_CHANGED));
}

function restoreFeatureHandle(features) {
  try {
    localStorage.removeItem(PREF_HANDLE_HIDDEN_KEY);
  } catch {
    return;
  }
  ensureFeatureHandle(features);
}

// =========================================================================
// Video Discovery, Scoring, Mutation & Prototype Hooks
// =========================================================================

const NON_MENU_DIALOG_SELECTOR = `[role="dialog"]:not(#${MENU_ID})`;
const exploreIgnoredVideos = new WeakSet();

function markExploreBackgroundVideos(pathname) {
  if (/^\/explore\/?$/.test(pathname)) {
    for (const video of document.querySelectorAll("video")) {
      if (!video.closest(NON_MENU_DIALOG_SELECTOR)) {
        exploreIgnoredVideos.add(video);
      }
    }
  }
}

function shouldIgnoreExploreVideo(video) {
  if (
    video instanceof HTMLVideoElement &&
    exploreIgnoredVideos.has(video) &&
    !video.closest(NON_MENU_DIALOG_SELECTOR)
  ) {
    return true;
  }
  if (video.hasAttribute(ACTIVE_ATTR)) return false;
  const dialogs = document.querySelectorAll(NON_MENU_DIALOG_SELECTOR);
  if (dialogs.length === 0) return false;
  return !Array.from(dialogs).some((d) => d.contains(video));
}

function containsVideoNode(node) {
  if (node instanceof HTMLVideoElement) return true;
  if (node instanceof Element) return node.querySelector("video") !== null;
  return false;
}

function hasVideoMutation(mutations) {
  for (const m of mutations) {
    for (const n of m.addedNodes) {
      if (containsVideoNode(n)) return true;
    }
    for (const n of m.removedNodes) {
      if (containsVideoNode(n)) return true;
    }
  }
  return false;
}

function shouldBlockMuteOverride(video, newMuted, targetMuted) {
  return (
    video instanceof HTMLVideoElement &&
    video.hasAttribute(ACTIVE_ATTR) &&
    typeof targetMuted === "boolean" &&
    newMuted !== targetMuted
  );
}

function shouldBlockVolumeReset(video, newVol, trackedVol, applyingInternal) {
  return (
    !applyingInternal &&
    Number.isFinite(newVol) &&
    video instanceof HTMLVideoElement &&
    video.hasAttribute(ACTIVE_ATTR) &&
    trackedVol !== undefined &&
    Math.abs(newVol - trackedVol) >= 0.001
  );
}

function didUserChangeVolume(video, newVol, prevVol, isTrusted, internalMatch, enabled) {
  return (
    enabled &&
    isTrusted &&
    !internalMatch &&
    video instanceof HTMLVideoElement &&
    video.hasAttribute(ACTIVE_ATTR) &&
    prevVol !== undefined &&
    Number.isFinite(newVol) &&
    Math.abs(newVol - prevVol) >= 0.001
  );
}

// Prevent Instagram's OzPlayheadManager from snapping playhead back after user seeks
const OZ_PLAYHEAD_MANAGER_RE = /\$OzPlayheadManager(?:\$p_\d+)?\b/;
const SEEK_PROTECTION_MS = 15000;
const SEEK_SETTLE_GRACE_MS = 500;
const SEEK_MATCH_EPSILON = 0.02;
const SEEK_DRIFT_EPSILON = 0.15;

function installPlayheadProtection(isActiveFn) {
  const proto = HTMLMediaElement.prototype;
  const currentTimeDesc = Object.getOwnPropertyDescriptor(proto, "currentTime");
  const seekingDesc = Object.getOwnPropertyDescriptor(proto, "seeking");
  let pendingSeeks = new WeakMap();
  let lastKnownTimes = new WeakMap();
  let disposed = false;

  const resetMaps = () => {
    pendingSeeks = new WeakMap();
    lastKnownTimes = new WeakMap();
  };

  if (!currentTimeDesc?.get || !currentTimeDesc.set || !currentTimeDesc.configurable || !seekingDesc?.get) {
    return { reset: resetMaps, dispose: resetMaps };
  }

  const getCurrentTime = currentTimeDesc.get;
  const setCurrentTime = currentTimeDesc.set;
  const getSeeking = seekingDesc.get;
  const ac = new AbortController();

  function isTargetVideo(video) {
    return !disposed && isActiveFn() && video.isConnected && video.hasAttribute(ACTIVE_ATTR);
  }

  function isSeekEntryValid(entry, video) {
    return (
      performance.now() < Math.min(entry.expiresAt, entry.settlesAt ?? Infinity) &&
      entry.source === video.currentSrc
    );
  }

  function shouldBlockPlayheadReset(video, nextTime) {
    const entry = pendingSeeks.get(video);
    if (!entry || !isSeekEntryValid(entry, video)) {
      pendingSeeks.delete(video);
      return false;
    }
    if (
      typeof nextTime !== "number" ||
      !Number.isFinite(nextTime) ||
      (!getSeeking.call(video) && entry.settlesAt === undefined) ||
      Math.abs(getCurrentTime.call(video) - entry.time) > SEEK_DRIFT_EPSILON ||
      Math.abs(nextTime - entry.time) <= SEEK_DRIFT_EPSILON
    ) {
      return false;
    }
    return OZ_PLAYHEAD_MANAGER_RE.test(Error().stack ?? "");
  }

  function currentTimeSetter(val) {
    const video = this instanceof HTMLVideoElement ? this : null;
    const active = video !== null && !disposed && isTargetVideo(video);
    if (active && video) {
      try {
        if (shouldBlockPlayheadReset(video, val)) return;
      } catch {}
    }
    setCurrentTime.call(this, val);
    if (active && video) {
      try {
        if (!isTargetVideo(video)) {
          pendingSeeks.delete(video);
          lastKnownTimes.delete(video);
          return;
        }
        const cur = getCurrentTime.call(video);
        const entry = pendingSeeks.get(video);
        if (entry && isSeekEntryValid(entry, video) && Math.abs(cur - entry.time) <= SEEK_MATCH_EPSILON) {
          return;
        }
        pendingSeeks.delete(video);
        const known = lastKnownTimes.get(video);
        if (known) {
          known.time = cur;
          known.source = video.currentSrc;
        } else {
          lastKnownTimes.set(video, { time: cur, source: video.currentSrc });
        }
      } catch {}
    }
  }

  const listenerOpts = { capture: true, passive: true, signal: ac.signal };

  document.addEventListener(
    "seeking",
    (e) => {
      const video = e.target;
      if (!(video instanceof HTMLVideoElement)) return;
      if (!isTargetVideo(video)) {
        pendingSeeks.delete(video);
        lastKnownTimes.delete(video);
        return;
      }
      const cur = getCurrentTime.call(video);
      const known = lastKnownTimes.get(video);
      if (known && known.source === video.currentSrc && Math.abs(known.time - cur) <= SEEK_DRIFT_EPSILON) {
        pendingSeeks.delete(video);
        return;
      }
      lastKnownTimes.delete(video);
      if (!Number.isFinite(cur) || !getSeeking.call(video)) return;
      const entry = pendingSeeks.get(video);
      if (entry && entry.source === video.currentSrc && entry.settlesAt === undefined && Math.abs(entry.time - cur) <= SEEK_MATCH_EPSILON) {
        return;
      }
      if (entry) {
        entry.time = cur;
        entry.source = video.currentSrc;
        entry.expiresAt = performance.now() + SEEK_PROTECTION_MS;
        entry.settlesAt = undefined;
      } else {
        pendingSeeks.set(video, {
          time: cur,
          source: video.currentSrc,
          expiresAt: performance.now() + SEEK_PROTECTION_MS
        });
      }
    },
    listenerOpts
  );

  document.addEventListener(
    "seeked",
    (e) => {
      const video = e.target;
      if (!(video instanceof HTMLVideoElement) || getSeeking.call(video)) return;
      lastKnownTimes.delete(video);
      const entry = pendingSeeks.get(video);
      if (entry && isTargetVideo(video) && isSeekEntryValid(entry, video) && Math.abs(getCurrentTime.call(video) - entry.time) <= SEEK_DRIFT_EPSILON) {
        entry.settlesAt ??= performance.now() + SEEK_SETTLE_GRACE_MS;
      } else {
        pendingSeeks.delete(video);
      }
    },
    listenerOpts
  );

  for (const evt of ["emptied", "loadstart", "ended", "error"]) {
    document.addEventListener(
      evt,
      (e) => {
        if (e.target instanceof HTMLVideoElement) {
          pendingSeeks.delete(e.target);
          lastKnownTimes.delete(e.target);
        }
      },
      listenerOpts
    );
  }

  window.addEventListener("pagehide", resetMaps, { signal: ac.signal });
  Object.defineProperty(proto, "currentTime", { ...currentTimeDesc, set: currentTimeSetter });

  return {
    reset: resetMaps,
    dispose() {
      disposed = true;
      resetMaps();
      ac.abort();
      if (Object.getOwnPropertyDescriptor(proto, "currentTime")?.set === currentTimeSetter) {
        Object.defineProperty(proto, "currentTime", currentTimeDesc);
      }
    }
  };
}

// =========================================================================
// HD Mode (MediaSource interception + Instagram first-party post media API)
// =========================================================================

const NativeMediaSource = window.MediaSource;
const NativeManagedMediaSource = window.ManagedMediaSource;
const nativeIsTypeSupported = NativeMediaSource
  ? NativeMediaSource.isTypeSupported.bind(NativeMediaSource)
  : null;
let hdInterceptActive = false;

function defineWindowGlobal(prop, val) {
  try {
    Object.defineProperty(window, prop, {
      value: val,
      writable: true,
      configurable: true,
      enumerable: true
    });
  } catch {
    window[prop] = val;
  }
}

function syncMediaSourceHooks() {
  if (!NativeMediaSource || !nativeIsTypeSupported) return;
  if (hdInterceptActive) {
    NativeMediaSource.isTypeSupported = (mime) =>
      isHdMediaSourceRoute(location.pathname) ? false : nativeIsTypeSupported(mime);
    defineWindowGlobal("MediaSource", NativeMediaSource);
    if (NativeManagedMediaSource && "ManagedMediaSource" in window) {
      try {
        delete window.ManagedMediaSource;
      } catch {
        defineWindowGlobal("ManagedMediaSource", undefined);
      }
    }
    return;
  }
  NativeMediaSource.isTypeSupported = nativeIsTypeSupported;
  defineWindowGlobal("MediaSource", NativeMediaSource);
  if (NativeManagedMediaSource) {
    defineWindowGlobal("ManagedMediaSource", NativeManagedMediaSource);
  }
}

function isHdPrefEnabled() {
  try {
    return localStorage.getItem(PREF_HD_MODE_KEY) === "true";
  } catch {
    return false;
  }
}

function isHdMediaSourceRoute(pathname) {
  return isPostRoute(pathname) ? false : isSupportedRoute(pathname);
}

function updateHdModeForRoute(pathname) {
  if (!NativeMediaSource) return;
  const shouldBeActive = isHdPrefEnabled() && isHdMediaSourceRoute(pathname);
  if (shouldBeActive !== hdInterceptActive) {
    hdInterceptActive = shouldBeActive;
    syncMediaSourceHooks();
  }
}

function fallbackHdOnMediaError(video) {
  if (!NativeMediaSource || !hdInterceptActive) return;
  const isLive = video.duration === Infinity;
  const hasNoSource = video.error !== null && video.readyState === HTMLMediaElement.HAVE_NOTHING;
  if (!isLive && !hasNoSource) return;
  hdInterceptActive = false;
  syncMediaSourceHooks();
  if (video.isConnected) {
    try {
      video.load();
    } catch {}
  }
}

function setHdPref(enabled) {
  try {
    if (isHdPrefEnabled() === enabled) return;
    if (enabled) {
      localStorage.setItem(PREF_HD_MODE_KEY, "true");
    } else {
      localStorage.removeItem(PREF_HD_MODE_KEY);
    }
  } catch {}
}

const IG_APP_ID = "936619743392459";
const SHORTCODE_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
const HD_SRC_ATTR = "data-instacontrols-hd-src";
const postVideoCache = new Map();
const postFetchInFlight = new Map();
let postHoverListenersAttached = false;

function extractPostShortcode(pathname) {
  const m = pathname.match(/^\/p\/([^/]+)\/?$/);
  return m ? m[1] : null;
}

function extractShortcodeFromHref(href) {
  try {
    return extractPostShortcode(new URL(href, location.origin).pathname);
  } catch {
    return null;
  }
}

function decodeShortcodeToMediaId(shortcode) {
  let id = 0n;
  for (const ch of shortcode) {
    const idx = SHORTCODE_ALPHABET.indexOf(ch);
    if (idx === -1) return null;
    id = id * 64n + BigInt(idx);
  }
  return id.toString();
}

function pickBestVideoVersion(versions) {
  if (!Array.isArray(versions)) return null;
  let best = null;
  for (const item of versions) {
    if (!item || typeof item !== "object" || typeof item.url !== "string") continue;
    const width = Number(item.width) || 0;
    const height = Number(item.height) || 0;
    if (!best || width * height > best.width * best.height) {
      best = { url: item.url, width, height };
    }
  }
  return best;
}

async function fetchPostHdInfo(shortcode) {
  const mediaId = decodeShortcodeToMediaId(shortcode);
  if (!mediaId) {
    postVideoCache.set(shortcode, null);
    return null;
  }
  try {
    const res = await fetch(`https://www.instagram.com/api/v1/media/${mediaId}/info/`, {
      headers: { "X-IG-App-ID": IG_APP_ID },
      credentials: "include"
    });
    if (!res.ok) {
      postVideoCache.set(shortcode, null);
      return null;
    }
    const json = await res.json();
    const item = json.items?.[0];
    const carousel = item?.carousel_media;
    const best = pickBestVideoVersion(item?.video_versions ?? carousel?.[0]?.video_versions ?? null);
    postVideoCache.set(shortcode, best);
    return best;
  } catch {
    postVideoCache.set(shortcode, null);
    return null;
  }
}

function getOrFetchPostHdInfo(shortcode) {
  const cached = postVideoCache.get(shortcode);
  if (cached !== undefined) return Promise.resolve(cached);
  const inflight = postFetchInFlight.get(shortcode);
  if (inflight) return inflight;
  const promise = fetchPostHdInfo(shortcode).finally(() => {
    postFetchInFlight.delete(shortcode);
  });
  postFetchInFlight.set(shortcode, promise);
  return promise;
}

function prefetchPostLink(target) {
  if (!(target instanceof Element)) return;
  const anchor = target.closest("a[href*='/p/']");
  if (!(anchor instanceof HTMLAnchorElement)) return;
  const shortcode = extractShortcodeFromHref(anchor.href);
  if (shortcode) getOrFetchPostHdInfo(shortcode);
}

function attachPostHoverPrefetch() {
  if (postHoverListenersAttached) return;
  postHoverListenersAttached = true;
  document.addEventListener("pointerdown", (e) => prefetchPostLink(e.target), true);
  document.addEventListener("mouseover", (e) => prefetchPostLink(e.target), true);
}

function applyPostHdSource(video, shortcode) {
  if (video.getAttribute(HD_SRC_ATTR) === shortcode) return;
  const best = postVideoCache.get(shortcode);
  if (best === undefined) {
    getOrFetchPostHdInfo(shortcode);
    return;
  }
  if (
    best === null ||
    video.currentSrc === best.url ||
    (video.src || "").startsWith("https://")
  ) {
    video.setAttribute(HD_SRC_ATTR, shortcode);
    return;
  }
  if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return;

  video.setAttribute(HD_SRC_ATTR, shortcode);
  const resumeTime = video.currentTime;
  const wasPlaying = !video.paused;

  video.addEventListener(
    "loadedmetadata",
    () => {
      if (video.isConnected && extractPostShortcode(location.pathname) === shortcode && video.src === best.url) {
        try {
          video.currentTime = resumeTime;
        } catch {}
        if (wasPlaying) video.play().catch(() => {});
      }
    },
    { once: true }
  );

  video.src = best.url;
  video.load();
}

// =========================================================================
// Main Controller State, Speed/Volume/Mute Persistence, Loops & Shortcuts
// =========================================================================

const INITIAL_RETRY_DELAYS_MS = [0, 90, 260, 700];
const POLL_INTERVAL_MS = 500;
const SCROLL_THROTTLE_MS = 125;
const HOME_RETRY_DELAY_MS = 1800;

let mutationObserver = null;
let rafHandle = 0;
let pollIntervalId = 0;
let lastScrollTime = 0;
let audioLockHooked = false;
let retryTimerIds = [];
let originalMutedDescriptor = null;
let extensionEnabled = false;
let feedMuted = true;
let stickyHomeVideo = null;
let activeFeatures = {};

let loopStartSec = null;
let loopEndSec = null;
let loopVideoRef = null;
let loopMarkersEl = null;

const internalSpeedChanges = new WeakSet();
const manualSlowSpeedVideos = new WeakSet();
const internalVolumeChanges = new WeakSet();
const lastObservedVolumeMap = new WeakMap();
const siteVolumeWritesMap = new WeakMap();
let enforcedVolumeMap = new WeakMap();
let sessionLockedVolume;
let originalVolumeDescriptor = null;
let isSettingVolumeInternally = false;
let lastNavigationTime = 0;

const patcher = new VideoPatcher();

function syncFeaturesFromWindow() {
  const raw = window[GLOBAL_FEATURES_KEY];
  activeFeatures = sanitizeFeatures(raw) ?? {};
}

function readSpeedPref() {
  try {
    const raw = window.localStorage.getItem(PREF_SPEED_KEY);
    if (raw !== null) {
      const val = parseFloat(raw);
      if (!isNaN(val) && val >= 1 && val <= 4) return val;
    }
  } catch {}
  return 1;
}

function writeSpeedPref(rate) {
  if (rate < 1 || rate > 4) return;
  try {
    window.localStorage.setItem(PREF_SPEED_KEY, String(rate));
  } catch {}
}

function canAcceptRateChange(video) {
  return !(video.readyState < 3 || video.currentTime < 1 || Date.now() - lastNavigationTime < 1000);
}

function applyPlaybackRate(video, rate) {
  internalSpeedChanges.add(video);
  video.playbackRate = rate;
  queueMicrotask(() => internalSpeedChanges.delete(video));
}

function readVolumePref() {
  try {
    const raw = window.localStorage.getItem(PREF_VOLUME_KEY);
    if (raw !== null) {
      const val = parseFloat(raw);
      if (!isNaN(val) && val > 0 && val <= 1) return val;
    }
  } catch {}
  return null;
}

function writeVolumePref(vol) {
  if (vol <= 0 || vol > 1) return;
  try {
    window.localStorage.setItem(PREF_VOLUME_KEY, String(vol));
  } catch {}
}

function applyVolumeInternally(video, vol) {
  internalVolumeChanges.add(video);
  isSettingVolumeInternally = true;
  video.volume = vol;
  isSettingVolumeInternally = false;
  lastObservedVolumeMap.set(video, vol);
  queueMicrotask(() => internalVolumeChanges.delete(video));
}

function shouldEnforceSessionVolume() {
  return !extensionEnabled && isSupportedRoute(location.pathname);
}

function enforceSessionVolumeIfNeeded(video) {
  if (
    !extensionEnabled ||
    !shouldEnforceSessionVolume() ||
    sessionLockedVolume === undefined ||
    !video.hasAttribute(ACTIVE_ATTR)
  ) {
    return;
  }
  if (enforcedVolumeMap.get(video) !== sessionLockedVolume) {
    enforcedVolumeMap.set(video, sessionLockedVolume);
    if (Math.abs(video.volume - sessionLockedVolume) >= 0.001) {
      applyVolumeInternally(video, sessionLockedVolume);
    }
  }
}

function installVolumeHook() {
  if (originalVolumeDescriptor) return;
  const desc = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, "volume");
  if (!desc || !desc.configurable || !desc.get || !desc.set) return;
  originalVolumeDescriptor = desc;
  Object.defineProperty(HTMLMediaElement.prototype, "volume", {
    get() {
      return desc.get.call(this);
    },
    set(val) {
      const video = this instanceof HTMLVideoElement ? this : null;
      if (
        (video &&
          extensionEnabled &&
          video.hasAttribute(ACTIVE_ATTR) &&
          shouldBlockVolumeReset(video, val, enforcedVolumeMap.get(video), isSettingVolumeInternally)) ||
        (!isSettingVolumeInternally &&
          extensionEnabled &&
          activeFeatures.volume !== false &&
          video &&
          video.hasAttribute(ACTIVE_ATTR) &&
          readVolumePref() !== null)
      ) {
        return;
      }
      if (!isSettingVolumeInternally && extensionEnabled && video?.hasAttribute(ACTIVE_ATTR)) {
        siteVolumeWritesMap.set(video, val);
      }
      desc.set.call(this, val);
    },
    configurable: true
  });
}

function isTypingTarget(target) {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || target.isContentEditable;
}

function getPrimaryPatchedVideo() {
  const patched = Array.from(document.querySelectorAll(`video[${ACTIVE_ATTR}]`));
  if (patched.length === 0) return null;
  return pickPrimaryVideo(patched) ?? patched[0];
}

function clearLoop() {
  loopStartSec = null;
  loopEndSec = null;
  loopVideoRef = null;
  renderLoopMarkers();
}

const LOOP_BAR_BOTTOM_OFFSET = 80;
const LOOP_STYLE_ID = "instacontrols-loop-style";
const LOOP_MARKERS_ATTR = "data-instacontrols-loop-markers";

function ensureLoopStyle() {
  if (document.getElementById(LOOP_STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = LOOP_STYLE_ID;
  style.textContent = `[${LOOP_MARKERS_ATTR}]{opacity:0;pointer-events:none;transition:opacity .15s ease;}*:hover>[${LOOP_MARKERS_ATTR}]{opacity:1;pointer-events:auto;}`;
  document.head.appendChild(style);
}

function renderLoopMarkers() {
  const video = loopVideoRef?.deref() ?? null;
  const hasPoints = loopStartSec !== null || loopEndSec !== null;
  if (!video || !video.isConnected || !hasPoints || !video.duration) {
    loopMarkersEl?.remove();
    loopMarkersEl = null;
    return;
  }
  const parent = video.parentElement;
  if (!parent) return;

  if (!loopMarkersEl) {
    ensureLoopStyle();
    loopMarkersEl = document.createElement("div");
    loopMarkersEl.setAttribute(LOOP_MARKERS_ATTR, "true");
    loopMarkersEl.title = "Loop section — click to clear";
    loopMarkersEl.style.cssText =
      "position:absolute;height:14px;z-index:2147483647;cursor:pointer;";
    loopMarkersEl.addEventListener("click", (e) => {
      e.stopPropagation();
      e.preventDefault();
      clearLoop();
    });
  }

  const parentRect = parent.getBoundingClientRect();
  const videoRect = video.getBoundingClientRect();
  loopMarkersEl.style.left = `${videoRect.left - parentRect.left}px`;
  loopMarkersEl.style.width = `${videoRect.width}px`;
  loopMarkersEl.style.top = `${videoRect.bottom - parentRect.top - LOOP_BAR_BOTTOM_OFFSET}px`;

  const toPct = (sec) => Math.min(100, Math.max(0, (sec / video.duration) * 100));
  const startPct = loopStartSec === null ? null : toPct(loopStartSec);
  const endPct = loopEndSec === null ? null : toPct(loopEndSec);

  loopMarkersEl.replaceChildren();

  if (startPct !== null && endPct !== null) {
    const bar = document.createElement("div");
    bar.style.cssText = `position:absolute;top:4px;height:6px;border-radius:3px;left:${startPct}%;width:${endPct - startPct}%;background:rgba(56,189,248,0.95);box-shadow:0 0 0 1px rgba(255,255,255,0.55),0 1px 4px rgba(0,0,0,0.45);`;
    loopMarkersEl.appendChild(bar);
  }

  const makePin = (pct) => {
    const pin = document.createElement("div");
    pin.style.cssText = `position:absolute;top:0;height:14px;width:4px;border-radius:2px;background:#38bdf8;left:calc(${pct}% - 2px);box-shadow:0 0 0 1.5px rgba(255,255,255,0.9),0 1px 5px rgba(0,0,0,0.6);`;
    return pin;
  };
  if (startPct !== null) loopMarkersEl.appendChild(makePin(startPct));
  if (endPct !== null) loopMarkersEl.appendChild(makePin(endPct));

  const clearPos = Math.min(Math.max(startPct ?? 0, endPct ?? 0), 93);
  const clearBtn = document.createElement("div");
  clearBtn.style.cssText = `position:absolute;top:-3px;left:calc(${clearPos}% + 10px);width:20px;height:20px;border-radius:50%;background:rgba(0,0,0,0.75);color:#fff;font-size:11px;line-height:20px;text-align:center;box-shadow:0 0 4px rgba(0,0,0,0.5);`;
  clearBtn.textContent = "✕";
  loopMarkersEl.appendChild(clearBtn);

  if (loopMarkersEl.parentElement !== parent) {
    parent.appendChild(loopMarkersEl);
  }
}

function readStoredMutePref() {
  try {
    const v = window.localStorage.getItem(PREF_FEED_MUTED_KEY);
    if (v === "true") return true;
    if (v === "false") return false;
  } catch {}
  try {
    const v = window.sessionStorage.getItem(PREF_FEED_MUTED_KEY);
    if (v === "true") return true;
    if (v === "false") return false;
  } catch {}
  return true;
}

function getEffectiveMutePref() {
  const globalVal = window.__INSTACONTROLS_FEED_MUTED__;
  return typeof globalVal === "boolean" ? globalVal : feedMuted;
}

function syncMuteOnVideo(video) {
  const muted = getEffectiveMutePref();
  if (video.muted === muted) return;
  window.__INSTACONTROLS_APPLYING_MUTE__ = true;
  video.defaultMuted = muted;
  video.muted = muted;
  queueMicrotask(() => {
    window.__INSTACONTROLS_APPLYING_MUTE__ = false;
  });
}

function persistFeedMuted(muted) {
  feedMuted = muted;
  window.__INSTACONTROLS_FEED_MUTED__ = feedMuted;
  try {
    window.localStorage.setItem(PREF_FEED_MUTED_KEY, String(feedMuted));
  } catch {}
  try {
    window.sessionStorage.setItem(PREF_FEED_MUTED_KEY, String(feedMuted));
  } catch {}
}

function installAudioLockHook() {
  if (audioLockHooked) return;
  const desc = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, "muted");
  if (!desc || !desc.configurable || !desc.get || !desc.set) return;
  originalMutedDescriptor = desc;
  Object.defineProperty(HTMLMediaElement.prototype, "muted", {
    get() {
      return desc.get.call(this);
    },
    set(val) {
      const targetMuted = window.__INSTACONTROLS_FEED_MUTED__;
      if (shouldBlockMuteOverride(this, val, targetMuted)) return;
      desc.set.call(this, val);
    },
    configurable: true
  });
  audioLockHooked = true;
}

function removeAudioLockHook() {
  if (!audioLockHooked || !originalMutedDescriptor) return;
  Object.defineProperty(HTMLMediaElement.prototype, "muted", originalMutedDescriptor);
  audioLockHooked = false;
}

function processVisibleVideos() {
  if (!extensionEnabled) return null;
  syncFeaturesFromWindow();
  ensureFeatureHandle(activeFeatures);
  setHdPref(activeFeatures.hd !== false);

  const selected = selectActiveVideos(Array.from(document.querySelectorAll("video")));
  if (selected.length === 0) return selected;

  const hdOn = isHdPrefEnabled();
  const postShortcode = hdOn ? extractPostShortcode(location.pathname) : null;

  selected.forEach((video) => {
    if (hdOn) {
      if (postShortcode) applyPostHdSource(video, postShortcode);
      fallbackHdOnMediaError(video);
    }

    const wasUnpatched = patcher.getState(video).state !== "patched";
    const result = patcher.patch(video);

    if (wasUnpatched && result.state === "patched") {
      if (shouldEnforceSessionVolume()) enforcedVolumeMap.delete(video);
      if (activeFeatures.speed !== false) {
        applyPlaybackRate(video, readSpeedPref());
      }
      if (activeFeatures.volume !== false) {
        const vol = readVolumePref();
        if (vol === null) {
          lastObservedVolumeMap.set(video, video.volume);
        } else {
          applyVolumeInternally(video, vol);
        }
      } else {
        lastObservedVolumeMap.set(video, video.volume);
      }
    }

    if (result.state === "patched") {
      enforceSessionVolumeIfNeeded(video);
    }
  });

  rollbackNonActiveVideos(selected);
  return selected;
}

function clearRetryTimers() {
  retryTimerIds.forEach((id) => window.clearTimeout(id));
  retryTimerIds = [];
}

function getRetrySchedule(pathname) {
  return pathname === "/" ? [...INITIAL_RETRY_DELAYS_MS, HOME_RETRY_DELAY_MS] : INITIAL_RETRY_DELAYS_MS;
}

function scheduleInitialRetries() {
  clearRetryTimers();
  getRetrySchedule(location.pathname).forEach((delay) => {
    const id = window.setTimeout(() => {
      if (isSupportedRoute(location.pathname)) runVideoPass();
    }, delay);
    retryTimerIds.push(id);
  });
}

function scheduleRafPass() {
  rafHandle ||= requestAnimationFrame(() => {
    rafHandle = 0;
    runVideoPass();
  });
}

function startPollingInterval() {
  pollIntervalId ||= window.setInterval(() => {
    if (document.visibilityState === "visible") runVideoPass();
  }, POLL_INTERVAL_MS);
}

function attachScrollListener() {
  window.addEventListener(
    "scroll",
    () => {
      if (!extensionEnabled || !isSupportedRoute(location.pathname)) return;
      const now = Date.now();
      if (now - lastScrollTime < SCROLL_THROTTLE_MS) return;
      lastScrollTime = now;
      scheduleRafPass();
    },
    { passive: true, capture: true }
  );
}

function stopPollingInterval() {
  if (pollIntervalId) {
    window.clearInterval(pollIntervalId);
    pollIntervalId = 0;
  }
}

function startDomObserver() {
  if (!mutationObserver) {
    mutationObserver = new MutationObserver((mutations) => {
      if (!rafHandle && hasVideoMutation(mutations)) scheduleRafPass();
    });
    mutationObserver.observe(document.documentElement, { childList: true, subtree: true });
    startPollingInterval();
  }
}

function stopDomObserver() {
  stopPollingInterval();
  if (mutationObserver) {
    mutationObserver.disconnect();
    mutationObserver = null;
    if (rafHandle) {
      cancelAnimationFrame(rafHandle);
      rafHandle = 0;
    }
  }
}

function reconcileRouteState() {
  playheadGuard.reset();
  if (!extensionEnabled) setHdPref(false);
  updateHdModeForRoute(location.pathname);

  if (!extensionEnabled) {
    sessionLockedVolume = undefined;
    enforcedVolumeMap = new WeakMap();
    clearRetryTimers();
    rollbackAllVideos();
    stopDomObserver();
    removeAudioLockHook();
    teardownFeatureMenuAndHandle();
    delete window.__INSTACONTROLS_FEED_MUTED__;
    return;
  }

  window.__INSTACONTROLS_FEED_MUTED__ = feedMuted;

  if (!isSupportedRoute(location.pathname)) {
    clearRetryTimers();
    rollbackAllVideos();
    stopDomObserver();
    removeAudioLockHook();
    ensureFeatureHandle(activeFeatures);
    return;
  }

  if (isAudioLockRoute(location.pathname)) {
    installAudioLockHook();
  } else {
    removeAudioLockHook();
  }

  if (isHdPrefEnabled()) {
    const shortcode = extractPostShortcode(location.pathname);
    if (shortcode) getOrFetchPostHdInfo(shortcode);
  }

  scheduleInitialRetries();
  startDomObserver();
}

function hookSpaNavigation() {
  const origPush = history.pushState;
  history.pushState = function (...args) {
    markExploreBackgroundVideos(location.pathname);
    origPush.apply(this, args);
    lastNavigationTime = Date.now();
    clearLoop();
    if (isHdPrefEnabled()) {
      const shortcode = extractPostShortcode(location.pathname);
      if (shortcode) getOrFetchPostHdInfo(shortcode);
    }
    updateHdModeForRoute(location.pathname);
    queueMicrotask(reconcileRouteState);
  };

  const origReplace = history.replaceState;
  history.replaceState = function (...args) {
    markExploreBackgroundVideos(location.pathname);
    origReplace.apply(this, args);
    lastNavigationTime = Date.now();
    clearLoop();
    if (isHdPrefEnabled()) {
      const shortcode = extractPostShortcode(location.pathname);
      if (shortcode) getOrFetchPostHdInfo(shortcode);
    }
    updateHdModeForRoute(location.pathname);
    queueMicrotask(reconcileRouteState);
  };

  window.addEventListener("popstate", () => {
    lastNavigationTime = Date.now();
    clearLoop();
    if (isHdPrefEnabled()) {
      const shortcode = extractPostShortcode(location.pathname);
      if (shortcode) getOrFetchPostHdInfo(shortcode);
    }
    updateHdModeForRoute(location.pathname);
    reconcileRouteState();
  });
}

function rollbackAllVideos() {
  document.querySelectorAll(`video[${ACTIVE_ATTR}]`).forEach((video) => {
    patcher.rollback(video);
  });
}

function includeVisibleHomeFeedVideos(selected) {
  const set = new Set(selected);
  if (location.pathname === "/") {
    document.querySelectorAll(`video[${ACTIVE_ATTR}]`).forEach((video) => {
      if (isPartiallyVisibleFeedVideo(video)) set.add(video);
    });
  }
  return Array.from(set);
}

function runVideoPass() {
  const selected = processVisibleVideos();
  patchSelectedVideos(selected);
}

function patchSelectedVideos(preselected) {
  if (!extensionEnabled) {
    rollbackAllVideos();
    return;
  }
  const videos = preselected ?? selectActiveVideos(Array.from(document.querySelectorAll("video")));
  if (videos.length === 0) {
    rollbackAllVideos();
    return;
  }
  includeVisibleHomeFeedVideos(videos).forEach((video) => {
    patcher.patch(video);
  });
  rollbackNonActiveVideos(videos);
}

function rollbackNonActiveVideos(activeList) {
  const activeSet = new Set(activeList);
  document.querySelectorAll(`video[${ACTIVE_ATTR}]`).forEach((video) => {
    if (!activeSet.has(video) && !isPartiallyVisibleFeedVideo(video)) {
      patcher.rollback(video);
    }
  });
}

function selectActiveVideos(videos) {
  const primary = pickPrimaryVideo(videos);
  if (!primary) return [];
  if (location.pathname !== "/") return [primary];

  let secondary = null;
  let bestSecondaryScore = -1;
  const primaryScore = scoreVideoCandidate(primary, getVideoContext(primary));

  for (const v of videos) {
    if (v === primary) continue;
    const ctx = getVideoContext(v);
    if ((ctx !== "feed-inline" && ctx !== "feed-carousel") || !isEligibleCandidate(v, ctx)) continue;
    const s = scoreVideoCandidate(v, ctx);
    if (s > bestSecondaryScore) {
      bestSecondaryScore = s;
      secondary = v;
    }
  }

  const chosen = new Set([primary]);
  if (secondary && bestSecondaryScore >= primaryScore * 0.55) {
    chosen.add(secondary);
  }
  for (const v of videos) {
    if (chosen.has(v)) continue;
    const ctx = getVideoContext(v);
    if ((ctx === "feed-inline" || ctx === "feed-carousel") && isSponsoredOrSuggested(v) && isEligibleCandidate(v, ctx)) {
      chosen.add(v);
    }
  }
  return Array.from(chosen);
}

function pickPrimaryVideo(videos) {
  let best = null;
  let bestScore = -1;
  for (const v of videos) {
    const ctx = getVideoContext(v);
    if (!isEligibleCandidate(v, ctx)) continue;
    const s = scoreVideoCandidate(v, ctx);
    if (s > bestScore) {
      bestScore = s;
      best = v;
    }
  }
  if (location.pathname === "/") {
    stickyHomeVideo = applyHomeHysteresis(best, bestScore);
    return stickyHomeVideo;
  }
  return best;
}

function isEligibleCandidate(video, context) {
  if (!video.isConnected || (context === "reel-viewer" && shouldIgnoreExploreVideo(video))) {
    return false;
  }
  const rect = video.getBoundingClientRect();
  const visArea = getVisibleArea(rect);
  const vpArea = window.innerWidth * window.innerHeight;

  if (context === "story-viewer") {
    return rect.width >= 180 && rect.height >= 280 && visArea >= vpArea * 0.08;
  }
  if (context === "reel-viewer") {
    return rect.width >= 120 && rect.height >= 120 && visArea >= vpArea * 0.02;
  }
  if (context === "feed-carousel" || context === "feed-inline") {
    return rect.width >= 180 && rect.height >= 180 && visArea >= vpArea * 0.03;
  }
  return false;
}

function scoreVideoCandidate(video, context) {
  const rect = video.getBoundingClientRect();
  const visArea = getVisibleArea(rect);
  const visRatio = getVisibleRatio(rect);
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  const distFromCenter = Math.hypot(cx - window.innerWidth / 2, cy - window.innerHeight / 2);

  const isFeed = context === "feed-inline" || context === "feed-carousel";
  const playingBonus = !isFeed && !video.paused ? 150000 : 0;
  const contextBonus = context === "story-viewer" ? 120000 : context === "reel-viewer" ? 80000 : 0;

  if (isFeed) {
    const artRect = getArticleRect(video) ?? rect;
    const artCenterDist = Math.abs(artRect.top + artRect.height / 2 - window.innerHeight / 2);
    const inBandBonus =
      artRect.top < window.innerHeight * 0.78 && artRect.bottom > window.innerHeight * 0.22
        ? 65000
        : 0;
    const sponsoredBonus = isSponsoredOrSuggested(video) ? 35000 : 0;
    const readyBonus = video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA ? 25000 : 0;
    return (
      visArea * 0.45 +
      visRatio * 350000 +
      inBandBonus +
      sponsoredBonus +
      readyBonus -
      distFromCenter * 1.4 -
      artCenterDist * 1.2
    );
  }
  return visArea + playingBonus + contextBonus - distFromCenter;
}

function getVisibleArea(rect) {
  const w = Math.min(rect.right, window.innerWidth) - Math.max(rect.left, 0);
  const h = Math.min(rect.bottom, window.innerHeight) - Math.max(rect.top, 0);
  return Math.max(0, w) * Math.max(0, h);
}

function getVisibleRatio(rect) {
  const total = Math.max(1, rect.width * rect.height);
  return Math.min(1, getVisibleArea(rect) / total);
}

function isPartiallyVisibleFeedVideo(video) {
  if (location.pathname !== "/") return false;
  const ctx = getVideoContext(video);
  if (ctx !== "feed-inline" && ctx !== "feed-carousel") return false;
  return getVisibleRatio(video.getBoundingClientRect()) >= 0.12;
}

function applyHomeHysteresis(candidate, candidateScore) {
  if (!stickyHomeVideo || !stickyHomeVideo.isConnected) return candidate;
  const ctx = getVideoContext(stickyHomeVideo);
  if (!isEligibleCandidate(stickyHomeVideo, ctx)) return candidate;
  const stickyScore = scoreVideoCandidate(stickyHomeVideo, ctx);
  if (!candidate) return stickyHomeVideo;
  if (candidate === stickyHomeVideo) return candidate;
  return candidateScore < stickyScore * 1.2 ? stickyHomeVideo : candidate;
}

function getArticleRect(video) {
  const art = video.closest("article");
  return art instanceof HTMLElement ? art.getBoundingClientRect() : null;
}

function isSponsoredOrSuggested(video) {
  const art = video.closest("article");
  if (!(art instanceof HTMLElement)) return false;
  const text = art.textContent?.toLowerCase() ?? "";
  return text.includes("suggested for you") || text.includes("sponsored");
}

function syncInitialState() {
  const globalEnabled = window[GLOBAL_ENABLED_KEY];
  if (typeof globalEnabled === "boolean") {
    extensionEnabled = globalEnabled;
  }
  syncFeaturesFromWindow();
  reconcileRouteState();
}

function attachToggleListener() {
  window.addEventListener(EVENT_TOGGLE, (e) => {
    syncFeaturesFromWindow();
    if (typeof e.detail?.enabled === "boolean") {
      extensionEnabled = e.detail.enabled;
      reconcileRouteState();
      return;
    }
    syncInitialState();
  });

  window.addEventListener("message", (e) => {
    if (
      e.source !== window ||
      e.origin !== window.location.origin ||
      e.data?.type !== MSG_SYNC_STATE
    ) {
      return;
    }
    if (typeof window[GLOBAL_ENABLED_KEY] === "boolean") return;
    const payload = e.data.payload;
    if (!payload || typeof payload !== "object") return;
    if (typeof payload.enabled === "boolean") {
      window[GLOBAL_ENABLED_KEY] = payload.enabled;
      extensionEnabled = payload.enabled;
    }
    const clean = sanitizeFeatures(payload.features);
    if (clean) {
      window[GLOBAL_FEATURES_KEY] = clean;
      activeFeatures = clean;
    }
    reconcileRouteState();
  });
}

function attachFullscreenListener() {
  const handler = () => {
    if (extensionEnabled) patchSelectedVideos();
  };
  document.addEventListener("fullscreenchange", handler);
  document.addEventListener("webkitfullscreenchange", handler);
}

function attachMuteSyncListeners() {
  document.addEventListener(
    "volumechange",
    (e) => {
      if (!extensionEnabled) return;
      const video = e.target;
      if (
        !(video instanceof HTMLVideoElement) ||
        !video.hasAttribute(ACTIVE_ATTR) ||
        window.__INSTACONTROLS_APPLYING_MUTE__
      ) {
        return;
      }
      const ctx = getVideoContext(video);
      if (!e.isTrusted) {
        if (ctx === "story-viewer") {
          syncStoryAudio(video, getEffectiveMutePref());
        } else {
          syncMuteOnVideo(video);
        }
        return;
      }
      persistFeedMuted(video.muted);
      if (ctx === "story-viewer") syncStoryAudio(video, video.muted);
    },
    true
  );

  document.addEventListener(
    "seeked",
    (e) => {
      if (!extensionEnabled || location.pathname !== "/") return;
      const video = e.target;
      if (video instanceof HTMLVideoElement && video.hasAttribute(ACTIVE_ATTR)) {
        syncMuteOnVideo(video);
      }
    },
    true
  );
}

function attachInstagramAudioButtonListener() {
  document.addEventListener(
    "click",
    (e) => {
      if (!extensionEnabled || !e.isTrusted) return;
      const target = e.target;
      if (!(target instanceof Element)) return;
      const audioBtn =
        target.closest('[aria-label="Toggle audio"]') ??
        (() => {
          const btn = target.closest('[role="button"]');
          return btn &&
            btn.querySelector('[aria-label="Audio is muted"], [aria-label="Audio is playing"]')
            ? btn
            : null;
        })();
      if (!audioBtn) return;

      const scope =
        audioBtn.closest("section") ??
        audioBtn.closest("article") ??
        document.documentElement;
      const scopeVideos = Array.from(scope.querySelectorAll("video"));
      const targetVideo =
        pickPrimaryVideo(scopeVideos) ??
        pickLargestVisibleVideo(scopeVideos) ??
        pickPrimaryVideo(Array.from(document.querySelectorAll("video")));
      if (targetVideo) persistFeedMuted(!targetVideo.muted);
    },
    true
  );
}

function pickLargestVisibleVideo(videos) {
  let best = null;
  let maxArea = 0;
  for (const v of videos) {
    if (!v.isConnected) continue;
    const area = getVisibleArea(v.getBoundingClientRect());
    if (area > maxArea) {
      maxArea = area;
      best = v;
    }
  }
  return best;
}

function attachPlaybackPersistenceListeners() {
  document.addEventListener(
    "emptied",
    (e) => {
      const video = e.target;
      if (!(video instanceof HTMLVideoElement) || !video.hasAttribute(ACTIVE_ATTR)) return;
      internalSpeedChanges.add(video);
      internalVolumeChanges.add(video);
      manualSlowSpeedVideos.delete(video);
      enforcedVolumeMap.delete(video);
      lastObservedVolumeMap.delete(video);
      video.addEventListener(
        "canplay",
        () => {
          internalSpeedChanges.delete(video);
          internalVolumeChanges.delete(video);
          lastObservedVolumeMap.set(video, video.volume);
          enforceSessionVolumeIfNeeded(video);
          if (!video.hasAttribute(ACTIVE_ATTR) || !extensionEnabled) return;
          if (activeFeatures.speed !== false && !manualSlowSpeedVideos.has(video)) {
            const targetRate = readSpeedPref();
            if (Math.abs(video.playbackRate - targetRate) > 0.001) {
              applyPlaybackRate(video, targetRate);
            }
          }
          if (activeFeatures.volume !== false) {
            const targetVol = readVolumePref();
            if (targetVol !== null && Math.abs(video.volume - targetVol) > 0.001) {
              applyVolumeInternally(video, targetVol);
            }
          }
        },
        { once: true }
      );
    },
    true
  );

  document.addEventListener(
    "ratechange",
    (e) => {
      if (!extensionEnabled || activeFeatures.speed === false) return;
      const video = e.target;
      if (
        !(video instanceof HTMLVideoElement) ||
        !video.hasAttribute(ACTIVE_ATTR) ||
        !video.isConnected ||
        internalSpeedChanges.has(video) ||
        (video.playbackRate === 1 && !canAcceptRateChange(video))
      ) {
        return;
      }
      if (video.playbackRate < 1) {
        manualSlowSpeedVideos.add(video);
        return;
      }
      manualSlowSpeedVideos.delete(video);
      writeSpeedPref(video.playbackRate);
    },
    true
  );

  document.addEventListener(
    "timeupdate",
    (e) => {
      if (!extensionEnabled) return;
      const video = e.target;
      if (!(video instanceof HTMLVideoElement) || !video.hasAttribute(ACTIVE_ATTR)) return;
      if (activeFeatures.speed !== false && !manualSlowSpeedVideos.has(video)) {
        const targetRate = readSpeedPref();
        if (Math.abs(video.playbackRate - targetRate) > 0.001) {
          applyPlaybackRate(video, targetRate);
        }
      }
      if (activeFeatures.volume !== false) {
        const targetVol = readVolumePref();
        if (targetVol !== null && Math.abs(video.volume - targetVol) > 0.001) {
          applyVolumeInternally(video, targetVol);
        }
      }
    },
    true
  );
}

function attachVolumeMemoryListeners() {
  installVolumeHook();
  document.addEventListener(
    "volumechange",
    (e) => {
      const video = e.target;
      if (
        !(video instanceof HTMLVideoElement) ||
        !video.hasAttribute(ACTIVE_ATTR) ||
        !video.isConnected
      ) {
        return;
      }
      const siteVol = siteVolumeWritesMap.get(video);
      if (siteVol !== undefined) siteVolumeWritesMap.delete(video);
      const isSiteEcho = siteVol !== undefined && Math.abs(siteVol - video.volume) < 0.001;
      const prevVol = lastObservedVolumeMap.get(video);
      lastObservedVolumeMap.set(video, video.volume);

      if (
        didUserChangeVolume(
          video,
          video.volume,
          prevVol,
          e.isTrusted,
          isSiteEcho || isSettingVolumeInternally,
          extensionEnabled
        )
      ) {
        enforcedVolumeMap.set(video, video.volume);
        if (shouldEnforceSessionVolume() && !internalVolumeChanges.has(video)) {
          sessionLockedVolume = video.volume;
        }
      }

      if (!extensionEnabled || activeFeatures.volume === false) return;
      if (
        internalVolumeChanges.has(video) ||
        (prevVol !== undefined && Math.abs(prevVol - video.volume) < 0.001) ||
        isSiteEcho
      ) {
        return;
      }
      writeVolumePref(video.volume);
    },
    true
  );
}

function attachMenuHotkeyListeners() {
  document.addEventListener(EVENT_RESTORE_HANDLE, () => {
    if (extensionEnabled) restoreFeatureHandle(activeFeatures);
  });
  document.addEventListener(
    "keydown",
    (e) => {
      if (!extensionEnabled) return;
      if (isTypingTarget(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === "?") {
        e.stopPropagation();
        toggleFeatureMenu(activeFeatures);
      }
    },
    true
  );
}

function attachPlaybackShortcutListeners() {
  document.addEventListener(
    "keydown",
    (e) => {
      if (!extensionEnabled || isTypingTarget(e.target)) return;
      const key = e.key.toLowerCase();
      const isShortcut = key === "a" || key === "s" || key === "d" || key === "m" || key === "f";
      const isLoopKey = key === "[" || key === "]" || key === "\\";
      if (!isShortcut && !isLoopKey) return;

      const video = getPrimaryPatchedVideo();
      if (!video) return;

      if (isShortcut && activeFeatures.shortcuts !== false) {
        e.stopPropagation();
        if (key === "a") {
          video.currentTime = Math.max(0, video.currentTime - 5);
        } else if (key === "s") {
          if (video.paused) {
            video.play().catch(() => {});
          } else {
            video.pause();
          }
        } else if (key === "d") {
          video.currentTime = Math.min(video.duration || Infinity, video.currentTime + 5);
        } else if (key === "m") {
          const nextMuted = !video.muted;
          persistFeedMuted(nextMuted);
          syncMuteOnVideo(video);
          if (getVideoContext(video) === "story-viewer") {
            syncStoryAudio(video, nextMuted);
          }
        } else if (key === "f") {
          if (document.fullscreenElement) {
            document.exitFullscreen().catch(() => {});
          } else {
            video.requestFullscreen().catch(() => {});
          }
        }
      }

      if (isLoopKey && activeFeatures.loop !== false) {
        e.stopPropagation();
        if (key === "\\") {
          clearLoop();
          return;
        }
        if (key === "[") {
          loopStartSec = video.currentTime;
          loopVideoRef = new WeakRef(video);
          if (loopEndSec !== null && loopEndSec <= loopStartSec) loopEndSec = null;
        } else {
          loopEndSec = video.currentTime;
          loopVideoRef = new WeakRef(video);
          if (loopStartSec !== null && loopEndSec <= loopStartSec) loopStartSec = null;
        }
        renderLoopMarkers();
      }
    },
    true
  );
}

function dispatchSyntheticClick(el) {
  const rect = el.getBoundingClientRect();
  const opts = {
    bubbles: true,
    cancelable: true,
    view: window,
    clientX: rect.left + rect.width / 2,
    clientY: rect.top + rect.height / 2
  };
  el.dispatchEvent(new PointerEvent("pointerdown", opts));
  el.dispatchEvent(new MouseEvent("mousedown", opts));
  el.dispatchEvent(new PointerEvent("pointerup", opts));
  el.dispatchEvent(new MouseEvent("mouseup", opts));
  el.dispatchEvent(new MouseEvent("click", opts));
}

function findScrollableAncestor(el) {
  let cur = el.parentElement;
  while (cur) {
    const style = getComputedStyle(cur);
    if (
      cur.scrollHeight > cur.clientHeight + 1 &&
      (style.overflowY === "auto" || style.overflowY === "scroll")
    ) {
      return cur;
    }
    cur = cur.parentElement;
  }
  return null;
}

function attachAutoScrollListeners() {
  document.addEventListener(
    "timeupdate",
    (e) => {
      if (!extensionEnabled || activeFeatures.autoScroll === false) return;
      const video = e.target;
      if (
        video instanceof HTMLVideoElement &&
        video.hasAttribute(ACTIVE_ATTR) &&
        isReelOrPostRoute(location.pathname)
      ) {
        if (video.loop) video.loop = false;
      }
    },
    true
  );

  document.addEventListener(
    "ended",
    (e) => {
      if (!extensionEnabled || activeFeatures.autoScroll === false) return;
      const video = e.target;
      if (
        !(video instanceof HTMLVideoElement) ||
        !video.hasAttribute(ACTIVE_ATTR) ||
        !isReelOrPostRoute(location.pathname)
      ) {
        return;
      }
      const scroller = findScrollableAncestor(video);
      if (scroller) {
        scroller.scrollBy({ top: scroller.clientHeight, behavior: "smooth" });
        return;
      }
      const docScroller = document.scrollingElement;
      if (docScroller && docScroller.scrollHeight > docScroller.clientHeight + 1) {
        window.scrollBy({ top: window.innerHeight, behavior: "smooth" });
        return;
      }
      const nextBtn = document.querySelector(
        '[aria-label="Navigate to next Reel"], [aria-label="Next"]'
      );
      if (!nextBtn) return;
      const clickTarget =
        nextBtn.closest("button") ?? nextBtn.closest('[role="button"]') ?? nextBtn;
      if (clickTarget instanceof HTMLElement) {
        dispatchSyntheticClick(clickTarget);
      }
    },
    true
  );
}

function attachLoopEnforcementListener() {
  document.addEventListener(
    "timeupdate",
    (e) => {
      if (
        !extensionEnabled ||
        activeFeatures.loop === false ||
        loopStartSec === null ||
        loopEndSec === null ||
        loopVideoRef === null
      ) {
        return;
      }
      const video = e.target;
      if (
        video instanceof HTMLVideoElement &&
        video === loopVideoRef.deref() &&
        video.hasAttribute(ACTIVE_ATTR) &&
        video.currentTime >= loopEndSec
      ) {
        video.currentTime = loopStartSec;
      }
    },
    true
  );
}

function cleanupObsoleteLocalStorage() {
  try {
    for (const key of OBSOLETE_LOCALSTORAGE_KEYS) {
      localStorage.removeItem(key);
    }
  } catch {}
}

// =========================================================================
// Initialization
// =========================================================================

cleanupObsoleteLocalStorage();
attachPostHoverPrefetch();
updateHdModeForRoute(location.pathname);

if (isHdPrefEnabled()) {
  const initialShortcode = extractPostShortcode(location.pathname);
  if (initialShortcode) getOrFetchPostHdInfo(initialShortcode);
}

hookSpaNavigation();
attachScrollListener();
attachToggleListener();
attachFullscreenListener();
attachMuteSyncListeners();
attachInstagramAudioButtonListener();

const playheadGuard = installPlayheadProtection(
  () => extensionEnabled && isSupportedRoute(location.pathname)
);

attachPlaybackPersistenceListeners();
attachVolumeMemoryListeners();
attachPlaybackShortcutListeners();
attachMenuHotkeyListeners();
attachAutoScrollListeners();
attachLoopEnforcementListener();

feedMuted = readStoredMutePref();
window.__INSTACONTROLS_FEED_MUTED__ = feedMuted;
syncInitialState();
