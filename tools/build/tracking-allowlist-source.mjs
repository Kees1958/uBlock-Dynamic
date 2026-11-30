// ── tools/build/tracking-allowlist-source.mjs ──────────────────────────────────────────
// Source text for each tracking filter's OWN hidden allow companion (11.2.1, owner's decision —
// js/data/ruleset-companions.js TRACKING_ALLOW_COMPANIONS). Until 11.2.0 one shared list
// (ruleset_tracking_servers_allowlist) held the exceptions for all four tracker lists; now every list gets only
// the exceptions for domains IT blocks, and they are switched on and off together with that list.
// AdGuard's SpywareFilter allowlist.txt fixes pages its tracking-servers list breaks; we keep ONLY the `@@`
// network rules whose host IS a domain the parent list blocks, or a subdomain of one ("strict" selection). The site
// gates — geographic scope (parseList, every list) and CrUX top-1M (popularityFilter on the FILTER_LISTS entry) —
// run in the normal build afterwards.
// (11.0.0, owner's decision) Plus EFF Privacy Badger's "needed" hosts (its cookieblock list —
// tools/build/privacy-badger-unbreak.mjs) that the parent blocks: exact-host `@@` lines, so the same exception
// mechanism stops the tracker lists from breaking logins, checkouts, paywalls, consent banners and players.
//
// Public interface:
//   TRACKING_ALLOWLIST_SOURCE            — url, parent rulesets and the plausibility floors, declared once
//   selectTrackingAllowLines(text, set)  — pure: allowlist.txt text + blocked-domain Set -> selected `@@` lines
//   blockedDomainsFromRulesets(rulesets) — pure: parsed parent ruleset JSON arrays -> Set of blocked domains
//   selectPrivacyBadgerAllowLines(needed, blocked) — pure: needed hosts + blocked-domain Set -> exact-host `@@` lines
//   buildTrackingAllowSourceText(parentId) — async: read that parent's file THIS build just wrote, select its lines
//
// Dependencies: see the imports below (strictly acyclic; no module imports one that imports it).
// ORDER: each allow entry in FILTER_LISTS MUST come after its parent list — it reads the freshly written file.
// RESOURCES: the two downloads are fetched once per build and shared by the four companions (downloadCache below);
// the cache is released after the last parent has been served, and on any failure.
import fs from 'node:fs/promises';
import path from 'node:path';
import { ROOT } from './build-paths.mjs';
import { fetchListText } from './fetch-helpers.mjs';
import { PRIVACY_BADGER_SOURCE, exactHostAllowLines, fetchPrivacyBadgerNeededHosts } from './privacy-badger-unbreak.mjs';
import { TRACKING_ALLOW_COMPANIONS } from '../../js/data/ruleset-companions.js';

// ── CONFIG ────────────────────────────────────────────────────────────────────────────
export const TRACKING_ALLOWLIST_SOURCE = Object.freeze({
    url: 'https://raw.githubusercontent.com/AdguardTeam/AdguardFilters/master/SpywareFilter/sections/allowlist.txt',
    // The lists that get an allow companion — DERIVED from TRACKING_ALLOW_COMPANIONS (single source of truth).
    // Reading their WRITTEN files (not re-fetching their sources) keeps the selection identical to what actually
    // ships, including each list's own TLD gating.
    parentRulesetIds: Object.freeze(Object.keys(TRACKING_ALLOW_COMPANIONS)),
    // GUARDS (C13a): an upstream file this small, or a parent this small, is a broken download or build.
    minAllowLines: 1000,     // allowlist.txt held ~2 600 `@@` lines on 2026-11-10
    // Per parent: the fewest blocked domains a sound build of that list has. Measured 2026-11-30 (11.2.0 build):
    // Kees1958 530, Peter Lowe 3 482, AdGuard tracking servers 3 912, HaGeZi Light 27 366.
    minBlockedDomains: Object.freeze({
        ruleset_kees1958:                 300,
        ruleset_peterlowe:                2000,
        ruleset_adguard_tracking_servers: 2000,
        ruleset_hagezi_light:             10000,
    }),
    // Rules for Android apps (AdGuard for Android) — meaningless in a browser.
    nonBrowserOptions: Object.freeze([ 'app=' ]),
});

// Host part of an `@@` network rule: after `||`, or after a leading `.`/`://`/`|http(s)://` when unanchored.
const ANCHORED_HOST_RE   = /^\|\|([a-z0-9*.\-_]+)/i;
const UNANCHORED_HOST_RE = /^(?:\|?https?:\/\/|:\/\/|\.)?([a-z0-9\-_]+(?:\.[a-z0-9\-_]+)+)/i;

function allowRuleHost(body) {
    const m = ANCHORED_HOST_RE.exec(body) ?? UNANCHORED_HOST_RE.exec(body);
    if ( m === null ) { return null; }
    const host = m[1].toLowerCase().replace(/^\.+|\.+$/g, '');
    return host.includes('*') ? null : host;   // wildcard hosts: not a strict match, skipped
}

// True when host, or a parent of it, is in the blocked set (the parents block subdomains too).
function hitsBlockedDomain(host, blocked) {
    const labels = host.split('.');
    for ( let i = 0; i < labels.length - 1; i++ ) {
        if ( blocked.has(labels.slice(i).join('.')) ) { return true; }
    }
    return false;
}

