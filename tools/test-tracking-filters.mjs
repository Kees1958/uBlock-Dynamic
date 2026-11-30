#!/usr/bin/env node
// tools/test-tracking-filters.mjs — (11.2.1, owner's decision 2026-11-30) The tracking filters are ordinary on/off filter
// lists, independent of Seamless surfing, and each one carries ONLY the exceptions for domains it blocks itself. HARD
// check against the REAL modules with only the browser APIs mocked (C42), storage filled in the OLD shape (C32):
//   1. declarations — one list of five (js/data/tracking-filters.js), all switchable through setRulesetEnabled(), each
//      domain list with its own allow companion cascaded with it; the removeparam list NOT cascaded with AdGuard Base;
//      none of the old worryFree…Enabled settings left
//   2. shipped build — the four companions declared and on by default, the shared allowlist gone, the five lists on
//   3. per-list exceptions (the owner's rule) — every exception host of a companion is a domain ITS parent blocks
//      (the host itself or a parent of it); every companion carries at least one exception
//   4. conversion, Initiate — loading settings that still hold the old keys saves an unticked list aside (only `false`)
//      before the unknown keys are dropped
//   5. conversion, Perform — the upgrade step releases every leftover session off-switch and switches an unticked list
//      AND its companion off, persisting the choice; the saved-aside choices are released (End)
//   6. idempotent — a second run changes nothing; a fresh install changes nothing
//   7. failure — Chrome refusing keeps the saved-aside choice for the next start (released LAST)
//   8. wiring — runVersionMigration() calls the step and retries on failure; the dashboard rows come from the same
//      declaration; the two removed sentences and the old headings are gone
// Exit 0 = pass, 1 = failed assertion, 2 = could not run (C38).
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

// ── Config ────────────────────────────────────────────────────────────────────────────────────────
const ROOT = path.resolve(import.meta.dirname, '..');
const RETIRED_SHARED_ALLOWLIST_ID = 'ruleset_tracking_servers_allowlist';   // 10.7.1–11.2.0
const OVERRIDES_STORAGE_KEY = 'enabledRulesetOverrides';                      // js/core/static-rulesets.js
const UNTICKED = Object.freeze({ key: 'worryFreePeterloweEnabled', rulesetId: 'ruleset_peterlowe' });
const TICKED_KEY = 'worryFreeHageziEnabled';
const LEFTOVER_OFF_SWITCH_IDS = Object.freeze([ 13_000_006, 13_000_008, 13_000_009, 13_000_025, 13_000_026, 13_000_027 ]);
const UNRELATED_SESSION_RULE_ID = 20_000_001;                                 // a CMP loader block: must survive
const REMOVED_DASHBOARD_TEXT = Object.freeze([
    'Built-in filter lists',
    'Automatically enable during',
    'Default lists focus on hassle free adblocking without breaking website functionality.',
    'tries to dismiss cookie-consent prompts and enables additional anti-tracking filters.',
    'data-setting="worryFree',
]);
const EXIT_PASS = 0, EXIT_FAIL = 1, EXIT_DID_NOT_RUN = 2;

let failures = 0;
function check(name, ok, detail = '') {
    console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
    if ( !ok ) { failures += 1; }
}
function didNotRun(msg) { console.log(`DID NOT RUN: ${msg}`); process.exit(EXIT_DID_NOT_RUN); }
function read(rel) { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); }
function readJson(rel) { return JSON.parse(read(rel)); }
function clone(v) { return v === undefined ? v : JSON.parse(JSON.stringify(v)); }

