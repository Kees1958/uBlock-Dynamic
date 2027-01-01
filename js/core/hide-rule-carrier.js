// ── hide-rule-carrier.js ─────────────────────────────────────────────────────
// (11.4.2, owner 2026-12-29; next version, owner 2027-01-01: for EVERY filter list) How a fast (skip-review) update can change HIDE
// rules. Same idea as js/core/builtin-exemption-carriers.js and popunder-carriers.js (C21): data CARRIED in a rule file.
//
// Why: hide rules live in <id>-cosmetic-specific.json, which is not a rule file, so changing it needs a full review. The
// carrier holds only the DIFFERENCE with those files, per list and per site: a changed site's complete current rules. There is ONE
// carrier, in the Bad filter fixes rule file, for all lists: small, so the service worker need not read the large rule files.
//   full release  — the normal files hold everything; the carrier is empty (it is always there, so the reviewed package shows
//                   the mechanism).
//   fast update   — tools/build/run-safe.mjs keeps the published normal files and writes the difference here. It is always
//                   the difference with the last FULL release, so a skipped fast update is no loss.
// No sync is needed: Chrome replaces a package as a whole. `of` names the normal file (its version stamp) a list's difference
// belongs to; if it is not the shipped one, that list's difference is ignored.
//
// The carrier rule itself is INERT, as in popunder-carriers.js: method CONNECT is never a page load, and the domain is
// reserved (.invalid). The data sits in `_metadata`, a field Chrome ignores in a rule (tested in Chromium). It is plain data:
// CSS selectors for `display:none`, never code; the page script and what it does with a selector are unchanged.
//
// Public interface:
//   HIDE_RULE_CARRIER_LIMITS                 — the caps (one place)
//   buildHideRuleCarrier(id, lists)          — the carrier rule; lists: { "<ruleset id>": { of, sites } },
//                                              sites: { "<site>": [ hide[], unhide[] ] }, [[],[]] = no rules
//   isHideRuleCarrier(rule)                  — true for a carrier (full signature)
//   readHideRuleCarrier(rules)               — shipped rules -> { lists } or null (validated; never throws)
//   diffHideRules(baseData, data)            — { sites, refused: [ site ] }: what the carrier must hold to turn one into the other
//   applyHideRuleSites(baseData, sites)      — base data + difference -> data for storage
//   carriedFor(entry, carrier)               — { sites, version } for a list of cosmetic-files.json (`version`: to compare storage
//                                              with), or null when there is nothing to apply
// Dependencies: dnr-budgets.js, util/cosmetic-specific-data.js. Pure: no state — nothing to initialise, clear or release.
// ─────────────────────────────────────────────────────────────────────────────
import { decodeSiteTable, encodeSiteTable, shortHash } from '../util/cosmetic-specific-data.js';
import { BADFILTER_QUICKFIXES_PRIORITY } from './dnr-budgets.js';

// ── Settings (one place) ──
export const HIDE_RULE_CARRIER_LIMITS = Object.freeze({
    MAX_SITES: 3000,            // all lists together; more changed sites than this: time for a full release (measured: 967 in 3 weeks)
    MAX_RULES_PER_SITE: 200,    // measured: at most 67 on a changed site
    MAX_SELECTOR_LENGTH: 1000,
});
const CARRIER = Object.freeze({
    priority:       BADFILTER_QUICKFIXES_PRIORITY,   // the list's own priority — no new priority tier
    requestDomains: Object.freeze([ 'hide-rules.invalid' ]),
    requestMethods: Object.freeze([ 'connect' ]),
    resourceTypes:  Object.freeze([ 'main_frame' ]),
    metadataKey:    '_metadata',
    dataKey:        'hideRules',
});
// Google accepts only plain ASCII without "<" in a rule file that skips the review.
const CARRIABLE_RE = /^[\x20-\x3B\x3D-\x7E]+$/;
const LIST_ID_RE = /^ruleset_[a-z0-9_]+$/;

function sameList(a, b) { return Array.isArray(a) && a.length === b.length && a.every((v, i) => v === b[i]); }

