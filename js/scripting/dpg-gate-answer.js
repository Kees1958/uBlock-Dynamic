/*******************************************************************************

    uBlock-Stripped-Dynamic — DPG Media consent gate: answer it
    Copyright (C) 2027-present Kees1958

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    Home: https://github.com/Kees1958/uBlock-Dynamic
*/
// (11.5.2, owner's decision 2027-01-01) ISOLATED world, top frame, only on the sites in js/data/dpg-gate.js and only while
// Seamless surfing runs. Needs dpg-gate-key.js (the gate ignores clicks without it).
//   Decline mode    : "Alles weigeren" when it is there, else "Instellen" first. Never "Akkoord".
//   Accepting modes : "Akkoord".
// One look every POLL_MS until the gate is answered or WATCH_MS is over. Never reloads the page: the 2026 attempts
// (8.6.13) reloaded when the first button was still there, so the second click was never reached.
//
// Steps: [watching] → press a button → [watching] … → gate gone after the answer, or a limit reached → [done]
// State: the poll timer and the press counts below. INIT at load, RELEASE in stop() on every way out.

(async function uBOL_dpgGateAnswer() {

// ── Config (one place) ──
const SETTINGS_STORAGE_KEY = 'securityConfig';                 // js/data/config.js
const ACTION_KEY = 'seamlessCookieBannerAction';               // js/data/cookie-banner-action.js COOKIE_BANNER_SETTING_KEY
const DECLINE = 'decline';                                     // …COOKIE_BANNER_ACTIONS.DECLINE; every other value accepts
const BUTTONS = Object.freeze({ REJECT: '#pg-reject-btn', CONFIGURE: '#pg-configure-btn', ACCEPT: '#pg-accept-btn' });
const POLL_MS = 250;                                           // one look at the page
const WATCH_MS = 20000;                                        // the gate comes from a script: allow a slow line
const PRESS_AGAIN_MS = 1500;                                   // a button that is still there after this is pressed again
const MAX_PRESSES = 4;                                         // per button and page load
// A gate that keeps coming back is left to the user: at most MAX_ANSWERS answers in a row, each within ANSWER_WINDOW_MS.
// Counted per website: all DPG titles share one gate page, which names the website in its siteKey parameter.
const LOOP_KEY_PREFIX = 'uBolDpgGateAnswers:';                 // sessionStorage: { count, at }
const SITE_PARAM = 'siteKey';
const MAX_ANSWERS = 3;
const ANSWER_WINDOW_MS = 30000;
const DEBUG_COOKIE = 'uBolCookieClickerDebug=1';               // the same switch as the Cookie consent clicker

if ( self !== self.top ) { return; }

let debug = false;
try { debug = document.cookie.split('; ').includes(DEBUG_COOKIE); } catch { /* benign: no cookies here, no debug lines */ }
function log(...args) { if ( debug ) { console.info('[uBlock-Dynamic DPG gate]', ...args); } }

let settings;
try {
    settings = (await chrome.storage.local.get(SETTINGS_STORAGE_KEY))?.[SETTINGS_STORAGE_KEY];
} catch {
    return;   // benign: the extension was reloaded under this page
}
const declining = settings?.[ACTION_KEY] === DECLINE;

// ── Loop guard ── (a frame without sessionStorage has no guard; it never throws)
const LOOP_KEY = LOOP_KEY_PREFIX + (new URLSearchParams(location.search).get(SITE_PARAM) ?? location.hostname);
function recentAnswers() {
    try {
        const v = JSON.parse(self.sessionStorage.getItem(LOOP_KEY) ?? 'null');
        return typeof v?.count === 'number' && Date.now() - v.at <= ANSWER_WINDOW_MS ? v.count : 0;
    } catch {
        return 0;
    }
}
const answersBefore = recentAnswers();
function countAnswer() {
    try {
        self.sessionStorage.setItem(LOOP_KEY, JSON.stringify({ count: answersBefore + 1, at: Date.now() }));
    } catch { /* benign: see above */ }
}

// ── Finding the gate ── in a shadow root, open or closed, on a child of <body> whose id changes at every load, or plain in the page.
function shadowRootOf(el) {
    try { return chrome.dom.openOrClosedShadowRoot(el); } catch { return el.shadowRoot; }
}
function gateScope() {
    const anyButton = Object.values(BUTTONS).join(',');
    for ( const el of document.body?.children ?? [] ) {
        const root = shadowRootOf(el);
        if ( root && root.querySelector(anyButton) !== null ) { return root; }
    }
    return document.querySelector(anyButton) !== null ? document : null;
}
function usable(scope, selector) {
    const el = scope.querySelector(selector);
    return el !== null && el.disabled !== true && el.getClientRects().length !== 0 ? el : null;
}

// ── Pressing ── the same order of events as a mouse; click() runs the button's own action once.
function press(el) {
    const opts = { bubbles: true, cancelable: true, composed: true, view: window };
    el.dispatchEvent(new self.PointerEvent('pointerdown', opts));
    el.dispatchEvent(new MouseEvent('mousedown', opts));
    el.dispatchEvent(new self.PointerEvent('pointerup', opts));
    el.dispatchEvent(new MouseEvent('mouseup', opts));
    el.click();
}

const startedAt = Date.now();
const presses = new Map();        // selector -> { count, at }
let answered = false;             // the final button (reject or accept) was pressed on this load
let timer;

function stop(why) {              // RELEASE — the one way out
    self.clearInterval(timer);
    timer = undefined;
    log('stopped:', why);
}

function look() {
    const scope = gateScope();
    if ( scope === null ) {
        if ( answered ) { return stop('answered, the gate is gone'); }
        if ( Date.now() - startedAt > WATCH_MS ) { return stop('no gate on this page'); }
        return;
    }
    if ( answersBefore >= MAX_ANSWERS ) {
        console.warn(`[uBlock-Dynamic] DPG gate: answered ${MAX_ANSWERS} times in a row and it came back, so it is left to you.`);
        return stop('loop guard');
    }
    const finalButton = declining ? BUTTONS.REJECT : BUTTONS.ACCEPT;
    let selector = finalButton;
    let el = usable(scope, selector);
    if ( el === null && declining && answered === false ) {
        selector = BUTTONS.CONFIGURE;
        el = usable(scope, selector);
    }
    const timeUp = Date.now() - startedAt > WATCH_MS;
    if ( el === null ) { if ( timeUp ) { stop('the gate has no button to press'); } return; }
    const last = presses.get(selector) ?? { count: 0, at: 0 };
    if ( Date.now() - last.at < PRESS_AGAIN_MS ) { return; }
    if ( last.count >= MAX_PRESSES || timeUp ) { return stop(`${selector} does not react`); }
    presses.set(selector, { count: last.count + 1, at: Date.now() });
    log('pressing', selector, `(${last.count + 1})`);
    if ( selector === finalButton && answered === false ) { answered = true; countAnswer(); }
    press(el);
}

log(declining ? 'declining' : 'accepting', 'on', location.hostname);
timer = self.setInterval(look, POLL_MS);
look();

})();

void 0;