// ── Mocked chrome API ─────────────────────────────────────────────────────────────────────────────
const local = new Map();
const session = new Map();
let sessionRules = [];
let enabledRulesets = new Set();
let refuseRulesetUpdate = false;   // simulates Chrome refusing updateEnabledRulesets()
function mkArea(store) { return {
    get: async keys => {
        if ( keys === null || keys === undefined ) { return Object.fromEntries(store); }
        const names = typeof keys === 'string' ? [ keys ] : Array.isArray(keys) ? keys : Object.keys(keys);
        return Object.fromEntries(names.filter(k => store.has(k)).map(k => [ k, clone(store.get(k)) ]));
    },
    set: async obj => { for ( const [ k, v ] of Object.entries(obj) ) { store.set(k, clone(v)); } },
    remove: async keys => { for ( const k of (typeof keys === 'string' ? [ keys ] : keys) ) { store.delete(k); } },
    clear: async () => { store.clear(); },
    setAccessLevel: async () => {},
}; }
globalThis.self = globalThis;
globalThis.chrome = globalThis.browser = {
    runtime: { getManifest: () => ({ version: '11.2.1' }), getURL: p => p, lastError: null, id: 'test', onMessage: { addListener() {} } },
    storage: { local: mkArea(local), session: mkArea(session), onChanged: { addListener() {} } },
    declarativeNetRequest: {
        updateDynamicRules: async () => {}, getDynamicRules: async () => [],
        getSessionRules: async () => clone(sessionRules),
        updateSessionRules: async ({ removeRuleIds = [], addRules = [] }) => {
            sessionRules = sessionRules.filter(r => removeRuleIds.includes(r.id) === false).concat(clone(addRules));
        },
        updateEnabledRulesets: async ({ enableRulesetIds = [], disableRulesetIds = [] }) => {
            if ( refuseRulesetUpdate ) { throw new Error('simulated refusal'); }
            for ( const id of disableRulesetIds ) { enabledRulesets.delete(id); }
            for ( const id of enableRulesetIds ) { enabledRulesets.add(id); }
        },
        getEnabledRulesets: async () => [ ...enabledRulesets ],
        isRegexSupported: async () => ({ isSupported: true }),
    },
    tabs: { query: async () => [], get: async () => ({}), sendMessage: async () => {} },
    action: { setIcon() {}, setBadgeText() {}, setTitle() {}, setBadgeBackgroundColor() {} },
};

let TF, companions, statics, config, retirement;
try {
    TF = await import(pathToFileURL(path.join(ROOT, 'js/data/tracking-filters.js')).href);
    companions = await import(pathToFileURL(path.join(ROOT, 'js/data/ruleset-companions.js')).href);
    statics = await import(pathToFileURL(path.join(ROOT, 'js/core/static-rulesets.js')).href);
    config = await import(pathToFileURL(path.join(ROOT, 'js/data/config.js')).href);
    retirement = await import(pathToFileURL(path.join(ROOT, 'js/core/tracking-filters-retirement.js')).href);
} catch (e) { didNotRun(`cannot load the modules: ${e.message}`); }
const { TRACKING_FILTERS, TRACKING_FILTER_RULESET_IDS, PENDING_TRACKING_CHOICES_STORAGE_KEY, pickRetiredTrackingChoices } = TF;
const { TRACKING_ALLOW_COMPANIONS, RULESET_COMPANIONS } = companions;

// ── 1. Declarations ───────────────────────────────────────────────────────────────────────────────
console.log('--- 1. declarations ---');
check('five tracking filters, no duplicate', TRACKING_FILTER_RULESET_IDS.length === 5 && new Set(TRACKING_FILTER_RULESET_IDS).size === 5);
check('every tracking filter and every allow companion is switchable (STATIC_RULESET_IDS)',
    [ ...TRACKING_FILTER_RULESET_IDS, ...Object.values(TRACKING_ALLOW_COMPANIONS) ].every(id => statics.STATIC_RULESET_IDS.includes(id)));
check('every allow companion belongs to a tracking filter',
    Object.keys(TRACKING_ALLOW_COMPANIONS).every(id => TRACKING_FILTER_RULESET_IDS.includes(id)));
for ( const [ parent, allowId ] of Object.entries(TRACKING_ALLOW_COMPANIONS) ) {
    check(`${parent} switches ${allowId} with it`, (RULESET_COMPANIONS[parent] ?? []).includes(allowId));
}
check('AdGuard Base does NOT switch the removeparam list (its own row)',
    (RULESET_COMPANIONS.ruleset_adguard_base ?? []).includes('ruleset_adguard_base_removeparam') === false);
const leftKeys = TRACKING_FILTERS.map(f => f.retiredSettingKey).filter(k => Object.hasOwn(config.securityConfig, k));
check('no old worryFree…Enabled setting is left in securityConfig', leftKeys.length === 0, leftKeys.join(', '));

