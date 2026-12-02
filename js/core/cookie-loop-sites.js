// ── cookie-loop-sites.js ─────────────────────────────────────────────────────
// (11.3.2, owner's request 2026-12-02) REMEMBERED COOKIE CLICK-LOOP SITES — the single writer of
// COOKIE_LOOP_GUARD.SITES_STORAGE_KEY (how and why: js/data/cookie-loop-guard.js). A page reports a tripped click-loop
// guard (js/workflow/cookie-clicker-routes.js handleCookieClickLoopDetected, sender-checked); the site is stored so
// both clickers hold back from the first load on later visits.
//
// Public interface:
//   rememberCookieLoopSite(hostname) — adds / refreshes the site (true when stored)
//   forgetCookieLoopSite(hostname)   — removes it (a new Cookie consent clicker pick for the site = a fresh start)
//   grantSessionClick(hostname)      — (11.3.2) true the FIRST time per browser session for a remembered site (its
//                                      saved rule may click once), false after; false for a site not remembered
//   getRememberedLoopHosts()         — (11.3.2) Set of the current, unexpired sites: a saved clicker rule that loops
//                                      stops prevailing there (js/core/scripting-manager.js getCookieClickerRuleSites)
//
// GUARDS: input validated (plain hostname); bounded (SITES_MAX, oldest dropped) and expiring (SITE_TTL_MS, pruned on
// every write) — owner's decision 2026-12-02: a site someone added a manual rule for is one they often visit, so it
// is kept across browser sessions; every storage failure is logged and answered with false/[] — never thrown into a message route.
// ─────────────────────────────────────────────────────────────────────────────

import { localRead, localWrite, sessionRead, sessionWrite } from '../data/ext.js';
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

export async function getRememberedLoopHosts() {
    try { return new Set((await readSites()).map(e => e.host)); } catch (reason) {
        console.error(`${LOG_PREFIX}: read failed:`, reason);
        return new Set();
    }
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
        console.info(`${LOG_PREFIX}: ${host} remembered — its banner kept reloading the page: a saved rule clicks there once per browser session, Seamless surfing only hides it`);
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

export async function grantSessionClick(hostname) {
    const host = typeof hostname === 'string' ? hostname.toLowerCase() : '';
    if ( PLAIN_HOSTNAME_RE.test(host) === false ) { return false; }
    try {
        if ( (await getRememberedLoopHosts()).has(host) === false ) { return false; }
        const clicked = await sessionRead(COOKIE_LOOP_GUARD.CLICKED_SESSION_KEY);
        const list = Array.isArray(clicked) ? clicked.filter(h => typeof h === 'string') : [];
        if ( list.includes(host) ) { return false; }
        // bounded like the remembered list itself (a session cannot click more sites than are remembered)
        await sessionWrite(COOKIE_LOOP_GUARD.CLICKED_SESSION_KEY, [ ...list, host ].slice(-COOKIE_LOOP_GUARD.SITES_MAX));
        return true;
    } catch (reason) {
        console.error(`${LOG_PREFIX}: cannot grant the session click for ${host}:`, reason);
        return false;
    }
}
