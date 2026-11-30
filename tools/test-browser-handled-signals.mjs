#!/usr/bin/env node
// tools/test-browser-handled-signals.mjs — (11.2.2, owner's decisions 2026-11-30) The Fingerprint inspector leaves to the
// browser what the browser protects itself (Brave). Options tab: "Leave to Brave what Brave already protects" (shown
// only on Brave, on by default); then the probe does not even hook those APIs. HARD check against the REAL modules (C42):
//   1. table      — only categories the inspector knows; Brave's documented ones in, undocumented ones out
//   2. matching   — whole categories; a mixed category only for its listed APIs; unknown browser / bad input -> false
//   3. detection  — pages: navigator.brave.isBrave(); service worker: the "Brave" brand; never the user-agent string
//   4. generated  — js/generated/probe-skip-brave.js is exactly what tools/build/probe-skip.mjs writes now
//   5. mirror     — the probe's PROBE_SKIP_GLOBAL and isSkipped() equal the shared module on every category / API
//   6. probe      — in a page with the skip file: Brave's APIs keep their original functions, others are hooked, and
//                   the hand-over global is gone before page scripts run; without it everything is hooked
//   7. wiring     — registration puts the skip file first only when detected AND the setting is on; default on;
//                   the Options row is hidden until the browser is detected
// Exit 0 = pass, 1 = failed assertion, 2 = could not run (C38).
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = path.resolve(import.meta.dirname, '..');
const EXIT_PASS = 0, EXIT_FAIL = 1, EXIT_DID_NOT_RUN = 2;
const BRAVE_DOCUMENTED = Object.freeze([ 'canvas', 'webgl', 'webgl-fingerprint', 'audio', 'navigator-plugins', 'webgpu' ]);   // (11.3.0) webgpu: Brave 1.93
const BRAVE_NOT_DOCUMENTED = Object.freeze([ 'webrtc', 'tz-fingerprint', 'clipboard', 'beacon', 'permissions', 'device',
    'tracking-frame', 'tracking-pixel', 'tracking-ping', 'idle', 'nfc' ]);
const LEGIT_APIS = Object.freeze([ 'hardwareConcurrency', 'deviceMemory', 'maxTouchPoints', 'connection', 'getGamepads' ]);

let failures = 0;
function check(name, ok, detail = '') {
    console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
    if ( !ok ) { failures += 1; }
}
function read(rel) { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); }

let M, JSDOM;
try {
    M = await import(pathToFileURL(path.join(ROOT, 'js/data/browser-handled-signals.js')).href);
    ({ JSDOM } = await import('jsdom'));
} catch (e) { console.log(`DID NOT RUN: ${e.message}`); process.exit(EXIT_DID_NOT_RUN); }
const inspector = read('privacy/privacy-inspector.js');
const probeSrc = read('privacy/privacy-probe.js');

console.log('--- 1. table ---');
const known = new Set([ ...inspector.matchAll(/key: '([\w-]+)', categories/g) ].map(m => m[1]));
const brave = M.BROWSER_HANDLED_SIGNALS.brave;
check('every Brave category is an inspector category', brave.categories.every(c => known.has(c)), brave.categories.filter(c => !known.has(c)).join(', '));
check('every mixed category is an inspector category', Object.keys(brave.apis).every(c => known.has(c)));
check('the documented ones are in', BRAVE_DOCUMENTED.every(c => brave.categories.includes(c)));
check('undocumented ones are not', BRAVE_NOT_DOCUMENTED.every(c => !brave.categories.includes(c) && !Object.hasOwn(brave.apis, c)));

console.log('--- 2. matching ---');
check('canvas handled', M.isHandledByBrowser('brave', { category: 'canvas', api: 'toDataURL' }));
check('hardwareConcurrency handled, deviceMemory not', M.isHandledByBrowser('brave', { category: 'legit-signals', api: 'hardwareConcurrency' })
    && !M.isHandledByBrowser('brave', { category: 'legit-signals', api: 'deviceMemory' }));
check('bad input -> false', [ M.isHandledByBrowser(null, { category: 'canvas' }), M.isHandledByBrowser('constructor', { category: 'canvas' }),
    M.isHandledByBrowser('brave', null) ].every(v => v === false));

console.log('--- 3. detection ---');
check('Brave brand -> brave', M.browserKeyFromBrands({ userAgentData: { brands: [ { brand: 'Chromium' }, { brand: 'Brave' } ] } }) === 'brave');
check('Chrome brands -> null', M.browserKeyFromBrands({ userAgentData: { brands: [ { brand: 'Chromium' }, { brand: 'Google Chrome' } ] } }) === null);
check('a "Brave" user-agent string alone -> null', M.browserKeyFromBrands({ userAgent: 'Mozilla/5.0 Brave' }) === null);
check('nothing -> null, no throw', M.browserKeyFromBrands(undefined) === null && M.browserKeyFromBrands(null) === null);
check('one detection for worker and page (no page-only isBrave())', Object.hasOwn(M, 'detectBrowserKey') === false);

