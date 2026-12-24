export const APP_NAME = "Reel-Sync";
export const APP_TAGLINE = "Enhanced playback controls for Instagram Reels, Stories, and videos.";
export const APP_VERSION = "1.0.0";

export const INSTAGRAM_ORIGIN = "https://www.instagram.com";
export const INSTAGRAM_MATCH = "https://www.instagram.com/*";

// Chrome local storage keys
export const STORAGE_ENABLED_KEY = "reels_scrubber_enabled";
export const STORAGE_FEATURES_KEY = "instacontrols_features";
export const LEGACY_STORAGE_FEATURES_KEY = "reels_scrubber_pro_features";

export const OBSOLETE_STORAGE_KEYS = [
  "reels_scrubber_pro_instance_id",
  "reels_scrubber_pro_status",
  "reels_scrubber_pro_features",
  "reels_scrubber_pro_subscriber_welcome_state",
  "reels_scrubber_pro_checkout_return_until",
  "reels_scrubber_pro_preview_state",
  "reels_scrubber_telemetry_opt_out",
  "reels_scrubber_remote_config",
  "reels_scrubber_transcript_beta_enabled",
  "reels_scrubber_transcript_beta_token",
  "reels_scrubber_transcript_device_credential",
  "reels_scrubber_checkout_activation_retry",
  "reels_scrubber_update_notice_pending",
  "reels_scrubber_update_notice_shown",
  "reels_pro_enabled",
  "notify_me_for_pro"
];

// Instagram window.localStorage preference keys (preserved for seamless continuity)
export const PREF_FEED_MUTED_KEY = "reels_scrubber_feed_muted_pref";
export const PREF_SPEED_KEY = "reels_scrubber_speed_pref";
export const PREF_VOLUME_KEY = "reels_scrubber_volume_pref";
export const PREF_HD_MODE_KEY = "reels_scrubber_hd_mode";
export const PREF_MENU_LAYOUT_KEY = "reels_scrubber_feature_menu_layout";
export const PREF_HANDLE_HIDDEN_KEY = "reels_scrubber_feature_menu_handle_hidden";
export const LEGACY_PREF_MENU_POS_KEY = "reels_scrubber_feature_menu_pos";
export const LEGACY_PREF_HANDLE_POS_KEY = "reels_scrubber_feature_menu_handle_pos";

export const OBSOLETE_LOCALSTORAGE_KEYS = [
  "reels_scrubber_patched_count",
  "reels_scrubber_support_banner_dismissed",
  "reels_scrubber_support_snoozed_milestone",
  "reels_scrubber_last_failure_report_at",
  "reels_scrubber_last_card_at",
  "reels_scrubber_pro_preview_baseline",
  "reels_scrubber_pro_preview_notice_shown",
  "reels_scrubber_pro_preview_welcome_shown",
  "reels_scrubber_pro_preview_prefs_reset",
  "reels_scrubber_pro_ever_licensed",
  "reels_scrubber_pro_announce_dismissed",
  "reels_scrubber_pro_announce_impressions",
  "reels_scrubber_pro_announce_snoozed_at",
  "reels_scrubber_pro_announce_eligible_at",
  "reels_scrubber_update_notice_shown_at"
];

// Cross-world globals and custom events
export const GLOBAL_ENABLED_KEY = "__INSTACONTROLS_ENABLED__";
export const GLOBAL_FEATURES_KEY = "__INSTACONTROLS_FEATURES__";
export const EVENT_TOGGLE = "instacontrols-toggle";
export const EVENT_RESTORE_HANDLE = "instacontrols-restore-feature-handle";
export const EVENT_HANDLE_CHANGED = "instacontrols-feature-handle-changed";
export const MSG_SET_FEATURES = "__INSTACONTROLS_SET_FEATURES__";
export const MSG_SYNC_STATE = "__INSTACONTROLS_SYNC_STATE__";

// DOM IDs and attributes
export const HANDLE_ID = "instacontrols-feature-handle";
export const MENU_ID = "instacontrols-feature-menu";
export const ACTIVE_ATTR = "data-instacontrols-active";
export const PREV_STYLE_ATTR = "data-instacontrols-prev-style";
export const STYLE_TOUCHED_ATTR = "data-instacontrols-style-touched";

export const FEATURE_KEYS = ["hd", "volume", "speed", "shortcuts", "autoScroll", "loop"];

export function sanitizeFeatures(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return null;
  }
  const clean = {};
  for (const key of FEATURE_KEYS) {
    if (Object.hasOwn(input, key) && typeof input[key] === "boolean") {
      clean[key] = input[key];
    }
  }
  return clean;
}
