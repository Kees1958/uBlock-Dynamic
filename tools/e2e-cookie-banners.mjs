#!/usr/bin/env node
// tools/e2e-cookie-banners.mjs — (11.1.8) cookie-banner handling in REAL Chrome with the REAL extension (C42), owner's
// reports 2026-11-29 (the Ad & cookie leftover cleaner found no accept button on nu.nl's DPG Media gate or on bbc.com).
// Local HTTPS pages stand in for the three hosts (no outside site is contacted); their markup copies what was read on the
// live sites on 2026-11-29:
//   1. DPG Media's consent gate (11.5.2, js/data/dpg-gate.js), on its own page and inside a news page: a shadow root with a
//      random host id that cancels every click not made by a real mouse → "Akkoord" in the accepting modes, "Instellen" and
//      "Alles weigeren" in Decline mode, nothing with Seamless surfing off
//   1b. edition.cnn.com (owner's report 2026-11-29): OneTrust's global exists at load, its banner arrives later; with
//      Seamless surfing in its default "accept, else decline" the banner's own "Accept All" is clicked (failed before:
//      the global alone counted as a match, AllowAll() ran before the banner existed, and the retries stopped)
//   2. bbc.com: Sourcepoint's dialog in its own frame (cdn.privacy-mgmt.com) and BBC's own cookie bar (#bbccookies) —
//      with Seamless surfing OFF, nothing is clicked until the cleaner runs; then both are accepted: "I agree"
//      (sp_choice_type_11) inside the frame (failed before 11.1.8: the rule never matched inside the frame) and
//      "Yes, I agree" on the bar (no rule before 11.1.8), and the bundle ran in the page's own world (MAIN).
//      (11.3.10, owner 2026-12-09) The cleaner's cookie step is now deny hide rules only: it clicks NOTHING (an accept
//      changed the consent and made CNN reload, closing the panel) — so the expectation is now "nothing pressed".
// Sourcepoint's real frame only renders when its parent posts the message data, so the frame here is a static stand-in
// with Sourcepoint's documented button classes; the live frame itself could not be read from outside.
// Chrome: the first of CHROME_CANDIDATES that exists, and openssl for a throw-away certificate; without either the step
// is SKIPPED (exit 0) and says so. Exit 0 = pass or skipped, 1 = failed assertion, 2 = could not run (C38).
/* global document, chrome, getComputedStyle -- these callbacks run inside Chrome pages (page.evaluate), where they exist */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import https from 'node:https';
import { execFileSync } from 'node:child_process';
import puppeteer from 'puppeteer-core';

// ── Config ────────────────────────────────────────────────────────────────────────────────────────
const ROOT = path.resolve(import.meta.dirname, '..');
const CHROME_CANDIDATES = Object.freeze([ '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser' ]);
const HOSTS = Object.freeze({ DPG: 'myprivacy.dpgmedia.nl', BBC: 'www.bbc.com', SP: 'cdn.privacy-mgmt.com', CNN: 'edition.cnn.com', SD: 'www.station-drivers.com',
    CCM: 'www.hm.edu', AM: 'www.jarbo.se', MT: 'malwaretips.com', NYT: 'www.nytimes.com', AD: 'www.ad.nl' });
const CNN_BANNER_DELAY_MS = 3000;      // OneTrust builds its banner after its own config/geo lookups
const DPG_RENDER_DELAY_MS = 1500;      // the gate renders after the clicker's first (document_idle) pass
const APPCONSENT_RENDER_DELAY_MS = 2000;   // AppConsent draws its buttons inside its frame after its own bundle loads
const INSTALL_SETTLE_MS = 8000;        // rulesets + content-script registration after install
const CLICK_WAIT_MS = 6000;            // the built-in clicker's wait window is 8 s; the click comes well before
const PAGE_SETTLE_MS = 2500;
const SETTING_SETTLE_MS = 1500;
const PROTOCOL_TIMEOUT_MS = 60_000;
const ACCEPTED_ATTR = 'data-accepted'; // each fake button marks its own document when clicked
const EXIT_PASS = 0, EXIT_FAIL = 1, EXIT_DID_NOT_RUN = 2;

let failures = 0;
function check(name, ok, detail = '') {
    console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
    if ( !ok ) { failures += 1; }
}
function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }
function mark(value) { return `document.documentElement.setAttribute('${ACCEPTED_ATTR}','${value}')`; }