console.log('--- 3b. the choice (11.3.0) ---');
check('untouched follows detection', M.resolveSkipBrowserKey(null, 'brave') === 'brave' && M.resolveSkipBrowserKey(undefined, null) === null);
check('ticked wins over a failed detection', M.resolveSkipBrowserKey(true, null) === M.OPTION_BROWSER_KEY);
check('unticked wins over detection', M.resolveSkipBrowserKey(false, 'brave') === null);
check('unknown detected key -> null', M.resolveSkipBrowserKey(null, 'constructor') === null);
check('OPTION_BROWSER_KEY is in the table', Object.hasOwn(M.BROWSER_HANDLED_SIGNALS, M.OPTION_BROWSER_KEY));

console.log('--- 4. generated ---');
for ( const [ key, file ] of Object.entries(M.PROBE_SKIP_FILES) ) {
    const onDisk = fs.existsSync(path.join(ROOT, file)) ? read(file) : null;
    check(`${file} is current (else: node tools/build/probe-skip.mjs)`, onDisk === M.probeSkipSource(key));
}

console.log('--- 5. mirror ---');
check('probe PROBE_SKIP_GLOBAL = shared', probeSrc.includes(`const PROBE_SKIP_GLOBAL = '${M.PROBE_SKIP_GLOBAL}';`));
const fnSrc = /function isSkipped\(category, api\) \{[\s\S]*?\n {4}\}/.exec(probeSrc)?.[0] ?? '';
const pageIsSkipped = new Function('skipped', `${fnSrc}; return isSkipped;`)(JSON.parse(JSON.stringify({ categories: brave.categories, apis: brave.apis })));
const samples = [ ...known ].flatMap(c => c === 'legit-signals' ? LEGIT_APIS.map(a => [ c, a ]) : [ [ c, 'x' ] ]);
const diff = samples.filter(([ c, a ]) => pageIsSkipped(c, a) !== M.isHandledByBrowser('brave', { category: c, api: a }));
check('probe isSkipped() = isHandledByBrowser() on every category / API', fnSrc !== '' && diff.length === 0, diff.map(d => d.join(':')).join(', '));

console.log('--- 6. probe in a page ---');
function runProbe(withSkip) {
    const dom = new JSDOM('<!doctype html><body></body>', { runScripts: 'outside-only', pretendToBeVisual: true });
    const w = dom.window;
    w.HTMLCanvasElement.prototype.toDataURL = function toDataURL() { return 'data:'; };
    const originals = { toDataURL: w.HTMLCanvasElement.prototype.toDataURL, resolvedOptions: w.Intl.DateTimeFormat.prototype.resolvedOptions };
    if ( withSkip ) { w.eval(M.probeSkipSource('brave')); }
    w.eval(probeSrc);
    const result = {
        canvasHooked: w.HTMLCanvasElement.prototype.toDataURL !== originals.toDataURL,
        tzHooked: w.Intl.DateTimeFormat.prototype.resolvedOptions !== originals.resolvedOptions,
        globalGone: !Object.hasOwn(w, M.PROBE_SKIP_GLOBAL),
    };
    w.close();
    return result;
}
try {
    const on = runProbe(true);
    check('with the skip file: canvas keeps its original function', on.canvasHooked === false);
    check('with the skip file: timezone (not Brave\'s) is still hooked', on.tzHooked === true);
    check('the hand-over global is deleted before page scripts', on.globalGone === true);
    const off = runProbe(false);
    check('without it: canvas is hooked as before', off.canvasHooked === true && off.tzHooked === true);
} catch (e) { check('the probe runs in a test page', false, e.message); }

console.log('--- 7. wiring ---');
const core = read('js/core/privacy-inspector.js');
check('registration: skip file first, from the resolved choice',
    core.includes("js: [ ...probeSkipFiles(), '/privacy/privacy-probe.js' ]")
    && core.includes('resolveSkipBrowserKey(securityConfig[OMIT_BROWSER_SIGNALS_SETTING_KEY], browserKeyFromBrands(self.navigator))'));
check('the setting defaults to follow detection', /\[OMIT_BROWSER_SIGNALS_SETTING_KEY\]: OMIT_BROWSER_SIGNALS_FOLLOW_DETECTION,/.test(read('js/data/config.js'))
    && M.OMIT_BROWSER_SIGNALS_FOLLOW_DETECTION === null);
const html = read('dashboard/dashboard.html');
check('the Options row is always shown', /id="omitBrowserSignalsRow">/.test(html) && html.includes('leaveSignalsToBrowser') === false);
check('the label is the owner\'s wording', read('dashboard/security.js').includes('`Exclude fingerprinting signals in Inspector which ${label} already covers`'));
check('the inspector page has no switch of its own any more', inspector.includes('hideBrowserHandled') === false);

console.log(failures === 0 ? 'PASS: Brave-protected signals are left to Brave, from the Options tab, without hooks.' : `FINDINGS: ${failures} failing check(s)`);
process.exit(failures === 0 ? EXIT_PASS : EXIT_FAIL);
