#!/usr/bin/env node
// ── tools/test-hide-rule-carrier.mjs ──────────────────────────────────────────────────
// Hide rules in a fast (skip-review) update, every filter list (11.4.2, next version; js/core/hide-rule-carrier.js):
//   1. difference and merge: any published file + its difference = the new file (random tables), withdrawn and new sites included;
//   2. the carrier: inert, plain ASCII without "<", refuses damaged, foreign or too much data;
//   3. the fast update's build step (tools/build/carry-hide-rules.mjs) in a temporary folder: two lists, three updates in a row, one
//      of them for a single named list;
//   4. a "site#@#selector" line in the list is kept, and wins over another list's rule in the page script's own order;
//   5. the shipped files: one valid carrier; what it carries belongs to the shipped hide-rule files;
//   6. dates in the list (tools/build/quick-fix-dates.mjs).
// Resources: one temporary folder, always removed.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { QUICKFIXES_RULESET_ID } from '../js/core/builtin-exemption-carriers.js';
import {
    HIDE_RULE_CARRIER_LIMITS, applyHideRuleSites, buildHideRuleCarrier, carriedFor, diffHideRules, isHideRuleCarrier, readHideRuleCarrier,
} from '../js/core/hide-rule-carrier.js';
import { isPopunderCarrierRule } from '../js/core/popunder-carriers.js';
import { decodeSiteTable, encodeSiteTable } from '../js/util/cosmetic-specific-data.js';
import { carryHideRuleChanges } from './build/carry-hide-rules.mjs';
import { buildCosmeticSpecificData, parseCosmeticExceptions, parseCosmeticRules, stampCosmeticSpecificData } from './build/cosmetic-data.mjs';
import { QUICK_FIX_DATES_CONFIG, findOldFixes } from './build/quick-fix-dates.mjs';

// ── Settings (one place) ──
const ROOT = path.resolve(import.meta.dirname, '..');
const OTHER_ID = 'ruleset_test_list';
function one(of, sites) { return { [OTHER_ID]: { of, sites } }; }   // the lists of a carrier with one list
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
    const carrier = readHideRuleCarrier(JSON.parse(JSON.stringify([ buildHideRuleCarrier(1, one('v', sites)) ])));
    const merged = applyHideRuleSites(before, carrier.lists[OTHER_ID].sites);
    const sorted = merged.hostnames.every((h, k) => k === 0 || merged.hostnames[k - 1].length < h.length || (merged.hostnames[k - 1].length === h.length && merged.hostnames[k - 1] < h));
    changes += Object.keys(sites).length;
    if ( refused.length !== 0 || sorted === false || plain(decodeSiteTable(merged)) !== plain(decodeSiteTable(now)) ) { wrong++; }
}
check(`${T.RANDOM_TABLES} random files: published + difference = new, in the reader's sort order`, wrong === 0 && changes > 0, `${changes} changed sites`);

// 2
const some = buildHideRuleCarrier(7, one('v1', { 'a.com': [ [ '.ad' ], [] ] }));
const popunder = { action: { type: 'allow' }, priority: some.priority, condition: { ...some.condition, initiatorDomains: [ 'a.com' ] } };
check('the carrier can never match a page: CONNECT only, reserved domain', some.condition.requestMethods.join() === 'connect' && some.condition.requestDomains.join() === 'hide-rules.invalid' && some.action.type === 'allow');
check('it is not mistaken for a pop-under carrier, nor the reverse', isPopunderCarrierRule(some) === false && isHideRuleCarrier(popunder) === false);
check('damaged, double or missing: read as none', [ [], null, [ some, some ], [ { ...some, _metadata: undefined } ], [ { ...some, _metadata: { hideRules: { lists: one('v1', { 'a.com': [ [ 5 ], [] ] }) } } } ], [ { ...some, _metadata: { hideRules: { lists: { 'x y': { of: 'v1', sites: {} } } } } } ] ].every(r => readHideRuleCarrier(r) === null));
const tooMany = Object.fromEntries(Array.from({ length: HIDE_RULE_CARRIER_LIMITS.MAX_SITES + 1 }, (_, i) => [ `s${i}.com`, [ [ '.ad' ], [] ] ]));
check('more changed sites than the cap stops the build', throws(() => buildHideRuleCarrier(1, one('v', tooMany))));
check('"<" and non-ASCII are refused per site, whole', JSON.stringify(diffHideRules(dataOf(''), dataOf('a.com##[title="<b>"]\na.com##.ok\nb.com##.réclame\nc.com##.ok'))) === '{"sites":{"c.com":[[".ok"],[]]},"refused":["a.com","b.com"]}');
const read = readHideRuleCarrier([ some ]);
const entry = { id: OTHER_ID, v: 'v1' };
check('ignored when it belongs to another file or list, or holds no difference', carriedFor({ ...entry, v: 'v2' }, read) === null &&
    carriedFor({ ...entry, id: 'ruleset_x' }, read) === null && carriedFor(entry, readHideRuleCarrier([ buildHideRuleCarrier(1, one('v1', {})) ])) === null && carriedFor(entry, null) === null);
