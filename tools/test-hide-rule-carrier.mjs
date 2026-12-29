#!/usr/bin/env node
// ── tools/test-hide-rule-carrier.mjs ──────────────────────────────────────────────────
// Hide rules in a fast (skip-review) update of the Bad filter fixes list (11.4.2; js/core/hide-rule-carrier.js):
//   1. difference and merge: any published file + its difference = the new file (random tables), withdrawn and new sites included;
//   2. the carrier: inert, plain ASCII without "<", refuses damaged, foreign or too much data;
//   3. the fast update's build step (tools/build/carry-hide-rules.mjs) in a temporary folder, twice in a row;
//   4. a "site#@#selector" line in the list is kept, and wins over another list's rule in the page script's own order;
//   5. the shipped files: one valid carrier without differences, tied to the shipped hide-rule file;
//   6. dates in the list (tools/build/quick-fix-dates.mjs).
// Resources: one temporary folder, always removed.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { QUICKFIXES_RULESET_ID } from '../js/core/builtin-exemption-carriers.js';
import {
    HIDE_RULE_CARRIER_LIMITS, applyHideRuleSites, buildHideRuleCarrier, carriedVersion, diffHideRules, isHideRuleCarrier, readHideRuleCarrier,
} from '../js/core/hide-rule-carrier.js';
import { isPopunderCarrierRule } from '../js/core/popunder-carriers.js';
import { decodeSiteTable, encodeSiteTable } from '../js/util/cosmetic-specific-data.js';
import { carryHideRuleChanges } from './build/carry-hide-rules.mjs';
import { buildCosmeticSpecificData, parseCosmeticExceptions, parseCosmeticRules, stampCosmeticSpecificData } from './build/cosmetic-data.mjs';
import { QUICK_FIX_DATES_CONFIG, findOldFixes } from './build/quick-fix-dates.mjs';

// ── Settings (one place) ──
const ROOT = path.resolve(import.meta.dirname, '..');
const T = Object.freeze({ RANDOM_TABLES: 300, SEED: 20261229, SITES: [ 'a.com', 'bb.com', 'www.a.com', 'kat.*', 'x.nl', 'ccc.org' ], SELECTORS: [ '.ad', '#top', 'div[id*="Ad"], .b', 'a > b', '.c:has(.d)' ] });
let failures = 0;
function check(label, ok, detail = '') {
    console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}${detail ? ` — ${detail}` : ''}`);
    if ( !ok ) { failures++; }
}
function throws(fn) { try { fn(); return false; } catch { return true; } }
let seed = T.SEED;
function rnd(n) { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7FFFFFFF; return (seed >>> 8) % n; }
function dataOf(text) { return stampCosmeticSpecificData(buildCosmeticSpecificData(parseCosmeticRules(text), parseCosmeticExceptions(text), true)); }
function plain(table) { return JSON.stringify([ ...table ].filter(([ , v ]) => v.hide.length + v.unhide.length > 0).sort((a, b) => (a[0] < b[0] ? -1 : 1))); }

// 1
function randomTable() {
    const table = new Map();
    for ( const site of T.SITES ) {
        if ( rnd(2) === 0 ) { continue; }
        table.set(site, { hide: T.SELECTORS.filter(() => rnd(3) === 0), unhide: T.SELECTORS.filter(() => rnd(6) === 0) });
    }
    return table;
}
let wrong = 0, changes = 0;
for ( let i = 0; i < T.RANDOM_TABLES; i++ ) {
    const before = encodeSiteTable(randomTable()), now = encodeSiteTable(randomTable());
    const { sites, refused } = diffHideRules(before, now);
    const carrier = readHideRuleCarrier(JSON.parse(JSON.stringify([ buildHideRuleCarrier(1, 'v', sites) ])));
    const merged = applyHideRuleSites(before, carrier.sites);
    const sorted = merged.hostnames.every((h, k) => k === 0 || merged.hostnames[k - 1].length < h.length || (merged.hostnames[k - 1].length === h.length && merged.hostnames[k - 1] < h));
    changes += Object.keys(sites).length;
    if ( refused.length !== 0 || sorted === false || plain(decodeSiteTable(merged)) !== plain(decodeSiteTable(now)) ) { wrong++; }
}
check(`${T.RANDOM_TABLES} random files: published + difference = new, in the reader's sort order`, wrong === 0 && changes > 0, `${changes} changed sites`);

// 2
const some = buildHideRuleCarrier(7, 'v1', { 'a.com': [ [ '.ad' ], [] ] });
const popunder = { action: { type: 'allow' }, priority: some.priority, condition: { ...some.condition, initiatorDomains: [ 'a.com' ] } };
check('the carrier can never match a page: CONNECT only, reserved domain', some.condition.requestMethods.join() === 'connect' && some.condition.requestDomains.join() === 'hide-rules.invalid' && some.action.type === 'allow');
check('it is not mistaken for a pop-under carrier, nor the reverse', isPopunderCarrierRule(some) === false && isHideRuleCarrier(popunder) === false);
check('damaged, double or missing: read as none', [ [], null, [ some, some ], [ { ...some, _metadata: undefined } ], [ { ...some, _metadata: { hideRules: { of: 'v1', sites: { 'a.com': [ [ 5 ], [] ] } } } } ] ].every(r => readHideRuleCarrier(r) === null));
const tooMany = Object.fromEntries(Array.from({ length: HIDE_RULE_CARRIER_LIMITS.MAX_SITES + 1 }, (_, i) => [ `s${i}.com`, [ [ '.ad' ], [] ] ]));
check('more changed sites than the cap stops the build', throws(() => buildHideRuleCarrier(1, 'v', tooMany)));
check('"<" and non-ASCII are refused per site, whole', JSON.stringify(diffHideRules(dataOf(''), dataOf('a.com##[title="<b>"]\na.com##.ok\nb.com##.réclame\nc.com##.ok'))) === '{"sites":{"c.com":[[".ok"],[]]},"refused":["a.com","b.com"]}');
const read = readHideRuleCarrier([ some ]);
check('ignored when it belongs to another file, or holds no difference', carriedVersion('v2', read) === null && carriedVersion('v1', read) === `v1+${read.v}` && carriedVersion('v1', readHideRuleCarrier([ buildHideRuleCarrier(1, 'v1', {}) ])) === null && carriedVersion('v1', null) === null);