// ── 2. Shipped build ──────────────────────────────────────────────────────────────────────────────
console.log('--- 2. shipped build ---');
const resources = readJson('manifest.json').declarative_net_request?.rule_resources ?? [];
const byId = new Map(resources.map(r => [ r.id, r ]));
for ( const allowId of Object.values(TRACKING_ALLOW_COMPANIONS) ) {
    check(`manifest declares ${allowId}, on by default`, byId.get(allowId)?.enabled === true);
}
check('the shared tracker allowlist is gone (manifest and file)',
    byId.has(RETIRED_SHARED_ALLOWLIST_ID) === false && fs.existsSync(path.join(ROOT, 'rulesets', `${RETIRED_SHARED_ALLOWLIST_ID}.json`)) === false);
check('all five tracking filters on by default (owner: all five on)', TRACKING_FILTER_RULESET_IDS.every(id => byId.get(id)?.enabled === true));

// ── 3. Per-list exceptions ────────────────────────────────────────────────────────────────────────
console.log('--- 3. each list carries only its own exceptions ---');
function blockedDomainsOf(rules) {
    const out = new Set();
    for ( const r of rules ) {
        if ( r?.action?.type !== 'block' ) { continue; }
        for ( const d of r.condition?.requestDomains ?? [] ) { out.add(d.toLowerCase()); }
    }
    return out;
}
function exceptionHost(rule) {
    const m = /^(?:\|\||\|https?:\/\/)([a-z0-9.-]+)/i.exec(rule.condition?.urlFilter ?? '');
    return m === null ? null : m[1].toLowerCase();
}
function hitsBlocked(host, blocked) {
    const labels = host.split('.');
    for ( let i = 0; i < labels.length - 1; i++ ) { if ( blocked.has(labels.slice(i).join('.')) ) { return true; } }
    return false;
}
for ( const [ parent, allowId ] of Object.entries(TRACKING_ALLOW_COMPANIONS) ) {
    const resource = byId.get(allowId);
    if ( resource === undefined ) { continue; }   // reported in section 2
    const blocked = blockedDomainsOf(readJson(byId.get(parent).path));
    const allows = readJson(resource.path).filter(r => r?.action?.type === 'allow');
    const hosts = allows.map(exceptionHost).filter(h => h !== null);
    const foreign = hosts.filter(h => hitsBlocked(h, blocked) === false);
    check(`${allowId}: carries exceptions`, allows.length > 0, `${allows.length} allow rules`);
    check(`${allowId}: every exception host is a domain ${parent} blocks`, foreign.length === 0,
        foreign.length === 0 ? `${hosts.length} hosts` : `${foreign.length} foreign, e.g. ${foreign.slice(0, 3).join(', ')}`);
}

// ── 4. Conversion: Initiate ───────────────────────────────────────────────────────────────────────
console.log('--- 4. conversion: saved aside on load ---');
check('pick: only an explicit false is a choice', JSON.stringify(pickRetiredTrackingChoices({
    [UNTICKED.key]: false, [TICKED_KEY]: true, worryFreeKees1958Enabled: 'false', unrelated: false,
})) === JSON.stringify({ [UNTICKED.rulesetId]: false }));
check('pick: hostile input yields nothing, no throw',
    Object.keys(pickRetiredTrackingChoices(null)).length === 0 && Object.keys(pickRetiredTrackingChoices('x')).length === 0);
local.set('rulesetConfig', { version: '11.2.0' });
local.set('securityConfig', { [UNTICKED.key]: false, [TICKED_KEY]: true });
await config.loadRulesetConfig();
await new Promise(r => setTimeout(r, 0));   // assignKnownKeys' write is not awaited by the loader
check('an unticked list is saved aside', JSON.stringify(local.get(PENDING_TRACKING_CHOICES_STORAGE_KEY)) === JSON.stringify({ [UNTICKED.rulesetId]: false }),
    JSON.stringify(local.get(PENDING_TRACKING_CHOICES_STORAGE_KEY)));
check('the old keys are dropped from stored settings', Object.hasOwn(local.get('securityConfig') ?? {}, UNTICKED.key) === false);

