// ── cookie-loop-guard.js ─────────────────────────────────────────────────────
// (11.3.1, owner's decisions 2026-12-01) The click-loop guard of every automatic cookie-banner click: a click that
// brings the same page back with the banner again (malwaretips.com: XenForo's "Accept all cookies" link, reloaded
// every ~0.7 s) must not repeat for ever. The one place its numbers and names are declared:
//   - js/scripting/cookie-clicker-click.js (saved Cookie consent clicker rules) MIRRORS them — a content script cannot
//     import; tools/test-cookie-loop-guard.mjs proves the copies equal;
//   - tools/build-autodeny-bundle.mjs inlines them into the Seamless surfing bundles (accept / smart / decline).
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
});
