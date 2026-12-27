/*
 * matrix-block-rules.js — Matrix panel per-SITE, per-domain override
 *                          storage + DNR sync
 *
 * Public interface:
 *   ensureMatrixChoicesLoaded()     — reads the store once; matrixChoiceOf() below answers from then on
 *   matrixChoiceOf(site, name)      — synchronous: the stored { all, code, … } of a name on a site, or undefined
 *   setMatrixChoice(site, name, action)
 *                                    — (next version) one click in the window: 'block' | 'allow' for everything from
 *                                      that name, or null to undo. Replaces an older "scripts and frames only" choice
 *   getMatrixBlockRules()           — one entry per (site, domain) pair
 *                                      with ANY active override, block OR
 *                                      allow (name kept for API stability
 *                                      — see message-types.js), shaped
 *                                      for Manage Custom Rules
 *                                      ({ uid, site, domain, all, code },
 *                                      all/code are 'block'|'allow'|null)
 *   deleteMatrixBlockRule(uid)      — clears BOTH scopes for that
 *                                      (site, domain) pair; uid encodes
 *                                      both (see uidFor/parseUid below)
 *   clearMatrixBlockRules()         — clears EVERY override (block or
 *                                      allow) across every (site, domain)
 *                                      pair — matches what
 *                                      getMatrixBlockRules() now shows
 *   restoreMatrixBlockRules()       — release guard counterpart: rebuilds
 *                                      DNR rules from storage on SW
 *                                      restart
 *   importMatrixOverrides(rules)    — merges an array of { site, domain,
 *                                      all, code } entries (Manage Custom
 *                                      Rules' Import) into existing
 *                                      overrides; returns count imported
 *   deleteMatrixOverridesMatching(filter) — deletes every (site, domain)
 *                                      pair matching filter on either
 *                                      field ('' = delete all); Manage
 *                                      Custom Rules' "Delete rules" button
 *   learnCookieBannerBlock(site, domain, cmp) — (11.3.1) saves a 3P-code
 *                                      block labelled with origin
 *                                      'cookie-banner' (js/data/matrix-rule-origins.js)
 *                                      for a pair that has NO override yet;
 *                                      an existing pair is the user's
 *                                      choice and is never touched.
 *                                      Returns true when saved.
 *   removeCookieBannerBlocks(site) — (next version) deletes that site's blocks saved by learnCookieBannerBlock()
 *
 * (11.3.1) Entry fields: { all, code, createdAt } plus, for a rule the
 * extension saved itself, { origin, cmp }. A user change to such a pair
 * (applyOverrideChange) drops origin/cmp — it is the user's rule from then on.
 *
 * PER-SITE, NOT global — confirmed explicitly against the real
 * 3P-Matrix-lite source (its own matrixRules is a flat, global,
 * domain-only map — see rule-builder.js's buildMatrixOverrideRules(),
 * which reads Object.keys(matrixRules) directly with no site nesting).
 * This fork deliberately diverges: blocking badsite.com while browsing
 * example.org does NOT block it while browsing other.com. Each DNR rule
 * below carries BOTH initiatorDomains: [site] AND requestDomains: [domain]
 * to express that.
 *
 * Two independent scopes per (site, domain) pair:
 *   'all'  — every third-party resource type from that domain, on that site
 *   'code' — only script / sub_frame ("3P-code" in the panel)
 * (next version, owner 2026-12-26) The window only writes 'all'. 'code' comes from versions before it and from the
 * automatic cookie banner blocks; those rules keep working. Which one decides: js/core/matrix-choice.js.
 *
 * DNR rule IDs: MATRIX_RULES_BASE_ID range (see dnr-budgets.js). Each
 * (site, domain) pair can contribute up to 2 dynamic rules (one per
 * overridden scope). Rebuilt in full on every change.
 */

import { localRead, localWrite } from '../data/ext.js';
import { dnr } from '../data/ext-compat.js';
import { todayISODate, isValidISODate } from '../util/utils.js';
import {
    MATRIX_RULES_BASE_ID,
    MATRIX_RULES_MAX_DNR,
    MATRIX_OVERRIDES_MAX,
} from './dnr-budgets.js';
import { CODE_RESOURCE_TYPES, MATRIX_ACTIONS, MATRIX_SCOPES, matrixRulePriority } from './matrix-choice.js';
import { MATRIX_RULE_ORIGINS, MATRIX_RULE_CMP_NAME_MAX, isMatrixRuleOrigin } from '../data/matrix-rule-origins.js';

