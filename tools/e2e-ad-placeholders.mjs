#!/usr/bin/env node
// tools/e2e-ad-placeholders.mjs — (11.2.0, owner's reports 2026-11-29: edition.cnn.com, volkskrant.nl) the Ad & cookie
// leftover cleaner's empty-ad-placeholder pass in REAL Chrome with the REAL extension (C42). Layout decides here (sizes,
// what is rendered, CSS ::before labels), which jsdom cannot compute. One local page holds stand-ins of the two boxes as
// read live on 2026-11-29, plus look-alikes that must stay:
//   hidden  — CNN: div.ad-slot-header__wrapper, min-height 276 px, its ad slot inside, only "Ad Feedback" text
//           — Volkskrant: div.h1-container, min-height 120 px, its empty slot #h1 drawn as "Advertentie" by ::before
//   kept    — an empty hero banner without any ad word; an ad-named box with real text; an ad-named box with a picture;
//             a <header> landmark with an ad class; a tiny ad-named dot; the menu around the CNN box
// Then Apply (11.2.1; was "Remove them"): the CNN box's selector (its own ad word) is saved for the site. (11.2.1, owner's
// decision) The Volkskrant box (no ad word in any id / class / data-*, only a CSS label) is saved too, as a RE-CHECKED rule
// on its readable class: on the next visit it is hidden again, two `.h1-container` look-alikes with real content stay,
// and the box shows again as soon as content arrives in it.
// Chrome: the first of CHROME_CANDIDATES that exists; without it the step is SKIPPED (exit 0) and says so.
// Exit 0 = pass or skipped, 1 = failed assertion, 2 = could not run (C38).
/* global document, chrome -- these callbacks run inside Chrome pages (page.evaluate), where they exist */
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import puppeteer from 'puppeteer-core';

// ── Config ────────────────────────────────────────────────────────────────────────────────────────
const ROOT = path.resolve(import.meta.dirname, '..');
const CHROME_CANDIDATES = Object.freeze([ '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser' ]);
const SITE = 'news.example';
const INSTALL_SETTLE_MS = 8000;
const RUN_SETTLE_MS = 2500;        // launch, first survey, the placeholder pass (400 ms) and the CSS insert
const KEEP_SETTLE_MS = 4000;     // the save re-registers the page scripts for the site before the next visit
const PROTOCOL_TIMEOUT_MS = 60_000;
const CNN_SELECTOR = 'div.ad-slot-header__wrapper';
const SPONSORED_SELECTOR = 'aside[data-sponsor-content]';   // (11.3.0) never div[data-page-ads], the page wrapper
const STORAGE_KEY = `site.${SITE}`;
const MARK_ATTR = 'data-usd-ad-placeholder';   // js/scripting/ad-cleaner.js PLACEHOLDER_MARK_ATTR   // where saved cosmetic rules for the site live (js/core/filter-manager.js)
const HIDE_IDS = Object.freeze([ 'cnn', 'vk', 'spons' ]);   // (11.3.0) spons: a sponsored box with an image
const KEEP_IDS = Object.freeze([ 'hero', 'adtext', 'adimg', 'adheader', 'addot', 'menu', 'vkreal', 'vklabelreal', 'pagewrap', 'sponsorlist', 'promostory' ]);
// (11.2.1) Same readable class as the Volkskrant box, but real content: the re-checked rule must never hide them.
const VK_LOOKALIKE_IDS = Object.freeze([ 'vkreal', 'vklabelreal' ]);
const VK_CHECKED_RAW_PREFIX = 'div.h1-container:not(';
const RECHECK_SETTLE_MS = 1500;   // the procedural filterer re-runs after a page change
const EXIT_PASS = 0, EXIT_FAIL = 1, EXIT_DID_NOT_RUN = 2;

let failures = 0;
function check(name, ok, detail = '') {
    console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
    if ( !ok ) { failures += 1; }
}
function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