const chromePath = CHROME_CANDIDATES.find(p => fs.existsSync(p));
if ( chromePath === undefined ) { console.log('SKIPPED: no Chrome found — cookie banners were NOT checked in a real browser.'); process.exit(EXIT_PASS); }
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ubd-cookie-'));
try {
    execFileSync('openssl', [ 'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', path.join(tmpDir, 'k.pem'),
        '-out', path.join(tmpDir, 'c.pem'), '-days', '1', '-subj', `/CN=${HOSTS.BBC}`,
        '-addext', `subjectAltName=${Object.values(HOSTS).map(h => `DNS:${h}`).join(',')}` ], { stdio: 'ignore' });
} catch {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    console.log('SKIPPED: openssl not available — cookie banners were NOT checked in a real browser.');
    process.exit(EXIT_PASS);
}

// ── The local pages (shapes as read live on 2026-11-29) ───────────────────────────────────────────
// (11.5.2) DPG Media's gate: the host id is random per load, the root can be closed, one capture listener cancels every
// click not made by a real mouse, and "Alles weigeren" only exists after "Instellen" (or at once: first = true).
// Every button that really acts is noted, in order, in ACCEPTED_ATTR.
const DPG_SECOND_SCREEN_MS = 700;      // the settings screen is drawn a moment after "Instellen"
function dpgGate({ mode = 'open', first = false, delay = 0, slowHandlers = 0, after = '' } = {}) {
    return `<script>setTimeout(() => {
  const host = document.createElement('div'); host.id = 'x' + Math.random().toString(36).slice(2, 12); document.body.append(host);
  const root = host.attachShadow({ mode: '${mode}' });
  root.addEventListener('click', e => { e.isTrusted || (e.stopImmediatePropagation(), e.preventDefault()); }, true);   // as DPG's consent.js
  const html = document.documentElement;
  function note(v) { html.setAttribute('${ACCEPTED_ATTR}', [ html.getAttribute('${ACCEPTED_ATTR}'), v ].filter(Boolean).join(' ')); }
  function button(id, text, act) { const b = document.createElement('button'); b.id = id; b.textContent = text;
    setTimeout(() => b.addEventListener('click', act), ${slowHandlers}); return b; }
  function done(v) { note(v); host.remove(); document.body.removeAttribute('style'); ${after} }
  const reject = () => button('pg-reject-btn', 'Alles weigeren', () => done('reject'));
  root.append(button('pg-accept-btn', 'Akkoord', () => done('accept')));
  root.append(button('pg-configure-btn', 'Instellen', () => { note('configure'); setTimeout(() => root.replaceChildren(reject()), ${DPG_SECOND_SCREEN_MS}); }));
  if ( ${first} ) { root.append(reject()); }
}, ${delay});</script>`;
}
function dpgPage(gate) { return `<!doctype html><html><head><title>DPG</title></head><body style="height: 100vh; overflow: hidden"><p>nieuws</p>${gate}</body></html>`; }
const DPG_PAGES = Object.freeze({
    '/consent': dpgPage(dpgGate({ delay: DPG_RENDER_DELAY_MS })),
    '/closed':  dpgPage(dpgGate({ mode: 'closed' })),
    '/first':   dpgPage(dpgGate({ first: true })),
    '/slow':    dpgPage(dpgGate({ slowHandlers: 1000 })),
    '/loop':    dpgPage(dpgGate({ first: true, after: "fetch('/count').finally(() => location.reload());" })),
});
const BBC_PAGE = `<!doctype html><html><head><title>BBC Home</title><script>window._sp_ = { config: {} };</script></head><body>
<p>news</p>
<div id="sp_message_container_1489022"><iframe id="sp_message_iframe_1489022" src="https://${HOSTS.SP}/index.html?message_id=1489022" style="width:600px;height:400px"></iframe></div>
<div id="bbccookies"><p>Let us know you agree to cookies</p>
<button type="button" id="bbccookies-continue-button" class="continue-button banner-button" onclick="${mark('bbc-bar')}">Yes, I agree</button>
<a href="#settings" id="bbccookies-settings">No, take me to settings</a></div></body></html>`;
const SP_FRAME = `<!doctype html><html><head><title>Notice Message App</title></head><body><div class="message-container">
<p>Let us know you agree to advertising cookies</p>
<button title="I do not agree" class="message-component message-button no-children focusable sp_choice_type_13" onclick="${mark('sp-reject')}">I do not agree</button>
<button title="I agree" class="message-component message-button no-children focusable sp_choice_type_11" onclick="${mark('sp-accept')}">I agree</button>
<button title="Manage options" class="message-component message-button no-children focusable sp_choice_type_12">Manage options</button>
</div></body></html>`;
// OneTrust as read live on edition.cnn.com (2026-11-29): #onetrust-consent-sdk > #onetrust-banner-sdk with
// #onetrust-accept-btn-handler "Accept All" and #onetrust-pc-btn-handler "Show Purposes"; window.OneTrust.AllowAll().
// The stand-in's AllowAll() before the banner exists does nothing, like a CMP that is not ready yet.
const CNN_PAGE = `<!doctype html><html><head><title>CNN</title><script>
window.OneTrust = { AllowAll() { if ( document.getElementById('onetrust-banner-sdk') ) { ${mark('cnn-api')}; } } };
</script></head><body><p>news</p><script>setTimeout(() => {
  const sdk = document.createElement('div'); sdk.id = 'onetrust-consent-sdk';
  sdk.innerHTML = '<div id="onetrust-banner-sdk"><p>Our Use of Cookies</p>'
    + '<button id="onetrust-accept-btn-handler">Accept All</button><button id="onetrust-pc-btn-handler">Show Purposes</button></div>';
  document.body.appendChild(sdk);
  document.getElementById('onetrust-accept-btn-handler').addEventListener('click', () => ${mark('cnn-button')});
}, ${CNN_BANNER_DELAY_MS});</script></body></html>`;
// (11.3.0) AppConsent (SFBX) — owner's report 2026-12-01 (station-drivers.com, "appconsent.io" on the page). Its banner
// is a same-origin srcdoc iframe that loads cdn.appconsent.io/tcf2-clear/…/core.bundle.js and then draws its buttons
// (.button__acceptAll, .button__refuseAll) — shape per duckduckgo/autoconsent rules/autoconsent/appconsent.json; the
// live page could not be read from the workspace. The bundle script is not fetched here: the frame draws its buttons
// itself after a delay, as the real bundle does.
const APPCONSENT_FRAME = `<html><head><script src='https://cdn.appconsent.io/tcf2-clear/current/core.bundle.js'></script></head><body class='frame-root'>`
    + `<script>setTimeout(() => { document.body.innerHTML = '<div class=banner><button class=button__refuseAll>Refuse all</button><button class=button__acceptAll>Accept all</button></div>';`
    + ` document.querySelector('.button__acceptAll').addEventListener('click', () => parent.document.documentElement.setAttribute('${ACCEPTED_ATTR}', 'appconsent-accept'));`
    + ` document.querySelector('.button__refuseAll').addEventListener('click', () => parent.document.documentElement.setAttribute('${ACCEPTED_ATTR}', 'appconsent-refuse')); }, ${APPCONSENT_RENDER_DELAY_MS});</script></body></html>`;
