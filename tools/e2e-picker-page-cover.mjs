#!/usr/bin/env node
// tools/e2e-picker-page-cover.mjs — (11.3.0, owner's report: picking div[data-page-ads] on tech.ufdmedia.com blanked
// the page) The element picker warns when a selection hides most of the page or its main content, and Create then
// needs a second click ("Hide anyway"); a normal selection gets no warning. REAL Chrome with the REAL extension (C42).
// (next version) The picker's frame is hidden from the page (closed shadow root), a click through it still picks the
// element under the mouse, and quitting leaves nothing in the page.
// Chrome: the first of CHROME_CANDIDATES that exists; without it the step is SKIPPED (exit 0) and says so.
// Exit 0 = pass or skipped, 1 = failed assertion, 2 = could not run (C38).
/* global document, chrome, window, Event -- these callbacks run inside Chrome pages */
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import puppeteer from 'puppeteer-core';

const ROOT = path.resolve(import.meta.dirname, '..');
const CHROME_CANDIDATES = Object.freeze([ '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser' ]);
const SITE = 'www.pick.example';
const WRAPPER_SELECTOR = 'div[data-page-ads]';             // the owner's case: the page wrapper
const BANNER_SELECTOR = 'aside[data-sponsor-content]';     // a normal pick
const CREATE_ANYWAY_LABEL = 'Hide anyway';                 // picker/picker.js CREATE_ANYWAY_LABEL
const PICKER_FILES = Object.freeze([ '/js/scripting/css-procedural-api.js', '/js/scripting/tool-overlay.js', '/js/scripting/picker.js' ]);
const INSTALL_SETTLE_MS = 8000;
const PAGE_SETTLE_MS = 2000;
const PICKER_SETTLE_MS = 2500;
const SELECT_SETTLE_MS = 800;
const PROTOCOL_TIMEOUT_MS = 60_000;
const EXIT_PASS = 0, EXIT_FAIL = 1, EXIT_DID_NOT_RUN = 2;
const PAGE = `<!doctype html><html><body style="margin:0"><div data-page-ads="on" style="min-height:1200px"><main><h1>Story</h1>
<p>Text</p><aside class="takeover-banner" data-sponsor-content style="width:300px;height:250px"></aside></main></div></body></html>`;

let failures = 0;
function check(name, ok, detail = '') {
    console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
    if ( !ok ) { failures += 1; }
}
function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

const chromePath = CHROME_CANDIDATES.find(p => fs.existsSync(p));
if ( chromePath === undefined ) { console.log('SKIPPED: no Chrome found — the picker warning was NOT checked in a real browser.'); process.exit(EXIT_PASS); }

