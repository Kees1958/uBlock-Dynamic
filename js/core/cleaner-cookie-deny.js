// ── cleaner-cookie-deny.js ───────────────────────────────────────────────────
// (11.3.10, owner's decision 2026-12-09) The Ad & cookie leftover cleaner's cookie step: DENY RULES ONLY. Until 11.3.9
// the cleaner ran the ACCEPT click bundle first. That changed the site's consent, and sites that reload on a consent
// change (CNN: "userConsentReload") reloaded the page and took the cleaner's panel with them before Apply.
// Now nothing is clicked:
//   launch — the site's own decline HIDE rules (the same cookie-notice hide shards Seamless surfing's Deny mode uses,
//            js/data/cookie-notice-sets.js) are looked up here and handed to the page script, which hides them with
//            its own CSS (so Undo shows them again) and reports "Cookie banner hidden.";
//   Apply  — those hide rules are saved for the site (custom cosmetic rules, same store as the ad leftovers), and every
//            known cookie-banner LOADER the page actually loaded (js/data/cmp-loader-blocks.js, the Deny mode block
//            rules) is saved as a per-site Matrix block labelled "cookie banner" — the same learned block Deny mode
//            saves by itself (js/core/matrix-block-rules.js learnCookieBannerBlock). The route then reloads the tab, so
//            the blocks apply at once (owner's request 2026-12-09).
// The generic cookie-notice block rules (no site of their own) are NOT saved per site: without a site they would block
// a shared host on that site as a whole.
//
// Precedence (standing rule): a site with a saved Cookie consent clicker rule gets nothing — the person's own answer
// wins. Site-mode gate: a site with filtering OFF gets nothing either.
//
// Public interface:
//   siteCookieHideSelectors(hostname)                     -> string[]  the site's decline hide selectors (launch)
//   saveSiteCookieDeny(hostname, selectors, resourceUrls) -> { hide: n, blocks: n }  (Apply; input validated here)
//
// Dependencies: js/data/cookie-notice-sets.js (shard files), js/data/cmp-loader-block-exemptions.generated.js,
//   js/core/mode-manager.js, js/core/scripting-manager.js (saved-rule sites), js/core/cmp-learned-blocks.js,
//   js/core/matrix-classifier.js, js/core/matrix-block-rules.js, js/core/cosmetic-rule-save.js,
//   js/util/css-selector-guard.js.
//
// State owned: shardCache — parsed hide shards, package data, filled on first use and bounded by the shard count
//   (COOKIE_NOTICE_HIDE_SHARDS); released with the service worker. A failed read is not cached (retried next time).
// ─────────────────────────────────────────────────────────────────────────────

import { browser } from '../data/ext.js';
import { COOKIE_BANNER_ACTIONS } from '../data/cookie-banner-action.js';
import { CMP_LOADER_BLOCK_EXEMPTIONS } from '../data/cmp-loader-block-exemptions.generated.js';
import { COOKIE_NOTICE_HIDE_SHARDS, cookieNoticeHideFile, cookieNoticeHideShardOf } from '../data/cookie-notice-sets.js';
import { isSafePickedSelector } from '../util/css-selector-guard.js';
import { cmpLoaderBlockFor } from './cmp-learned-blocks.js';
import { saveCustomCosmeticSelectors } from './cosmetic-rule-save.js';
import { learnCookieBannerBlock } from './matrix-block-rules.js';
import { etldPlusOne } from './matrix-classifier.js';
import { getFilteringMode, MODE_NONE } from './mode-manager.js';
import { getCookieClickerRuleSites } from './scripting-manager.js';

// ── Config ───────────────────────────────────────────────────────────────────
const DENY_CONFIG = Object.freeze({
    LOG_PREFIX:          '[uBlock-Dynamic] cleaner cookie deny:',
    HIDE_FAMILY:         COOKIE_BANNER_ACTIONS.DECLINE,   // the decline hide shards (Deny mode's own)
    SELECTORS_MAX:       200,     // most hide selectors one site may carry (the lists have a handful; bounds a bad file)
    RESOURCE_URLS_MAX:   500,     // most page resource URLs one Apply may send (a busy page loads a few hundred)
    RESOURCE_URL_MAX_LEN: 2048,   // longer URLs are ignored (a loader URL is short)
    WEB_PROTOCOLS:       Object.freeze([ 'http:', 'https:' ]),
    // The shard file's one data line, written by tools/build/cookie-notice-write.mjs:
    //   const H=<json sites>,S=<json selectors>,R=<json refs>.split(";");
    SITES_MARK:          'const H=',
    SELECTORS_MARK:      ',S=',
    REFS_MARK:           ',R=',
    REF_SEPARATOR:       ';',
    INDEX_SEPARATOR:     ',',
});

