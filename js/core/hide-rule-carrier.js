// ── hide-rule-carrier.js ─────────────────────────────────────────────────────
// (11.4.2, owner 2026-12-29) How a fast (skip-review) update of the Bad filter fixes list can change HIDE rules. Same idea as
// js/core/builtin-exemption-carriers.js and popunder-carriers.js (C21): data CARRIED in the list's own rule file.
//
// Why: hide rules live in <id>-cosmetic-specific.json, which is not a rule file, so changing it needs a full review. The
// carrier holds only the DIFFERENCE with that file, per site: a changed site's complete current rules.
//   full release  — the normal file holds everything; the carrier says "no differences" (it is always there, so the reviewed
//                   package shows the mechanism).
//   fast update   — tools/build-safe-filters.mjs keeps the published normal file and writes the difference here. It is always
//                   the difference with the last FULL release, so a skipped fast update is no loss.
// No sync is needed: Chrome replaces a package as a whole. `of` names the normal file (its version stamp) the difference
// belongs to; if it is not the shipped one, the carrier is ignored.
//
// The carrier rule itself is INERT, as in popunder-carriers.js: method CONNECT is never a page load, and the domain is
// reserved (.invalid). The data sits in `_metadata`, a field Chrome ignores in a rule (tested in Chromium). It is plain data:
// CSS selectors for `display:none`, never code; the page script and what it does with a selector are unchanged.
//
// Public interface:
//   HIDE_RULE_CARRIER_LIMITS                 — the caps (one place)
//   buildHideRuleCarrier(id, of, sites)      — the carrier rule; sites: { "<site>": [ hide[], unhide[] ] }, [[],[]] = no rules
//   isHideRuleCarrier(rule)                  — true for a carrier (full signature)
//   readHideRuleCarrier(rules)               — shipped rules -> { of, sites, v } or null (validated; never throws)
//   diffHideRules(baseData, data)            — { sites, refused: [ site ] }: what the carrier must hold to turn one into the other
//   applyHideRuleSites(baseData, sites)      — base data + difference -> data for storage
//   carriedVersion(entryVersion, carrier)    — the version to compare storage with, or null when there is nothing to apply
// Dependencies: dnr-budgets.js, util/cosmetic-specific-data.js. Pure: no state — nothing to initialise, clear or release.
// ─────────────────────────────────────────────────────────────────────────────
import { decodeSiteTable, encodeSiteTable, shortHash } from '../util/cosmetic-specific-data.js';
import { BADFILTER_QUICKFIXES_PRIORITY } from './dnr-budgets.js';

// ── Settings (one place) ──
export const HIDE_RULE_CARRIER_LIMITS = Object.freeze({
    MAX_SITES: 300,             // more changed sites than this: time for a full release
    MAX_RULES_PER_SITE: 100,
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
function areSites(sites) {
    if ( typeof sites !== 'object' || sites === null || Array.isArray(sites) ) { return false; }
    const entries = Object.entries(sites);
    return entries.length <= HIDE_RULE_CARRIER_LIMITS.MAX_SITES &&
        entries.every(([ site, v ]) => CARRIABLE_RE.test(site) && Array.isArray(v) && v.length === 2 && v.every(isRuleList));
}

export function buildHideRuleCarrier(id, of, sites) {
    if ( typeof of !== 'string' || of === '' || areSites(sites) === false ) {
        throw new Error(`hide-rule carrier: invalid or too much data (${Object.keys(sites ?? {}).length} sites; at most ${HIDE_RULE_CARRIER_LIMITS.MAX_SITES}) — make a full release`);
    }
    return {
        id,
        priority: CARRIER.priority,
        action: { type: 'allow' },
        condition: { requestDomains: [ ...CARRIER.requestDomains ], requestMethods: [ ...CARRIER.requestMethods ], resourceTypes: [ ...CARRIER.resourceTypes ] },
        [CARRIER.metadataKey]: { [CARRIER.dataKey]: { of, sites } },
    };
}

export function readHideRuleCarrier(rules) {
    const found = (Array.isArray(rules) ? rules : []).filter(isHideRuleCarrier);
    const data = found[0]?.[CARRIER.metadataKey]?.[CARRIER.dataKey];
    if ( found.length !== 1 || typeof data?.of !== 'string' || areSites(data.sites) === false ) { return null; }
    return { of: data.of, sites: data.sites, v: shortHash(JSON.stringify(data.sites)) };
}

export function diffHideRules(baseData, data) {
    const before = decodeSiteTable(baseData), now = decodeSiteTable(data);
    const sites = {}, refused = [];
    for ( const site of [ ...new Set([ ...before.keys(), ...now.keys() ]) ].sort() ) {
        const was = before.get(site) ?? { hide: [], unhide: [] }, is = now.get(site) ?? { hide: [], unhide: [] };
        if ( JSON.stringify(was) === JSON.stringify(is) ) { continue; }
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

export function carriedVersion(entryVersion, carrier) {
    if ( carrier === null || carrier.of !== entryVersion || Object.keys(carrier.sites).length === 0 ) { return null; }
    return `${entryVersion}+${carrier.v}`;
}
