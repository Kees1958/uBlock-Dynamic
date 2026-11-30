#!/usr/bin/env node
// tools/test-privacy-rule-scope.mjs — (11.2.2, owner's decision 2026-11-30) Fingerprint inspector rules are saved wider:
// for the site's DOMAIN, and a "Hidden 1x1 tracking frame" / "Tracking pixel image" rule for its third-party SOURCE HOST
// (unless websites need that host) or — (11.3.0, owner's decision) — its same-site HOST (was its first folder). HARD check against the REAL
// modules, browser APIs mocked (C42):
//   1. site domain     — www.nu.nl -> nu.nl, edition.cnn.com -> cnn.com, www.bbc.co.uk -> bbc.co.uk; IP, single label, '*' kept
//   2. address level   — third-party -> whole host; a host sites need (payment/sign-in: js.stripe.com) -> exact address;
//                        same-site -> its whole host (11.3.0; was the first folder); not a web address -> null
//   3. other rules     — only widened to the domain, arguments untouched
//   4. Select / Block All route — the stored rule is the widened one (the panel sends the rule as observed)
//   5. coverage        — a saved wider rule hides the rows it covers (the scriptlet's own substring match), not others
//   6. conversion      — the owner's screenshot rules (www.nu.nl per-article frames, CNN, Fox) widened and merged into
//                        the earliest rule; imported and exception rules untouched; idempotent (no second write)
//   7. wiring          — runVersionMigration() runs it and retries; owners release the breakage data (matrix + inspector)
// Exit 0 = pass, 1 = failed assertion, 2 = could not run (C38).
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

// ── Config ────────────────────────────────────────────────────────────────────────────────────────
const ROOT = path.resolve(import.meta.dirname, '..');
const STORAGE_KEY = 'customScriptletRules';                 // js/core/custom-scriptlets.js STORAGE_KEY
const SRC = 'prevent-element-src-loading';
const EXIT_PASS = 0, EXIT_FAIL = 1, EXIT_DID_NOT_RUN = 2;

let failures = 0;
function check(name, ok, detail = '') {
    console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
    if ( !ok ) { failures += 1; }
}
function didNotRun(msg) { console.log(`DID NOT RUN: ${msg}`); process.exit(EXIT_DID_NOT_RUN); }
function read(rel) { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); }
function clone(v) { return v === undefined ? v : JSON.parse(JSON.stringify(v)); }

// ── Mocked chrome API ─────────────────────────────────────────────────────────────────────────────
const local = new Map();
let writes = 0;
function mkArea(store, countWrites) { return {
    get: async keys => {
        const names = keys === null || keys === undefined ? [ ...store.keys() ] : typeof keys === 'string' ? [ keys ] : Array.isArray(keys) ? keys : Object.keys(keys);
        return Object.fromEntries(names.filter(k => store.has(k)).map(k => [ k, clone(store.get(k)) ]));
    },
    set: async obj => { if ( countWrites ) { writes++; } for ( const [ k, v ] of Object.entries(obj) ) { store.set(k, clone(v)); } },
    remove: async keys => { for ( const k of (typeof keys === 'string' ? [ keys ] : keys) ) { store.delete(k); } },
    setAccessLevel: async () => {},
}; }
globalThis.self = globalThis;
globalThis.chrome = globalThis.browser = {
    runtime: { getManifest: () => ({ version: '11.2.2', declarative_net_request: { rule_resources: [] } }), getURL: p => p, id: 'test', lastError: null, onMessage: { addListener() {} } },
    storage: { local: mkArea(local, true), session: mkArea(new Map(), false), onChanged: { addListener() {} } },
    scripting: { executeScript: async () => [], registerContentScripts: async () => {}, unregisterContentScripts: async () => {}, getRegisteredContentScripts: async () => [] },
    webNavigation: { getAllFrames: async () => [] },
    alarms: { create: async () => {}, clear: async () => true, get: async () => undefined, onAlarm: { addListener() {} } },
    tabs: { query: async () => [], get: async () => ({}) },
    declarativeNetRequest: { getSessionRules: async () => [], updateSessionRules: async () => {} },
};
globalThis.fetch = async () => ({ json: async () => null });   // breakage data files: "no data" (degrades, never throws)