export function isHideRuleCarrier(rule) {
    const c = rule?.condition ?? {};
    return rule?.action?.type === 'allow' && rule.priority === CARRIER.priority && Object.keys(c).length === 3 &&
        sameList(c.requestDomains, CARRIER.requestDomains) && sameList(c.requestMethods, CARRIER.requestMethods) && sameList(c.resourceTypes, CARRIER.resourceTypes);
}

function isRuleList(v) {
    const L = HIDE_RULE_CARRIER_LIMITS;
    return Array.isArray(v) && v.length <= L.MAX_RULES_PER_SITE && v.every(s => typeof s === 'string' && s.length <= L.MAX_SELECTOR_LENGTH && CARRIABLE_RE.test(s));
}
function isPlainObject(v) { return typeof v === 'object' && v !== null && Array.isArray(v) === false; }
function countSites(lists) { return Object.values(lists).reduce((sum, l) => sum + Object.keys(l?.sites ?? {}).length, 0); }
function areSites(sites) {
    return isPlainObject(sites) && Object.entries(sites).every(([ site, v ]) => CARRIABLE_RE.test(site) && Array.isArray(v) && v.length === 2 && v.every(isRuleList));
}
function areLists(lists) {
    return isPlainObject(lists) && countSites(lists) <= HIDE_RULE_CARRIER_LIMITS.MAX_SITES &&
        Object.entries(lists).every(([ id, l ]) => LIST_ID_RE.test(id) && typeof l?.of === 'string' && l.of !== '' && areSites(l.sites));
}

export function buildHideRuleCarrier(id, lists) {
    if ( areLists(lists) === false ) {
        throw new Error(`hide-rule carrier: invalid or too much data (${isPlainObject(lists) ? countSites(lists) : 0} sites; at most ${HIDE_RULE_CARRIER_LIMITS.MAX_SITES}) — make a full release, or name the lists to update`);
    }
    return {
        id,
        priority: CARRIER.priority,
        action: { type: 'allow' },
        condition: { requestDomains: [ ...CARRIER.requestDomains ], requestMethods: [ ...CARRIER.requestMethods ], resourceTypes: [ ...CARRIER.resourceTypes ] },
        [CARRIER.metadataKey]: { [CARRIER.dataKey]: { lists } },
    };
}

export function readHideRuleCarrier(rules) {
    const found = (Array.isArray(rules) ? rules : []).filter(isHideRuleCarrier);
    const lists = found[0]?.[CARRIER.metadataKey]?.[CARRIER.dataKey]?.lists;
    return found.length === 1 && areLists(lists) ? { lists } : null;
}

// The order of a site's rules has no meaning: a list that only sorts them differently has not changed.
function sameRules(a, b) { return JSON.stringify([ [ ...a.hide ].sort(), [ ...a.unhide ].sort() ]) === JSON.stringify([ [ ...b.hide ].sort(), [ ...b.unhide ].sort() ]); }

export function diffHideRules(baseData, data) {
    const before = decodeSiteTable(baseData), now = decodeSiteTable(data);
    const sites = {}, refused = [];
    for ( const site of [ ...new Set([ ...before.keys(), ...now.keys() ]) ].sort() ) {
        const was = before.get(site) ?? { hide: [], unhide: [] }, is = now.get(site) ?? { hide: [], unhide: [] };
        if ( sameRules(was, is) ) { continue; }
        const value = [ is.hide, is.unhide ];
        // Whole site or nothing: half of a site's rules would switch the other half off.
        if ( CARRIABLE_RE.test(site) && value.every(isRuleList) ) { sites[site] = value; } else { refused.push(site); }
    }
    return { sites, refused };
}

export function applyHideRuleSites(baseData, sites) {
    const table = decodeSiteTable(baseData);
    for ( const [ site, [ hide, unhide ] ] of Object.entries(sites) ) { table.set(site, { hide: [ ...hide ], unhide: [ ...unhide ] }); }
    return encodeSiteTable(table);
}

export function carriedFor(entry, carrier) {
    const list = Object.hasOwn(carrier?.lists ?? {}, entry.id) ? carrier.lists[entry.id] : null;
    if ( list === null || list.of !== entry.v || Object.keys(list.sites).length === 0 ) { return null; }
    return { sites: list.sites, version: `${entry.v}+${shortHash(JSON.stringify(list.sites))}` };
}
