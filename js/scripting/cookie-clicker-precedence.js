/*******************************************************************************

    uBlock-Stripped-Dynamic — Cookie-clicker precedence marker for CMP frames
    Copyright (C) 2026-present Kees1958

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU General Public License for more details.

    You should have received a copy of the GNU General Public License
    along with this program.  If not, see {http://www.gnu.org/licenses/}.

    Home: https://github.com/Kees1958/uBol-stripped
*/

/******************************************************************************/
// cookie-clicker-precedence.js (10.4.9) — "Cookie consent clicker rules always prevail above Worry-free trying to
// decline cookies" (owner's decision), layer 2 of 2 (layer 1 and the full reasoning: js/core/scripting-manager.js,
// registerCookieClickerAutoDenyContentScriptsImpl()).
//
// Registered ISOLATED, allFrames, document_start — and ONLY while a "Never consent" / Worry-free auto-deny session is
// active (same lifecycle as the auto-deny bundle). In a SUBFRAME whose top-level site has a cookie-clicker rule, it sets
// the D5 precedence marker, so the auto-deny bundle (MAIN world, document_idle) stays out of that frame (a CMP frame
// such as consent.cookiebot.com, which cannot be excluded by URL). Top frames are not handled here: a rule site's own
// frames are excluded from the bundle's registration (layer 1).
//
// Ordering guard: PENDING is set synchronously first and removed only after the marker decision, so the bundle can
// never act in the gap while the one storage read is in flight (it treats PENDING as "retry later").
//
// Resources: one storage read; PENDING always cleared in `finally`. (11.3.2) In the TOP frame only: one
// MutationObserver on <html>'s TRIPPED attribute plus one timeout, both released on the first report or after
// LOOP_REPORT_WATCH_MS, whichever comes first.
//
// (11.3.2, owner's request 2026-12-02) REMEMBERED CLICK-LOOP SITES (js/data/cookie-loop-guard.js): this script now also
// runs its storage read in the top frame. When the top site is remembered it sets LOOP_HOLD_ATTR before PENDING is
// cleared, so the Seamless bundle only hides that banner from the very first load (no flicker). And it carries the
// bundle's "guard tripped" signal (LOOP_TRIPPED_ATTR — the MAIN-world bundle cannot message the extension) to the
// service worker, which remembers the site.
/******************************************************************************/

