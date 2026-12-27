#!/usr/bin/env node
// tools/test-matrix-request-listener.mjs — (10.5.6) the Matrix panel's Chrome listeners exist only while a session runs.
//
// Why: it used to be registered when the service worker loaded, for every URL of every tab, so Chrome woke the
// worker for every network request even with the Matrix closed (measured: 535 calls in 47 s with 10 idle tabs)
// and the worker never went idle. Drives the REAL js/core/matrix-panel.js against a mocked chrome API (C42):
//   Initiate — no listener after loading with nothing stored; the listener is attached by startMatrix(), before the
//              tab reload (so the first requests of the reloaded page are seen).
//   Perform  — requests during the session are counted; first-party ones are not; the rows are broadcast; a new page
//              empties the counts and moves the session to its website.
//   End      — stopMatrix() detaches it, on every exit reason; a second stop leaves nothing behind.
//   Restart  — a worker that wakes with a running session in storage gets its listener back on hydration.
// Exit 0 = pass, 1 = failed assertion, 2 = could not run (C38).
import path from 'node:path';
import { pathToFileURL } from 'node:url';
globalThis.self = globalThis;   // the extension modules expect a worker global

// ── Config ────────────────────────────────────────────────────────────────────────────────────────
const ROOT = path.resolve(import.meta.dirname, '..');
const MODULE = 'js/core/matrix-panel.js';
const TAB_ID = 7;
const HOST = 'www.news.example';
const THIRD_PARTY_URL = 'https://tracker.example.net/pixel.gif';
const REQUEST_EVENTS = Object.freeze([ 'onBeforeRequest', 'onBeforeRedirect', 'onErrorOccurred', 'onCompleted', 'onResponseStarted' ]);   // always together
const PUBLISH_WAIT_MS = 400;   // longer than timing-constants.js MATRIX_PUBLISH_DELAY_MS
const STORAGE_KEY = 'matrixPanelState';   // matrix-panel.js's own key (a stored running session = worker restart case)
const EXIT_PASS = 0, EXIT_FAIL = 1, EXIT_DID_NOT_RUN = 2;

let failures = 0;
function check(name, ok, detail = '') {
    console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
    if ( !ok ) { failures += 1; }
}
function didNotRun(msg) { console.log(`DID NOT RUN: ${msg}`); process.exit(EXIT_DID_NOT_RUN); }

// ── Mocked chrome API: one webRequest event that records its listeners; storage in memory ─────────
function makeEvent() {
    const listeners = new Set();
    const filters = new Map();   // listener → the filter it was attached with (next version, L1)
    return {
        listeners,
        filters,
        addListener(fn, filter) { listeners.add(fn); filters.set(fn, filter); },
        removeListener(fn) { listeners.delete(fn); filters.delete(fn); },
        hasListener(fn) { return listeners.has(fn); },
        fire(details) { for ( const fn of listeners ) { fn(details); } },
    };
}
function makeArea(initial = {}) {
    const data = { ...initial };
    return {
        get: async keys => { const out = {}; for ( const k of [].concat(keys ?? Object.keys(data)) ) { if ( k in data ) { out[k] = data[k]; } } return out; },
        set: async obj => { Object.assign(data, JSON.parse(JSON.stringify(obj))); },
        remove: async keys => { for ( const k of [].concat(keys) ) { delete data[k]; } },
    };
}
const broadcasts = [];
const reloads = [];
// ONE mock object for the whole run: js/data/ext.js captures it once at load (and node caches that module), so a
// "worker restart" swaps the storage and the event IN PLACE rather than installing a new object.
function installChrome(sessionStore) {
    const events = Object.fromEntries(REQUEST_EVENTS.map(name => [ name, makeEvent() ]));
    events.onCommitted = makeEvent();
    if ( globalThis.chrome === undefined ) {
        globalThis.chrome = globalThis.browser = {
            runtime: { getManifest: () => ({ version: '0.0.0' }), getURL: p => p, lastError: null, id: 'test', onMessage: { addListener() {} } },
            storage: { local: makeArea() },
            webRequest: {}, webNavigation: {},
            tabs: { reload: async tabId => { reloads.push({ tabId, listenerAttached: globalThis.chrome.webRequest.onBeforeRequest.listeners.size > 0 }); }, get: async () => ({}), query: async () => [] },
            declarativeNetRequest: { getDynamicRules: async () => [], getSessionRules: async () => [], getEnabledRulesets: async () => [] },
            // (10.7.6) the session deadline is a chrome.alarms alarm (js/core/session-deadline.js; tested in step 64)
            alarms: { create: async () => {}, clear: async () => true },
        };
        globalThis.BroadcastChannel = class { postMessage(m) { broadcasts.push(m); } close() {} };
        globalThis.fetch = async () => ({ ok: true, json: async () => ({}) });
    }
    globalThis.chrome.storage.session = makeArea(sessionStore);
    for ( const name of REQUEST_EVENTS ) { globalThis.chrome.webRequest[name] = events[name]; }
    globalThis.chrome.webNavigation.onCommitted = events.onCommitted;
    return events;
}