const SD_PAGE = `<!doctype html><html><head><title>Station-Drivers</title></head><body><p>drivers</p>
<iframe id="appconsent" srcdoc="${APPCONSENT_FRAME.replace(/"/g, '&quot;')}" style="width:600px;height:300px"></iframe></body></html>`;
// (11.3.1) Two of the 15 CMPs added from duckduckgo/autoconsent, shapes as read live on 2026-12-01 (owner's Chrome):
// CCM19 on hm.edu ("Ablehnen" = .ccm--decline-cookies inside #ccm-widget) and Amasty on jarbo.se (no decline button —
// "Godkänn" saves the selection). The Amasty stand-in has an OPTIONAL group pre-ticked: declining must then NOT click
// save (that would save the tick) — the banner is only hidden.
const CCM_PAGE = `<!doctype html><html><head><title>HM</title></head><body><p>uni</p>
<div id="ccm-widget" class="ccm-show"><p>Cookies</p>
<button class="ccm--decline-cookies" onclick="${mark('ccm-decline')}">Ablehnen</button>
<button class="ccm--save-settings" data-full-consent="true" onclick="${mark('ccm-accept')}">Alles akzeptieren</button></div></body></html>`;
const AM_PAGE = `<!doctype html><html><head><title>Jarbo</title></head><body><p>shop</p>
<aside class="modal-popup amgdprcookie-modal-container _show"><form class="amgdprcookie-settings-form">
<input class="amgdprcookie-input" type="checkbox" checked disabled><input class="amgdprcookie-input" type="checkbox" checked>
<button data-amgdprcookie-js="accept" onclick="${mark('amasty-save')}">Godkänn</button>
<button data-amgdprcookie-js="allow" onclick="${mark('amasty-allow')}">Godkänn alla</button></form></aside></body></html>`;
// (11.3.1) XenForo's cookie notice as read live on malwaretips.com (2026-12-01): "Accept all cookies" is a LINK to
// /misc/cookies?update=1&accept=1&t=… that comes back to the page. The stand-in's link never records consent, so every
// load shows the notice again — what a saved Cookie consent clicker rule on that link looped on (owner's report).
const MT_PAGE = `<!doctype html><html><head><title>MalwareTips</title></head><body><p>forum</p>
<div class="notice js-notice notice--primary notice--cookieAdvanced" data-notice-id="-1"><p>This site uses cookies.</p>
<a href="/misc/cookies?update=1&accept=1" class="button button--notice button--primary" data-xf-click="cookie-consent">Accept all cookies</a>
</div></body></html>`;
const MT_ACCEPT_PATH = '/misc/cookies';
const MT_LOOP_WATCH_MS = 12_000;   // long enough for an unguarded loop (~1 load/s) to run far past the guard's limit
const MT_MAX_ACCEPT_HITS = 3;      // the guard: at most LOOP_GUARD_MAX_CLICK_LOADS clicks (cookie-clicker-click.js)
let mtAcceptHits = 0;
// (11.3.1) The same loop for Seamless surfing itself: a CCM19 stand-in whose "Ablehnen" goes to LOOP_DECLINE_PATH,
// which records nothing and sends the browser back — every load shows the banner again.
const CCM_LOOP_PATH = '/loop';
const CCM_LOOP_DECLINE_PATH = '/loop-decline';
const CCM_LOOP_PAGE = CCM_PAGE.replace(`onclick="${mark('ccm-decline')}"`, `onclick="location.href='${CCM_LOOP_DECLINE_PATH}'"`);
let ccmDeclineHits = 0;
// (11.3.2) Fides on nytimes.com, as read live in the owner's Chrome 2026-12-02 (screenshot): window.Fides exists before
// the banner; the banner (#fides-overlay > #fides-banner-container > #fides-banner) holds "Manage preferences",
// #fides-reject-all-button ("Reject all", text in a span) and #fides-accept-all-button. Two variants check the shared
// decline fallback: a banner whose "no" has none of Fides' own ids, and one with no "no" at all (hidden, nothing pressed).
const FIDES_RENDER_DELAY_MS = 2000;
const FIDES_SETTLE_MS = 9000;   // render delay + REJECT_FALLBACK_WAIT_PASSES passes at RETRY_INTERVAL_MS, with room
function fidesPage(buttons) {
    return `<!doctype html><html><head><title>NYT</title><script>window.Fides = { version: 'stand-in' };</script></head>
<body><p>news</p><script>setTimeout(() => { document.body.insertAdjacentHTML('beforeend', \`<div id="fides-overlay" class="fides-overlay">
<div id="fides-banner-container" class="fides-banner" role="alertdialog"><div id="fides-banner"><div id="fides-button-group">${buttons}</div></div></div></div>\`); },
${FIDES_RENDER_DELAY_MS});</script></body></html>`;
}
const FIDES_MANAGE = `<button type="button" id="fides-manage-preferences-button" class="fides-banner-button" onclick="${mark('fides-manage')}">Manage preferences</button>`;
const FIDES_ACCEPT = `<button type="button" id="fides-accept-all-button" class="fides-banner-button fides-accept-all-button" onclick="${mark('fides-accept')}">Accept all</button>`;
const NYT_PAGES = Object.freeze({
    '/': fidesPage(`${FIDES_MANAGE}<button type="button" id="fides-reject-all-button" class="fides-banner-button fides-reject-all-button" onclick="${mark('fides-reject')}"><span>Reject all</span></button>${FIDES_ACCEPT}`),
    '/generic': fidesPage(`${FIDES_MANAGE}<button type="button" class="b2" onclick="${mark('generic-reject')}">Alle ablehnen</button>${FIDES_ACCEPT}`),
    '/noreject': fidesPage(`${FIDES_MANAGE}${FIDES_ACCEPT}`),
});
// The same gate inside a news page (nu.nl / ad.nl, read live 2026-12-04).
const DPG_INPAGE_PAGE = dpgPage(dpgGate());
const PAGES = Object.freeze({ [HOSTS.BBC]: BBC_PAGE, [HOSTS.SP]: SP_FRAME, [HOSTS.CNN]: CNN_PAGE, [HOSTS.SD]: SD_PAGE,
    [HOSTS.CCM]: CCM_PAGE, [HOSTS.AM]: AM_PAGE, [HOSTS.MT]: MT_PAGE, [HOSTS.AD]: DPG_INPAGE_PAGE });

