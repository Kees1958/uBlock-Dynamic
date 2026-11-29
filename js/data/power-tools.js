// ── power-tools.js ───────────────────────────────────────────────────────────
// (11.0.0, owner's decision 2026-11-19) "I am an advanced user (unhide power tools)" — the ONE place that says which
// tools are power tools and whether they are shown. Like uBlock Origin's old "I am an advanced user": ON for every
// existing user (their saved settings predate the key — js/data/config.js), OFF for a new install.
// When OFF, the power tools are hidden — NOT switched off: rules made with them keep working.
// (11.1.8, owner's redesign 2026-11-29) The popup menu shows three lines for everyone — the Seamless surfing line
// (clickable, it names the chosen option), the Ad leftover cleaner and the Settings dashboard — plus, for an advanced
// user, a "Show power tools" / "Hide power tools" line. That line opens and closes the power-tool lines and remembers
// its state (POWER_TOOLS_EXPANDED_SETTING_KEY). The power tools are the Cosmetic element picker, the Cookie consent
// clicker, the DNR tracking filter and the Fingerprint inspector (the picker and the clicker were "always" tools until
// 11.1.8). "Pause filtering…" was removed in 11.1.8.
//   context menu  — the four power tools appear only while "I am an advanced user" is on (no show/hide there);
//                   the Ad leftover cleaner is always there.
// The dashboard always shows every tab (owner 2026-11-19, second pass — its hiding was removed).
// Switching it OFF also sets Seamless surfing to "accept, else decline" (owner's decision; js/workflow/security-routes.js).
// Every popup tool line and context-menu item must be classified here (tools/test-power-tools.mjs).
//
// Public interface:
//   POWER_TOOLS_SETTING_KEY            — the securityConfig key "I am an advanced user" (boolean)
//   POWER_TOOLS_EXPANDED_SETTING_KEY   — (11.1.8) the securityConfig key: the popup's power tools are opened (boolean)
//   POPUP_TOOL_IDS                     — { power: [...], always: [...] } popup menu-line element ids
//   POPUP_POWER_TOOLS_TOGGLE_ID        — (11.1.8) the "Show / Hide power tools" line's element id
//   POWER_TOOLS_TOGGLE_LABELS          — (11.1.8) its two labels, by state
//   CONTEXT_MENU_TOOL_IDS              — { power: [...], always: [...] } right-click menu item ids
//   arePowerToolsShown(config)         — securityConfig -> boolean: "I am an advanced user" is on
//   arePowerToolsExpanded(config)      — (11.1.8) securityConfig -> boolean: advanced AND the popup's power tools opened
//
// Pure data + pure functions: nothing to initialise, clear or release.
// ─────────────────────────────────────────────────────────────────────────────

export const POWER_TOOLS_SETTING_KEY = 'advancedUser';
// (11.1.8) Remembered state of the popup's "Show / Hide power tools" line. Default false (js/data/config.js).
export const POWER_TOOLS_EXPANDED_SETTING_KEY = 'powerToolsExpanded';

export const POPUP_TOOL_IDS = Object.freeze({
    power:  Object.freeze([ 'gotoPicker', 'gotoCookieClicker', 'gotoMatrixPanel', 'gotoPrivacyInspector' ]),
    always: Object.freeze([ 'gotoWorryFree', 'gotoAdCleaner', 'gotoSettingsDashboard' ]),
});

// (11.1.8) The line that opens and closes the power tools — shown only to an advanced user.
export const POPUP_POWER_TOOLS_TOGGLE_ID = 'gotoPowerToolsToggle';
export const POWER_TOOLS_TOGGLE_LABELS = Object.freeze({
    show: 'Show power tools',   // the power tools are closed
    hide: 'Hide power tools',   // the power tools are open
});

// Must equal js/workflow/background.js CONTEXT_MENU_IDS values (proven by tools/test-power-tools.mjs).
export const CONTEXT_MENU_TOOL_IDS = Object.freeze({
    power:  Object.freeze([
        'uBolStrippedDynamic.cosmeticElementPicker',
        'uBolStrippedDynamic.cookieConsentClicker',
        'uBolStrippedDynamic.dynamicDnrFiltering',
        'uBolStrippedDynamic.privacyInspector',
    ]),
    always: Object.freeze([
        'uBolStrippedDynamic.adLeftoverCleaner',
    ]),
});

export function arePowerToolsShown(config) {
    return config?.[POWER_TOOLS_SETTING_KEY] === true;
}

export function arePowerToolsExpanded(config) {
    return arePowerToolsShown(config) && config?.[POWER_TOOLS_EXPANDED_SETTING_KEY] === true;
}
