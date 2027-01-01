#!/usr/bin/env node
// tools/test-language-bundling.mjs — (next version) one filter per language, Spanish & Portuguese together:
//   1. table: every AdGuard Base bucket goes into an existing language filter that is compiled AFTER AdGuard Base;
//   2. conversion of saved choices (js/data/retired-language-filters.js): every combination of the old switches, twice = no change;
//   3. shipped build: no bucket of its own except "other", no retired filter, the two rows declared.
// No network, no browser. Exit 0 = pass, 1 = failed assertion.
import fs from 'fs';
import path from 'path';
import { ROOT } from './build/build-paths.mjs';
import { FILTER_LISTS } from './build/filter-lists.mjs';
import { convertRetiredLanguageChoices } from '../js/data/retired-language-filters.js';

// ── Config ──
const ES = 'ruleset_adguard_spanish', PT = 'ruleset_easylist_portuguese', OTHER = 'ruleset_dutch_unrelated';
const KEPT_BUCKET = /^ruleset_agbase_overflow_other(_unsafe)?$/, BUCKET_PREFIX = 'ruleset_agbase_overflow_';
const ROWS = [ 'es', 'pt' ];
// [ name, overrides, rows, expected overrides, expected rows ]; null = nothing to convert
const CASES = [
    [ 'nothing stored', {}, {}, null ],
    [ 'Spanish on', { [ES]: true }, {}, { [ES]: true }, { [ES]: [ 'es' ] } ],
    [ 'Spanish off', { [ES]: false }, {}, null ],
    [ 'Portuguese on', { [PT]: true }, {}, { [ES]: true }, { [ES]: [ 'pt' ] } ],
    [ 'Portuguese off', { [PT]: false }, {}, {}, {} ],
    [ 'both on', { [ES]: true, [PT]: true }, {}, { [ES]: true }, { [ES]: ROWS } ],
    [ 'Spanish on, Portuguese off', { [ES]: true, [PT]: false }, {}, { [ES]: true }, { [ES]: [ 'es' ] } ],
    [ 'Spanish off, Portuguese on', { [ES]: false, [PT]: true }, {}, { [ES]: true }, { [ES]: [ 'pt' ] } ],
    [ 'both off', { [ES]: false, [PT]: false }, {}, { [ES]: false }, {} ],
    [ 'already converted', { [ES]: true }, { [ES]: [ 'pt' ] }, null ],
    [ 'other filters untouched', { [OTHER]: true, [PT]: true }, { [OTHER]: [ 'nl' ] }, { [OTHER]: true, [ES]: true }, { [OTHER]: [ 'nl' ], [ES]: [ 'pt' ] } ],
];

let failures = 0;
function check(name, ok, detail = '') {
    console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
    if ( !ok ) { failures += 1; }
}
function sorted(map) { return JSON.stringify(Object.entries(map).sort()); }

// 1
const order = FILTER_LISTS.map(l => l.id);
for ( const list of FILTER_LISTS ) {
    for ( const { id, into } of (list.countryOverflow ?? []).filter(o => o.into !== undefined) ) {
        check(`${id} → ${into}`, order.indexOf(into) > order.indexOf(list.id));
    }
}
// 2
for ( const [ name, overrides, rows, wantOverrides, wantRows ] of CASES ) {
    const input = sorted(overrides) + sorted(rows);
    const got = convertRetiredLanguageChoices(overrides, rows);
    if ( wantOverrides === null ) { check(`${name}: nothing to convert`, got === null); continue; }
    check(name, got !== null && sorted(got.overrides) === sorted(wantOverrides) && sorted(got.countries) === sorted(wantRows), JSON.stringify(got));
    check(`${name}: input unchanged, a second run finds nothing`, sorted(overrides) + sorted(rows) === input && convertRetiredLanguageChoices(got.overrides, got.countries) === null);
}
// 3
const declared = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8')).declarative_net_request.rule_resources.map(r => r.id);
// (the extension's own id list equals the manifest's: tools/check-static-ruleset-ids.mjs)
check('manifest: no separate country bucket, no Portuguese filter', declared.every(id => (id.startsWith(BUCKET_PREFIX) === false || KEPT_BUCKET.test(id)) && id.startsWith(PT) === false));
const details = JSON.parse(fs.readFileSync(path.join(ROOT, 'rulesets/ruleset-details.json'), 'utf8'));
check('Spanish & Portuguese: two rows', JSON.stringify(details.find(d => d.id === ES)?.countries?.map(c => c.id)) === JSON.stringify(ROWS));

console.log(failures === 0 ? '\nlanguage bundling: all checks passed' : `\nlanguage bundling: ${failures} check(s) FAILED`);
process.exit(failures === 0 ? 0 : 1);
