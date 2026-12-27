#!/usr/bin/env node
// tools/e2e-matrix.mjs — (next version) the DNR tracking filter window in REAL Chrome with the REAL extension (C42).
//
// Checks what the user sees against what the page really loaded: a list block, a script the whitelist allows, a host
// that does not exist (yellow), a Block click on a whitelisted name, "allow the domain, block its subdomain" and undo.
// All sites are served locally over https with a throw-away certificate (whitelisted names are https-only in Chrome).
// Chrome: the first of CHROME_CANDIDATES that exists; without it, or without openssl, the step is SKIPPED (exit 0).
// Exit 0 = pass or skipped, 1 = failed assertion, 2 = could not run (C38).
/* global document, chrome, window -- these callbacks run inside Chrome pages */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const ROOT = path.resolve(import.meta.dirname, '..');
const CHROME_CANDIDATES = Object.freeze([ '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser' ]);
const SITE = 'www.news-site.example';
const LISTED = 'ad.doubleclick.net';          // blocked by the default lists
const WHITELISTED = 'js.stripe.com';          // built-in whitelist: script and frame
const GONE = 'gone-host.example';             // Chrome cannot find this name
const SHOP = Object.freeze([ 'a.shop-cdn.test', 'b.shop-cdn.test' ]);
const INSTALL_SETTLE_MS = 8000;
const PAGE_SETTLE_MS = 2500;
const CLICK_SETTLE_MS = 600;
const PROTOCOL_TIMEOUT_MS = 60_000;
const SCRIPT_COLUMN = 2;                      // js/data/matrix-columns.js
const EXIT_PASS = 0, EXIT_FAIL = 1, EXIT_DID_NOT_RUN = 2;
const SCRIPT_HOSTS = Object.freeze([ LISTED, WHITELISTED, GONE, ...SHOP ]);
const PAGE = `<!doctype html><html><body>${SCRIPT_HOSTS.map(h => `<script src="https://${h}/a.js"></script>`).join('')}</body></html>`;