(async function uBOL_cookieClickerPrecedence() {

// ── Config — must match the other copies exactly (content script: no shared import surface) ──────────────────────
// js/scripting/cookie-clicker-click.js PRECEDENCE_MARKER_ATTR and tools/build-autodeny-bundle.mjs.
const PRECEDENCE_MARKER_ATTR = 'data-ubol-cookie-clicker-rule';
// tools/build-autodeny-bundle.mjs PRECEDENCE_PENDING_ATTR.
const PRECEDENCE_PENDING_ATTR = 'data-ubol-cookie-clicker-pending';
// js/core/scripting-manager.js COOKIE_CLICKER_RULE_SITES_KEY (written there, read here).
const RULE_SITES_STORAGE_KEY = 'cookieClicker.ruleSites';
// (11.3.2) MIRROR of js/data/cookie-loop-guard.js COOKIE_LOOP_GUARD (tools/test-cookie-loop-guard.mjs proves them equal).
const LOOP_SITES_STORAGE_KEY = 'cookieLoopGuard.sites';
const LOOP_SITE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const LOOP_MESSAGE = 'cookieClickLoopDetected';
const LOOP_HOLD_ATTR = 'data-ubol-cookie-loop-hold';
const LOOP_TRIPPED_ATTR = 'data-ubol-cookie-loop-tripped';
const LOOP_REPORT_WATCH_MS = 30000;

const isTopFrame = window.top === window;
const root = document.documentElement;
if ( root === null ) { return; }

// Top-level site of this frame: the last ancestor origin (works inside cross-origin frames).
function topHostnameOfFrame() {
    try {
        const origins = document.location.ancestorOrigins;
        if ( origins === undefined || origins.length === 0 ) { return ''; }
        return new URL(origins[origins.length - 1]).hostname.toLowerCase();
    } catch {
        return '';
    }
}

// ── (11.0.2) GUARD: the extension was reloaded or updated under this page ─────────────────────────────────────────────
// Scripts left in an open page then lose their connection: chrome.runtime.id becomes undefined and
// chrome.runtime.sendMessage() THROWS synchronously ("Extension context invalidated."), which a .catch() cannot see —
// it surfaced on chrome://extensions as an error with no context. sendToExtension() always returns a promise: it
// resolves to undefined once the extension is gone, and rejects (never throws) on any other failure. Same pattern as
// css-specific.js cacheWrite(). Page scripts cannot import, so this block is copied word for word into every page
// script that messages the extension; tools/test-content-script-context.mjs keeps the copies identical.
function isExtensionGone() {
    try {
        return chrome.runtime?.id === undefined;
    } catch {
        return true;   // benign: no runtime at all means the same — the extension is gone
    }
}
function sendToExtension(msg) {
    if ( isExtensionGone() ) { return Promise.resolve(); }
    try {
        return chrome.runtime.sendMessage(msg);
    } catch (reason) {
        return Promise.reject(reason);
    }
}
// ── end GUARD ──────────────────────────────────────────────────────────────────────────────────────────────────────────

// (11.3.2) Top frame: report the bundle's tripped guard once, then release the observer and its timeout.
function watchForTrippedGuard(topHostname) {
    let observer;
    let timer;
    function release() {
        if ( observer !== undefined ) { observer.disconnect(); observer = undefined; }
        if ( timer !== undefined ) { clearTimeout(timer); timer = undefined; }
    }
    function check() {
        if ( root.hasAttribute(LOOP_TRIPPED_ATTR) === false ) { return; }
        release();
        sendToExtension({ what: LOOP_MESSAGE, hostname: topHostname }).catch(reason => {
            console.warn('[uBlock-Dynamic] Seamless surfing: could not remember the click-loop site:', reason);
        });
    }
    try {
        observer = new MutationObserver(check);
        observer.observe(root, { attributes: true, attributeFilter: [ LOOP_TRIPPED_ATTR ] });
        timer = setTimeout(release, LOOP_REPORT_WATCH_MS);
        check();
    } catch {
        release();
    }
}

try { root.setAttribute(PRECEDENCE_PENDING_ATTR, '1'); } catch { return; }   // a denied write: nothing to guard
try {
    const topHostname = isTopFrame ? location.hostname.toLowerCase() : topHostnameOfFrame();
    if ( topHostname !== '' ) {
        const bin = await chrome.storage.local.get([ RULE_SITES_STORAGE_KEY, LOOP_SITES_STORAGE_KEY ]);
        const ruleSites = bin?.[RULE_SITES_STORAGE_KEY];
        // Top frames are layer 1's job for the precedence marker (excluded by registration).
        if ( isTopFrame === false && Array.isArray(ruleSites) && ruleSites.includes(topHostname) ) {
            root.setAttribute(PRECEDENCE_MARKER_ATTR, '1');   // set BEFORE PENDING is cleared (see header)
        }
        // (11.3.2) A remembered click-loop site: the bundle only hides here (set BEFORE PENDING is cleared).
        const loopSites = bin?.[LOOP_SITES_STORAGE_KEY];
        const remembered = Array.isArray(loopSites) && loopSites.some(e =>
            e?.host === topHostname && typeof e.at === 'number' && Date.now() - e.at <= LOOP_SITE_TTL_MS);
        if ( remembered ) { root.setAttribute(LOOP_HOLD_ATTR, '1'); }
        else if ( isTopFrame ) { watchForTrippedGuard(topHostname); }
    }
} catch {
    // Benign: no marker means the generic bundle may act here — the pre-10.4.9 behaviour, never worse.
} finally {
    try { root.removeAttribute(PRECEDENCE_PENDING_ATTR); } catch { /* nothing left to release */ }
}

})();
