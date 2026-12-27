#!/usr/bin/env node
// tools/test-cmp-learned-blocks.mjs — (11.3.1) learned per-site cookie banner blocks, HARD check.
//
// Drives the REAL js/core/cmp-learned-blocks.js and js/core/matrix-block-rules.js against a mocked chrome API
// (storage.local, DNR dynamic + session rules, webRequest.onErrorOccurred):
//   Initiate — registerCmpLearnedBlocks() attaches ONE script-only listener, also when called twice;
//   Perform  — in DECLINE mode (loader-block session rules present) a blocked Didomi / AppConsent script on a site saves
//              a 3P-code block for that (site, CMP domain), labelled origin 'cookie-banner' with the CMP name, and a
//              dynamic DNR rule; the matcher understands both urlFilter shapes ('||host^' and '/path^');
//   Refuse   — nothing is saved: outside decline mode, on a saved-rule (exempt) site, for a first-party copy, for a
//              non-blocked error, for a non-CMP script, or when the user already has an override for that pair;
//   End      — a user change to a learned pair drops the label (it is the user's rule now); deleting removes the rule.
// Exit 0 = pass, 1 = failed assertion, 2 = could not run (C38).
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
globalThis.self = globalThis;

// ── Config (one place) ────────────────────────────────────────────────────────
const ROOT = path.resolve(import.meta.dirname, '..');
const BLOCKED = 'net::ERR_BLOCKED_BY_CLIENT';
const CASES = Object.freeze({
    DIDOMI_URL:     'https://sdk.privacy-center.org/v2/loader.js',
    APPCONSENT_URL: 'https://cdn.appconsent.io/loader.js',
    SP_FIRST_PARTY: 'https://cmp.vg.no/unified/wrapperMessagingWithoutDetection.js',
    SP_PATH_NEAR:   'https://cdn.example.net/wrapperMessagingWithoutDetection.jsx',   // must NOT match '/…js^'
    OTHER_URL:      'https://cdn.example.net/app.js',
    SITE:           'https://www.nrc.nl',
    SITE2:          'https://www.station-drivers.com',
    EXEMPT_SITE:    'https://www.bbc.com',
    EXEMPT_HOST:    'www.bbc.com',
    USER_SITE:      'https://user.example',
});
const EXIT_PASS = 0, EXIT_FAIL = 1, EXIT_DID_NOT_RUN = 2;

let failures = 0;
function check(name, ok, detail = '') {
    console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
    if ( !ok ) { failures += 1; }
}
function didNotRun(msg) { console.log(`DID NOT RUN: ${msg}`); process.exit(EXIT_DID_NOT_RUN); }

// ── Mocked chrome API ─────────────────────────────────────────────────────────
const store = {};
let dynamicRules = [];
let sessionRules = [];
const listeners = [];
globalThis.chrome = globalThis.browser = {
    runtime: { getManifest: () => ({ version: '0.0.0' }), getURL: p => p, lastError: null, id: 'test' },
    storage: { local: {
        get: async key => (key in store ? { [key]: JSON.parse(JSON.stringify(store[key])) } : {}),
        set: async obj => { Object.assign(store, JSON.parse(JSON.stringify(obj))); },
        remove: async () => {},
    } },
    webRequest: { onErrorOccurred: {
        addListener(fn, filter) { listeners.push({ fn, filter }); },
        hasListener(fn) { return listeners.some(l => l.fn === fn); },
        removeListener() {},
    } },
    declarativeNetRequest: {
        getDynamicRules: async () => JSON.parse(JSON.stringify(dynamicRules)),
        updateDynamicRules: async ({ removeRuleIds = [], addRules = [] }) => {
            const ids = new Set(removeRuleIds);
            dynamicRules = [ ...dynamicRules.filter(r => !ids.has(r.id)), ...JSON.parse(JSON.stringify(addRules)) ];
        },
        getSessionRules: async () => JSON.parse(JSON.stringify(sessionRules)),
        updateSessionRules: async () => {},
    },
};

function load(p) { return import(pathToFileURL(path.join(ROOT, p)).href); }
let learn, matrix, B, data;
try {
    learn  = await load('js/core/cmp-learned-blocks.js');
    matrix = await load('js/core/matrix-block-rules.js');
    B      = await load('js/core/dnr-budgets.js');
    data   = await load('js/data/cmp-loader-blocks.js');
} catch (e) {
    didNotRun(`could not import the real modules: ${e.message}`);
}

