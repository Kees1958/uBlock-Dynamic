// ── cookie-banner-apply.js ───────────────────────────────────────────────────
// (11.1.8) The ONE "handle the cookie banner on the page the user is on, right now" call. Moved here out of
// js/workflow/cookie-clicker-routes.js (Seamless surfing's immediate apply) so the Ad & cookie leftover cleaner
// (js/workflow/ad-cleaner-routes.js) runs the very same code — a route file never imports another route file (C15).
//
// What it does: injects one cookie-banner bundle (js/data/cookie-banner-action.js COOKIE_BANNER_BUNDLES) into every
// frame of the tab and collapses each frame's completion value — { precedence, matched: [ { name, cosmeticHide } ] }
// (see the bundle's own tail comment) — into one summary. The bundle itself also honours a Cookie consent clicker rule
// the person saved for the site (that rule wins: `precedence`), and keeps watching for a banner that arrives later.
//
// SITE-MODE GATE (ARCHITECTURE.md HARD CONSTRAINT): every imperative executeScript() call consults the per-site
// filtering mode first. The URL comes from the caller (the sender's frame URL, or the tab's URL as Chrome reports it),
// never from page content; a site with filtering OFF gets nothing injected.
//
// Public interface:
//   applyCookieBannerBundle(tabId, pageUrl, bundlePath)
//     -> { checked: false }                                       — not run (site OFF, no tab id, no scripting API, uBD's own page)
//      | { checked: true, matchedEntries, precedenceHit }         — ran; matchedEntries = the banners it handled
//      | { checked: true, error }                                 — the injection failed (logged here)
//
// State owned by this module: none. Resources: none held (the injection is awaited and done).
// ─────────────────────────────────────────────────────────────────────────────

import { browser } from '../data/ext.js';
import { getFilteringMode, MODE_NONE } from './mode-manager.js';

const LOG_PREFIX = '[uBlock-Dynamic] cookie banner apply:';
// (11.2.0 fix, owner's report 2026-11-29) The bundles are MAIN-world scripts (they call the CMPs' own page APIs, e.g.
// window.OneTrust, and read page globals such as `_sp_` to detect them) — the same world their registration uses
// (js/core/scripting-manager.js). Injected without a world they ran ISOLATED, where those APIs and globals do not exist.
const BUNDLE_WORLD = 'MAIN';
const EXTENSION_PAGE_PREFIX = 'chrome-extension://';   // address of uBD's own pages (and of any other extension's)

function hostnameOf(url) {
    try { return new URL(url).hostname; } catch { return ''; }   // benign: an unparsable URL has no hostname
}

// Every frame's result -> one list of the banners handled (each CMP name once) + whether a saved rule took over.
function summarize(perFrame) {
    const matchedEntries = [];
    const seenNames = new Set();
    let precedenceHit = false;
    for ( const frameResult of perFrame ?? [] ) {
        const r = frameResult?.result;
        if ( !r ) { continue; }
        if ( r.precedence ) { precedenceHit = true; }
        for ( const entry of r.matched ?? [] ) {
            if ( seenNames.has(entry.name) ) { continue; }
            seenNames.add(entry.name);
            matchedEntries.push(entry);
        }
    }
    return { checked: true, matchedEntries, precedenceHit };
}

export async function applyCookieBannerBundle(tabId, pageUrl, bundlePath) {
    if ( typeof tabId !== 'number' || browser.scripting === undefined ) { return { checked: false }; }
    // GUARD (11.5.0): the welcome page sends the same choice; there is no banner on uBD's own pages and Chrome refuses the injection.
    if ( (pageUrl ?? '').startsWith(EXTENSION_PAGE_PREFIX) ) { return { checked: false }; }
    const hostname = hostnameOf(pageUrl ?? '');
    const siteModeAllows = hostname === '' || await getFilteringMode(hostname) !== MODE_NONE;
    if ( siteModeAllows === false ) { return { checked: false }; }
    try {
        const perFrame = await browser.scripting.executeScript({
            files: [ bundlePath ],
            target: { tabId, allFrames: true },
            world: BUNDLE_WORLD,
        });
        return summarize(perFrame);
    } catch (reason) {
        // KEPT LOUD (8.2.5): a silent failure here was once the whole "does not work at all" report. Non-fatal.
        console.error(`${LOG_PREFIX} executeScript FAILED, tabId=`, tabId, reason);
        return { checked: true, error: String(reason?.message ?? reason) };
    }
}
