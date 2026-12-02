// ── cookie-loop-sites.js ─────────────────────────────────────────────────────
// (11.3.2, owner's request 2026-12-02) REMEMBERED COOKIE CLICK-LOOP SITES — the single writer of
// COOKIE_LOOP_GUARD.SITES_STORAGE_KEY (how and why: js/data/cookie-loop-guard.js). A page reports a tripped click-loop
// guard (js/workflow/cookie-clicker-routes.js handleCookieClickLoopDetected, sender-checked); the site is stored so
// both clickers hold back from the first load on later visits.
//
// Public interface:
//   rememberCookieLoopSite(hostname) — adds / refreshes the site (true when stored)
//   forgetCookieLoopSite(hostname)   — removes it (a new Cookie consent clicker pick for the site = a fresh start)
//
// GUARDS: input validated (plain hostname); bounded (SITES_MAX, oldest dropped) and expiring (SITE_TTL_MS, pruned on
// every write) — owner's decision 2026-12-02: a site someone added a manual rule for is one they often visit, so it
// is kept across browser sessions; every storage failure is logged and answered with false/[] — never thrown into a message route.
// ─────────────────────────────────────────────────────────────────────────────

import { localRead, localWrite } from '../data/ext.js';
import { COOKIE_LOOP_GUARD } from '../data/cookie-loop-guard.js';
import { PLAIN_HOSTNAME_RE } from '../util/utils.js';

const LOG_PREFIX = '[uBlock-Dynamic] cookie-loop-sites';

function isEntry(e) {
    return e !== null && typeof e === 'object' && typeof e.host === 'string' && PLAIN_HOSTNAME_RE.test(e.host)
        && typeof e.at === 'number' && Number.isFinite(e.at);
}

async function readSites(now = Date.now()) {
    const raw = await localRead(COOKIE_LOOP_GUARD.SITES_STORAGE_KEY);
    if ( Array.isArray(raw) === false ) { return []; }
    return raw.filter(e => isEntry(e) && now - e.at <= COOKIE_LOOP_GUARD.SITE_TTL_MS);
}

export async function rememberCookieLoopSite(hostname) {
    const host = typeof hostname === 'string' ? hostname.toLowerCase() : '';
    if ( PLAIN_HOSTNAME_RE.test(host) === false ) { return false; }
    try {
        const now = Date.now();
        const sites = (await readSites(now)).filter(e => e.host !== host);
        sites.push({ host, at: now });
        const kept = sites.slice(-COOKIE_LOOP_GUARD.SITES_MAX);   // bound: newest SITES_MAX
        await localWrite(COOKIE_LOOP_GUARD.SITES_STORAGE_KEY, kept);
        console.info(`${LOG_PREFIX}: ${host} remembered — cookie banners there are no longer clicked (they kept reloading the page)`);
        return true;
    } catch (reason) {
        console.error(`${LOG_PREFIX}: cannot remember ${host}:`, reason);
        return false;
    }
}

export async function forgetCookieLoopSite(hostname) {
    const host = typeof hostname === 'string' ? hostname.toLowerCase() : '';
    if ( PLAIN_HOSTNAME_RE.test(host) === false ) { return false; }
    try {
        const sites = await readSites();
        if ( sites.some(e => e.host === host) === false ) { return false; }
        await localWrite(COOKIE_LOOP_GUARD.SITES_STORAGE_KEY, sites.filter(e => e.host !== host));
        return true;
    } catch (reason) {
        console.error(`${LOG_PREFIX}: cannot forget ${host}:`, reason);
        return false;
    }
}