const STORAGE_KEY = 'matrixOverrides';

// BUG FIX (found while answering a question about custom-rule caps):
// MATRIX_OVERRIDES_MAX was defined in dnr-budgets.js but never actually
// checked anywhere — the click path and importMatrixOverrides()
// both wrote to `overrides` with no count limit at all. Distinct from,
// and in ADDITION to, MATRIX_RULES_MAX_DNR above (which only bounds how
// many overrides ever get synced into a live DNR rule) — without this
// storage-level cap, overrides beyond MATRIX_RULES_MAX_DNR could still
// accumulate indefinitely in storage as "phantom" entries: listed in
// Manage Custom Rules as active block/allow rules, but never actually
// enforced, since they'd fall outside the DNR-sync window. Same "count
// existing (site, domain) pairs, only new pairs count against the cap"
// reasoning in both call sites below — toggling scope on an
// already-present pair is never itself growth.
function totalOverrideCount() {
    let total = 0;
    for ( const siteEntries of overrides.values() ) { total += siteEntries.size; }
    return total;
}

/******************************************************************************/
// uid encoding — a (site, domain) pair as one string, for Manage Custom
// Rules' delete-by-uid interface. '::' separator: neither site nor domain
// hostnames can legally contain ':', so this can't collide/ambiguate.
/******************************************************************************/

function uidFor(site, domain) {
    return `${site}::${domain}`;
}

function parseUid(uid) {
    const i = uid.indexOf('::');
    if ( i === -1 ) { return null; }
    return { site: uid.slice(0, i), domain: uid.slice(i + 2) };
}

/******************************************************************************/
// Lazy-loaded cache — read once, every change goes through it, so it is never stale.
/******************************************************************************/

let overrides = null; // null until first load — shape: Map<site, Map<domain, { all, code, createdAt }>>
let loadPromise = null;

// chrome.storage.local only stores plain JSON-serializable values — Map
// isn't one, so these are the two boundary conversions between the
// in-memory nested-Map representation and the on-disk plain-object one.
// Generic/recursive rather than hardcoding the 2-level (site -> domain)
// nesting, so it stays correct if this ever grows another level.
function mapToPlainObject(map) {
    const out = {};
    for ( const [ key, value ] of map ) {
        out[key] = value instanceof Map ? mapToPlainObject(value) : value;
    }
    return out;
}

function objectToNestedMap(obj) {
    const map = new Map();
    for ( const [ key, value ] of Object.entries(obj ?? {}) ) {
        map.set(key, new Map(Object.entries(value ?? {})));
    }
    return map;
}

async function persistOverrides() {
    await localWrite(STORAGE_KEY, mapToPlainObject(overrides));
}

async function ensureLoaded() {
    if ( overrides !== null ) { return; }
    if ( loadPromise === null ) {
        // Nested Map, not nested plain objects — overrides accumulates
        // dynamically-keyed entries (arbitrary site/domain hostname
        // strings) with actual property DELETION on top (see
        // applyOverrideChange()/deleteMatrixBlockRule() below), which is
        // specifically the combination that forces a V8 plain object
        // into "dictionary mode" (V8 can't revert a hidden-class
        // transition once a property is removed, only add new ones) —
        // Map is hash-table-backed from the start and never suffers
        // this fallback, plus O(1) .size instead of an
        // Object.keys(...).length allocation, and .delete() with none
        // of the same penalty. Read in full on every syncDNRRules()
        // call, so this is worth getting right even though (unlike
        // matrix-panel.js's entriesByDomain/matrixOverridesCache) this
        // file's own functions only run on explicit user actions, not
        // on every network request.
        loadPromise = localRead(STORAGE_KEY).then(stored => {
            overrides = objectToNestedMap(stored);
        });
    }
    await loadPromise;
}

function isAction(value) {
    return Object.values(MATRIX_ACTIONS).includes(value);
}

function isEmptyEntry(entry) {
    return !entry || (!entry.all && !entry.code);
}

/******************************************************************************/
// DNR sync
/******************************************************************************/