let S, routes;
try {
    S = await import(pathToFileURL(path.join(ROOT, 'js/core/privacy-rule-scope.js')).href);
    routes = await import(pathToFileURL(path.join(ROOT, 'js/workflow/privacy-inspector-routes.js')).href);
} catch (e) { didNotRun(`cannot load the modules: ${e.message}`); }
const { RISK_HIGH, RISK_MEDIUM, RISK_LOW } = await import(pathToFileURL(path.join(ROOT, 'js/data/scriptlet-rule-labels.js')).href);
const NEEDED = new Set([ 'js.stripe.com', 'accounts.google.com' ]);
function riskOf(h) { return NEEDED.has(h) ? RISK_HIGH : h === 'player.example' ? RISK_MEDIUM : RISK_LOW; }

// ── 1. Site domain ────────────────────────────────────────────────────────────────────────────────
console.log('--- 1. site domain ---');
for ( const [ inp, out ] of [ [ 'www.nu.nl', 'nu.nl' ], [ 'edition.cnn.com', 'cnn.com' ], [ 'www.foxnews.com', 'foxnews.com' ],
    [ 'www.bbc.co.uk', 'bbc.co.uk' ], [ 'nu.nl', 'nu.nl' ], [ '192.168.1.10', '192.168.1.10' ], [ 'localhost', 'localhost' ], [ '*', '*' ] ] ) {
    check(`${inp} -> ${out}`, S.siteDomainOf(inp) === out, S.siteDomainOf(inp));
}

// ── 2. Address level ──────────────────────────────────────────────────────────────────────────────
console.log('--- 2. address level ---');
const cases = [
    [ 'third-party tracker -> whole host', 'https://a125375509.cdn.optimizely.com/client/x.html?id=1', 'cnn.com', 'https://a125375509.cdn.optimizely.com/' ],
    [ 'third-party pixel -> whole host', 'https://cdn.flipboard.com/pix/abc.gif', 'foxnews.com', 'https://cdn.flipboard.com/' ],
    [ 'payment host sites need -> exact address', 'https://js.stripe.com/v3/m-outer-93afeeb17bc37e711759584dbfc50d47.html#x', 'cnn.com', 'https://js.stripe.com/v3/m-outer-93afeeb17bc37e711759584dbfc50d47.html' ],
    [ 'medium-risk host -> exact address', 'https://player.example/embed/1', 'cnn.com', 'https://player.example/embed/1' ],
    [ 'same-site article -> its whole host (11.3.0)', 'https://www.nu.nl/sport/6375/some-article.html', 'nu.nl', 'https://www.nu.nl/' ],
    [ 'same-site, other subdomain -> that subdomain\'s host', 'https://static.foxnews.com/static/orion/x.html', 'foxnews.com', 'https://static.foxnews.com/' ],
    [ 'same-site root page -> the host', 'https://www.nu.nl/', 'nu.nl', 'https://www.nu.nl/' ],
    [ 'same-site file at the root -> the host', 'https://edition.cnn.com/frame.html', 'cnn.com', 'https://edition.cnn.com/' ],
];
for ( const [ label, url, site, want ] of cases ) {
    const got = S.elementSrcMatch(url, site, riskOf);
    check(label, got === want, got);
}
check('not a web address -> null', S.elementSrcMatch('data:text/html,x', 'nu.nl', riskOf) === null && S.elementSrcMatch('nonsense', 'nu.nl', riskOf) === null);
const realRisk = (await import(pathToFileURL(path.join(ROOT, 'js/core/breakage-risk.js')).href)).breakageRiskOf;
check('the real verdict keeps Stripe exact (built-in whitelist, no data load needed)',
    S.elementSrcMatch('https://js.stripe.com/v3/controller.html', 'cnn.com', realRisk) === 'https://js.stripe.com/v3/controller.html');