function isBrowserRule(body) {
    const dollar = body.lastIndexOf('$');
    if ( dollar === -1 ) { return true; }
    const opts = body.slice(dollar + 1).split(',');
    return opts.some(o => TRACKING_ALLOWLIST_SOURCE.nonBrowserOptions.some(n => o.startsWith(n))) === false;
}

export function selectTrackingAllowLines(text, blocked) {
    const selected = new Set();   // dedup: an identical line listed twice upstream ships once
    let allowLines = 0;
    for ( const raw of text.split('\n') ) {
        const line = raw.trim();
        if ( line.startsWith('@@') === false ) { continue; }
        allowLines++;
        const body = line.slice(2);
        if ( isBrowserRule(body) === false ) { continue; }
        const host = allowRuleHost(body);
        if ( host !== null && hitsBlockedDomain(host, blocked) ) { selected.add(line); }
    }
    return { lines: [ ...selected ], allowLines };
}

// (11.0.0) A needed host the parents block (the host itself or a parent of it) becomes one exception line.
export function selectPrivacyBadgerAllowLines(neededHosts, blocked) {
    return [ ...neededHosts ].filter(host => hitsBlockedDomain(host, blocked)).sort().flatMap(exactHostAllowLines);
}

export function blockedDomainsFromRulesets(rulesets) {
    const blocked = new Set();
    for ( const rules of rulesets ) {
        for ( const rule of rules ) {
            if ( rule?.action?.type !== 'block' ) { continue; }
            for ( const d of rule.condition?.requestDomains ?? [] ) { blocked.add(d.toLowerCase()); }
        }
    }
    return blocked;
}

async function readParentRuleset(parentId) {
    const file = path.join(ROOT, 'rulesets', `${parentId}.json`);
    const rules = JSON.parse(await fs.readFile(file, 'utf8'));
    if ( Array.isArray(rules) === false || rules.length === 0 ) {
        throw new Error(`tracking allowlist: parent ${parentId} is empty or not an array — build it first`);
    }
    return rules;
}

// The two downloads, shared by the four companions of one build. INIT on first use; RELEASE once every parent
// has been served (servedParents) or a build step fails (releaseDownloadCache), so nothing outlives the build.
let downloadCache = null;          // { allowText: Promise<string>, neededHosts: Promise<Set<string>> } | null
const servedParents = new Set();

function getDownloads() {
    if ( downloadCache === null ) {
        downloadCache = {
            // fetchListText (not fetchList): network `@@` lines only, no scriptlets for the trust gate to judge.
            allowText:   fetchListText(TRACKING_ALLOWLIST_SOURCE.url),
            neededHosts: fetchPrivacyBadgerNeededHosts(),
        };
    }
    return downloadCache;
}

function releaseDownloadCache() {
    downloadCache = null;
    servedParents.clear();
}

export async function buildTrackingAllowSourceText(parentId) {
    try {
        const floor = TRACKING_ALLOWLIST_SOURCE.minBlockedDomains[parentId];
        if ( floor === undefined ) { throw new Error(`tracking allowlist: ${parentId} is not a tracking list with an allow companion`); }
        const blocked = blockedDomainsFromRulesets([ await readParentRuleset(parentId) ]);
        if ( blocked.size < floor ) {
            throw new Error(`tracking allowlist: ${parentId} blocks only ${blocked.size} domains (expected at least ${floor})`);
        }
        const downloads = getDownloads();
        const { lines, allowLines } = selectTrackingAllowLines(await downloads.allowText, blocked);
        if ( allowLines < TRACKING_ALLOWLIST_SOURCE.minAllowLines ) {
            throw new Error(`tracking allowlist: only ${allowLines} @@ lines upstream (expected at least ${TRACKING_ALLOWLIST_SOURCE.minAllowLines}) — truncated or wrong download`);
        }
        // (11.0.0) Privacy Badger's needed hosts — a line AdGuard already lists is not added twice.
        const pbLines = selectPrivacyBadgerAllowLines(await downloads.neededHosts, blocked)
            .filter(line => lines.includes(line) === false);
        process.stdout.write(`(${lines.length} of ${allowLines} @@ lines hit ${blocked.size} domains of ${parentId}; `
            + `+${pbLines.length} Privacy Badger needed hosts) `);
        servedParents.add(parentId);
        if ( servedParents.size === TRACKING_ALLOWLIST_SOURCE.parentRulesetIds.length ) { releaseDownloadCache(); }
        return [
            `! Title: Exceptions for ${parentId} only (AdGuard + EFF Privacy Badger)`,
            `! Source: ${TRACKING_ALLOWLIST_SOURCE.url} — @@ rules whose host is blocked by ${parentId}`,
            ...lines,
            `! Source: ${PRIVACY_BADGER_SOURCE.url} — hosts Privacy Badger found websites need (cookieblock), blocked by ${parentId}`,
            ...pbLines,
        ].join('\n');
    } catch (err) {
        releaseDownloadCache();   // RELEASE on failure — the build aborts; a retry in the same process starts clean
        throw err;
    }
}
