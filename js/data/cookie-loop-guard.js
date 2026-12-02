// ── cookie-loop-guard.js ─────────────────────────────────────────────────────
// (11.3.1, owner's decisions 2026-12-01) The click-loop guard of every automatic cookie-banner click: a click that
// brings the same page back with the banner again (malwaretips.com: XenForo's "Accept all cookies" link, reloaded
// every ~0.7 s) must not repeat for ever. The one place its numbers and names are declared:
//   - js/scripting/cookie-clicker-click.js (saved Cookie consent clicker rules) MIRRORS them — a content script cannot
//     import; tools/test-cookie-loop-guard.mjs proves the copies equal;
//   - tools/build-autodeny-bundle.mjs inlines them into the Seamless surfing bundles (accept / smart / decline);
//   - js/scripting/cookie-clicker-precedence.js MIRRORS the remembered-sites names (11.3.2, same proof);
//   - js/core/cookie-loop-sites.js keeps the remembered sites (service worker).
//
// How it counts (both users, same rule): a load that clicked stores { count, lastClickAt } in sessionStorage (per tab
// and site, never sent to the website, gone with the tab). The next load of that page counts as "brought back by that
// click" when it started (performance.timeOrigin) within COOKIE_LOOP_NAV_MS of the click; any other load starts again
// at 0. After COOKIE_LOOP_MAX_LOADS such loads in a row, the next load does not click: a saved rule leaves the banner
// for the user, Seamless surfing only hides it.
//
// Pure data: no imports, no state — nothing to initialise, clear or release.
// ─────────────────────────────────────────────────────────────────────────────

export const COOKIE_LOOP_GUARD = Object.freeze({
    // sessionStorage item names — separate per clicker, so a saved rule and the Seamless bundle never reset each other.
    SAVED_RULE_KEY: 'uBolCookieClickerLoopGuard',
    SEAMLESS_KEY:   'uBolSeamlessLoopGuard',
    // A load that started within this time after a click counts as brought back by it. Generous: covers a link
    // followed at once and a CMP that saves by request first, then reloads.
    NAV_MS: 5000,
    // Clicks in a row that each brought the page back; the next one is held back.
    MAX_LOADS: 3,
    // (11.3.2, owner's request 2026-12-02: "store the website to prevent flicker completely") REMEMBERED LOOP SITES.
    // A site where the guard stopped a loop is remembered, so later visits never click there at all (no first three
    // flickers): a saved rule leaves the banner to the person, Seamless surfing only hides it. Kept in
    // chrome.storage.local (SITES_STORAGE_KEY), written ONLY by the service worker (js/core/cookie-loop-sites.js) on
    // LOOP_MESSAGE from a page whose tab really is that site; read by both clickers at start.
    // Owner's decision 2026-12-02: kept across browser sessions, bounded and expiring (a site with a manual rule is
    // one the person visits often).
    SITES_STORAGE_KEY: 'cookieLoopGuard.sites',     // [ { host, at } ] — at = epoch ms when remembered
    SITES_MAX: 200,                                 // oldest dropped beyond this
    SITE_TTL_MS: 30 * 24 * 60 * 60 * 1000,          // 30 days: then the site gets a fresh try (it may have fixed it)
    LOOP_MESSAGE: 'cookieClickLoopDetected',        // page → service worker: { what, hostname } (top site)
    // (11.3.2, owner's decision 2026-12-02) On a remembered site a SAVED rule still clicks ONCE per browser session (one
    // flicker, so the site stores the answer), then holds back for the rest of the session. The service worker grants
    // that one click (storage.session: cleared when the browser closes, page scripts cannot read it).
    CLICK_ONCE_MESSAGE: 'cookieLoopSiteClickOnce',  // page → service worker: { what, hostname } → { allow }
    CLICKED_SESSION_KEY: 'cookieLoopGuard.clickedThisSession',   // storage.session: [ host ]
    // Page-side signals between the isolated precedence script and the MAIN-world Seamless bundle (no messaging there):
    HOLD_ATTR: 'data-ubol-cookie-loop-hold',        // set by the precedence script: this site is remembered — hide only
    TRIPPED_ATTR: 'data-ubol-cookie-loop-tripped',  // set by the bundle when its guard trips — the precedence script reports it
    REPORT_WATCH_MS: 30_000,                        // how long the precedence script listens for TRIPPED_ATTR (then released)
});