// ── 3. Other rules ────────────────────────────────────────────────────────────────────────────────
console.log('--- 3. other rules ---');
const beacon = S.scopePrivacyRule({ hostname: 'www.bbc.com', name: 'abort-on-property-read', args: [ 'navigator.sendBeacon' ] }, riskOf);
check('(11.2.2) an old throwing beacon rule becomes the do-nothing form, for the domain',
    beacon.hostname === 'bbc.com' && beacon.name === 'set-constant' && JSON.stringify(beacon.args) === '["navigator.sendBeacon","trueFunc"]', JSON.stringify(beacon));
const vis = S.scopePrivacyRule({ hostname: 'www.bbc.com', name: 'prevent-addEventListener', args: [ 'visibilitychange' ] }, riskOf);
check('another rule: domain only, name and arguments untouched', vis.hostname === 'bbc.com' && vis.name === 'prevent-addEventListener' && JSON.stringify(vis.args) === '["visibilitychange"]');
const ping = S.scopePrivacyRule({ hostname: 'www.nu.nl', name: 'remove-attr', args: [ 'ping', 'a[ping]', 'asap stay' ] }, riskOf);
check('a ping rule: domain only', ping.hostname === 'nu.nl' && ping.args.length === 3);

// ── 4. Route ──────────────────────────────────────────────────────────────────────────────────────
console.log('--- 4. Select / Block All route ---');
local.clear();
const added = await routes.handleAddPrivacyScriptletRule({ rule: { hostname: 'www.nu.nl', name: SRC, args: [ 'iframe', 'https://www.nu.nl/sport/1/a.html' ] } });
check('the stored rule is the widened one', added?.ok === true && added.rule.hostname === 'nu.nl' && added.rule.args[1] === 'https://www.nu.nl/', JSON.stringify(added?.rule));
const again = await routes.handleAddPrivacyScriptletRule({ rule: { hostname: 'www.nu.nl', name: SRC, args: [ 'iframe', 'https://www.nu.nl/economie/2/b.html' ] } });
check('a second article in another folder adds no rule (11.3.0)', again?.rule?.uid === added.rule.uid && (local.get(STORAGE_KEY) ?? []).length === 1);
check('a request without a rule is refused, no throw', (await routes.handleAddPrivacyScriptletRule({}))?.ok === false);

// ── 5. Coverage ───────────────────────────────────────────────────────────────────────────────────
console.log('--- 5. coverage ---');
const saved = added.rule;
check('covers a later article on www.nu.nl', S.isElementSrcRuleCovering(saved, 'www.nu.nl', 'iframe', 'https://www.nu.nl/sport/9/z.html'));
check('covers another folder of the same host (11.3.0)', S.isElementSrcRuleCovering(saved, 'www.nu.nl', 'iframe', 'https://www.nu.nl/economie/1/a.html'));
check('does not cover another host of the site', S.isElementSrcRuleCovering(saved, 'www.nu.nl', 'iframe', 'https://static.nu.nl/x.html') === false);
check('does not cover images', S.isElementSrcRuleCovering(saved, 'www.nu.nl', 'img', 'https://www.nu.nl/sport/9/z.html') === false);
check('does not cover another site', S.isElementSrcRuleCovering(saved, 'www.anothernu.nl', 'iframe', 'https://www.nu.nl/sport/9/z.html') === false);