// 3
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hide-rule-carrier-'));
try {
    const [ published, fresh ] = [ 'published', 'fresh' ].map(d => { const p = path.join(tmp, d); fs.mkdirSync(p); return p; });
    const dataName = `${QUICKFIXES_RULESET_ID}-cosmetic-specific.json`, ruleName = `${QUICKFIXES_RULESET_ID}.json`;
    function full(dir, text) {   // what a full build writes
        const data = dataOf(text);
        fs.writeFileSync(path.join(dir, dataName), JSON.stringify(data));
        fs.writeFileSync(path.join(dir, ruleName), JSON.stringify([ { id: 1, action: { type: 'block' }, condition: { urlFilter: 'x' } }, buildHideRuleCarrier(2, data.v, {}) ]));
        return data;
    }
    function result() {   // what the extension makes of a package with the published normal file and the new rule file
        const base = JSON.parse(fs.readFileSync(path.join(published, dataName), 'utf8'));
        const carrier = readHideRuleCarrier(JSON.parse(fs.readFileSync(path.join(fresh, ruleName), 'utf8')));
        return carriedVersion(base.v, carrier) === null ? base : applyHideRuleSites(base, carrier.sites);
    }
    full(published, 'a.com##.ad\nb.com##.old\nc.com##.same');
    const first = full(fresh, 'a.com##.ad\na.com##.new\nc.com##.same\nd.com#@#.other-list');
    const step1 = carryHideRuleChanges(fresh, published);
    check('fast update: changed, withdrawn and new sites carried, same result as a full release', plain(decodeSiteTable(result())) === plain(decodeSiteTable(first)) && step1.dataFile === dataName && step1.summary.includes('3 changed'), step1.summary);
    fs.copyFileSync(path.join(fresh, ruleName), path.join(published, ruleName));   // published now; its normal file is unchanged
    const second = full(fresh, 'b.com##.old\nc.com##.same\ne.com##.x');
    carryHideRuleChanges(fresh, published);
    check('next fast update: again the whole difference with the full release', plain(decodeSiteTable(result())) === plain(decodeSiteTable(second)));
    fs.writeFileSync(path.join(published, ruleName), '[]');
    check('published code without a carrier: refused', throws(() => carryHideRuleChanges(fresh, published)));
} finally {
    fs.rmSync(tmp, { recursive: true, force: true });
}

// 4
const own = decodeSiteTable(dataOf('a.com##.x\na.com#@#.x\na.com#@#.of-adguard'));
check('the list\'s own exceptions are kept, for other lists\' rules', JSON.stringify(own.get('a.com')) === '{"hide":[],"unhide":[".x",".of-adguard"]}');
const reader = fs.readFileSync(path.join(ROOT, 'js/scripting/css-specific.js'), 'utf8');
check('the page script applies exceptions after collecting every list', reader.indexOf('selectorsFromRuleset(a, result)') < reader.indexOf('selectors.delete(selector)') && reader.includes('data.selectors[~iselector]'));

// 5
const shippedRules = fs.readFileSync(path.join(ROOT, 'rulesets', `${QUICKFIXES_RULESET_ID}.json`), 'utf8');
const shippedData = JSON.parse(fs.readFileSync(path.join(ROOT, 'rulesets', `${QUICKFIXES_RULESET_ID}-cosmetic-specific.json`), 'utf8'));
const shipped = readHideRuleCarrier(JSON.parse(shippedRules));
check('shipped: one valid carrier, tied to the shipped hide-rule file', shipped !== null && shipped.of === shippedData.v, shipped === null ? '' : `${Object.keys(shipped.sites).length} carried site(s)`);
check('shipped rule file: plain ASCII without "<"', /^[\x00-\x3B\x3D-\x7F]*$/.test(shippedRules));

// 6
const now = Date.parse('2026-12-29');
const dated = findOldFixes('! Version: 2026.11.28\nx.com##.undated\n\n! 2026-01-05 old site\na.com##.a\nb.com##.b\n\n! 2026-12-01 new\nc.com##.c\n\n! 2026-01-01 no rules left\n', now);
check(`dates: only fixes older than ${QUICK_FIX_DATES_CONFIG.MAX_AGE_DAYS} days are named`, JSON.stringify(dated) === '{"old":[{"date":"2026-01-05","note":"old site","rules":2}],"undated":1}');

if ( failures !== 0 ) { console.log(`\nFAIL: ${failures} problem(s) with hide rules in a fast update.`); process.exit(1); }
console.log('\nPASS: a fast update can add, change and withdraw hide rules.');
