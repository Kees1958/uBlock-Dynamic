// ── blocked-top-load.js ──────────────────────────────────────────────────────
// The ONE decision for a top-level page load that failed with ERR_BLOCKED_BY_CLIENT (webNavigation.onErrorOccurred).
//
// Next version (owner 2026-12-09): uBD NO LONGER shows a block page of its own (was blocked/blocked.html, 10.7.2).
// Why: Chrome's Safe Browsing cancels a dangerous page with the SAME error (net::ERR_BLOCKED_BY_CLIENT — Chromium
// components/safe_browsing/content/browser/safe_browsing_navigation_throttle.cc), and so do Brave and other
// extensions. Chrome does not say who blocked the load, so uBD's page replaced Google's Safe Browsing warning. Telling
// the two apart would need a full matcher of uBD's own rules — the owner judged that worse than the problem. The
// browser's own page (Safe Browsing warning or the plain "blocked" error page) now always shows.
//
// What is left, in this order:
//   0. (11.1.6) a page whose filtering is OFF is left alone: uBD's rules cannot have blocked it;
//   1. a tab the tab-under guard (js/core/tab-under-guard.js) is sending back to its site is left alone —
//      isTabBeingSentBack() waits for the guard's decision first;
//   2. a popup tab a page opened moments ago is closed by js/core/blocked-popup-closer.js (10.7.3 behaviour).
//
// Public interface:
//   handleBlockedTopLoad(details) — webNavigation.onErrorOccurred handler body (top frame)
//
// State: none — every call decides from its own event. Resources: none held.
// ─────────────────────────────────────────────────────────────────────────────
import { isTabBeingSentBack } from './tab-under-guard.js';
import { closeIfBlockedPopup } from './blocked-popup-closer.js';
import { getFilteringMode, MODE_NONE } from './mode-manager.js';

// ── Declared constants ────────────────────────────────────────────────────────
const BLOCKED_LOAD_CONFIG = Object.freeze({
    BLOCKED_ERROR: 'net::ERR_BLOCKED_BY_CLIENT',     // the error Chrome reports for a blocked load (uBD, Safe Browsing …)
    TOP_FRAME_ID:  0,
    WEB_PROTOCOLS: Object.freeze([ 'http:', 'https:' ]),
});

function blockedHostnameOf(details) {
    const C = BLOCKED_LOAD_CONFIG;
    if ( details?.frameId !== C.TOP_FRAME_ID || !(details.tabId >= 0) || details.error !== C.BLOCKED_ERROR ) { return null; }
    try {
        const u = new URL(details.url);
        return C.WEB_PROTOCOLS.includes(u.protocol) && u.hostname !== '' ? u.hostname : null;
    } catch {
        return null;
    }
}

export async function handleBlockedTopLoad(details) {
    const hostname = blockedHostnameOf(details);
    if ( hostname === null ) { return; }
    if ( await getFilteringMode(hostname) === MODE_NONE ) { return; }   // (11.1.6) filtering off: not uBD's block
    if ( await isTabBeingSentBack(details.tabId) ) { return; }
    closeIfBlockedPopup(details);                                         // (10.7.5) a blocked popup tab is closed
}