// ── 6. Conversion ─────────────────────────────────────────────────────────────────────────────────
console.log('--- 6. conversion of rules saved before 11.2.2 ---');
function r(uid, hostname, name, args, createdAt, source = 'privacy-inspector', extra = {}) { return { uid, source, createdAt, hostname, name, args, ...extra }; }
local.set(STORAGE_KEY, [
    r('a', 'www.nu.nl', SRC, [ 'iframe', 'https://www.nu.nl/sport/1/a.html' ], '2026-11-30'),
    r('b', 'www.nu.nl', SRC, [ 'iframe', 'https://www.nu.nl/sport/2/b.html' ], '2026-11-20'),
    r('c', 'www.nu.nl', SRC, [ 'iframe', 'https://www.nu.nl/economie/3/c.html' ], '2026-11-30'),
    r('d', 'edition.cnn.com', SRC, [ 'iframe', 'https://a125375509.cdn.optimizely.com/client/x.html' ], '2026-11-30'),
    r('e', 'edition.cnn.com', SRC, [ 'iframe', 'https://js.stripe.com/v3/controller.html' ], '2026-11-30'),
    r('f', 'www.foxnews.com', SRC, [ 'img', 'https://cdn.flipboard.com/pix/1.gif' ], '2026-11-30'),
    r('g', 'www.foxnews.com', SRC, [ 'img', 'https://cdn.flipboard.com/pix/2.gif' ], '2026-11-30'),
    r('h', 'www.bbc.com', 'abort-on-property-read', [ 'navigator.sendBeacon' ], '2026-11-30'),
    r('i', 'www.bbc.com', SRC, [ 'iframe', 'https://www.nu.nl/sport/1/a.html' ], '2026-11-30', 'import'),
    r('j', 'www.nu.nl', SRC, [ 'iframe', 'https://www.nu.nl/sport/5/e.html' ], '2026-11-30', 'privacy-inspector', { exception: true }),
    r('k', 'www.bbc.com', 'noeval', [], '2026-11-30', 'import'),
    r('l', 'www.nu.nl', 'prevent-canvas', [ '2d' ], '2026-11-29', 'import'),
    r('m', 'nu.nl', 'prevent-canvas', [ '2d' ], '2026-11-30'),
    r('n', 'www.nu.nl', 'abort-on-property-read', [ 'AudioContext' ], '2026-11-30', 'import'),
    r('o', 'www.nu.nl', 'abort-on-property-read', [ 'OfflineAudioContext' ], '2026-11-28'),
    r('p', 'www.nos.nl', 'abort-on-property-read', [ 'navigator.hardwareConcurrency' ], '2026-11-30'),
    r('q', 'www.nos.nl', 'abort-on-property-read', [ 'navigator.maxTouchPoints' ], '2026-11-30'),
    r('s', 'www.nos.nl', 'prevent-canvas', [ 'webgl' ], '2026-11-30'),
]);
const rescope = await import(pathToFileURL(path.join(ROOT, 'js/core/privacy-rule-rescope.js')).href);
const result = await rescope.rescopeFingerprintInspectorRules();
const after = local.get(STORAGE_KEY);
function by(uid) { return after.find(x => x.uid === uid); }
check('per-article nu.nl frames in all folders merge into one host rule (first uid kept) with the EARLIEST date (11.3.0)',
    by('b') === undefined && by('c') === undefined && by('a')?.hostname === 'nu.nl' && by('a').args[1] === 'https://www.nu.nl/' && by('a').createdAt === '2026-11-20', JSON.stringify(by('a')));
check('CNN third-party frame -> whole host, cnn.com', by('d')?.args[1] === 'https://a125375509.cdn.optimizely.com/' && by('d').hostname === 'cnn.com');
check('CNN Stripe frame keeps its exact address', by('e')?.args[1] === 'https://js.stripe.com/v3/controller.html' && by('e').hostname === 'cnn.com');
check('Fox flipboard pixels merge into one host rule', by('f')?.args[1] === 'https://cdn.flipboard.com/' && by('g') === undefined && by('f').hostname === 'foxnews.com');
check('the old beacon rule moves to bbc.com in the do-nothing form', by('h')?.hostname === 'bbc.com' && by('h').name === 'set-constant' && by('h').args[1] === 'trueFunc', JSON.stringify(by('h')));
check('a restored inspector rule (source "import") is converted too (11.3.0)', by('i')?.hostname === 'bbc.com' && by('i').args[1] === 'https://www.nu.nl/' && by('i').source === 'import', JSON.stringify(by('i')));
check('an imported rule that is not an inspector protection is untouched', JSON.stringify(by('k')) === JSON.stringify(r('k', 'www.bbc.com', 'noeval', [], '2026-11-30', 'import')));
check('a restored www.nu.nl canvas Block merges with the nu.nl one into ONE canvas Fake (11.3.0)', by('m') === undefined && by('l')?.hostname === 'nu.nl'
    && by('l').name === 'ubd-fake-signal' && by('l').args.join() === 'canvas' && by('l').createdAt === '2026-11-29', JSON.stringify(by('l')));
