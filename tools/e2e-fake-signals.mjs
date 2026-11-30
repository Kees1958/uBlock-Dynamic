#!/usr/bin/env node
// tools/e2e-fake-signals.mjs — (11.3.0, owner's decisions 2026-11-30) Fake values in REAL Chrome with the REAL
// extension (C42): jsdom has no canvas pixels or audio rendering. Fake rules for every phase-1 technique are saved
// through the Fingerprint inspector's own route (addPrivacyScriptletRule) for two sites; a third site has none. One
// test page fingerprints itself (canvas readback, audio rendering, CPU cores, memory, battery):
//   - same site, two visits         -> the same canvas and audio fingerprint (stable within a session)
//   - another site with Fake rules  -> a different canvas and audio fingerprint
//   - a site without rules          -> the real values (differs from both)
//   - CPU cores / memory            -> a common value, never above the real one; battery "charging, 100 %"
//   - the page keeps working        -> no page error
// Chrome: the first of CHROME_CANDIDATES that exists; without it the step is SKIPPED (exit 0) and says so.
// Exit 0 = pass or skipped, 1 = failed assertion, 2 = could not run (C38).
/* global document, chrome, navigator, OfflineAudioContext -- these callbacks run inside Chrome pages */
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import puppeteer from 'puppeteer-core';

const ROOT = path.resolve(import.meta.dirname, '..');
const CHROME_CANDIDATES = Object.freeze([ '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser' ]);
const SITE_A = 'fake-a.example';
const SITE_B = 'fake-b.example';
const SITE_NONE = 'real.example';
const TECHNIQUES = Object.freeze([ 'canvas', 'audio', 'cpu-cores', 'device-memory', 'battery', 'media-devices', 'storage-quota', 'gamepads' ]);   // js/data/fake-signals.js
const CPU_BUCKETS = Object.freeze([ 4, 8 ]);      // js/scripting/fake-signal.js CPU_CORE_BUCKETS
const MEMORY_BUCKETS = Object.freeze([ 4, 8 ]);   // js/scripting/fake-signal.js DEVICE_MEMORY_BUCKETS
const STORAGE_QUOTA_STEP_BYTES = 10 * 1024 * 1024 * 1024;   // js/scripting/fake-signal.js STORAGE_QUOTA_STEP_BYTES
const FAKE_DEVICE_KINDS = Object.freeze([ 'audioinput', 'videoinput', 'audiooutput' ]);   // js/scripting/fake-signal.js
const ADD_RULE_MSG = 'addPrivacyScriptletRule';   // js/data/message-types.js MSG_ADD_PRIVACY_SCRIPTLET_RULE
const INSTALL_SETTLE_MS = 8000;
const PAGE_SETTLE_MS = 1500;   // the per-frame injection runs after commit
const PROTOCOL_TIMEOUT_MS = 60_000;
const EXIT_PASS = 0, EXIT_FAIL = 1, EXIT_DID_NOT_RUN = 2;
const PAGE = '<!doctype html><html><head><title>fp</title></head><body><canvas id="c" width="220" height="60"></canvas></body></html>';

let failures = 0;
function check(name, ok, detail = '') {
    console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
    if ( !ok ) { failures += 1; }
}
function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

// Runs inside the page: the usual fingerprint reads.
async function fingerprint() {
    const canvas = document.getElementById('c');
    const ctx = canvas.getContext('2d');
    ctx.textBaseline = 'top';
    ctx.font = '16px Arial';
    ctx.fillStyle = '#f60'; ctx.fillRect(10, 5, 120, 30);
    ctx.fillStyle = '#069'; ctx.fillText('uBD fingerprint ✓', 4, 20);
    ctx.fillStyle = 'rgba(102, 204, 0, 0.7)'; ctx.fillText('uBD fingerprint ✓', 6, 24);
    const dataUrl = canvas.toDataURL();
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    let pixelSum = 0;
    for ( const v of pixels ) { pixelSum += v; }
    const audioCtx = new OfflineAudioContext(1, 5000, 44100);
    const osc = audioCtx.createOscillator();
    osc.type = 'triangle'; osc.frequency.value = 10000;
    const comp = audioCtx.createDynamicsCompressor();
    osc.connect(comp); comp.connect(audioCtx.destination); osc.start(0);
    const buffer = await audioCtx.startRendering();
    const samples = buffer.getChannelData(0);
    let audioSum = 0;
    for ( let i = 4500; i < 5000; i++ ) { audioSum += Math.abs(samples[i]); }
    const battery = await navigator.getBattery();
    const devices = (await navigator.mediaDevices.enumerateDevices()).map(d => d.kind);
    const estimate = await navigator.storage.estimate();
    const pads = navigator.getGamepads();
    return { dataUrl, pixelSum, audioSum, cores: navigator.hardwareConcurrency, memory: navigator.deviceMemory,
        battery: { charging: battery.charging, level: battery.level }, devices, quota: estimate.quota,
        pads: Array.from(pads).map(p => p === null) };
}

const chromePath = CHROME_CANDIDATES.find(p => fs.existsSync(p));
if ( chromePath === undefined ) { console.log('SKIPPED: no Chrome found — fake values were NOT checked in a real browser.'); process.exit(EXIT_PASS); }