// ── Shard parsing (pure) ─────────────────────────────────────────────────────
// Index just past the JSON value (array or string) that starts at `start` — string-aware, so a ']' or '"' inside a
// selector never ends it early. -1 when the text ends first.
function jsonValueEnd(text, start) {
    let depth = 0;
    let inString = false;
    for ( let i = start; i < text.length; i++ ) {
        const c = text[i];
        if ( inString ) {
            if ( c === '\\' ) { i++; continue; }
            if ( c === '"' ) {
                inString = false;
                if ( depth === 0 ) { return i + 1; }
            }
            continue;
        }
        if ( c === '"' ) { inString = true; continue; }
        if ( c === '[' ) { depth++; continue; }
        if ( c === ']' ) {
            depth--;
            if ( depth === 0 ) { return i + 1; }
        }
    }
    return -1;
}
function jsonAfter(text, mark, from) {
    const at = text.indexOf(mark, from);
    if ( at === -1 ) { return null; }
    const start = at + mark.length;
    const end = jsonValueEnd(text, start);
    if ( end === -1 ) { return null; }
    return { value: JSON.parse(text.slice(start, end)), end };
}
// Shard text -> { sites, selectors, refs } (the shard's own H, S, R), or null when the text has another shape.
function parseHideShard(text) {
    const C = DENY_CONFIG;
    if ( typeof text !== 'string' ) { return null; }
    try {
        const sites = jsonAfter(text, C.SITES_MARK, 0);
        if ( sites === null || Array.isArray(sites.value) === false ) { return null; }
        const selectors = jsonAfter(text, C.SELECTORS_MARK, sites.end);
        if ( selectors === null || Array.isArray(selectors.value) === false ) { return null; }
        const refs = jsonAfter(text, C.REFS_MARK, selectors.end);
        if ( refs === null || typeof refs.value !== 'string' ) { return null; }
        return { sites: sites.value, selectors: selectors.value, refs: refs.value.split(C.REF_SEPARATOR) };
    } catch {
        return null;   // benign: a file of another shape hides nothing
    }
}
// The hostname itself and each parent with at least two labels (edition.cnn.com -> edition.cnn.com, cnn.com) — the
// same walk the shard script does in the page.
function hostAndParents(hostname) {
    const out = [];
    let h = hostname;
    for ( ;; ) {
        out.push(h);
        const dot = h.indexOf('.');
        if ( dot === -1 || h.slice(dot + 1).includes('.') === false ) { break; }
        h = h.slice(dot + 1);
    }
    return out;
}
// The selectors one parsed shard holds for `host` exactly (binary search over the sorted sites, like the shard script).
function selectorsInShard(shard, host) {
    const { sites, selectors, refs } = shard;
    let lo = 0;
    let hi = sites.length;
    while ( lo < hi ) {
        const mid = (lo + hi) >>> 1;
        if ( sites[mid] < host ) { lo = mid + 1; } else { hi = mid; }
    }
    if ( sites[lo] !== host || typeof refs[lo] !== 'string' ) { return []; }
    return refs[lo].split(DENY_CONFIG.INDEX_SEPARATOR).map(i => selectors[Number(i)]).filter(s => typeof s === 'string');
}

// ── Shard cache (init on first use, bounded, released with the worker) ──────
const shardCache = new Map();   // shard index -> parsed shard
async function readShard(index) {
    if ( Number.isInteger(index) === false || index < 0 || index >= COOKIE_NOTICE_HIDE_SHARDS ) { return null; }
    if ( shardCache.has(index) ) { return shardCache.get(index); }
    const file = cookieNoticeHideFile(DENY_CONFIG.HIDE_FAMILY, index);
    try {
        const parsed = parseHideShard(await (await fetch(browser.runtime.getURL(`/${file}`))).text());
        if ( parsed === null ) {
            console.warn(`${DENY_CONFIG.LOG_PREFIX} ${file} has an unexpected shape — no hide rules from it`);
            return null;
        }
        shardCache.set(index, parsed);
        return parsed;
    } catch (reason) {
        console.warn(`${DENY_CONFIG.LOG_PREFIX} cannot read ${file}:`, reason);
        return null;   // not cached: the next launch retries
    }
}

