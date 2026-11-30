// ── browser-handled-signals.js ───────────────────────────────────────────────
// (11.2.2, owner's request 2026-11-30) The Fingerprint inspector is browser-agnostic: some browsers already protect
// certain fingerprinting signals themselves. A switch in the inspector ("Hide what <browser> already protects") hides
// those rows, so the list shows only what is left to act on. One table per browser, declared ONCE here.
// (11.2.2, owner's follow-up) The choice lives in the Options tab, power tools section. (11.3.0, owner's request) The row
// is ALWAYS shown, worded "Exclude fingerprinting signals in Inspector which Brave already covers": on the owner's Brave the
// 11.2.2 detection said "not Brave", so the row never appeared. Untouched, it follows detection; once ticked or unticked,
// the person's choice wins (resolveSkipBrowserKey). When it applies, the inspector's probe does not even hook those
// APIs: js/core/privacy-inspector.js registers the generated skip file (PROBE_SKIP_FILES, written by
// tools/build/probe-skip.mjs from probeSkipSource()) just before the probe, in the page world. The skip file hands the
// probe its list through PROBE_SKIP_GLOBAL, which the probe reads and deletes at once, before any page script runs.
//
// Brave (standard fingerprinting protection, on by default): only signals Brave's own documentation names as
// protected — its wiki "Fingerprinting Protections" (issues: canvas #9186, Web Audio #9187, WebGL #9188, WebGL2 #9189,
// WebGL extensions #15882, plugins #9435/#10597, hardware concurrency #10808) and privacy update 38 (WebGL vendor /
// renderer replaced by one generic value, Brave 1.93). Anything not on that list stays visible (deviceMemory,
// battery, WebRTC, timezone, clipboard, beacons, tracking elements). Brave can be set to "off" per site — no API tells
// an extension, so the setting is the person's statement.
//
// Public interface:
//   BROWSER_HANDLED_SIGNALS              — { <browser key>: { label, categories, apis } }
//   isHandledByBrowser(browserKey, entry) — pure: does that browser already protect this inspector entry
//   browserKeyFromBrands(nav)            — sync: 'brave' or null from navigator.userAgentData.brands — worker AND page
//                                          (one detection for both, so the row shows what the worker will do)
//   OMIT_BROWSER_SIGNALS_SETTING_KEY     — the Options-tab setting (securityConfig): null = follow detection (default),
//                                          true / false = the person's own choice
//   OPTION_BROWSER_KEY                   — the browser the Options row names (the only one in the table today)
//   resolveSkipBrowserKey(choice, detectedKey) — pure: whose protected signals the probe skips, or null
//   PROBE_SKIP_GLOBAL, PROBE_SKIP_FILES  — the hand-over to the probe, per browser
//   probeSkipSource(browserKey)          — pure: the generated skip file's text (null for an unknown browser)
//
// Pure data + pure functions: nothing to initialise, clear or release.
// ─────────────────────────────────────────────────────────────────────────────

export const BROWSER_HANDLED_SIGNALS = Object.freeze({
    brave: Object.freeze({
        label: 'Brave',
        // Whole inspector categories (privacy/privacy-inspector.js CATEGORY keys) Brave protects.
        // (11.3.0) + 'webgpu': since Brave 1.93 the WebGPU adapter descriptors (vendor, architecture, device) are emptied
        // (Brave privacy update 38) — what uBD's WebGPU fake does.
        categories: Object.freeze([ 'canvas', 'webgl', 'webgl-fingerprint', 'audio', 'navigator-plugins', 'webgpu' ]),
        // Categories that mix protected and unprotected APIs: only these APIs (entry.api) are Brave's.
        apis: Object.freeze({ 'legit-signals': Object.freeze([ 'hardwareConcurrency' ]) }),
    }),
});