// Decline mode on = one session rule per loader block (what cmp-loader-block-manager.js installs).
function declineModeOn(exempt = []) {
    sessionRules = data.CMP_LOADER_BLOCKS.map((entry, i) => ({
        id: B.CMP_LOADER_BLOCK_RULES_BASE_ID + i, priority: B.CMP_LOADER_BLOCK_PRIORITY, action: { type: 'block' },
        condition: { urlFilter: entry.urlFilter, resourceTypes: [ 'script' ], ...(exempt.length ? { excludedInitiatorDomains: exempt } : {}) },
    }));
}
async function blocked(url, initiator, error = BLOCKED) {
    return learn.handleBlockedScript({ url, initiator, error, type: 'script', tabId: 1 });
}
async function pair(site, domain) { await matrix.ensureMatrixChoicesLoaded(); return matrix.matrixChoiceOf(site, domain); }

// ── Initiate ──────────────────────────────────────────────────────────────────
learn.registerCmpLearnedBlocks();
learn.registerCmpLearnedBlocks();
check('initiate: one listener, also after a second register call', listeners.length === 1);
check('initiate: the listener only sees scripts', JSON.stringify(listeners[0]?.filter.types) === JSON.stringify([ 'script' ]));
// Next version (owner 2026-12-09): the filter names only the CMP loader addresses, not <all_urls> — Chrome then wakes the
// worker only for a blocked cookie-banner loader, not for every blocked ad script. Chrome's match-pattern rules, here as
// a small matcher: scheme '*' = http/https, host '*.h' = h and its subdomains, host '*' = any, path '*' = anything
// (Chrome matches the path pattern against path + query).
function matchPatternRe(pattern) {
    const m = /^(\*|https?):\/\/([^/]+)(\/.*)$/.exec(pattern);
    if ( m === null ) { return null; }
    function esc(t) { return t.replace(/[.+?^${}()|[\]\\]/g, '\\$&'); }
    const host = m[2] === '*' ? '[^/]+' : m[2].startsWith('*.') ? `(?:[^/]+\\.)?${esc(m[2].slice(2))}` : esc(m[2]);
    const path = m[3].split('*').map(esc).join('.*');
    return new RegExp(`^${m[1] === '*' ? 'https?' : m[1]}://${host}${path}$`);
}
const watched = listeners[0]?.filter.urls ?? [];
function watches(url) {
    const u = new URL(url);
    return watched.some(p => matchPatternRe(p)?.test(`${u.protocol}//${u.hostname}${u.pathname}${u.search}`));
}
check('initiate (next version): the filter is not <all_urls>, one pattern per loader block at most',
    watched.includes('<all_urls>') === false && watched.length > 0 && JSON.stringify(watched) === JSON.stringify(learn.watchUrls()), JSON.stringify(watched));
check('initiate (next version): every pattern is a valid match pattern', watched.every(p => matchPatternRe(p) !== null), JSON.stringify(watched));
const LOADER_URLS = [ CASES.DIDOMI_URL, CASES.APPCONSENT_URL, CASES.SP_FIRST_PARTY,
    'https://global.ketchcdn.com/web/v3/config/nyt/website/boot.js', 'https://transcend-cdn.com/cm/abc/ui.js',
    'https://cdn.iubenda.com/cs/iubenda_cs.js', 'https://cs.iubenda.com/autoblocking/1.js', 'https://cmp.inmobi.com/choice/x/site.com/choice.js',
    'https://cmp.quantcast.com/choice/x/choice.js', 'https://fundingchoicesmessages.google.com/i/pub-1?ers=1' ];
check('initiate (next version): every loader address the matcher knows is in the filter (no coverage lost)',
    LOADER_URLS.every(u => learn.cmpLoaderBlockFor(u) === null || watches(u)), LOADER_URLS.filter(u => !watches(u)));
check('initiate (next version): an ordinary blocked ad script is not in the filter',
    watches('https://securepubads.g.doubleclick.net/tag/js/gpt.js') === false && watches('https://ads.example/x.js') === false);