let server = null, browser = null;
try {
    server = http.createServer((req, res) => { res.writeHead(200, { 'content-type': 'text/html' }); res.end(PAGE); });
    await new Promise(r => server.listen(0, '127.0.0.1', r));
    const port = server.address().port;
    browser = await puppeteer.launch({
        executablePath: chromePath, headless: 'new', pipe: true, enableExtensions: true, protocolTimeout: PROTOCOL_TIMEOUT_MS,
        defaultViewport: { width: 1000, height: 800 },
        args: [ `--disable-extensions-except=${ROOT}`, `--load-extension=${ROOT}`, '--no-first-run', '--no-default-browser-check',
            `--host-resolver-rules=MAP ${SITE}:80 127.0.0.1:${port}`, '--no-proxy-server', ...(process.getuid?.() === 0 ? [ '--no-sandbox' ] : []) ],
    });
    await sleep(INSTALL_SETTLE_MS);
    const sw = browser.targets().find(t => t.type() === 'service_worker' && t.url().startsWith('chrome-extension://'));
    if ( sw === undefined ) { throw new Error('the extension service worker did not start'); }
    const extId = new URL(sw.url()).host;
    const ext = await browser.newPage();
    await ext.goto(`chrome-extension://${extId}/dashboard/dashboard.html`);
    const page = await browser.newPage();
    await page.goto(`http://${SITE}/`, { waitUntil: 'load' });
    await sleep(PAGE_SETTLE_MS);
    await page.keyboard.press('Escape');   // the once-after-install Seamless surfing prompt
    const tabId = await ext.evaluate(async u => (await chrome.tabs.query({ url: `${u}*` }))[0]?.id, `http://${SITE}/`);
    await ext.evaluate(async (t, files) => chrome.scripting.executeScript({ target: { tabId: t }, files }), tabId, PICKER_FILES);
    await sleep(PICKER_SETTLE_MS);
    const frame = page.frames().find(f => f.url().includes('/picker/picker.html'));
    if ( frame === undefined ) { throw new Error('the picker did not open'); }
    await frame.evaluate(() => { document.querySelector('#pickerIntroOk')?.click(); });
    // What the page itself can find of the picker (page scripts run in this same world).
    async function pageView() {
        return page.evaluate(() => {
            const added = [ ...document.documentElement.children ].filter(e => e !== document.head && e !== document.body);
            return { frames: window.length, iframes: document.querySelectorAll('iframe').length, holders: added.length,
                openRoots: added.filter(e => e.shadowRoot !== null).length };
        });
    }
    const seen = await pageView();
    check('the page cannot reach the picker frame', seen.frames === 0 && seen.iframes === 0 && seen.holders === 1 && seen.openRoots === 0, JSON.stringify(seen));
    await page.bringToFront();
    const target = await page.evaluate(sel => { const r = document.querySelector(sel).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }, BANNER_SELECTOR);
    await page.mouse.move(target.x, target.y);
    await page.mouse.click(target.x, target.y);
    await sleep(SELECT_SETTLE_MS);
    const picked = await frame.evaluate(() => document.querySelector('textarea').value);
    check('a click through the frame picks the element under the mouse', /takeover-banner|data-sponsor-content/.test(picked), picked);
    async function select(sel) {
        await frame.evaluate(s => { const t = document.querySelector('textarea'); t.value = s; t.dispatchEvent(new Event('input', { bubbles: true })); }, sel);
        await sleep(SELECT_SETTLE_MS);
        return frame.evaluate(() => ({ warned: document.querySelector('#pageCoverWarning').hidden === false, create: document.querySelector('#create').textContent.trim() }));
    }
    async function savedSites() {
        return ext.evaluate(async () => Object.keys(await chrome.storage.local.get(null)).filter(k => k.startsWith('site.')));
    }
    const wrapper = await select(WRAPPER_SELECTOR);
    check('picking the page wrapper shows the warning', wrapper.warned === true, JSON.stringify(wrapper));
    await frame.evaluate(() => document.querySelector('#create').click());
    await sleep(SELECT_SETTLE_MS);
    const label = await frame.evaluate(() => document.querySelector('#create').textContent.trim());
    check('the first Create click saves nothing and asks "Hide anyway"', label === CREATE_ANYWAY_LABEL && (await savedSites()).length === 0, label);
    const banner = await select(BANNER_SELECTOR);
    check('a normal pick: no warning, the label is back to Create', banner.warned === false && banner.create !== CREATE_ANYWAY_LABEL, JSON.stringify(banner));
    await frame.evaluate(() => document.querySelector('#quit').click()).catch(() => {});   // the frame is gone before it can answer
    await sleep(SELECT_SETTLE_MS);
    const left = await pageView();
    check('quitting leaves nothing in the page', left.holders === 0 && left.frames === 0, JSON.stringify(left));
} catch ( err ) {
    console.log(`DID NOT RUN: ${err.message}`);
    process.exitCode = EXIT_DID_NOT_RUN;
} finally {
    // Release: browser and server, on every exit path.
    if ( browser !== null ) { await browser.close().catch(() => {}); }
    if ( server !== null ) { server.close(); }
}
if ( process.exitCode === undefined ) { process.exitCode = failures === 0 ? EXIT_PASS : EXIT_FAIL; }