// ── Gates ────────────────────────────────────────────────────────────────────
function matchesSite(hostname, site) {
    return hostname === site || hostname.endsWith(`.${site}`);
}
// Filtering OFF for the site, or a saved Cookie consent clicker rule for it: the cleaner leaves the banner alone.
async function cookieStepAllowed(hostname) {
    if ( await getFilteringMode(hostname) === MODE_NONE ) { return false; }
    const ruleSites = await getCookieClickerRuleSites();
    return ruleSites.some(site => matchesSite(hostname, site)) === false;
}

// ── Public ───────────────────────────────────────────────────────────────────
export async function siteCookieHideSelectors(hostname) {
    if ( typeof hostname !== 'string' || hostname === '' ) { return []; }
    if ( await cookieStepAllowed(hostname) === false ) { return []; }
    const found = new Set();
    for ( const host of hostAndParents(hostname) ) {
        const shard = await readShard(cookieNoticeHideShardOf(host));
        if ( shard === null ) { continue; }
        for ( const selector of selectorsInShard(shard, host) ) {
            if ( found.size >= DENY_CONFIG.SELECTORS_MAX ) { break; }
            if ( isSafePickedSelector(selector) ) { found.add(selector); }
        }
    }
    return [ ...found ];
}

function isPageResourceUrl(url) {
    if ( typeof url !== 'string' || url.length > DENY_CONFIG.RESOURCE_URL_MAX_LEN ) { return false; }
    try { return DENY_CONFIG.WEB_PROTOCOLS.includes(new URL(url).protocol); } catch { return false; }
}
// The lists' known-breakage sites for a CMP (generated file): blocking that CMP there breaks the site — not saved.
function isKnownBreakage(cmp, site) {
    const list = CMP_LOADER_BLOCK_EXEMPTIONS[cmp];
    return Array.isArray(list) && list.some(h => typeof h === 'string' && matchesSite(site, h));
}

// Apply. `selectors` come from the page script and are re-checked against the site's own hide rules (C6): only a
// selector the lists hold for this site is saved. `resourceUrls`: the page's loaded resources; only a known cookie-
// banner loader on a third-party domain becomes a block. Returns how much was saved.
export async function saveSiteCookieDeny(hostname, selectors, resourceUrls) {
    const saved = { hide: 0, blocks: 0 };
    if ( typeof hostname !== 'string' || hostname === '' ) { return saved; }
    if ( await cookieStepAllowed(hostname) === false ) { return saved; }
    const allowed = new Set(await siteCookieHideSelectors(hostname));
    const toSave = Array.isArray(selectors)
        ? [ ...new Set(selectors.filter(s => typeof s === 'string' && allowed.has(s))) ].slice(0, DENY_CONFIG.SELECTORS_MAX)
        : [];
    if ( toSave.length !== 0 && await saveCustomCosmeticSelectors(hostname, toSave) ) { saved.hide = toSave.length; }
    const site = etldPlusOne(`https://${hostname}/`);
    const urls = Array.isArray(resourceUrls) ? resourceUrls.slice(0, DENY_CONFIG.RESOURCE_URLS_MAX) : [];
    const done = new Set();   // one block per (domain) per Apply
    for ( const url of urls ) {
        if ( isPageResourceUrl(url) === false ) { continue; }
        const match = cmpLoaderBlockFor(url);
        if ( match === null ) { continue; }
        const domain = etldPlusOne(url);
        if ( site === '' || domain === '' || site === domain || done.has(domain) ) { continue; }
        done.add(domain);
        if ( isKnownBreakage(match.entry.cmp, hostname) ) { continue; }
        if ( await learnCookieBannerBlock(site, domain, match.entry.cmp) ) { saved.blocks += 1; }
    }
    return saved;
}