// The DNR rule(s) of one stored entry: one per scope that has a choice.
function dnrRulesOf(site, name, entry) {
    const rules = [];
    for ( const scope of Object.values(MATRIX_SCOPES) ) {
        if ( isAction(entry[scope]) === false ) { continue; }
        rules.push({
            priority: matrixRulePriority(name, scope),
            action: { type: entry[scope] },
            condition: {
                initiatorDomains: [ site ],
                requestDomains: [ name ],
                domainType: 'thirdParty',
                ...(scope === MATRIX_SCOPES.CODE ? { resourceTypes: [ ...CODE_RESOURCE_TYPES ] } : {}),
            },
        });
    }
    return rules;
}

async function syncDNRRules() {
    const dnrRules = [ ...overrides ]
        .flatMap(([ site, names ]) => [ ...names ].flatMap(([ name, entry ]) => dnrRulesOf(site, name, entry)))
        .slice(0, MATRIX_RULES_MAX_DNR)
        .map((rule, index) => ({ id: MATRIX_RULES_BASE_ID + index, ...rule }));

    const existing = await dnr.getDynamicRules();
    const removeRuleIds = existing
        .filter(r => r.id >= MATRIX_RULES_BASE_ID && r.id < MATRIX_RULES_BASE_ID + MATRIX_RULES_MAX_DNR)
        .map(r => r.id);

    await dnr.updateDynamicRules({
        removeRuleIds,
        addRules: dnrRules,
    }).catch(reason => {
        console.error(`[uBlock-Dynamic] matrix-block-rules/syncDNRRules: ${reason}`);
    });
}

/******************************************************************************/
// Public API
/******************************************************************************/

export function ensureMatrixChoicesLoaded() {
    return ensureLoaded();
}

export function matrixChoiceOf(site, name) {
    return overrides?.get(site)?.get(name);
}

export async function setMatrixChoice(site, name, action) {
    await ensureLoaded();
    if ( !site ) { return; }
    if ( applyOverrideChange(site, name, MATRIX_SCOPES.ALL, action) === false ) { return; }
    if ( matrixChoiceOf(site, name)?.code ) { applyOverrideChange(site, name, MATRIX_SCOPES.CODE, null); }
    await persistOverrides();
    await syncDNRRules();
}

// One change, in memory only. Returns true when it was applied (false: invalid, or refused by the cap).
function applyOverrideChange(site, domain, scope, action) {
    if ( !domain || typeof domain !== 'string' ) { return false; }
    if ( Object.values(MATRIX_SCOPES).includes(scope) === false ) { return false; }
    const siteEntries = overrides.get(site) ?? new Map();
    const isNewPair = !siteEntries.has(domain);
    // MATRIX_OVERRIDES_MAX guard — only a genuinely NEW (site, domain)
    // pair counts against the cap; toggling an existing pair's scope
    // never increases total count, so it must never be blocked by this
    // check regardless of how full storage already is.
    if ( isNewPair && totalOverrideCount() >= MATRIX_OVERRIDES_MAX ) { return false; }
    // createdAt is stamped ONCE, the first time this (site, domain) pair
    // gets any override at all, and preserved across every later toggle
    // (e.g. adding a 3P-code override to a domain that already has a
    // 3P-all override from last week keeps last week's date, not
    // today's) — it answers "when did this pair first become an
    // override", not "when was it last touched".
    const entry = siteEntries.get(domain) ?? { all: null, code: null, createdAt: todayISODate() };
    entry[scope] = isAction(action) ? action : null;
    // (11.3.1) A user change makes it the user's rule: the "saved by the extension" label no longer describes it.
    delete entry.origin;
    delete entry.cmp;
    if ( isEmptyEntry(entry) ) {
        siteEntries.delete(domain);
    } else {
        siteEntries.set(domain, entry);
    }
    if ( siteEntries.size === 0 ) {
        overrides.delete(site);
    } else {
        overrides.set(site, siteEntries);
    }
    return true;
}

