#!/usr/bin/env node
// tools/e2e-scriptlet-patches.mjs — (11.2.0) the build's patches of AdGuard scriptlets (tools/build/scriptlet-corelibs.mjs
// applyProjectPatches()) in REAL Chrome. Part A (owner's report 2026-11-29: www.nbcnews.com): an abort scriptlet's
// ReferenceError thrown inside the page's async code no longer shows as "Uncaught (in promise)" — and the page's own
// rejections still do. Part B (www.foxnews.com): the shipped prevent-addEventListener
// (and log-addEventListener) wrapper in REAL Chrome, on a page whose Permissions-Policy forbids `unload` (C42).
// Why: Chrome reported "Permissions policy violation: unload is not allowed in this document" on the extensions page,
// with uBD's scriptlet library as the reporting frame — the page's own unload listener, forwarded by AdGuard's wrapper.
// The build patches the wrapper (tools/build/scriptlet-corelibs.mjs applyProjectPatches()); this test runs the SHIPPED
// function text (js/resources/ag-scriptlets-corelibs.json, what every library file is generated from):
//   1. policy forbids unload: the page's unload listener raises no violation; other listeners still work
//   2. no such policy: the page's unload listener ends up exactly as without the scriptlet (Chrome 153 itself drops
//      unload by default — then neither adds it; an older Chrome adds it in both cases). Only Chrome's console report
//      differs: without the wrapper the page's own call reports the violation (attributed to the page, not to uBD)
//   3. control: the same page with AdGuard's unpatched text DOES raise the violation (proves the check can fail)
// Chrome: the first of CHROME_CANDIDATES that exists; without it the step is SKIPPED (exit 0) and says so.
// Exit 0 = pass or skipped, 1 = failed assertion, 2 = could not run (C38).
/* global window -- these callbacks run inside Chrome pages (page.evaluate), where both exist */
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import puppeteer from 'puppeteer-core';
import { applyProjectPatches } from './build/scriptlet-corelibs.mjs';

// ── Config ────────────────────────────────────────────────────────────────────────────────────────
const ROOT = path.resolve(import.meta.dirname, '..');
const CHROME_CANDIDATES = Object.freeze([ '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser' ]);
const CORELIBS_FILE = 'js/resources/ag-scriptlets-corelibs.json';
const SCRIPTLETS = Object.freeze([ 'prevent-addEventListener' ]);   // the one the shipped lists use (in the trimmed corelibs)
// log-addEventListener (same wrapper, same patch) is only reachable through a person's own rule: its generated file.
const CUSTOM_DISPATCH_DIR = 'js/generated/custom-scriptlets';
const LOG_SCRIPTLET_FN = 'function logAddEventListener(';
const PATCH_MARK = 'allowsFeature';                       // present only in the patched text
const UNPATCH_RE = /if\("unload"===String\(type\)[^;]*\)return;/;   // removes the guard again, for the control case
const VIOLATION_RE = /Permissions policy violation: unload/i;
const ABORT_SCRIPTLET = 'abort-on-property-read';
const ABORT_UNPATCH_RE = /window\.addEventListener\("unhandledrejection",function\(ev\)\{[^}]*\}catch\(_\)\{\}\}\),/;
const UNCAUGHT_RE = /Uncaught \(in promise\)/;
const PAGE_OWN_REJECTION = 'page-own-rejection';   // the page's own unhandled rejection: must still be reported
const PROTOCOL_TIMEOUT_MS = 60_000;
const SETTLE_MS = 600;
const EXIT_PASS = 0, EXIT_FAIL = 1, EXIT_DID_NOT_RUN = 2;

let failures = 0;
function check(name, ok, detail = '') {
    console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
    if ( !ok ) { failures += 1; }
}