let failures = 0;
function check(name, actual, expected) {
    const ok = JSON.stringify(actual) === JSON.stringify(expected);
    console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}${ok ? '' : ` — got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`}`);
    if ( ok === false ) { failures += 1; }
}
function sleep(ms) { return new Promise(r => { setTimeout(r, ms); }); }
function skip(why) { console.log(`SKIPPED: ${why} — the window was NOT checked in a real browser.`); process.exit(EXIT_PASS); }

const chromePath = CHROME_CANDIDATES.find(p => fs.existsSync(p));
if ( chromePath === undefined ) { skip('no Chrome found'); }

const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ubd-matrix-'));
const keyFile = path.join(workDir, 'key.pem');
const certFile = path.join(workDir, 'cert.pem');
try {
    execFileSync('openssl', [ 'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', keyFile, '-out', certFile, '-days', '2', '-subj', '/CN=test' ], { stdio: 'ignore' });
} catch { fs.rmSync(workDir, { recursive: true, force: true }); skip('openssl not available'); }

let server = null, browser = null;
try {
    server = https.createServer({ key: fs.readFileSync(keyFile), cert: fs.readFileSync(certFile) }, (req, res) => {
        const isPage = req.headers.host === SITE;
        res.writeHead(200, { 'content-type': isPage ? 'text/html' : 'text/javascript', 'cache-control': 'no-store' });
        res.end(isPage ? PAGE : `(window.loadedHosts ??= []).push(${JSON.stringify(req.headers.host)});`);
    });
    await new Promise(r => { server.listen(0, '127.0.0.1', r); });
    browser = await puppeteer.launch({
        executablePath: chromePath, headless: 'new', pipe: true, enableExtensions: true, protocolTimeout: PROTOCOL_TIMEOUT_MS,
        acceptInsecureCerts: true, defaultViewport: { width: 1000, height: 540 },
        args: [ `--disable-extensions-except=${ROOT}`, `--load-extension=${ROOT}`, '--no-first-run', '--no-default-browser-check',
            `--host-resolver-rules=MAP ${GONE} ~NOTFOUND,MAP * 127.0.0.1:${server.address().port}`, '--ignore-certificate-errors',
            '--no-proxy-server', ...(process.getuid?.() === 0 ? [ '--no-sandbox' ] : []) ],
    });
    await sleep(INSTALL_SETTLE_MS);
    const worker = browser.targets().find(t => t.type() === 'service_worker' && t.url().startsWith('chrome-extension://'));
    if ( worker === undefined ) { throw new Error('the extension service worker did not start'); }
    const base = `chrome-extension://${new URL(worker.url()).host}`;
    const page = await browser.newPage();
    await page.goto(`https://${SITE}/`, { waitUntil: 'load' });
    const panel = await browser.newPage();
    await panel.goto(`${base}/dashboard/dashboard.html`);
    await panel.evaluate(async url => {
        const [ tab ] = await chrome.tabs.query({ url: `${url}*` });
        await chrome.runtime.sendMessage({ what: 'startMatrix', tabId: tab.id });
    }, `https://${SITE}/`);
    await panel.goto(`${base}/matrix/matrix-panel.html`);
    await sleep(PAGE_SETTLE_MS);

    async function row(name) {
        return panel.evaluate((n, column) => {
            const tr = document.querySelector(`tr[data-name="${n}"]`);
            const td = tr?.querySelectorAll('.count-cell')[column];
            return tr === null ? null : [ td.textContent, td.dataset.state ?? '', tr.dataset.elsewhere ?? '' ];
        }, name, SCRIPT_COLUMN);
    }
    async function click(name, action) { await panel.click(`tr[data-name="${name}"] .choice-${action}`); await sleep(CLICK_SETTLE_MS); }
    async function reload() { await panel.click('#btnReload'); await sleep(PAGE_SETTLE_MS); }
    async function loadedHosts() { return page.evaluate(() => (window.loadedHosts ?? []).sort()); }

    check('the page really loaded', await loadedHosts(), [ ...SHOP, WHITELISTED ]);
    check('a list block is light red', await row('doubleclick.net'), [ '1', 'blocked', '' ]);
    check('a script the whitelist allows is light green', await row('stripe.com'), [ '1', 'whitelisted', '' ]);
    check('a name that does not exist is yellow', await row('gone-host.example'), [ '1', 'blocked', 'yes' ]);
    check('an unknown domain holds its subdomains\' total', await row('shop-cdn.test'), [ '2', '', '' ]);

    await click('stripe.com', 'block');
    await click('shop-cdn.test', 'allow');
    await panel.click('tr[data-name="shop-cdn.test"] .fold');
    await click(SHOP[1], 'block');
    await reload();
    check('Block on a whitelisted name works, and so does Block on a subdomain of an allowed domain', await loadedHosts(), [ SHOP[0] ]);
    check('…and the window says the same', [ await row('stripe.com'), await row(SHOP[1]), await row('shop-cdn.test') ],
        [ [ '1', 'blocked', '' ], [ '1', 'blocked', '' ], [ '1/2', 'blocked', '' ] ]);

    await click('stripe.com', 'block');   // the same button again
    await click(SHOP[1], 'allow');
    await click('shop-cdn.test', 'block');
    await reload();
    check('undo works, and so does Allow on a subdomain of a blocked domain', await loadedHosts(), [ SHOP[1], WHITELISTED ]);
} catch ( err ) {
    console.log(`DID NOT RUN: ${err.message}`);
    process.exitCode = EXIT_DID_NOT_RUN;
} finally {
    // Release: browser, server and the temporary certificate, on every exit path.
    if ( browser !== null ) { await browser.close().catch(() => {}); }
    if ( server !== null ) { server.close(); server.closeAllConnections(); }
    fs.rmSync(workDir, { recursive: true, force: true });
}
if ( process.exitCode === undefined ) { process.exitCode = failures === 0 ? EXIT_PASS : EXIT_FAIL; }