const PAGE = `<!doctype html><html><head><title>Placeholders</title><style>
body { font: 16px system-ui; margin: 0; }
.ad-slot-header__wrapper { min-height: 276px; background: #fee; }
.h1-container { min-height: 120px; background: #fde; }
._169qmbj0::before { content: "Advertentie"; font-size: 11px; color: #888; }
.hero-banner { height: 300px; background: #ddf; }
.ad-note, .ad-gallery { min-height: 80px; }
.addot { width: 20px; height: 20px; }
</style></head><body>
<header data-test="hdr"><div id="menu" class="header__wrapper-inner" data-editable="items"><nav>World Politics Business</nav>
  <div id="cnn" class="ad-slot-header__wrapper" data-uri="cms.cnn.com/_components/ad-slot-header"><div class="ad-slot-header">
    <div class="ad-slot-header__container adSlotHeaderContainer"><div class="ad-slot" data-path="header"></div>
    <span class="ad-feedback-link">Ad Feedback</span></div></div></div>
</div></header>
<div id="vk" class="_1jlvvjg0 _1jlvvjg3 h1-container"><div id="h1" class="_169qmbj0 _169qmbj1" aria-hidden="true"></div></div>
<div id="vkreal" class="h1-container"><p>A real story in the same kind of box.</p></div>
<div id="vklabelreal" class="h1-container"><div class="_169qmbj0"></div><p>Labelled, but with a real story.</p></div>
<main><h1>Headline</h1><p>Story text that stays.</p>
  <div id="hero" class="hero-banner"></div>
  <div id="adtext" class="ad-note">Read how we use advertising to fund our journalism.</div>
  <div id="adimg" class="ad-gallery"><img src="data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==" width="300" height="80" alt=""></div>
  <div id="addot" class="addot"></div>
</main>
<header id="adheader" class="ad-header" style="height:100px"></header>
<!-- (11.3.0, owner's report: tech.ufdmedia.com) A sponsored takeover banner WITH an image, inside the page wrapper that
     carries data-page-ads; plus look-alikes that must stay: a sponsor list (plural word) and a long promoted story. -->
<div id="pagewrap" data-page-ads="true" data-page-vendors="x">
  <aside id="spons" class="takeover-banner" data-sponsor-content="" style="width:300px"><a class="takeover-image" href="#x" target="_blank" rel="noopener"><picture class="takeover-current"><img src="data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==" width="300" height="250" alt="Sponsor"></picture></a></aside>
  <section id="sponsorlist" class="sponsors" style="min-height:80px"><img src="data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==" width="120" height="60" alt="Partner"></section>
  <div id="promostory" class="promoted-story" style="min-height:80px"><p>${'A long promoted story that is real reading material for the visitor. '.repeat(6)}</p></div>
</div>
</body></html>`;

const chromePath = CHROME_CANDIDATES.find(p => fs.existsSync(p));
if ( chromePath === undefined ) { console.log('SKIPPED: no Chrome found — ad placeholders were NOT checked in a real browser.'); process.exit(EXIT_PASS); }