async function loadFresh() {
    // A fresh module instance per scenario = a fresh service-worker start.
    return import(`${pathToFileURL(path.join(ROOT, MODULE)).href}?run=${Math.random()}`);
}
function countListeners(events) { return Object.values(events).reduce((sum, e) => sum + e.listeners.size, 0); }
function wait(ms) { return new Promise(r => { setTimeout(r, ms); }); }
async function settle() { for ( let i = 0; i < 5; i++ ) { await new Promise(r => setTimeout(r, 0)); } }

async function main() {
    let events, mp;
    try {
        events = installChrome({});
        mp = await loadFresh();
    } catch ( err ) { didNotRun(`cannot import ${MODULE} (${err.message})`); }
    for ( const fn of [ 'startMatrix', 'stopMatrix', 'getMatrixData' ] ) {
        if ( typeof mp[fn] !== 'function' ) { didNotRun(`${MODULE} does not export ${fn} — this check needs updating`); }
    }

    console.log('\n── Initiate ──');
    await settle();
    check('no request listener while no session runs (worker not woken by every request)', countListeners(events) === 0, `${countListeners(events)} listener(s)`);
    await mp.startMatrix(TAB_ID, HOST);
    check('startMatrix() attaches one listener to each event', Object.values(events).every(e => e.listeners.size === 1), `${countListeners(events)}`);
    check('…before the tab reload, so the reloaded page\'s first requests are seen', reloads.at(-1)?.listenerAttached === true);
    const filters = REQUEST_EVENTS.map(name => [ ...events[name].filters.values() ][0]);
    check('every request listener names the recorded tab only (no calls for other tabs)', filters.every(f => f?.tabId === TAB_ID), JSON.stringify(filters));

    console.log('\n── Perform ──');
    const request = { tabId: TAB_ID, requestId: '1', url: THIRD_PARTY_URL, type: 'image', initiator: `https://${HOST}` };
    events.onBeforeRequest.fire(request);
    events.onBeforeRequest.fire({ ...request, requestId: '2', url: `https://img.${HOST}/a.png` });
    events.onErrorOccurred.fire({ ...request, error: 'net::ERR_BLOCKED_BY_CLIENT' });
    await wait(PUBLISH_WAIT_MS);
    const sent = broadcasts.at(-1);
    check('the rows are sent: the third party only, counted and blocked', sent?.rows?.length === 1 && sent.rows[0].name === 'example.net'
        && sent.rows[0].cells[0].count === 1 && sent.rows[0].cells[0].blocked === 1, JSON.stringify(sent?.rows?.[0]?.cells?.[0]));
    events.onCommitted.fire({ tabId: TAB_ID, frameId: 3, url: 'https://frame.example/' });
    check('a frame that loads changes nothing', mp.getCurrentSessionSite() === 'news.example');
    events.onCommitted.fire({ tabId: TAB_ID, frameId: 0, url: 'https://www.shop.example/' });
    const moved = await mp.getMatrixData();
    // A page starts its first requests before Chrome says that it is shown; a download is never shown.
    events.onResponseStarted.fire({ tabId: TAB_ID, requestId: '9', type: 'main_frame', url: 'https://www.shop.example/2' });
    events.onBeforeRequest.fire({ ...request, requestId: '10' });
    events.onCommitted.fire({ tabId: TAB_ID, frameId: 0, url: 'https://www.shop.example/2' });
    const early = await mp.getMatrixData();
    events.onResponseStarted.fire({ tabId: TAB_ID, requestId: '11', type: 'main_frame', url: 'https://files.example/a.zip' });
    const download = await mp.getMatrixData();
    check('a request sent just before the page is shown counts for that page', early.rows[0]?.cells[0].count === 1);
    check('a download keeps the counts and the website', download.rows.length === 1 && download.session.site === 'shop.example');
    check('another website in the tab: counts emptied, choices go to that site', moved.rows.length === 0 && mp.getCurrentSessionSite() === 'shop.example');

    console.log('\n── End ──');
    await mp.stopMatrix('user');
    check('stopMatrix() detaches the listeners', countListeners(events) === 0, `${countListeners(events)}`);
    await mp.startMatrix(TAB_ID, HOST);
    await mp.stopMatrix('timeout');
    check('a timed-out session detaches it too', countListeners(events) === 0);
    await mp.stopMatrix('user');
    check('a second stop leaves nothing behind', countListeners(events) === 0);

    console.log('\n── Restart ──');
    const stored = { [STORAGE_KEY]: { session: { tabId: TAB_ID, host: HOST, site: 'news.example', phase: 'running', startTime: Date.now(), timeElapsed: 0 }, hosts: { 'a.example.net': { seen: { image: 4 }, blocked: {}, elsewhere: {} } } } };
    events = installChrome(stored);
    mp = await loadFresh();
    await settle();
    check('a worker waking with a running session gets its listeners back', Object.values(events).every(e => e.listeners.size === 1), `${countListeners(events)}`);
    check('…and its counts', (await mp.getMatrixData())?.rows?.[0]?.cells?.[0]?.count === 4);
    await mp.stopMatrix('user');
    check('…and releases it when that session ends', countListeners(events) === 0);
}

main().then(() => {
    console.log(failures ? `\nFAIL: ${failures} problem(s)` : '\nPASS: the Matrix listeners live exactly as long as their session.');
    process.exit(failures ? EXIT_FAIL : EXIT_PASS);
}).catch(err => didNotRun(err.stack ?? err.message));
