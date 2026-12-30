#!/usr/bin/env node
// tools/test-seamless-always-on.mjs — (11.0.0) Seamless surfing is always on; the prompt's Off lasts one browser session. HARD.
// What it is: js/data/seamless-switch.js. Four parts:
//   1. Mirrors + default: the prompt's copies equal their sources; the setting defaults ON; a saved value of the removed
//      startup option does not carry over (everyone updating is on).
//   2. Routes (real cookie-clicker-routes.js / security-routes.js / session manager, chrome mocked): "off" stops the
//      session for every user ((11.5.0) no advanced mode any more); picking a mode turns it back on; an "on" for a running
//      session keeps it as it is.
//   3. Service worker wiring (static): browser start switches it back on (off lasts one browser session) and starts it;
//      install / update applies the switch.
//   4. Prompt (real js/scripting/worry-free-picker.js in JSDOM): four choices for everyone, the off choice last;
//      one explanation line per option; no launch flag needed.
// Outcomes (C38): PASS / FINDINGS (fails) / DID NOT RUN (fails).

import fs from 'fs';
import path from 'path';

const ROOT = path.resolve(import.meta.dirname, '..');
function read(rel) { return fs.readFileSync(path.join(ROOT, rel.replace(/^\//, '')), 'utf8'); }

// ── Settings ──────────────────────────────────────────────────────────────────
const CONFIG = Object.freeze({
    PROMPT: 'js/scripting/worry-free-picker.js',
    RETIRED_STARTUP_KEY: 'startWorryFreeOnBrowserStartup',
    SESSION_STORAGE_KEY_RE: /autoDeny|autodeny/i,
});

console.log('=== Seamless surfing always on (11.0.0) ===');
let failures = 0;
function check(label, ok, detail = '') {
    console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}${detail ? ` — ${detail}` : ''}`);
    if ( !ok ) { failures++; }
}
function didNotRun(reason) {
    console.log(`DID NOT RUN: ${reason}\nA check that did not run has not passed.`);
    process.exit(1);
}

// ── chrome mock ───────────────────────────────────────────────────────────────
const local = new Map();
function clone(v) { return v === undefined ? v : JSON.parse(JSON.stringify(v)); }
function mkArea(store) { return {
    get: async keys => {
        if ( keys === null || keys === undefined ) { return Object.fromEntries(store); }
        const names = typeof keys === 'string' ? [ keys ] : Array.isArray(keys) ? keys : Object.keys(keys);
        return Object.fromEntries(names.filter(k => store.has(k)).map(k => [ k, clone(store.get(k)) ]));
    },
    set: async obj => { for ( const [ k, v ] of Object.entries(obj) ) { store.set(k, clone(v)); } },
    remove: async keys => { for ( const k of (typeof keys === 'string' ? [ keys ] : keys) ) { store.delete(k); } },
    clear: async () => { store.clear(); },
    setAccessLevel: async () => {},
}; }
globalThis.self = globalThis;
globalThis.chrome = globalThis.browser = {
    runtime: { getManifest: () => ({ version: '11.0.0' }), getURL: p => p, lastError: null, id: 'test', onMessage: { addListener() {} } },
    storage: { local: mkArea(local), session: mkArea(new Map()), onChanged: { addListener() {} } },
    declarativeNetRequest: {
        updateDynamicRules: async () => {}, getDynamicRules: async () => [], getSessionRules: async () => [],
        updateSessionRules: async () => {}, updateEnabledRulesets: async () => {}, getEnabledRulesets: async () => [],
        isRegexSupported: async () => ({ isSupported: true }),
    },
    scripting: {
        getRegisteredContentScripts: async () => [], registerContentScripts: async () => {}, updateContentScripts: async () => {},
        unregisterContentScripts: async () => {}, executeScript: async () => [],
    },
    tabs: { query: async () => [], get: async () => ({}), sendMessage: async () => {} },
    permissions: { contains: async () => true, getAll: async () => ({ origins: [ '<all_urls>' ] }) },
    action: { setIcon() {}, setBadgeText() {}, setTitle() {}, setBadgeBackgroundColor() {} },
    alarms: { create() {}, clear: async () => true, get: async () => undefined, onAlarm: { addListener() {} } },
};
globalThis.fetch = async url => ({ json: async () => JSON.parse(read(String(url))), text: async () => read(String(url)) });

let sw, cfg, routes, sec, mgr, JSDOM;
try {
    sw = await import(path.join(ROOT, 'js/data/seamless-switch.js'));
    cfg = await import(path.join(ROOT, 'js/data/config.js'));
    routes = await import(path.join(ROOT, 'js/workflow/cookie-clicker-routes.js'));
    sec = await import(path.join(ROOT, 'js/workflow/security-routes.js'));
    mgr = await import(path.join(ROOT, 'js/core/cookie-clicker-autodeny-manager.js'));
    ({ JSDOM } = await import('jsdom'));
} catch ( err ) {
    didNotRun(`cannot import the modules under test (${err.stack})`);
}
const KEY = sw.SEAMLESS_ENABLED_SETTING_KEY;
const S = cfg.securityConfig;
async function running() { return (await mgr.getAutoDenyState())?.active === true; }

// ── 1. Mirrors + default ──────────────────────────────────────────────────────
console.log('--- 1. mirrors + default ---');
const prompt = read(CONFIG.PROMPT);
check('prompt off choice = SEAMLESS_OFF_ACTION', prompt.includes(`action: '${sw.SEAMLESS_OFF_ACTION}'`));
check('default is ON', S[KEY] === true && sw.isSeamlessSurfingEnabled({}) && sw.isSeamlessSurfingEnabled({ [KEY]: false }) === false);
local.set('securityConfig', { [CONFIG.RETIRED_STARTUP_KEY]: false });
await cfg.loadRulesetConfig();
check('a saved "startup off" does not carry over: on after the update', S[KEY] === true && Object.hasOwn(S, CONFIG.RETIRED_STARTUP_KEY) === false);

// ── 2. Routes ─────────────────────────────────────────────────────────────────
console.log('--- 2. routes ---');
try {
    await mgr.startAutoDeny();
    await routes.handleCookieClickerAutoDenyStart({ cookieBannerAction: 'off' }, {});
    check('"off" turns it off and stops the session', S[KEY] === false && await running() === false
        && local.get('securityConfig')?.[KEY] === false);
    await routes.handleCookieClickerAutoDenyStart({ cookieBannerAction: 'decline' }, {});
    check('picking a mode turns it back on and starts the session', S[KEY] === true && await running() && S.seamlessCookieBannerAction === 'decline');

    await sec.handleSetSecurityConfig({ key: KEY, value: false });
    check('off through setSecurityConfig stops the session', S[KEY] === false && await running() === false);
    await sec.handleSetSecurityConfig({ key: KEY, value: true });
    check('on through setSecurityConfig starts it again', S[KEY] === true && await running());

    const before = (await mgr.getAutoDenyState()).startedAtMs;
    await mgr.applySeamlessSwitch(true);
    check('"on" for a running session keeps it as it is', (await mgr.getAutoDenyState()).startedAtMs === before);
    const get = await routes.handleCookieClickerAutoDenyGet();
    check('the popup state carries seamlessEnabled', get.seamlessEnabled === true);
} catch ( err ) {
    didNotRun(`routes failed (${err.stack})`);
}

// ── 3. Service worker wiring ──────────────────────────────────────────────────
console.log('--- 3. service worker wiring ---');
const bg = read('js/workflow/background.js');
check('browser start: an "off" is reset (off lasts one browser session), then the session starts',
    /await clearAutoDenyOnBrowserStartup\(\);[\s\S]{0,600}if \( isSeamlessSurfingEnabled\(securityConfig\) === false \) \{\s*securityConfig\[SEAMLESS_ENABLED_SETTING_KEY\] = true;\s*await saveSecurityConfig\(\);\s*\}\s*await startAutoDeny\(\);/.test(bg));
check('install / update: the switch is applied', /onInstalled\.addListener[\s\S]{0,900}applySeamlessSwitch\(isSeamlessSurfingEnabled\(securityConfig\)\)/.test(bg));
check('restoring a backup applies the switch', /applySeamlessSwitch\(isSeamlessSurfingEnabled\(securityConfig\)\)/.test(read('js/workflow/settings-routes.js')));

// ── 4. Prompt ─────────────────────────────────────────────────────────────────
console.log('--- 4. prompt ---');
function renderPrompt() {
    const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://example.com/', runScripts: 'outside-only' });
    const w = dom.window;
    const roots = [];
    const orig = w.Element.prototype.attachShadow;
    w.Element.prototype.attachShadow = function(o) { const r = orig.call(this, { ...o, mode: 'open' }); roots.push(r); return r; };
    w.chrome = { runtime: { sendMessage: async () => {} } };
    w.eval(prompt);
    const root = roots[0];
    const out = {
        actions: [ ...root.querySelectorAll('button.choice') ].map(b => b.dataset.action),
        lines: [ ...root.querySelectorAll('.explanation-lines .explanation-intro') ].map(p => p.textContent),
    };
    w.close();
    return out;
}
try {
    const shown = renderPrompt();
    check('four choices, the off choice last', JSON.stringify(shown.actions) === JSON.stringify([ 'prefer-accept', 'accept', 'decline', 'off' ]), shown.actions.join(','));
    // The owner's own wording (2026-11-19): one line per option, then the Cookie consent clicker line.
    check('one explanation line per option, then the Cookie consent clicker line', shown.lines.length === 5
        && /^Automate missed cookie prompts with the 'Cookie consent clicker'\.$/.test(shown.lines.at(-1)));
    check('the off line says "for this browser session" and how to activate again',
        shown.lines[3] === 'You can turn Seamless surfing off for this browser session. Click Seamless surfing in the toolbar popup to activate again.', shown.lines[3]);
} catch ( err ) {
    didNotRun(`prompt failed in JSDOM (${err.stack})`);
}

console.log(failures === 0 ? 'PASS' : `FINDINGS: ${failures} failing check(s)`);
process.exit(failures === 0 ? 0 : 1);