let server = null, browser = null;
try {
    server = http.createServer((req, res) => { res.writeHead(200, { 'content-type': 'text/html' }); res.end(PAGE); });
    await new Promise(r => server.listen(0, '127.0.0.1', r));
    const port = server.address().port;
    browser = await puppeteer.launch({
        executablePath: chromePath, headless: 'new', pipe: true, enableExtensions: true, protocolTimeout: PROTOCOL_TIMEOUT_MS,
        defaultViewport: { width: 1280, height: 900 },
        args: [ `--disable-extensions-except=${ROOT}`, `--load-extension=${ROOT}`, '--no-first-run', '--no-default-browser-check',
            `--host-resolver-rules=MAP ${SITE}:80 127.0.0.1:${port}`, '--no-proxy-server', ...(process.getuid?.() === 0 ? [ '--no-sandbox' ] : []) ],
    });
    await sleep(INSTALL_SETTLE_MS);
    const swTarget = browser.targets().find(t => t.type() === 'service_worker' && t.url().startsWith('chrome-extension://'));
    if ( swTarget === undefined ) { throw new Error('the extension service worker did not start'); }
    const extId = new URL(swTarget.url()).host;
    const ext = await browser.newPage();
    await ext.goto(`chrome-extension://${extId}/dashboard/dashboard.html`);
    const page = await browser.newPage();
    // No port in the address: a content-script match pattern for the site then matches it as on a real site.
    const url = `http://${SITE}/`;
    await page.goto(url, { waitUntil: 'load' });
    await sleep(RUN_SETTLE_MS);
    await page.keyboard.press('Escape');   // the once-after-install Seamless surfing prompt
    const tabId = await ext.evaluate(async u => (await chrome.tabs.query({ url: `${u}*` }))[0]?.id, url);
    const launch = await ext.evaluate(t => chrome.runtime.sendMessage({ what: 'adCleanerLaunch', tabId: t }), tabId);
    await sleep(RUN_SETTLE_MS);
    check('cleaner launches', launch?.ok === true, JSON.stringify(launch));
    function shown(ids) { return page.evaluate(list => list.map(id => [ id, document.getElementById(id)?.getClientRects().length !== 0 ]), ids); }
    // The placeholder pass marks what IT hid; some look-alikes are also hidden by the shipped generic lists (e.g. an
    // `.ad-note` rule) — that is the lists' doing, so the look-alikes are checked by the marker, not by visibility.
    function marked(ids) { return page.evaluate((list, attr) => list.map(id => [ id, document.getElementById(id)?.hasAttribute(attr) === true ]), ids, MARK_ATTR); }
    const hidden = await shown(HIDE_IDS);
    const hiddenMarked = await marked(HIDE_IDS);
    check('CNN wrapper, Volkskrant container and (11.3.0) the sponsored box hidden by the placeholder pass', hidden.every(([ , vis ]) => vis === false)
        && hiddenMarked.every(([ , m ]) => m), JSON.stringify({ hidden, hiddenMarked }));
    const keptMarked = await marked(KEEP_IDS);
    check('look-alikes, the menu and (11.3.0) the page wrapper, a sponsor list and a long promoted story are not taken', keptMarked.every(([ , m ]) => m === false), JSON.stringify(keptMarked));
    const menu = await shown([ 'menu' ]);
    check('the menu around the CNN box still shows', menu[0][1] === true);

    // Apply: the first button of the panel's row (closed shadow root — clicked by position, a trusted click). (11.2.1)
    // The label is short now: aim inside its left part (panel padding 16 px + 20 px).
    const box = await page.evaluate(() => { const r = document.querySelector('[popover]').getBoundingClientRect(); return { l: r.left, b: r.bottom }; });
    await page.mouse.click(box.l + 16 + 20, box.b - 12 - 16);
    await sleep(KEEP_SETTLE_MS);
    const saved = await ext.evaluate(async key => (await chrome.storage.local.get(key))[key] ?? [], STORAGE_KEY);
    check('Apply: the CNN box\'s ad-word selector is saved for the site', Array.isArray(saved) && saved.includes(CNN_SELECTOR), JSON.stringify(saved));
    check('Apply (11.3.0): the sponsored box is saved by its sponsor attribute, never the page wrapper',
        saved.includes(SPONSORED_SELECTOR) && saved.some(x => x.includes('data-page-ads')) === false, JSON.stringify(saved));
    const plain = saved.filter(s => s.startsWith('{') === false);
    const procedural = saved.filter(s => s.startsWith('{')).map(s => JSON.parse(s).raw ?? '');
    check('Apply: no plain selector is generated, label-only or of our own marker',
        plain.every(s => /_1jlvvjg|_169qmbj|h1-container|#h1|usd-ad-placeholder/.test(s) === false), JSON.stringify(plain));
    check('Apply (11.2.1): the Volkskrant box is saved as a re-checked rule on its readable class',
        procedural.some(r => r.startsWith(VK_CHECKED_RAW_PREFIX)), JSON.stringify(procedural));
    check('Apply (11.2.1): no generated class or own marker in a re-checked rule',
        procedural.every(r => /_1jlvvjg|_169qmbj|usd-ad-placeholder/.test(r) === false), JSON.stringify(procedural));
    await page.reload({ waitUntil: 'load' });
    await sleep(RUN_SETTLE_MS);
    const afterReload = await shown([ 'cnn', 'menu' ]);
    check('next visit: the saved CNN box stays hidden, the menu around it shows', afterReload[0][1] === false && afterReload[1][1] === true, JSON.stringify(afterReload));
    // (11.2.1) No cleaner run on this visit: only the saved rules act.
    const vkNext = await shown([ 'vk', ...VK_LOOKALIKE_IDS ]);
    check('next visit (11.2.1): the Volkskrant box is hidden again by its re-checked rule', vkNext[0][1] === false, JSON.stringify(vkNext));
    check('next visit (11.2.1): .h1-container look-alikes with real content stay visible', vkNext.slice(1).every(([ , v ]) => v === true), JSON.stringify(vkNext));
    await page.evaluate(() => { const p = document.createElement('p'); p.textContent = 'Late story'; document.getElementById('vk').appendChild(p); });
    await sleep(RECHECK_SETTLE_MS);
    const vkFilled = await shown([ 'vk' ]);
    check('next visit (11.2.1): the box shows again once real content arrives in it', vkFilled[0][1] === true, JSON.stringify(vkFilled));
} catch ( err ) {
    console.log(`DID NOT RUN: ${err.message}`);
    process.exitCode = EXIT_DID_NOT_RUN;
} finally {
    // Release: browser and server, on every exit path.
    if ( browser !== null ) { await browser.close().catch(() => {}); }
    if ( server !== null ) { server.close(); }
}
if ( process.exitCode === undefined ) { process.exitCode = failures === 0 ? EXIT_PASS : EXIT_FAIL; }