// ── Matcher ───────────────────────────────────────────────────────────────────
check('match: ||privacy-center.org^ covers sdk.privacy-center.org (Didomi)', learn.cmpLoaderBlockFor(CASES.DIDOMI_URL)?.entry.cmp === 'Didomi');
check('match: ||cdn.appconsent.io^ (AppConsent)', learn.cmpLoaderBlockFor(CASES.APPCONSENT_URL)?.entry.cmp === 'AppConsent');
check('match: /wrapperMessagingWithoutDetection.js^ (Sourcepoint)', learn.cmpLoaderBlockFor(CASES.SP_FIRST_PARTY)?.entry.cmp === 'Sourcepoint');
check('match: the path shape needs a separator after it (".jsx" is not the loader)', learn.cmpLoaderBlockFor(CASES.SP_PATH_NEAR) === null);
check('match (11.3.2): ||global.ketchcdn.com/web/v*/config/*/boot.js', learn.cmpLoaderBlockFor('https://global.ketchcdn.com/web/v3/config/nyt/website/boot.js')?.entry.cmp === 'Ketch');
check('match (11.3.2): Transcend ui.js yes, airgap.js no', learn.cmpLoaderBlockFor('https://transcend-cdn.com/cm/abc/ui.js')?.entry.cmp === 'Transcend'
    && learn.cmpLoaderBlockFor('https://transcend-cdn.com/cm/abc/airgap.js') === null);
check('match (11.3.2): iubenda cookie solution yes, its policy embed no', learn.cmpLoaderBlockFor('https://cdn.iubenda.com/cs/iubenda_cs.js')?.entry.cmp === 'iubenda'
    && learn.cmpLoaderBlockFor('https://cdn.iubenda.com/iubenda.js') === null);
check('match (11.3.2): InMobi, Quantcast, Funding Choices', learn.cmpLoaderBlockFor('https://cmp.inmobi.com/choice/x/site.com/choice.js')?.entry.cmp === 'InMobi CMP'
    && learn.cmpLoaderBlockFor('https://cmp.quantcast.com/choice/x/choice.js')?.entry.cmp === 'Quantcast Choice'
    && learn.cmpLoaderBlockFor('https://fundingchoicesmessages.google.com/i/pub-1?ers=1')?.entry.cmp === 'Google Funding Choices');
check('match: an unrelated script matches nothing', learn.cmpLoaderBlockFor(CASES.OTHER_URL) === null);

// ── Refuse: not decline mode ─────────────────────────────────────────────────
sessionRules = [];
check('refuse: no loader-block session rule (not decline mode) -> nothing saved', await blocked(CASES.DIDOMI_URL, CASES.SITE) === false
    && await pair('nrc.nl', 'privacy-center.org') === undefined);

// ── Perform ───────────────────────────────────────────────────────────────────
declineModeOn([ CASES.EXEMPT_HOST ]);
check('perform: decline mode + blocked Didomi script on nrc.nl -> saved', await blocked(CASES.DIDOMI_URL, CASES.SITE) === true);
const didomi = await pair('nrc.nl', 'privacy-center.org');
check('perform: a 3P-code block, 3P-all untouched', didomi?.code === 'block' && didomi?.all === null);
check('perform: labelled cookie-banner with the CMP name', didomi?.origin === 'cookie-banner' && didomi?.cmp === 'Didomi');
const rule = dynamicRules.find(r => r.condition.initiatorDomains?.[0] === 'nrc.nl' && r.condition.requestDomains?.[0] === 'privacy-center.org');
check('perform: a dynamic DNR block rule for scripts/frames on that site only',
    rule?.action.type === 'block' && rule.condition.resourceTypes?.includes('script') && rule.condition.domainType === 'thirdParty');
const listed = (await matrix.getMatrixBlockRules()).find(r => r.site === 'nrc.nl');
check('perform: Manage custom rules gets origin and cmp', listed?.origin === 'cookie-banner' && listed?.cmp === 'Didomi');
check('perform: AppConsent on station-drivers.com saved too', await blocked(CASES.APPCONSENT_URL, CASES.SITE2) === true
    && (await pair('station-drivers.com', 'appconsent.io'))?.cmp === 'AppConsent');
const writes = JSON.stringify(store);
check('perform: the same pair again this worker life -> no second save', await blocked(CASES.DIDOMI_URL, CASES.SITE) === false && JSON.stringify(store) === writes);