check('applied under a version of its own', carriedFor(entry, read).version.startsWith('v1+') && carriedFor(entry, read).sites['a.com'][0][0] === '.ad');
check('only another order of the same rules is no change', JSON.stringify(diffHideRules(dataOf('a.com##.x\na.com##.y'), dataOf('a.com##.y\na.com##.x')).sites) === '{}');

// 3
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hide-rule-carrier-'));
try {
    const [ published, fresh ] = [ 'published', 'fresh' ].map(d => { const p = path.join(tmp, d); fs.mkdirSync(p); return p; });
    const ruleName = `${QUICKFIXES_RULESET_ID}.json`, IDS = [ QUICKFIXES_RULESET_ID, OTHER_ID ];
    function dataPath(dir, id) { return path.join(dir, `${id}-cosmetic-specific.json`); }
    function json(file) { return JSON.parse(fs.readFileSync(file, 'utf8')); }
    function full(dir, texts) {   // what a full build writes; texts: per list, null = the list has no hide-rule file
        const index = [];
        IDS.forEach((id, i) => {
            if ( texts[i] === null ) { return; }
            const data = dataOf(texts[i]);
            fs.writeFileSync(dataPath(dir, id), JSON.stringify(data));
            index.push({ id, v: data.v });
        });
        fs.writeFileSync(path.join(dir, 'cosmetic-files.json'), JSON.stringify(index));
        fs.writeFileSync(path.join(dir, ruleName), JSON.stringify([ { id: 1, action: { type: 'block' }, condition: { urlFilter: 'x' } }, buildHideRuleCarrier(2, {}) ], null, 2));
    }
    function result(id) {   // what the extension makes of a package with the published normal files and the new rule file
        const base = json(dataPath(published, id)), carried = carriedFor({ id, v: base.v }, readHideRuleCarrier(json(path.join(fresh, ruleName))));
        return plain(decodeSiteTable(carried === null ? base : applyHideRuleSites(base, carried.sites)));
    }
    function asFull(text) { return plain(decodeSiteTable(dataOf(text))); }
    function publish() { fs.copyFileSync(path.join(fresh, ruleName), path.join(published, ruleName)); }   // the normal files stay
    const START = [ 'a.com##.ad\nb.com##.old\nc.com##.same', 'x.com##.one\ny.com##.two' ];
    full(published, START); full(fresh, START);
    const untouched = fs.readFileSync(path.join(fresh, ruleName), 'utf8');
    carryHideRuleChanges(fresh, published);
    check('nothing changed: the rule file stays byte-identical', fs.readFileSync(path.join(fresh, ruleName), 'utf8') === untouched);

    const STEP1 = [ 'a.com##.ad\na.com##.new\nc.com##.same\nd.com#@#.other-list', 'x.com##.one\nz.com##.three' ];
    full(fresh, STEP1);
    const step1 = carryHideRuleChanges(fresh, published);
    check('fast update, two lists: changed, withdrawn and new sites, same result as a full release', IDS.every((id, i) => result(id) === asFull(STEP1[i])) && step1.dataFiles.size === 2, step1.summary.replaceAll('\n', ' '));
    publish();

    const STEP2 = [ 'b.com##.old', 'y.com##.changed' ];
    full(fresh, STEP2);
    carryHideRuleChanges(fresh, published, new Set([ OTHER_ID ]));
    check('fast update of one named list: the other keeps what was published', result(OTHER_ID) === asFull(STEP2[1]) && result(QUICKFIXES_RULESET_ID) === asFull(STEP1[0]));
    publish();

    full(fresh, [ 'b.com##.old\nc.com##.same\ne.com##.x', null ]);
    carryHideRuleChanges(fresh, published);
    check('next fast update: again the whole difference with the full release; a list without hide rules is emptied', result(QUICKFIXES_RULESET_ID) === asFull('b.com##.old\nc.com##.same\ne.com##.x') && result(OTHER_ID) === '[]');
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
const shippedVersions = new Map(JSON.parse(fs.readFileSync(path.join(ROOT, 'rulesets/cosmetic-files.json'), 'utf8')).map(e => [ e.id, e.v ]));
const shipped = readHideRuleCarrier(JSON.parse(shippedRules));
check('shipped: one valid carrier; what it carries belongs to the shipped hide-rule files', shipped !== null && Object.entries(shipped.lists).every(([ id, l ]) => l.of === shippedVersions.get(id)), shipped === null ? '' : `${Object.keys(shipped.lists).length} list(s) with carried sites`);
check('shipped rule file: plain ASCII without "<"', /^[\x00-\x3B\x3D-\x7F]*$/.test(shippedRules));

// 6
const now = Date.parse('2026-12-29');
const dated = findOldFixes('! Version: 2026.11.28\nx.com##.undated\n\n! 2026-01-05 old site\na.com##.a\nb.com##.b\n\n! 2026-12-01 new\nc.com##.c\n\n! 2026-01-01 no rules left\n', now);
check(`dates: only fixes older than ${QUICK_FIX_DATES_CONFIG.MAX_AGE_DAYS} days are named`, JSON.stringify(dated) === '{"old":[{"date":"2026-01-05","note":"old site","rules":2}],"undated":1}');

if ( failures !== 0 ) { console.log(`\nFAIL: ${failures} problem(s) with hide rules in a fast update.`); process.exit(1); }
console.log('\nPASS: a fast update can add, change and withdraw hide rules.');