// 0. The build's patch step stops on a changed AdGuard text (never ships an unpatched wrapper silently) — no browser needed.
function throwsOn(corelibs) { try { applyProjectPatches(corelibs); return false; } catch { return true; } }
check('build: a patch whose text is gone stops the build',
    throwsOn({ scriptlets: [ { names: [ 'prevent-addEventListener' ], scriptlet: 'function x(){}' }, { names: [ 'log-addEventListener' ], scriptlet: 'function y(){}' } ] }));
check('build: a scriptlet missing from AdGuard stops the build', throwsOn({ scriptlets: [] }));

const chromePath = CHROME_CANDIDATES.find(p => fs.existsSync(p));
if ( chromePath === undefined ) { console.log('SKIPPED: no Chrome found — the scriptlet patches were NOT checked in a real browser.'); process.exit(EXIT_PASS); }

const corelibs = JSON.parse(fs.readFileSync(path.join(ROOT, CORELIBS_FILE), 'utf8'));
const shipped = Object.fromEntries(SCRIPTLETS.map(n => [ n, corelibs.scriptlets.find(s => s.names.includes(n))?.scriptlet ]));

// A page that runs one scriptlet text (the rule matches nothing the page does), then adds an unload and a load listener.
function pageHtml(scriptletText) {
    return `<!doctype html><html><head><title>t</title><script>
(${scriptletText})({ name: 'x', uniqueId: '', verbose: false }, [ 'zzz-no-match', 'zzz-no-match' ]);
window.__loaded = false;
window.addEventListener('unload', function pageUnload() {});
window.addEventListener('load', function pageLoad() { window.__loaded = true; });
</script></head><body>x</body></html>`;
}

// Part A page: the abort scriptlet guards window.adProbe; the page reads it inside an async function (a rejection), and
// also rejects a promise of its own.
function abortPageHtml(scriptletText) {
    return `<!doctype html><html><head><title>t</title><script>
(${scriptletText})({ name: 'x', uniqueId: '', verbose: false }, [ 'adProbe' ]);
(async () => { await null; return window.adProbe; })();
Promise.reject(new Error('${PAGE_OWN_REJECTION}'));
window.__loaded = false;
window.addEventListener('load', function pageLoad() { window.__loaded = true; });
</script></head><body>x</body></html>`;
}

// The same page without any scriptlet: what the browser itself does with the listeners.
const BASELINE_HTML = pageHtml('function noScriptlet() {}');

