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
    PRECEDENCE: 'js/scripting/cookie-clicker-precedence.js',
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
    check(`${path.basename(rel)}: held back = hide only, no action`, /if \( isHeldBack\(\) \) \{[\s\S]*?signalTripped\(\);[\s\S]*?hideBannerContainer\(rule\)[\s\S]*?continue;\s*\}/.test(b));
}
check('the two clickers keep separate counters', G.SAVED_RULE_KEY !== G.SEAMLESS_KEY);

// (11.3.2) Remembered loop sites — names mirrored in both page scripts, inlined in both bundles.
function msDays(ms) { return `${ms / (24 * 60 * 60 * 1000)} * 24 * 60 * 60 * 1000`; }
check('saved-rule clicker: remembered-sites names mirrored', click.includes(`const LOOP_SITES_STORAGE_KEY = '${G.SITES_STORAGE_KEY}';`)
    && click.includes(`const LOOP_SITE_TTL_MS = ${msDays(G.SITE_TTL_MS)};`) && click.includes(`const LOOP_MESSAGE = '${G.LOOP_MESSAGE}';`));
check('saved-rule clicker: a remembered site holds back unless granted its one click this session',
    /if \( isRememberedLoopSite && sessionClickGranted === false \) \{ return true; \}/.test(click)
    && click.includes(`const LOOP_CLICK_ONCE_MESSAGE = '${G.CLICK_ONCE_MESSAGE}';`) && /await askSessionClick\(\);[^\n]*\nawait waitAndClick/.test(click));
const prec = read(FILES.PRECEDENCE);
check('precedence script: remembered-sites names mirrored', prec.includes(`const LOOP_SITES_STORAGE_KEY = '${G.SITES_STORAGE_KEY}';`)
    && prec.includes(`const LOOP_SITE_TTL_MS = ${msDays(G.SITE_TTL_MS)};`) && prec.includes(`const LOOP_MESSAGE = '${G.LOOP_MESSAGE}';`)
    && prec.includes(`const LOOP_HOLD_ATTR = '${G.HOLD_ATTR}';`) && prec.includes(`const LOOP_TRIPPED_ATTR = '${G.TRIPPED_ATTR}';`)
    && prec.includes(`const LOOP_REPORT_WATCH_MS = ${G.REPORT_WATCH_MS};`));
check('precedence script: the hold mark is set before PENDING is cleared', /setAttribute\(LOOP_HOLD_ATTR[\s\S]*?finally \{\s*try \{ root\.removeAttribute\(PRECEDENCE_PENDING_ATTR\)/.test(prec));
for ( const rel of FILES.BUNDLES ) {
    const b = read(rel);
    check(`${path.basename(rel)}: hold / tripped marks inlined`, b.includes(`const LOOP_HOLD_ATTR = ${JSON.stringify(G.HOLD_ATTR)};`)
        && b.includes(`const LOOP_TRIPPED_ATTR = ${JSON.stringify(G.TRIPPED_ATTR)};`));
}

// (11.3.2) The service-worker store: validated, capped at SITES_MAX (oldest dropped), expired after SITE_TTL_MS.
const store = {};
const sessionStore = {};
globalThis.self = globalThis;
globalThis.chrome = globalThis.browser = {
    runtime: { getManifest: () => ({ version: '0.0.0' }), getURL: p => p, lastError: null, id: 'test' },
    storage: { session: {
        get: async key => (key in sessionStore ? { [key]: JSON.parse(JSON.stringify(sessionStore[key])) } : {}),
        set: async obj => { Object.assign(sessionStore, JSON.parse(JSON.stringify(obj))); },
    }, local: {
        get: async key => (key in store ? { [key]: JSON.parse(JSON.stringify(store[key])) } : {}),
        set: async obj => { Object.assign(store, JSON.parse(JSON.stringify(obj))); },
        remove: async key => { delete store[key]; },
    } },
};
function listSites() {   // the stored list, unexpired — as both clickers read it
    return (store[G.SITES_STORAGE_KEY] ?? []).filter(e => Date.now() - e.at <= G.SITE_TTL_MS);
}
const sites = await import(pathToFileURL(path.join(ROOT, 'js/core/cookie-loop-sites.js')).href);
check('store: a bad hostname is refused', await sites.rememberCookieLoopSite('not a host') === false && await sites.rememberCookieLoopSite('') === false);
check('store: a site is remembered', await sites.rememberCookieLoopSite('malwaretips.com') === true
    && (await listSites()).some(e => e.host === 'malwaretips.com'));
for ( let i = 0; i < G.SITES_MAX + 5; i++ ) { await sites.rememberCookieLoopSite(`site${i}.example`); }
const kept = await listSites();
check(`store: capped at ${G.SITES_MAX}, oldest dropped`, kept.length === G.SITES_MAX && kept.some(e => e.host === 'malwaretips.com') === false
    && kept.some(e => e.host === `site${G.SITES_MAX + 4}.example`));
store[G.SITES_STORAGE_KEY] = [ { host: 'old.example', at: Date.now() - G.SITE_TTL_MS - 1 }, { host: 'new.example', at: Date.now() } ];
const fresh = await listSites();
check('store: an entry older than SITE_TTL_MS is gone', fresh.length === 1 && fresh[0].host === 'new.example');
check('session click: once per browser session for a remembered site, never for another',
    await sites.grantSessionClick('new.example') === true && await sites.grantSessionClick('new.example') === false
    && await sites.grantSessionClick('unknown.example') === false);
check('store: forget removes the site (a new pick starts afresh)', await sites.forgetCookieLoopSite('new.example') === true
    && (await listSites()).length === 0);

if ( failures !== 0 ) { console.log(`\nFINDINGS: ${failures}`); process.exit(EXIT_FAIL); }
console.log('\nPASS: one source for the loop guard; both clickers hold back once the limit is reached.');
process.exit(EXIT_PASS);