// ── Refuse ────────────────────────────────────────────────────────────────────
check('refuse: a saved-rule (exempt) site', await blocked(CASES.DIDOMI_URL, CASES.EXEMPT_SITE) === false && await pair('bbc.com', 'privacy-center.org') === undefined);
check('refuse: a first-party copy (cmp.vg.no on vg.no)', await blocked(CASES.SP_FIRST_PARTY, 'https://www.vg.no') === false && await pair('vg.no', 'vg.no') === undefined);
check('refuse: an error that is not a block', await blocked(CASES.DIDOMI_URL, 'https://other.example', 'net::ERR_FAILED') === false);
check('refuse: a blocked script that is not a CMP', await blocked(CASES.OTHER_URL, 'https://other.example') === false);
check('refuse: a non-web initiator', await blocked(CASES.DIDOMI_URL, 'chrome-extension://abc') === false);
await matrix.importMatrixOverrides([ { site: 'user.example', domain: 'privacy-center.org', code: 'allow' } ]);   // an older scripts-and-frames choice
check('refuse: the user already allowed that pair -> left as the user set it',
    await blocked(CASES.DIDOMI_URL, CASES.USER_SITE) === false && (await pair('user.example', 'privacy-center.org'))?.code === 'allow'
    && (await pair('user.example', 'privacy-center.org'))?.origin === undefined);

// ── Import guard ──────────────────────────────────────────────────────────────
await matrix.importMatrixOverrides([
    { site: 'imp.example', domain: 'a.example', code: 'block', origin: 'cookie-banner', cmp: 'Didomi' },
    { site: 'imp.example', domain: 'b.example', code: 'block', origin: 'made-up', cmp: 'x' },
    { site: 'imp.example', domain: 'c.example', code: 'block', origin: 'cookie-banner', cmp: 'x'.repeat(500) },
]);
const imp = Object.fromEntries([ 'a', 'b', 'c' ].map(n => [ `${n}.example`, matrix.matrixChoiceOf('imp.example', `${n}.example`) ]));
check('import: a valid origin is kept', imp['a.example']?.origin === 'cookie-banner' && imp['a.example']?.cmp === 'Didomi');
check('import: an unknown origin is dropped', imp['b.example']?.origin === undefined);
check('import: an over-long CMP name is dropped (label kept)', imp['c.example']?.origin === 'cookie-banner' && imp['c.example']?.cmp === '');

// ── End ───────────────────────────────────────────────────────────────────────
await matrix.setMatrixChoice('nrc.nl', 'privacy-center.org', 'block');
const changed = await pair('nrc.nl', 'privacy-center.org');
check('end: a user change makes it the user\'s rule (label dropped)', changed?.origin === undefined && changed?.code === null && changed?.all === 'block');
const uid = (await matrix.getMatrixBlockRules()).find(r => r.site === 'station-drivers.com')?.uid;
await matrix.deleteMatrixBlockRule(uid);
check('end: deleting a learned rule removes it and its DNR rule', await pair('station-drivers.com', 'appconsent.io') === undefined
    && dynamicRules.some(r => r.condition.initiatorDomains?.[0] === 'station-drivers.com') === false);

// (next version) Saving a click rule for a site takes its learned blocks away, so the banner loads and can be clicked.
await matrix.importMatrixOverrides([ { site: 'click.example', domain: 'own.example', all: 'block' },
    { site: 'click.example', domain: 'cmp.example', code: 'block', origin: 'cookie-banner', cmp: 'Didomi' } ]);
await matrix.removeCookieBannerBlocks('click.example');
check('a click rule removes the site\'s learned block (and its DNR rule), not the user\'s own', await pair('click.example', 'cmp.example') === undefined
    && (await pair('click.example', 'own.example'))?.all === 'block' && dynamicRules.some(r => r.condition.requestDomains?.[0] === 'cmp.example') === false);
const saveRoute = fs.readFileSync(path.join(ROOT, 'js/workflow/cookie-clicker-routes.js'), 'utf8');
check('the save route does that before it registers the clicker', /removeCookieBannerBlocks\([\s\S]*await registerCookieClickerContentScripts\(\)/.test(saveRoute));

if ( failures !== 0 ) {
    console.log(`\nFINDINGS: ${failures} — learned cookie banner blocks are broken.`);
    process.exit(EXIT_FAIL);
}
console.log('\nPASS: learned cookie banner blocks are saved only in decline mode, labelled, guarded, and removable.');
process.exit(EXIT_PASS);
