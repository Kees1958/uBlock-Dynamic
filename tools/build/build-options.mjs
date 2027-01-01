// ── tools/build/build-options.mjs ─────────────────────────────────────────────────────
// (next version) The two switches of the filter build, and the one place they are read and checked:
//   RULES  SAFE   only rulesets Chrome accepts without a full review (block and allow rules); needs --baseline
//          FULL   everything: also hide rules, scriptlets, redirects, generated files
//   SCOPE  WEST   Europe, the Americas, Australia and New Zealand, with the language filters for them
//          WORLD  every country, plus the filters of world-languages.mjs
//
// tools/build/ is shared by uBlock Dynamic (WEST) and Dynamic Ad Shield (WORLD) and is the same in both. What differs per
// extension is one file outside it: tools/filter-build.config.json ({ product, scope }).
//
// Words on the command line, in any order and any case: node tools/build-filters.mjs [SAFE|FULL] [WEST|WORLD]
//   [--baseline <last-published-extension.zip>] [<rulesetId> …]
// Left out: FULL, and the scope of this extension.
//
// Public interface: RULES, SCOPES, PRODUCT, parseBuildOptions(argv), buildOptions
// Dependencies: build-paths.mjs. Read once at load, frozen: nothing to initialise, clear or release.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './build-paths.mjs';

export const RULES  = Object.freeze({ SAFE: 'SAFE', FULL: 'FULL' });
export const SCOPES = Object.freeze({ WEST: 'WEST', WORLD: 'WORLD' });

const CONFIG_FILE = path.join(ROOT, 'tools', 'filter-build.config.json');
const BASELINE_FLAG = '--baseline';
const RULESET_ID_RE = /^ruleset_[a-z0-9_]+$/;

function readProduct() {
    const config = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
    if ( typeof config.product !== 'string' || SCOPES[config.scope] === undefined ) {
        throw new Error(`${path.relative(ROOT, CONFIG_FILE)}: needs a "product" name and a "scope" (${Object.keys(SCOPES).join(' or ')})`);
    }
    return Object.freeze({ name: config.product, scope: config.scope });
}
export const PRODUCT = readProduct();

// GUARD: an unknown word, a word said twice with another value, or a combination that cannot work throws — never a silent default.
export function parseBuildOptions(argv, product = PRODUCT) {
    const out = { rules: null, scope: null, baseline: null, rulesetIds: [] };
    function set(key, value) {
        if ( out[key] !== null && out[key] !== value ) { throw new Error(`two different values for ${key}: ${out[key]} and ${value}`); }
        out[key] = value;
    }
    for ( let i = 0; i < argv.length; i++ ) {
        const word = argv[i];
        if ( word === BASELINE_FLAG ) {
            const zip = argv[++i];
            if ( zip === undefined ) { throw new Error(`${BASELINE_FLAG} needs the last published extension zip`); }
            set('baseline', path.resolve(zip));
            continue;
        }
        const upper = word.toUpperCase();
        if ( RULES[upper] !== undefined )       { set('rules', upper); }
        else if ( SCOPES[upper] !== undefined ) { set('scope', upper); }
        else if ( RULESET_ID_RE.test(word) )    { out.rulesetIds.push(word); }
        else { throw new Error(`"${word}" is not SAFE, FULL, WEST, WORLD, ${BASELINE_FLAG} or a ruleset id`); }
    }
    out.rules ??= RULES.FULL;
    out.scope ??= product.scope;
    if ( out.rules === RULES.SAFE && out.baseline === null ) { throw new Error(`SAFE needs ${BASELINE_FLAG} <last-published-extension.zip>`); }
    if ( out.rules === RULES.FULL && (out.baseline !== null || out.rulesetIds.length > 0) ) {
        throw new Error(`${BASELINE_FLAG} and ruleset ids belong to SAFE; FULL always builds everything`);
    }
    return Object.freeze({ ...out, rulesetIds: Object.freeze(out.rulesetIds) });
}

// The options of this run. Only the entry point gets words; every other program that imports the module (the checks and
// tests, or run-full.mjs started directly) works with this extension's own scope.
const ENTRY_SCRIPT = 'build-filters.mjs';
const isEntryRun = path.basename(process.argv[1] ?? '') === ENTRY_SCRIPT;
export const buildOptions = isEntryRun
    ? parseBuildOptions(process.argv.slice(2))
    : Object.freeze({ rules: RULES.FULL, scope: PRODUCT.scope, baseline: null, rulesetIds: Object.freeze([]) });