// ── 5. Conversion: Perform + End ──────────────────────────────────────────────────────────────────
console.log('--- 5. conversion: applied once ---');
enabledRulesets = new Set([ ...TRACKING_FILTER_RULESET_IDS, ...Object.values(TRACKING_ALLOW_COMPANIONS) ]);
sessionRules = [ ...LEFTOVER_OFF_SWITCH_IDS, UNRELATED_SESSION_RULE_ID ].map(id => ({ id, priority: 9_000, action: { type: 'allow' }, condition: {} }));
const switched = await retirement.retireSeamlessTrackingSwitches();
check('every leftover off-switch is released', sessionRules.every(r => LEFTOVER_OFF_SWITCH_IDS.includes(r.id) === false));
check('an unrelated session rule is kept', sessionRules.some(r => r.id === UNRELATED_SESSION_RULE_ID));
check('the unticked list and its own exceptions are switched off',
    switched === 1 && enabledRulesets.has(UNTICKED.rulesetId) === false && enabledRulesets.has(TRACKING_ALLOW_COMPANIONS[UNTICKED.rulesetId]) === false);
check('the ticked lists stay on', TRACKING_FILTER_RULESET_IDS.filter(id => id !== UNTICKED.rulesetId).every(id => enabledRulesets.has(id)));
check('the choice is persisted like a click on the row', local.get(OVERRIDES_STORAGE_KEY)?.[UNTICKED.rulesetId] === false);
check('the saved-aside choices are released', local.has(PENDING_TRACKING_CHOICES_STORAGE_KEY) === false);

// ── 6. Idempotent ─────────────────────────────────────────────────────────────────────────────────
console.log('--- 6. idempotent ---');
const snapshot = JSON.stringify([ [ ...enabledRulesets ].sort(), [ ...local.entries() ] ]);
check('a second run switches nothing', await retirement.retireSeamlessTrackingSwitches() === 0);
check('...and changes no state', JSON.stringify([ [ ...enabledRulesets ].sort(), [ ...local.entries() ] ]) === snapshot);

// ── 7. Failure ────────────────────────────────────────────────────────────────────────────────────
console.log('--- 7. failure keeps the choice ---');
local.set(PENDING_TRACKING_CHOICES_STORAGE_KEY, { ruleset_kees1958: false });
refuseRulesetUpdate = true;
let threw = false;
try { await retirement.retireSeamlessTrackingSwitches(); } catch { threw = true; }
refuseRulesetUpdate = false;
check('a refused switch is reported to the caller (it retries the migration)', threw);
check('...and the choice is kept for the next start', local.get(PENDING_TRACKING_CHOICES_STORAGE_KEY)?.ruleset_kees1958 === false);
check('the next start applies it', await retirement.retireSeamlessTrackingSwitches() === 1 && enabledRulesets.has('ruleset_kees1958') === false);

// ── 8. Wiring ─────────────────────────────────────────────────────────────────────────────────────
console.log('--- 8. wiring ---');
const bg = read('js/workflow/background.js');
const call = bg.indexOf('await retireSeamlessTrackingSwitches()');
check('runVersionMigration() calls the step and retries on failure',
    call !== -1 && /retryAtNextStart = true;/.test(bg.slice(call, call + 400)));
const html = read('dashboard/dashboard.html');
check('Filter lists tab: "Advertising filters" and "Tracking filters" headings',
    html.includes('>Advertising filters</h3>') && html.includes('>Tracking filters</h3>'));
const stale = REMOVED_DASHBOARD_TEXT.filter(s => html.includes(s));
check('Filter lists tab: the removed headings, sentences and Seamless settings rows are gone', stale.length === 0, stale.join(' | '));
const ui = read('dashboard/filter-manager-ui.js');
check('the tracking rows come from the one declaration (TRACKING_FILTER_RULESET_IDS)', /ids:\s*TRACKING_FILTER_RULESET_IDS/.test(ui));
check('no source still refers to the removed off-switch manager',
    [ 'js', 'dashboard', 'popup' ].every(dir => fs.readdirSync(path.join(ROOT, dir), { recursive: true })
        .filter(f => String(f).endsWith('.js'))
        .every(f => /from '[^']*worry-free-extra-manager\.js'/.test(read(path.join(dir, String(f)))) === false)));

console.log(failures === 0 ? 'PASS: the tracking filters are independent on/off lists, each with only its own exceptions.' : `FINDINGS: ${failures} failing check(s)`);
process.exit(failures === 0 ? EXIT_PASS : EXIT_FAIL);