// Despite the name (kept for API stability — see message-types.js), this
// now returns every (site, domain) pair with ANY active override, block
// OR allow — Manage Custom Rules' "Dynamic DNR Rules" group displays
// both, not just blocks, since the panel can create either kind.
export async function getMatrixBlockRules() {
    await ensureLoaded();
    const out = [];
    for ( const [ site, domains ] of overrides ) {
        for ( const [ domain, entry ] of domains ) {
            if ( isEmptyEntry(entry) ) { continue; }
            out.push({
                uid: uidFor(site, domain),
                site,
                domain,
                all: entry.all,   // 'block' | 'allow' | null
                code: entry.code, // 'block' | 'allow' | null
                createdAt: isValidISODate(entry.createdAt) ? entry.createdAt : todayISODate(),
                ...originFieldsOf(entry),   // (11.3.1) { origin, cmp } for a rule the extension saved, else nothing
            });
        }
    }
    return out;
}

export async function deleteMatrixBlockRule(uid) {
    await ensureLoaded();
    const parsed = parseUid(uid);
    if ( !parsed ) { return; }
    const siteEntries = overrides.get(parsed.site);
    if ( siteEntries ) {
        siteEntries.delete(parsed.domain);
        if ( siteEntries.size === 0 ) { overrides.delete(parsed.site); }
    }
    await persistOverrides();
    await syncDNRRules();
}

// Clears EVERY override (block or allow) across every (site, domain)
// pair — matches getMatrixBlockRules() now showing both kinds; "Clear
// all" should remove everything visible in that list, not silently leave
// allow overrides behind that the user can no longer see or manage there.
export async function clearMatrixBlockRules() {
    await ensureLoaded();
    overrides = new Map();
    await persistOverrides();
    await syncDNRRules();
}

export async function restoreMatrixBlockRules() {
    await ensureLoaded();
    await syncDNRRules();
}

// Manage Custom Rules' "Delete rules" toolbar button — deletes every
// (site, domain) override pair where EITHER field CONTAINS filter
// (case-insensitive), or EVERY pair when filter is '' (no filter active
// = delete all, same scope clearMatrixBlockRules() above covers). Same
// either-field "contains" matching custom-rules.js's renderMatrixRules()
// already filters Dynamic DNR rows by, so "delete what's currently
// shown" and "what's currently filtered" can never disagree. Returns the
// count of (site, domain) pairs actually deleted.
export async function deleteMatrixOverridesMatching(filter) {
    await ensureLoaded();
    const needle = (filter ?? '').toLowerCase();
    let deleted = 0;
    for ( const [ site, domains ] of overrides ) {
        for ( const domain of domains.keys() ) {
            const matches = needle === '' ||
                site.toLowerCase().includes(needle) ||
                domain.toLowerCase().includes(needle);
            if ( !matches ) { continue; }
            domains.delete(domain);
            deleted++;
        }
        if ( domains.size === 0 ) { overrides.delete(site); }
    }
    if ( deleted > 0 ) {
        await persistOverrides();
        await syncDNRRules();
    }
    return deleted;
}

function isValidActionValue(value) {
    return value === 'block' || value === 'allow' || value === null || value === undefined;
}

