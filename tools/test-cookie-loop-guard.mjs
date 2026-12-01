#!/usr/bin/env node
// tools/test-cookie-loop-guard.mjs — (11.3.1) the click-loop guard's numbers are declared once, HARD check.
//
// js/data/cookie-loop-guard.js holds them; the saved-rule clicker (js/scripting/cookie-clicker-click.js, a content
// script that cannot import) MIRRORS them, and tools/build-autodeny-bundle.mjs inlines them into both Seamless surfing
// bundles. This proves every copy equals the source, and that both clickers hold back an action once the limit is
// reached. Behaviour in a real browser: tools/e2e-cookie-banners.mjs 1e (saved rule) and 1f (Seamless surfing).
// Exit 0 = pass, 1 = failed assertion, 2 = could not run (C38).
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = path.resolve(import.meta.dirname, '..');
const FILES = Object.freeze({
    CLICK:   'js/scripting/cookie-clicker-click.js',
    BUNDLES: Object.freeze([ 'js/scripting/autodeny-snippets.generated.js', 'js/scripting/autoaccept-snippets.generated.js' ]),
});
const EXIT_PASS = 0, EXIT_FAIL = 1, EXIT_DID_NOT_RUN = 2;

let failures = 0;
function check(name, ok, detail = '') {
    console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
    if ( !ok ) { failures += 1; }
}
let G;
try {
    ({ COOKIE_LOOP_GUARD: G } = await import(pathToFileURL(path.join(ROOT, 'js/data/cookie-loop-guard.js')).href));
} catch (e) {
    console.log(`DID NOT RUN: ${e.message}`);
    process.exit(EXIT_DID_NOT_RUN);
}
function read(rel) { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); }

const click = read(FILES.CLICK);
check('saved-rule clicker: key mirrors SAVED_RULE_KEY', click.includes(`const LOOP_GUARD_KEY = '${G.SAVED_RULE_KEY}';`));
check('saved-rule clicker: NAV_MS mirrored', click.includes(`const LOOP_GUARD_NAV_MS = ${G.NAV_MS};`));
check('saved-rule clicker: MAX_LOADS mirrored', click.includes(`const LOOP_GUARD_MAX_LOADS = ${G.MAX_LOADS};`));
check('saved-rule clicker: a detected loop returns before clicking',
    /if \( isClickLoopDetected\(\) \) \{[\s\S]*?return \{ remaining: \[\], clickedAny \};[\s\S]*?countClickThisLoad\(\);\s*clickElement\(el\);/.test(click));
check('saved-rule clicker: one click per press (no dispatched click event beside el.click())',
    click.includes("new MouseEvent('click'") === false);
for ( const rel of FILES.BUNDLES ) {
    const b = read(rel);
    check(`${path.basename(rel)}: guard values inlined from the source`, b.includes(`const LOOP_KEY = ${JSON.stringify(G.SEAMLESS_KEY)};`)
        && b.includes(`const LOOP_NAV_MS = ${G.NAV_MS};`) && b.includes(`const LOOP_MAX_LOADS = ${G.MAX_LOADS};`));
    check(`${path.basename(rel)}: held back = hide only, no action`, /if \( holdBackActions \) \{[\s\S]*?hideBannerContainer\(rule\)[\s\S]*?continue;\s*\}/.test(b));
}
check('the two clickers keep separate counters', G.SAVED_RULE_KEY !== G.SEAMLESS_KEY);

if ( failures !== 0 ) { console.log(`\nFINDINGS: ${failures}`); process.exit(EXIT_FAIL); }
console.log('\nPASS: one source for the loop guard; both clickers hold back once the limit is reached.');
process.exit(EXIT_PASS);
