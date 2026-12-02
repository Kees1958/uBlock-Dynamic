// ── cmp-learned-blocks.js ────────────────────────────────────────────────────
// (11.3.1, owner's decision 2026-12-01) Learned per-site cookie banner blocks. While Seamless surfing DECLINES cookie
// banners, the CMP loader blocks (js/data/cmp-loader-blocks.js, session rules of js/core/cmp-loader-block-manager.js)
// stop a known CMP's script on every site. Session rules end with the session; this module turns each block that
// actually happened into a lasting, visible rule for THAT site: a DNR tracking filter rule (matrix override, 3P-code
// block) labelled "Cookie banner block" in Manage custom rules, where the user can see and delete it.
//
// When a rule is saved (all must hold):
//   - Chrome reports the script load failed with ERR_BLOCKED_BY_CLIENT (webRequest.onErrorOccurred);
//   - its URL matches a CMP_LOADER_BLOCKS entry, and that entry's session rule is present and does not exempt the
//     site — i.e. Seamless surfing is in DECLINE mode right now and it was our block (owner: "only in decline mode");
//   - the CMP's domain is third-party to the site (a first-party copy such as cmp.vg.no cannot be a matrix rule);
//   - the (site, domain) pair has no override yet (the user's own choice always wins — matrix-block-rules.js).
//
// Public interface:
//   registerCmpLearnedBlocks() — attaches the one listener; called once at service-worker top level (background.js) so
//                                Chrome can wake the worker for it. Idempotent.
//   cmpLoaderBlockFor(url)     — exported for tools/test-cmp-learned-blocks.mjs: the matching entry and its index, or null.
//   handleBlockedScript(details) — the listener body (exported for the same test).
//
// GUARDS
//   init    — the listener is attached once (hasListener check); the filter is scripts only;
//   clear   — learnedThisLife remembers pairs already handled this worker life, so a page reloading the same blocked
//             script makes no storage read/write; bounded by LEARNED_PAIRS_MAX (cleared when full) and released with
//             the service worker;
//   failure — every failure is logged with context and never thrown into Chrome's event dispatch.
// ─────────────────────────────────────────────────────────────────────────────

import { browser } from '../data/ext.js';
import { dnr } from '../data/ext-compat.js';
import { CMP_LOADER_BLOCKS } from '../data/cmp-loader-blocks.js';
import { CMP_LOADER_BLOCK_RULES_BASE_ID } from './dnr-budgets.js';
import { etldPlusOne } from './matrix-classifier.js';
import { learnCookieBannerBlock } from './matrix-block-rules.js';

// ── Declared constants ────────────────────────────────────────────────────────
const LEARN_CONFIG = Object.freeze({
    BLOCKED_ERROR:   'net::ERR_BLOCKED_BY_CLIENT',            // Chrome's error for a request an extension blocked
    REQUEST_FILTER:  Object.freeze({ urls: Object.freeze([ '<all_urls>' ]), types: Object.freeze([ 'script' ]) }),
    WEB_PROTOCOLS:   Object.freeze([ 'http:', 'https:' ]),
    HOST_PREFIX:     '||',                                    // urlFilter shape '||host^' (host and its subdomains)
    PATH_PREFIX:     '/',                                     // urlFilter shape '/path^'  (path anywhere in the URL)
    SEPARATOR:       '^',                                     // DNR separator at the end of both shapes
    SEPARATOR_CHARS: '/?:&=#',                                // what may follow a '/path^' match (or end of URL)
    LEARNED_PAIRS_MAX: 500,                                   // bound of learnedThisLife (one entry per site+domain)
    LOG_PREFIX:      '[uBlock-Dynamic] cmp-learned-blocks',
});

// (site::domain) pairs already handled this service-worker life — see GUARDS. Released with the worker.
const learnedThisLife = new Set();