// (11.3.0) Replaces 11.2.2's 'leaveSignalsToBrowser': that key was saved as true for everyone (Chrome users too) by
// its default, so a stored value was never a choice. The old key is unknown now and dropped on load (config.js).
export const OMIT_BROWSER_SIGNALS_SETTING_KEY = 'omitBrowserSignals';
// Follow detection — the default, until the person ticks or unticks the row.
export const OMIT_BROWSER_SIGNALS_FOLLOW_DETECTION = null;
// The browser the always-visible Options row names and, when ticked, whose protected signals are skipped.
export const OPTION_BROWSER_KEY = 'brave';
// Page-world global the skip file sets and privacy/privacy-probe.js reads and deletes at once (MIRRORED there).
export const PROBE_SKIP_GLOBAL = '__usd_probe_skip_5b2e91';
export const PROBE_SKIP_FILES = Object.freeze({ brave: '/js/generated/probe-skip-brave.js' });

export function probeSkipSource(browserKey) {
    if ( typeof browserKey !== 'string' || Object.hasOwn(BROWSER_HANDLED_SIGNALS, browserKey) === false ) { return null; }
    const { categories, apis } = BROWSER_HANDLED_SIGNALS[browserKey];
    const data = JSON.stringify({ categories, apis });
    return [
        `// GENERATED by tools/build/probe-skip.mjs from js/data/browser-handled-signals.js — do not edit.`,
        `// Fingerprint inspector, page world, runs just before privacy/privacy-probe.js: the signals ${BROWSER_HANDLED_SIGNALS[browserKey].label}`,
        `// protects itself, which the probe then does not hook. The probe reads and deletes the global at once.`,
        `'use strict';`,
        `Object.defineProperty(window, '${PROBE_SKIP_GLOBAL}', { value: ${data}, configurable: true });`,
        '',
    ].join('\n');
}

/** @public the rule privacy/privacy-probe.js isSkipped() mirrors (a page-world script cannot import); proven equal by tools/test-browser-handled-signals.mjs */
export function isHandledByBrowser(browserKey, entry) {
    const table = typeof browserKey === 'string' && Object.hasOwn(BROWSER_HANDLED_SIGNALS, browserKey)
        ? BROWSER_HANDLED_SIGNALS[browserKey] : null;
    if ( table === null || entry === null || typeof entry !== 'object' ) { return false; }
    if ( table.categories.includes(entry.category) ) { return true; }
    const apis = Object.hasOwn(table.apis, entry.category) ? table.apis[entry.category] : null;
    return apis !== null && apis.includes(entry.api);
}

// Brave's user agent is Chrome's, so the UA string is never used. The "Brave" brand Brave puts in
// navigator.userAgentData.brands (its client hints) is read in the worker and the dashboard alike. (11.3.0) The page-only
// navigator.brave.isBrave() check is gone: it could make the row say "on" while the worker, which has no navigator.brave,
// skipped nothing. When the brand is missing the person ticks the row themselves.
// GUARD: any failure means "not detected" — an untouched row is then off and nothing is skipped.
const BRAND_TO_BROWSER_KEY = Object.freeze({ Brave: 'brave' });
export function browserKeyFromBrands(nav) {
    try {
        for ( const { brand } of nav?.userAgentData?.brands ?? [] ) {
            if ( Object.hasOwn(BRAND_TO_BROWSER_KEY, brand) ) { return BRAND_TO_BROWSER_KEY[brand]; }
        }
    } catch { /* benign: unreadable brands = not detected; an untouched row is then off and nothing is skipped */ }
    return null;
}

// Whose protected signals the probe skips: false -> none; true -> OPTION_BROWSER_KEY (the person says so, whatever the
// detection); anything else (null, never chosen) -> what was detected. Pure.
export function resolveSkipBrowserKey(choice, detectedKey) {
    if ( choice === false ) { return null; }
    if ( choice === true ) { return OPTION_BROWSER_KEY; }
    return typeof detectedKey === 'string' && Object.hasOwn(BROWSER_HANDLED_SIGNALS, detectedKey) ? detectedKey : null;
}
