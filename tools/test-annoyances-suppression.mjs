#!/usr/bin/env node
// tools/test-annoyances-suppression.mjs — ruleset_annoyances is an always-on Built-in default
// list since 10.0.7 (it used to be a Worry-free extra, suppressed outside a session by a
// requestDomains-scoped allow rule). This test asserts the OLD mechanism STAYS retired:
//   1. dnr-budgets.js no longer exports a LIVE WORRY_FREE_ANNOYANCES_RULES_BASE_ID
//      (only the RETIRED id, kept so the number is never reassigned — see that file's comment)
//   2. no extension source uses the retired id (11.2.1: static check — the session-rule manager was removed)
//   3. every shipped ruleset_annoyances block rule sits at STATIC_FILTER_LIST_PRIORITY (no
//      `priority` override), i.e. it behaves exactly like any other always-on default list
//
// Outcomes (C38): PASS / FINDINGS (fails) / DID NOT RUN (fails).
import fs from 'fs';
import path from 'path';

const ROOT = path.resolve(import.meta.dirname, '..');
const RULESET_FILE = path.join(ROOT, 'rulesets', 'ruleset_annoyances.json');

console.log('=== Worry-free annoyances suppression mechanism STAYS retired (10.0.7) ===');

function didNotRun(reason) {
    console.log(`DID NOT RUN: ${reason}`);
    console.log('A check that did not run has not passed.');
    process.exit(1);
}
if ( !fs.existsSync(RULESET_FILE) ) {
    didNotRun('rulesets/ruleset_annoyances.json is missing — build the rulesets first (tools/build-rulesets.mjs)');
}
const shippedRules = JSON.parse(fs.readFileSync(RULESET_FILE, 'utf8'));

let budgets;
try {
    budgets = await import(path.join(ROOT, 'js/core/dnr-budgets.js'));
} catch ( err ) {
    didNotRun(`cannot import js/core/dnr-budgets.js (${err.message})`);
}
const RETIRED_ID = budgets.WORRY_FREE_ANNOYANCES_RULES_RETIRED_BASE_ID;
if ( typeof RETIRED_ID !== 'number' ) {
    didNotRun('dnr-budgets.js does not export WORRY_FREE_ANNOYANCES_RULES_RETIRED_BASE_ID — the id must be kept, unused, per this project\'s retirement convention');
}

// (11.2.1) The session-rule manager this test used to drive (worry-free-extra-manager.js) was removed with every
// off-switch. Check 2 is now static: no extension source outside dnr-budgets.js names the retired id at all.
function sourceFiles(dir) {
    return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => {
        const p = path.join(dir, e.name);
        return e.isDirectory() ? sourceFiles(p) : (p.endsWith('.js') ? [ p ] : []);
    });
}
const RETIRED_NAME = 'WORRY_FREE_ANNOYANCES_RULES_RETIRED_BASE_ID';
const users = sourceFiles(path.join(ROOT, 'js'))
    .filter(f => f.endsWith(path.join('core', 'dnr-budgets.js')) === false)
    .filter(f => fs.readFileSync(f, 'utf8').includes(RETIRED_NAME));

let failures = 0;
function check(label, ok, detail = '') {
    console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}${detail ? ` — ${detail}` : ''}`);
    if ( !ok ) { failures++; }
}

check('dnr-budgets.js exports NO live WORRY_FREE_ANNOYANCES_RULES_BASE_ID (only the retired one)',
    budgets.WORRY_FREE_ANNOYANCES_RULES_BASE_ID === undefined);

check('no extension source registers anything at the retired id', users.length === 0,
    users.map(f => path.relative(ROOT, f)).join(', '));

const blockRules = shippedRules.filter(r => r.action?.type === 'block');
check('the shipped ruleset has network block rules to check', blockRules.length > 0, `${blockRules.length} block rules`);
const overridden = blockRules.filter(r => r.priority !== undefined && r.priority !== budgets.STATIC_FILTER_LIST_PRIORITY);
check('every shipped block rule sits at STATIC_FILTER_LIST_PRIORITY (no Worry-free priority override)',
    overridden.length === 0,
    overridden.length === 0 ? `${blockRules.length}/${blockRules.length} at default priority` : `${overridden.length} rules still overridden`);

if ( failures !== 0 ) {
    console.log(`\nFAIL: ${failures} problem(s) — the retired Worry-free suppression mechanism for ruleset_annoyances resurfaced.`);
    process.exit(1);
}
console.log('\nPASS: ruleset_annoyances has no Worry-free suppression mechanism — it behaves as an ordinary always-on default list.');