// ── URL matching: the two urlFilter shapes CMP_LOADER_BLOCKS uses ─────────────
function matchesUrlFilter(urlFilter, url) {
    const C = LEARN_CONFIG;
    if ( typeof urlFilter !== 'string' || urlFilter === '' ) { return false; }
    // (11.3.2) '||host/path' with '*' wildcards (Ketch, Transcend, iubenda): host + path matched as one pattern.
    if ( urlFilter.startsWith(C.HOST_PREFIX) && urlFilter.endsWith(C.SEPARATOR) === false ) {
        return hostPathPatternOf(urlFilter).test(`${url.hostname}${url.pathname}`);
    }
    if ( urlFilter.endsWith(C.SEPARATOR) === false ) { return false; }
    const body = urlFilter.slice(0, -C.SEPARATOR.length);
    if ( urlFilter.startsWith(C.HOST_PREFIX) ) {
        const host = body.slice(C.HOST_PREFIX.length);
        return url.hostname === host || url.hostname.endsWith(`.${host}`);
    }
    if ( urlFilter.startsWith(C.PATH_PREFIX) ) {
        const rest = `${url.pathname}${url.search}`;
        const at = rest.indexOf(body);
        if ( at === -1 ) { return false; }
        const next = rest.charAt(at + body.length);
        return next === '' || C.SEPARATOR_CHARS.includes(next);
    }
    return false;   // an unknown shape — see the note in js/data/cmp-loader-blocks.js
}

// '||host/a*/b.js' → /^(?:[^/]*\.)?host\/a.*\/b\.js/ — compiled once per pattern (a handful, fixed at build time).
const hostPathPatterns = new Map();
function hostPathPatternOf(urlFilter) {
    let re = hostPathPatterns.get(urlFilter);
    if ( re === undefined ) {
        const body = urlFilter.slice(LEARN_CONFIG.HOST_PREFIX.length)
            .split('*').map(part => part.replace(/[.+?^${}()|[\]\\/]/g, '\\$&')).join('.*');
        re = new RegExp(`^(?:[^/]*\\.)?${body}`);
        hostPathPatterns.set(urlFilter, re);
    }
    return re;
}

export function cmpLoaderBlockFor(urlString) {
    let url;
    try { url = new URL(urlString); } catch { return null; }
    if ( LEARN_CONFIG.WEB_PROTOCOLS.includes(url.protocol) === false ) { return null; }
    const index = CMP_LOADER_BLOCKS.findIndex(entry => matchesUrlFilter(entry.urlFilter, url));
    return index === -1 ? null : { entry: CMP_LOADER_BLOCKS[index], index };
}

// Is the session rule of this entry present (decline mode on) and does it apply on this site?
async function isOurBlockActiveOn(index, site) {
    const id = CMP_LOADER_BLOCK_RULES_BASE_ID + index;
    const rule = (await dnr.getSessionRules()).find(r => r.id === id);
    if ( rule === undefined ) { return false; }
    const exempt = rule.condition?.excludedInitiatorDomains ?? [];
    return exempt.some(h => site === h || site.endsWith(`.${h}`) || h.endsWith(`.${site}`)) === false;
}

function rememberPair(key) {
    if ( learnedThisLife.size >= LEARN_CONFIG.LEARNED_PAIRS_MAX ) { learnedThisLife.clear(); }   // bound
    learnedThisLife.add(key);
}

export async function handleBlockedScript(details) {
    const C = LEARN_CONFIG;
    if ( details?.error !== C.BLOCKED_ERROR || typeof details.initiator !== 'string' ) { return false; }
    const match = cmpLoaderBlockFor(details.url);
    if ( match === null ) { return false; }
    let initiatorProtocol;
    try { initiatorProtocol = new URL(details.initiator).protocol; } catch { return false; }
    if ( C.WEB_PROTOCOLS.includes(initiatorProtocol) === false ) { return false; }
    const site = etldPlusOne(details.initiator);
    const domain = etldPlusOne(details.url);
    if ( site === '' || domain === '' || site === domain ) { return false; }   // first-party copy: not a matrix rule
    const key = `${site}::${domain}`;
    if ( learnedThisLife.has(key) ) { return false; }
    if ( await isOurBlockActiveOn(match.index, site) === false ) { return false; }   // not decline mode / not our block
    rememberPair(key);
    return learnCookieBannerBlock(site, domain, match.entry.cmp);
}

function onErrorOccurred(details) {
    handleBlockedScript(details).catch(reason => {
        console.error(`${LEARN_CONFIG.LOG_PREFIX}: cannot save the cookie banner block for ${details?.url}:`, reason);
    });
}

export function registerCmpLearnedBlocks() {
    const event = browser.webRequest?.onErrorOccurred;
    if ( event === undefined ) {
        console.warn(`${LEARN_CONFIG.LOG_PREFIX}: webRequest.onErrorOccurred unavailable — no learned blocks`);
        return;
    }
    if ( event.hasListener(onErrorOccurred) ) { return; }
    event.addListener(onErrorOccurred, {
        urls: [ ...LEARN_CONFIG.REQUEST_FILTER.urls ],
        types: [ ...LEARN_CONFIG.REQUEST_FILTER.types ],
    });
}