let server = null, browser = null;
try {
    for ( const name of SCRIPTLETS ) {
        if ( typeof shipped[name] !== 'string' ) { throw new Error(`${name} missing from ${CORELIBS_FILE}`); }
        check(`${name}: the shipped text carries the patch`, shipped[name].includes(PATCH_MARK));
    }
    const logFile = fs.readdirSync(path.join(ROOT, CUSTOM_DISPATCH_DIR)).map(f => fs.readFileSync(path.join(ROOT, CUSTOM_DISPATCH_DIR, f), 'utf8'))
        .find(t => t.includes(LOG_SCRIPTLET_FN));
    check('log-addEventListener: its generated file carries the patch', typeof logFile === 'string' && logFile.includes(PATCH_MARK));
    const pages = new Map();   // path -> { html, policy }
    server = http.createServer((req, res) => {
        const p = pages.get(new URL(req.url, 'http://x').pathname);
        if ( p === undefined ) { res.writeHead(404); res.end(); return; }
        const headers = { 'content-type': 'text/html' };
        if ( p.policy ) { headers['permissions-policy'] = 'unload=()'; }
        res.writeHead(200, headers);
        res.end(p.html);
    });
    await new Promise(r => server.listen(0, '127.0.0.1', r));
    const base = `http://127.0.0.1:${server.address().port}`;
    browser = await puppeteer.launch({ executablePath: chromePath, headless: 'new', pipe: true, protocolTimeout: PROTOCOL_TIMEOUT_MS,
        args: [ '--no-first-run', '--no-default-browser-check', ...(process.getuid?.() === 0 ? [ '--no-sandbox' ] : []) ] });

    async function visit(key, html, policy) {
        pages.set(`/${key}`, { html, policy });
        const page = await browser.newPage();
        const messages = [];
        const cdp = await page.createCDPSession();
        await cdp.send('Log.enable');
        cdp.on('Log.entryAdded', e => messages.push(e.entry.text));
        // Uncaught exceptions and unhandled rejections arrive as Runtime.exceptionThrown, not as console messages.
        await cdp.send('Runtime.enable');
        cdp.on('Runtime.exceptionThrown', e => messages.push(`${e.exceptionDetails.text} ${e.exceptionDetails.exception?.description ?? ''}`));
        page.on('console', m => messages.push(m.text()));
        await page.goto(`${base}/${key}`, { waitUntil: 'load' });
        await new Promise(r => setTimeout(r, SETTLE_MS));
        const loaded = await page.evaluate(() => window.__loaded === true);
        const { result } = await cdp.send('Runtime.evaluate', { expression: 'window' });
        const { listeners } = await cdp.send('DOMDebugger.getEventListeners', { objectId: result.objectId });
        await page.close();
        return { violation: messages.some(t => VIOLATION_RE.test(t)), loaded, unloadAdded: listeners.some(l => l.type === 'unload'),
            ownRejection: messages.some(t => t.includes(PAGE_OWN_REJECTION)),
            abortRejection: messages.some(t => UNCAUGHT_RE.test(t) && t.includes(PAGE_OWN_REJECTION) === false) };
    }

    // Part A — the abort scriptlet's rejection
    const abortText = corelibs.scriptlets.find(s => s.names.includes(ABORT_SCRIPTLET))?.scriptlet;
    if ( typeof abortText !== 'string' ) { throw new Error(`${ABORT_SCRIPTLET} missing from ${CORELIBS_FILE}`); }
    check(`${ABORT_SCRIPTLET}: the shipped text carries the rejection patch`, ABORT_UNPATCH_RE.test(abortText));
    const abortPatched = await visit('abort', abortPageHtml(abortText), false);
    check('abort scriptlet in async page code: no "Uncaught (in promise)" for its own error; the page\'s own rejection still reported',
        abortPatched.abortRejection === false && abortPatched.ownRejection && abortPatched.loaded, JSON.stringify(abortPatched));
    const abortControl = await visit('abort-control', abortPageHtml(abortText.replace(ABORT_UNPATCH_RE, '')), false);
    check('control: the unpatched abort scriptlet does show "Uncaught (in promise)"', abortControl.abortRejection, JSON.stringify(abortControl));

    // Part B — unload policy
    for ( const name of SCRIPTLETS ) {
        const withPolicy = await visit(`${name}-policy`, pageHtml(shipped[name]), true);
        check(`${name}, unload forbidden: no violation, other listeners still work`, withPolicy.violation === false && withPolicy.loaded, JSON.stringify(withPolicy));
        const noPolicy = await visit(`${name}-free`, pageHtml(shipped[name]), false);
        const baseline = await visit(`${name}-baseline`, BASELINE_HTML, false);
        check(`${name}, no unload policy: the page's unload listener ends up as without the scriptlet`,
            noPolicy.unloadAdded === baseline.unloadAdded && noPolicy.loaded,
            JSON.stringify({ noPolicy, baseline }));
    }
    const unpatched = shipped[SCRIPTLETS[0]].replace(UNPATCH_RE, '');
    const control = await visit('control', pageHtml(unpatched), true);
    check('control: AdGuard\'s unpatched wrapper does raise the violation (the check can fail)', unpatched !== shipped[SCRIPTLETS[0]] && control.violation, JSON.stringify(control));
} catch ( err ) {
    console.log(`DID NOT RUN: ${err.message}`);
    process.exitCode = EXIT_DID_NOT_RUN;
} finally {
    // Release: browser and server, on every exit path.
    if ( browser !== null ) { await browser.close().catch(() => {}); }
    if ( server !== null ) { server.close(); }
}
if ( process.exitCode === undefined ) { process.exitCode = failures === 0 ? EXIT_PASS : EXIT_FAIL; }