// Imports an array of { site, domain, all, code, createdAt } entries —
// the EXACT shape getMatrixBlockRules() already returns, so export →
// import is a lossless round-trip with no reshaping on either side.
// Imported entries WIN for exactly the (site, domain) pairs they
// mention; every other pair already in storage is left untouched (merge,
// not replace) — an import is meant to bring rules IN, not silently wipe
// out unrelated ones already set up on this install. Validated strictly
// field-by-field rather than trusted, since this reads a user-supplied
// JSON file, not another part of this codebase. Batches to a single
// storage write + single DNR resync at the end regardless of entry
// count, unlike setMatrixChoice() (correct for its own single-click
// use, wasteful here for what could be hundreds of entries at once).
export async function importMatrixOverrides(rulesArray) {
    await ensureLoaded();
    let imported = 0;
    if ( Array.isArray(rulesArray) ) {
        // MATRIX_OVERRIDES_MAX guard — same "only new pairs count"
        // reasoning as applyOverrideChange() above; an import entry that
        // matches an existing (site, domain) pair updates it in place
        // (see existingCreatedAt below) and never consumes a slot.
        let available = Math.max(0, MATRIX_OVERRIDES_MAX - totalOverrideCount());
        for ( const rule of rulesArray ) {
            if ( !rule || typeof rule !== 'object' ) { continue; }
            const { site, domain, all, code, createdAt, origin, cmp } = rule;
            if ( typeof site !== 'string' || site === '' ) { continue; }
            if ( typeof domain !== 'string' || domain === '' ) { continue; }
            if ( !isValidActionValue(all) || !isValidActionValue(code) ) { continue; }
            const isNewPair = !overrides.get(site)?.has(domain);
            if ( isNewPair && available <= 0 ) { continue; }
            // A pair already present on THIS install keeps ITS OWN
            // creation date (a re-import shouldn't reset "when I first
            // set this up here"); a genuinely new pair takes the
            // imported date if the file provided a valid one, else
            // today (the import date is a legitimate "created" date for
            // a pair that's brand new to this install).
            const existingCreatedAt = overrides.get(site)?.get(domain)?.createdAt;
            const entry = {
                all: all === 'block' || all === 'allow' ? all : null,
                code: code === 'block' || code === 'allow' ? code : null,
                createdAt: isValidISODate(existingCreatedAt)
                    ? existingCreatedAt
                    : (isValidISODate(createdAt) ? createdAt : todayISODate()),
                ...originFieldsOf({ origin, cmp }),   // (11.3.1) validated; anything else is dropped
            };
            if ( isEmptyEntry(entry) ) { continue; }
            const siteEntries = overrides.get(site) ?? new Map();
            siteEntries.set(domain, entry);
            overrides.set(site, siteEntries);
            imported++;
            if ( isNewPair ) { available--; }
        }
    }
    if ( imported > 0 ) {
        await persistOverrides();
        await syncDNRRules();
    }
    return imported;
}

// (10.0.3) backfillMatrixOverrideDates() — the one-time migration step
// that stamped a createdAt date onto any override that predated
// date-tracking — was removed along with every other pre-10.0.3 upgrade
// step; see CHANGELOG_HISTORY.md's 10.0.3 entry.

/******************************************************************************/
// (11.3.1, owner's decision 2026-12-01) Rules the extension saves itself
/******************************************************************************/

// { origin, cmp } of an entry when both are valid, else {} — the one validation used for storage reads, exports and
// imports (an imported file is user input: an unknown origin or an over-long / non-string CMP name is dropped).
function originFieldsOf(entry) {
    if ( !isMatrixRuleOrigin(entry?.origin) ) { return {}; }
    const cmp = typeof entry.cmp === 'string' && entry.cmp !== '' && entry.cmp.length <= MATRIX_RULE_CMP_NAME_MAX
        ? entry.cmp : '';
    return { origin: entry.origin, cmp };
}

// Saves a 3P-code block for (site, domain), labelled as a cookie banner block, ONLY when the pair has no override at all:
// whatever the user set for that pair (block OR allow) wins and is left untouched. Same cap as a user click
// (applyOverrideChange's MATRIX_OVERRIDES_MAX guard). One storage write and one DNR sync when saved, none otherwise.
export async function learnCookieBannerBlock(site, domain, cmp) {
    await ensureLoaded();
    if ( typeof site !== 'string' || site === '' || typeof domain !== 'string' || domain === '' ) { return false; }
    if ( site === domain ) { return false; }   // matrix rules are third-party only
    if ( overrides.get(site)?.has(domain) ) { return false; }
    if ( !applyOverrideChange(site, domain, 'code', 'block') ) { return false; }
    const entry = overrides.get(site).get(domain);
    Object.assign(entry, originFieldsOf({ origin: MATRIX_RULE_ORIGINS.COOKIE_BANNER, cmp }));
    await persistOverrides();
    await syncDNRRules();
    return true;
}

// (next version) The person saved a click rule for this site's banner: the blocks the extension once saved against that
// same banner would keep it from appearing, so there would be nothing to click. The user's own choices are not touched.
export async function removeCookieBannerBlocks(site) {
    await ensureLoaded();
    const siteEntries = overrides.get(site);
    if ( siteEntries === undefined ) { return; }
    const learned = [ ...siteEntries ].filter(([ , entry ]) => entry.origin === MATRIX_RULE_ORIGINS.COOKIE_BANNER);
    if ( learned.length === 0 ) { return; }
    for ( const [ name ] of learned ) { siteEntries.delete(name); }
    if ( siteEntries.size === 0 ) { overrides.delete(site); }
    await persistOverrides();
    await syncDNRRules();
}