check('both audio Blocks become ONE audio Fake on nu.nl, earliest date (11.3.0)', by('o') === undefined && by('n')?.name === 'ubd-fake-signal'
    && by('n').args.join() === 'audio' && by('n').hostname === 'nu.nl' && by('n').createdAt === '2026-11-28', JSON.stringify(by('n')));
check('the CPU-core Block becomes the CPU-core Fake (11.3.0)', by('p')?.name === 'ubd-fake-signal' && by('p').args.join() === 'cpu-cores' && by('p').hostname === 'nos.nl');
check('signals without a fake keep their Block (touch points, WebGL)', by('q')?.name === 'abort-on-property-read' && by('s')?.name === 'prevent-canvas' && by('s').args.join() === 'webgl');
check('an exception rule is untouched', by('j')?.hostname === 'www.nu.nl' && by('j').args[1] === 'https://www.nu.nl/sport/5/e.html');
check('counts reported', result.before === 16 && result.after === 11, JSON.stringify(result));
const writesBefore = writes;
await rescope.rescopeFingerprintInspectorRules();
check('idempotent: a second run writes nothing', writes === writesBefore, `${writes - writesBefore} write(s)`);

// ── 7. Wiring ─────────────────────────────────────────────────────────────────────────────────────
console.log('--- 7. wiring ---');
const bg = read('js/workflow/background.js');
const call = bg.indexOf('await rescopeFingerprintInspectorRules()');
const sr = read('js/workflow/settings-routes.js');
check('a settings restore converts restored inspector rules (11.3.0)', /importCustomScriptletRules\(validRules, 'import'\)[\s\S]{0,900}await rescopeFingerprintInspectorRules\(\)/.test(sr));
check('runVersionMigration() runs the conversion and retries on failure', call !== -1 && /retryAtNextStart = true;/.test(bg.slice(call, call + 300)));
check('the matrix releases its own hold on the breakage data, not everyone\'s',
    read('js/core/matrix-panel.js').includes('releaseBreakageRiskData(BREAKAGE_RISK_OWNERS.MATRIX)') && read('js/core/matrix-panel.js').includes('resetBreakageRiskCache()') === false);
check('the Fingerprint inspector releases its hold when its session stops', read('js/core/privacy-inspector.js').includes('releaseBreakageRiskData(BREAKAGE_RISK_OWNERS.INSPECTOR)'));
check('(11.2.2) the inspector saves beacons in the do-nothing form, rated low',
    read('privacy/privacy-inspector.js').includes("beacon: { name: 'set-constant', args: [ 'navigator.sendBeacon', 'trueFunc' ] }")
    && /key: 'beacon', categories: \[ 'beacon' \], tier: RISK_LOW/.test(read('privacy/privacy-inspector.js')));
const labels = await import(pathToFileURL(path.join(ROOT, 'js/data/scriptlet-rule-labels.js')).href);
const newBeacon = { name: 'set-constant', args: [ 'navigator.sendBeacon', 'trueFunc' ] };
check('(11.2.2) the new beacon rule is labelled and rated low in Manage custom rules',
    labels.describeScriptletRule(newBeacon) === 'Silent beacon tracking' && labels.getScriptletRuleRisk(newBeacon)?.level === RISK_LOW,
    JSON.stringify(labels.getScriptletRuleRisk(newBeacon)));
check('the inspector page checks coverage, not exact keys', read('privacy/privacy-inspector.js').includes('isRowMitigated(entry, scriptletMapping)'));

console.log(failures === 0 ? 'PASS: Fingerprint inspector rules are saved per domain, frames/pixels per source host.' : `FINDINGS: ${failures} failing check(s)`);
process.exit(failures === 0 ? EXIT_PASS : EXIT_FAIL);
