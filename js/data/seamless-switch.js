// ── seamless-switch.js ───────────────────────────────────────────────────────
// (11.0.0, owner's decisions 2026-11-19) Seamless surfing is ALWAYS on — the "Enable Seamless surfing on startup"
// option is removed. It starts on install, on update and at EVERY browser start. The Seamless surfing prompt's fourth
// choice "Off" turns it off for the current browser session only ((11.5.0) for every user; advanced users only before).
// The next browser start switches it back on (js/workflow/background.js onStartup); so does picking a mode in the prompt.
//
// Public interface:
//   SEAMLESS_ENABLED_SETTING_KEY   — securityConfig key (boolean, default true; js/data/config.js)
//   SEAMLESS_OFF_ACTION            — the prompt's "off" choice value (js/scripting/worry-free-picker.js keeps a copy,
//                                    proven equal by tools/test-seamless-always-on.mjs)
//   isSeamlessSurfingEnabled(config) — anything but an explicit false reads as ON
//
// Pure data + one pure function: nothing to initialise, clear or release.
// ─────────────────────────────────────────────────────────────────────────────

export const SEAMLESS_ENABLED_SETTING_KEY = 'seamlessSurfingEnabled';
export const SEAMLESS_OFF_ACTION = 'off';

export function isSeamlessSurfingEnabled(config) {
    return config?.[SEAMLESS_ENABLED_SETTING_KEY] !== false;
}