let server = null, browser = null;
try {
    server = http.createServer((req, res) => { res.writeHead(200, { 'content-type': 'text/html' }); res.end(PAGE); });
    await new Promise(r => server.listen(0, '127.0.0.1', r));
    const port = server.address().port;
    const map = [ SITE_A, SITE_B, SITE_NONE ].map(h => `MAP www.${h}:80 127.0.0.1:${port}`).join(',');
    browser = await puppeteer.launch({
        executablePath: chromePath, headless: 'new', pipe: true, enableExtensions: true, protocolTimeout: PROTOCOL_TIMEOUT_MS,
        args: [ `--disable-extensions-except=${ROOT}`, `--load-extension=${ROOT}`, '--no-first-run', '--no-default-browser-check',
            `--host-resolver-rules=${map}`, '--no-proxy-server',
            // getBattery and deviceMemory exist only in secure contexts: the plain-http test sites count as secure here.
            `--unsafely-treat-insecure-origin-as-secure=${[ SITE_A, SITE_B, SITE_NONE ].map(h => `http://www.${h}`).join(',')}`, ...(process.getuid?.() === 0 ? [ '--no-sandbox' ] : []) ],
    });
    await sleep(INSTALL_SETTLE_MS);
    const swTarget = browser.targets().find(t => t.type() === 'service_worker' && t.url().startsWith('chrome-extension://'));
    if ( swTarget === undefined ) { throw new Error('the extension service worker did not start'); }
    const extId = new URL(swTarget.url()).host;
    const ext = await browser.newPage();
    await ext.goto(`chrome-extension://${extId}/dashboard/dashboard.html`);
    for ( const site of [ SITE_A, SITE_B ] ) {
        for ( const technique of TECHNIQUES ) {
            const res = await ext.evaluate((what, hostname, t) => chrome.runtime.sendMessage({ what, rule: { hostname, name: 'ubd-fake-signal', args: [ t ] } }),
                ADD_RULE_MSG, `www.${site}`, technique);
            if ( res?.ok !== true ) { throw new Error(`rule not saved for ${site} ${technique}: ${JSON.stringify(res)}`); }
        }
    }
    const errors = [];
    const page = await browser.newPage();
    page.on('pageerror', err => errors.push(String(err)));
    async function visit(host) {
        await page.goto(`http://www.${host}/`, { waitUntil: 'load' });
        await sleep(PAGE_SETTLE_MS);
        return page.evaluate(fingerprint);
    }
    const real = await visit(SITE_NONE);
    await page.keyboard.press('Escape');   // the once-after-install Seamless surfing prompt
    const a1 = await visit(SITE_A);
    const a2 = await visit(SITE_A);
    const b = await visit(SITE_B);

    check('canvas: the same site twice gives the same fingerprint', a1.dataUrl === a2.dataUrl && a1.pixelSum === a2.pixelSum);
    check('canvas: another site gives another fingerprint', a1.dataUrl !== b.dataUrl);
    check('canvas: the fake differs from the real value', a1.dataUrl !== real.dataUrl && b.dataUrl !== real.dataUrl);
    check('canvas: the change is tiny (pixel sum within 0.1 %)', Math.abs(a1.pixelSum - real.pixelSum) / real.pixelSum < 0.001,
        `${real.pixelSum} -> ${a1.pixelSum}`);
    check('audio: the same site twice gives the same fingerprint', a1.audioSum === a2.audioSum, `${a1.audioSum} / ${a2.audioSum}`);
    check('audio: another site gives another fingerprint', a1.audioSum !== b.audioSum);
    check('audio: the fake differs from the real value, by very little', a1.audioSum !== real.audioSum
        && Math.abs(a1.audioSum - real.audioSum) < 1e-3, `${real.audioSum} -> ${a1.audioSum}`);
    check('CPU cores: a common value, never above the real one', CPU_BUCKETS.includes(a1.cores) && a1.cores <= real.cores
        || (a1.cores === real.cores && real.cores < Math.min(...CPU_BUCKETS)), `${real.cores} -> ${a1.cores}`);
    check('memory: a common value, never above the real one', (MEMORY_BUCKETS.includes(a1.memory) && a1.memory <= real.memory)
        || (a1.memory === real.memory && real.memory < Math.min(...MEMORY_BUCKETS)), `${real.memory} -> ${a1.memory}`);
    check('battery: charging, 100 %', a1.battery.charging === true && a1.battery.level === 1, JSON.stringify(a1.battery));
    check('(11.3.0) media devices: one of each kind, no names', JSON.stringify(a1.devices) === JSON.stringify(FAKE_DEVICE_KINDS), `${JSON.stringify(real.devices)} -> ${JSON.stringify(a1.devices)}`);
    check('(11.3.0) storage quota: a round 10 GiB step (headless Chrome itself may report exactly that)', a1.quota > 0 && a1.quota % STORAGE_QUOTA_STEP_BYTES === 0, `${real.quota} -> ${a1.quota}`);
    check('(11.3.0) gamepads: none connected', a1.pads.length === 4 && a1.pads.every(Boolean));
    check('the pages keep working (no page error)', errors.length === 0, errors.join(' | '));
} catch ( err ) {
    console.log(`DID NOT RUN: ${err.message}`);
    process.exitCode = EXIT_DID_NOT_RUN;
} finally {
    // Release: browser and server, on every exit path.
    if ( browser !== null ) { await browser.close().catch(() => {}); }
    if ( server !== null ) { server.close(); }
}
if ( process.exitCode === undefined ) { process.exitCode = failures === 0 ? EXIT_PASS : EXIT_FAIL; }