let dpgLoopAnswers = 0;
let server = null, browser = null;
try {
    server = https.createServer({ key: fs.readFileSync(path.join(tmpDir, 'k.pem')), cert: fs.readFileSync(path.join(tmpDir, 'c.pem')) }, (req, res) => {
        const host = String(req.headers.host ?? '').split(':')[0];
        if ( host === HOSTS.MT && String(req.url).startsWith(MT_ACCEPT_PATH) ) {   // (11.3.1) "accept", then back
            mtAcceptHits += 1;
            res.writeHead(302, { location: '/' });
            res.end();
            return;
        }
        if ( host === HOSTS.CCM && String(req.url).startsWith(CCM_LOOP_DECLINE_PATH) ) {   // (11.3.1) "declined", then back
            ccmDeclineHits += 1;
            res.writeHead(302, { location: CCM_LOOP_PATH });
            res.end();
            return;
        }
        if ( host === HOSTS.CCM && String(req.url).startsWith(CCM_LOOP_PATH) ) {
            res.writeHead(200, { 'content-type': 'text/html' });
            res.end(CCM_LOOP_PAGE);
            return;
        }
        if ( host === HOSTS.DPG ) {   // (11.5.2) the gate's own page, by path
            if ( req.url === '/count' ) { dpgLoopAnswers += 1; res.writeHead(204); res.end(); return; }
            const gate = DPG_PAGES[String(req.url).split('?')[0]];
            res.writeHead(gate === undefined ? 404 : 200, { 'content-type': 'text/html' });
            res.end(gate ?? '');
            return;
        }
        if ( host === HOSTS.NYT ) {   // (11.3.2) Fides stand-ins by path
            res.writeHead(200, { 'content-type': 'text/html' });
            res.end(NYT_PAGES[String(req.url).split('?')[0]] ?? NYT_PAGES['/']);
            return;
        }
        const body = PAGES[host];
        if ( body === undefined ) { res.writeHead(404); res.end(); return; }
        res.writeHead(200, { 'content-type': 'text/html' });
        res.end(body);
    });
    await new Promise(r => server.listen(0, '127.0.0.1', r));
    const port = server.address().port;
    browser = await puppeteer.launch({
        executablePath: chromePath, headless: 'new', pipe: true, enableExtensions: true, protocolTimeout: PROTOCOL_TIMEOUT_MS,
        args: [ `--disable-extensions-except=${ROOT}`, `--load-extension=${ROOT}`, '--no-first-run', '--no-default-browser-check',
            `--host-resolver-rules=${Object.values(HOSTS).map(h => `MAP ${h} 127.0.0.1:${port}`).join(', ')}`,
            '--ignore-certificate-errors', '--no-proxy-server', ...(process.getuid?.() === 0 ? [ '--no-sandbox' ] : []) ],
    });
    await sleep(INSTALL_SETTLE_MS);
    const swTarget = browser.targets().find(t => t.type() === 'service_worker' && t.url().startsWith('chrome-extension://'));
    if ( swTarget === undefined ) { throw new Error('the extension service worker did not start'); }
    const extId = new URL(swTarget.url()).host;
    const ext = await browser.newPage();
    await ext.goto(`chrome-extension://${extId}/dashboard/dashboard.html`);
    function send(msg) { return ext.evaluate(m => chrome.runtime.sendMessage(m), msg); }
    const page = await browser.newPage();
    function accepted(frame) { return frame.evaluate(a => document.documentElement.getAttribute(a), ACCEPTED_ATTR); }

    // 1. DPG Media gate, default mode (accept) — Seamless surfing by itself
    if ( process.env.DEBUG_CLICKER ) {
        page.on('console', m => console.log('PAGE:', m.text()));
        await page.setCookie({ name: 'uBolCookieClickerDebug', value: '1', domain: HOSTS.DPG });
        console.log(JSON.stringify(await ext.evaluate(async () => (await chrome.scripting.getRegisteredContentScripts()).map(s => s.id + ':' + s.matches.length + ':' + (s.excludeMatches||[]).length))));
    }
    await page.goto(`https://${HOSTS.DPG}/consent`, { waitUntil: 'load' });
    await sleep(DPG_RENDER_DELAY_MS + CLICK_WAIT_MS);
    check('DPG gate, accepting mode: "Akkoord" pressed although the gate refuses automatic clicks', await accepted(page) === 'accept', String(await accepted(page)));

    // 1b. CNN-like OneTrust, banner late — Seamless surfing on (default mode), nothing else
    await page.goto(`https://${HOSTS.CNN}/`, { waitUntil: 'load' });
    await sleep(CNN_BANNER_DELAY_MS + CLICK_WAIT_MS);
    check('OneTrust with a late banner (CNN): its own "Accept All" clicked by Seamless surfing', await accepted(page) === 'cnn-button', String(await accepted(page)));

    // 1c. (11.3.0) AppConsent in its same-origin srcdoc frame (station-drivers.com) — Seamless surfing on (default mode)
    await page.goto(`https://${HOSTS.SD}/`, { waitUntil: 'load' });
    await sleep(APPCONSENT_RENDER_DELAY_MS + CLICK_WAIT_MS);
    check('AppConsent (station-drivers.com): "Accept all" inside its srcdoc frame clicked by Seamless surfing', await accepted(page) === 'appconsent-accept', String(await accepted(page)));

    // 1d. (11.3.1) Decline mode: the data-driven decline (EVAL_DECLINE_BY_SELECTORS) — the prompt's own route switches the mode
    await send({ what: 'cookieClickerAutoDenyStart', cookieBannerAction: 'decline' });
    await sleep(SETTING_SETTLE_MS);
    // (11.5.2) DPG gate in Decline mode
    async function dpgRun(url) {
        await page.goto(url, { waitUntil: 'load' });
        await sleep(DPG_RENDER_DELAY_MS + CLICK_WAIT_MS);
        return accepted(page);
    }
    for ( const [ urlPath, want, what ] of [
        [ '/consent', 'configure reject', '"Instellen", then "Alles weigeren"' ],
        [ '/closed', 'configure reject', 'the same in a closed shadow root' ],
        [ '/slow', 'configure reject', 'buttons that react a second later are pressed again, no reload' ],
        [ '/first', 'reject', '"Alles weigeren" on the first screen is pressed at once' ],
    ] ) {
        // (each its own website, as the real gate page names it)
        const got = await dpgRun(`https://${HOSTS.DPG}${urlPath}?siteKey=${urlPath.slice(1)}`);
        check(`DPG gate, decline mode: ${what}`, got === want, String(got));
    }
    const inPage = await dpgRun(`https://${HOSTS.AD}/`);
    check('DPG gate inside a news page (ad.nl), decline mode: rejected', inPage === 'configure reject', String(inPage));
    dpgLoopAnswers = 0;
    await dpgRun(`https://${HOSTS.DPG}/loop?siteKey=loop`);
    check('DPG gate that keeps coming back: left alone after 3 answers', dpgLoopAnswers === 3, String(dpgLoopAnswers));
    await page.goto(`https://${HOSTS.CCM}/`, { waitUntil: 'load' });
    await sleep(CLICK_WAIT_MS);
    check('CCM19 (hm.edu), decline mode: "Ablehnen" clicked', await accepted(page) === 'ccm-decline', String(await accepted(page)));
    await page.goto(`https://${HOSTS.AM}/`, { waitUntil: 'load' });
    await sleep(CLICK_WAIT_MS);
    const amHidden = await page.evaluate(() => getComputedStyle(document.querySelector('.amgdprcookie-modal-container')).display === 'none');
    check('Amasty with an optional group ticked, decline mode: save NOT clicked, banner hidden', await accepted(page) === null && amHidden,
        `${String(await accepted(page))} hidden=${amHidden}`);

    // 1e. (11.3.1) A saved Cookie consent clicker rule on a link that brings the notice back (malwaretips.com): the
    // click-loop guard stops it after LOOP_GUARD_MAX_CLICK_LOADS loads, and each load clicks the link ONCE (not twice).
    const imported = await send({ what: 'importCustomRules', payload: { cookieClickerRules: [ { siteHostname: HOSTS.MT,
        frameHostname: HOSTS.MT, selector: 'a.button.button--notice.button--primary', enabled: true } ] } });
    await sleep(SETTING_SETTLE_MS);
    mtAcceptHits = 0;
    await page.goto(`https://${HOSTS.MT}/`, { waitUntil: 'load' });
    await sleep(MT_LOOP_WATCH_MS);
    const hitsAfterWatch = mtAcceptHits;
    await sleep(PAGE_SETTLE_MS);
    check('saved rule on a link that brings the banner back (malwaretips.com): imported', imported?.ok === true, JSON.stringify(imported));
    check(`malwaretips.com: the click loop stops (${hitsAfterWatch} accept hits, at most ${MT_MAX_ACCEPT_HITS}; at least 1)`,
        hitsAfterWatch >= 1 && hitsAfterWatch <= MT_MAX_ACCEPT_HITS && mtAcceptHits === hitsAfterWatch, `final ${mtAcceptHits}`);

    // 1e-2. (11.3.2) The site is now remembered: a later visit does not click at all (no flicker from the first load).
    mtAcceptHits = 0;
    await page.goto(`https://${HOSTS.MT}/`, { waitUntil: 'load' });
    await sleep(MT_LOOP_WATCH_MS / 2);
    const mtHidden = await page.evaluate(() => getComputedStyle(document.querySelector('.notice--cookieAdvanced')).display === 'none').catch(() => false);
    check('malwaretips.com, next visit: remembered — the saved rule clicks once this browser session, then Seamless surfing hides the notice (11.3.2)',
        mtAcceptHits === 1 && mtHidden, `hits ${mtAcceptHits} hidden=${mtHidden}`);
    // 1e-3. Same browser session, another visit: the one click is used — no click at all, notice hidden.
    mtAcceptHits = 0;
    await page.goto(`https://${HOSTS.MT}/`, { waitUntil: 'load' });
    await sleep(MT_LOOP_WATCH_MS / 2);
    const mtHidden3 = await page.evaluate(() => getComputedStyle(document.querySelector('.notice--cookieAdvanced')).display === 'none').catch(() => false);
    check('malwaretips.com, later visit in the same session: no click, notice hidden', mtAcceptHits === 0 && mtHidden3, `hits ${mtAcceptHits} hidden=${mtHidden3}`);

    // 1f. (11.3.1) Seamless surfing (decline mode, set in 1d) on a CMP whose decline button brings the banner back: the
    // bundle's own loop guard stops answering after LOOP_MAX_LOADS loads and only hides the banner.
    ccmDeclineHits = 0;
    // With no guard the page never settles: the goto's own timeout is caught, so the check below reports it as a FAIL.
    await page.goto(`https://${HOSTS.CCM}${CCM_LOOP_PATH}`, { waitUntil: 'load', timeout: MT_LOOP_WATCH_MS }).catch(() => {});
    await sleep(MT_LOOP_WATCH_MS);
    const ccmHitsAfterWatch = ccmDeclineHits;
    await sleep(PAGE_SETTLE_MS);
    const ccmHidden = await page.evaluate(() => getComputedStyle(document.querySelector('#ccm-widget')).display === 'none').catch(() => false);
    check(`Seamless surfing on a decline button that brings the banner back: the loop stops (${ccmHitsAfterWatch} hits, at most ${MT_MAX_ACCEPT_HITS}; at least 1), banner hidden`,
        ccmHitsAfterWatch >= 1 && ccmHitsAfterWatch <= MT_MAX_ACCEPT_HITS && ccmDeclineHits === ccmHitsAfterWatch && ccmHidden,
        `final ${ccmDeclineHits} hidden=${ccmHidden}`);

    // 1f-2. (11.3.2) The Seamless surfing guard tripped too: the site is remembered, the next visit only hides.
    ccmDeclineHits = 0;
    await page.goto(`https://${HOSTS.CCM}${CCM_LOOP_PATH}`, { waitUntil: 'load', timeout: MT_LOOP_WATCH_MS }).catch(() => {});
    await sleep(MT_LOOP_WATCH_MS / 2);
    const ccmHidden2 = await page.evaluate(() => getComputedStyle(document.querySelector('#ccm-widget')).display === 'none').catch(() => false);
    check('Seamless surfing, next visit: remembered — no answer at all, banner hidden', ccmDeclineHits === 0 && ccmHidden2, `hits ${ccmDeclineHits} hidden=${ccmHidden2}`);

    // 1g. (11.3.2) Decline mode (set in 1d) on Fides (nytimes.com): the banner comes after window.Fides; its own
    // "Reject all" is pressed; a "no" without Fides' ids is found inside the banner; with no "no" nothing is pressed
    // and the banner is hidden.
    async function fidesRun(urlPath) {
        await page.goto(`https://${HOSTS.NYT}${urlPath}`, { waitUntil: 'load' });
        await sleep(FIDES_SETTLE_MS);
        return page.evaluate(attr => ({ mark: document.documentElement.getAttribute(attr),
            hidden: getComputedStyle(document.querySelector('#fides-overlay') ?? document.body).display === 'none'
                || [ ...document.querySelectorAll('#fides-overlay, #fides-banner, #fides-banner-container') ].some(e => getComputedStyle(e).display === 'none') }), ACCEPTED_ATTR);
    }
    const fOwn = await fidesRun('/');
    check('Fides (nytimes.com), banner drawn after window.Fides: its own "Reject all" pressed', fOwn.mark === 'fides-reject', JSON.stringify(fOwn));
    const fGeneric = await fidesRun('/generic');
    check('decline fallback: a "no" without the CMP\'s own ids ("Alle ablehnen") found inside the banner and pressed', fGeneric.mark === 'generic-reject', JSON.stringify(fGeneric));
    const fNone = await fidesRun('/noreject');
    check('decline fallback: no "no" in the banner — nothing pressed (not settings, not accept), banner hidden', fNone.mark === null && fNone.hidden, JSON.stringify(fNone));

    // 1h. (11.5.2) Seamless surfing OFF: uBD leaves the DPG gate alone, and the gate still refuses automatic clicks. Launching
    // the Cookie consent clicker there does not start picking (11.3.6): it shows the owner's notice and logs why.
    await send({ what: 'setSecurityConfig', key: 'seamlessSurfingEnabled', value: false });
    await sleep(SETTING_SETTLE_MS);
    const pickerLogs = [];
    function onConsole(msg) { if ( /only takes real mouse clicks/.test(msg.text()) ) { pickerLogs.push(msg.text()); } }
    page.on('console', onConsole);
    const untouched = await dpgRun(`https://${HOSTS.AD}/`);
    const leftAlone = await page.evaluate(() => [ ...document.body.children ].some(h => h.shadowRoot) && getComputedStyle(document.body).overflow === 'hidden');
    check('DPG gate, Seamless surfing off: nothing pressed, nothing hidden', untouched === null && leftAlone, `${untouched} ${leftAlone}`);
    const adTabId = await ext.evaluate(async u => (await chrome.tabs.query({ url: `${u}*` }))[0]?.id, `https://${HOSTS.AD}/`);
    const launched = await send({ what: 'cookieClickerLaunchPicker', tabId: adTabId });
    await sleep(PAGE_SETTLE_MS);
    page.off('console', onConsole);
    // start-notice.js appends its (closed-shadow) popover host to <html>
    const noticeShown = await page.evaluate(() => [ ...document.documentElement.children ].some(h => h.hasAttribute('popover')));
    check('DPG gate: the Cookie consent clicker does not start — it shows "Website requires user click, can\'t automate"',
        launched?.ok !== false && pickerLogs.length === 1 && noticeShown, `logs ${pickerLogs.length} notice=${noticeShown} launch=${JSON.stringify(launched)}`);

    // 2. bbc.com — Seamless surfing OFF, so only the cleaner can act
    await send({ what: 'setSecurityConfig', key: 'seamlessSurfingEnabled', value: false });
    await sleep(SETTING_SETTLE_MS);
    await page.goto(`https://${HOSTS.BBC}/`, { waitUntil: 'load' });
    await sleep(PAGE_SETTLE_MS);
    const spFrame = page.frames().find(f => f.url().includes(HOSTS.SP));
    if ( spFrame === undefined ) { throw new Error('the Sourcepoint stand-in frame did not load'); }
    check('bbc.com before the cleaner: nothing clicked', await accepted(page) === null && await accepted(spFrame) === null);
    const tabId = await ext.evaluate(async u => (await chrome.tabs.query({ url: `${u}*` }))[0]?.id, `https://${HOSTS.BBC}/`);
    const launch = await send({ what: 'adCleanerLaunch', tabId });
    await sleep(PAGE_SETTLE_MS);
    check('cleaner launches', launch?.ok === true, JSON.stringify(launch));
    check('cleaner (11.3.10): Sourcepoint "I agree" NOT clicked — deny rules only', await accepted(spFrame) === null, String(await accepted(spFrame)));
    check('cleaner (11.3.10): BBC cookie bar NOT clicked — deny rules only', await accepted(page) === null, String(await accepted(page)));
    const panel = await page.evaluate(() => [ ...document.querySelectorAll('[popover]') ].map(h => h.shadowRoot === null).length);
    check('cleaner panel shown', panel >= 1);
} catch ( err ) {
    console.log(`DID NOT RUN: ${err.message}`);
    process.exitCode = EXIT_DID_NOT_RUN;
} finally {
    // Release: browser, server and the throw-away certificate, on every exit path.
    if ( browser !== null ) { await browser.close().catch(() => {}); }
    if ( server !== null ) { server.close(); }
    fs.rmSync(tmpDir, { recursive: true, force: true });
}
if ( process.exitCode === undefined ) { process.exitCode = failures === 0 ? EXIT_PASS : EXIT_FAIL; }
