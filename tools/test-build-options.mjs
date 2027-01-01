#!/usr/bin/env node
// tools/test-build-options.mjs — (next version) the shared filter build's switches and its two scopes:
//   1. words on the command line: defaults, any order and case, and every wrong combination refused;
//   2. this extension keeps its own scope: no world language in FILTER_LISTS, a Russian and a Japanese site still out;
//   3. the world table: unique ids, a companion each, only AdGuard's own lists judged as AdGuard, script-address rules left out.
// No network, no browser. Exit 0 = pass, 1 = failed assertion.
import { PRODUCT, RULES, SCOPES, parseBuildOptions } from './build/build-options.mjs';
import { WORLD_LANGUAGES, WORLD_UNSAFE_COMPANIONS, withoutScriptAddressRules } from './build/world-languages.mjs';
import { FILTER_LISTS } from './build/filter-lists.mjs';
import { isTLDKept } from './build/tld-scope.mjs';
import { isTrustedScriptletSource } from '../js/data/scriptlet-policy.js';

// ── Config ──
const WEST = Object.freeze({ name: 'test', scope: SCOPES.WEST });
const ZIP = 'published.zip', ID = 'ruleset_annoyances';
const REFUSED = [ [ 'SOMETHING' ], [ 'SAFE' ], [ 'SAFE', 'FULL', '--baseline', ZIP ], [ 'WEST', 'WORLD' ], [ 'FULL', '--baseline', ZIP ], [ 'FULL', ID ], [ 'SAFE', '--baseline' ] ];
const OUT_OF_WEST = [ 'example.ru', 'example.jp', 'example.in' ], IN_WEST = [ 'example.nl', 'example.com', 'example.br' ];

let failures = 0;
function check(name, ok, detail = '') {
    console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
    if ( !ok ) { failures += 1; }
}
function refuses(argv) { try { parseBuildOptions(argv, WEST); return false; } catch { return true; } }

const plain = parseBuildOptions([], WEST);
check('no words: FULL and the extension\'s own scope', plain.rules === RULES.FULL && plain.scope === SCOPES.WEST);
const mixed = parseBuildOptions([ 'world', ID, '--baseline', ZIP, 'Safe' ], WEST);
check('any order, any case', mixed.rules === RULES.SAFE && mixed.scope === SCOPES.WORLD && mixed.baseline.endsWith(ZIP) && mixed.rulesetIds[0] === ID);
for ( const argv of REFUSED ) { check(`refused: ${argv.join(' ')}`, refuses(argv)); }

if ( PRODUCT.scope === SCOPES.WEST ) {
    check('WEST: no world language in the lists', FILTER_LISTS.every(l => WORLD_UNSAFE_COMPANIONS[l.id] === undefined));
    check('WEST: countries outside stay out, inside stay in', OUT_OF_WEST.every(h => !isTLDKept(h)) && IN_WEST.every(isTLDKept));
} else {
    check('WORLD: every world language is in the lists', WORLD_LANGUAGES.every(w => FILTER_LISTS.some(l => l.id === w.rulesetId)));
    check('WORLD: every country is kept', [ ...OUT_OF_WEST, ...IN_WEST ].every(isTLDKept));
}

const ids = WORLD_LANGUAGES.map(l => l.rulesetId);
check('world table: unique ids, a companion each', new Set(ids).size === ids.length && ids.every(i => WORLD_UNSAFE_COMPANIONS[i] !== undefined));
check('world table: trusted scriptlets only from AdGuard\'s own lists', WORLD_LANGUAGES.every(l =>
    isTrustedScriptletSource(l.source.judgedAs ?? l.source.url) === (l.by === 'AdGuard')));
const text = 'a.jp##script[src^="https://x/"]\na.jp##.ad\na.jp#?#script[data-src*="y"]\n||x.jp^$script';
check('hide rules with a script address are left out, others kept', withoutScriptAddressRules(text) === 'a.jp##.ad\n||x.jp^$script');

console.log(failures === 0 ? '\nPASS' : `\n${failures} assertion(s) failed.`);
process.exit(failures === 0 ? 0 : 1);
