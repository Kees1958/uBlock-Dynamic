#!/usr/bin/env node
// tools/test-popup-tools.mjs — (11.5.0) every tool for every user, the kept "advanced user" answer, the welcome page. HARD.
// Replaces test-power-tools.mjs (the "I am an advanced user" option, removed 11.5.0). Three parts:
//   1. One set, one order (static): the popup's icon band and the right-click menu offer the same tools in the same order;
//      each band button has a word and a hover name; nothing in the shipped code hides a tool any more.
//   2. The answer (real js/data/config.js, security-routes.js, settings-routes.js, chrome mocked): a new install = null
//      (never asked); saved true / false stay; settings from before 11.0.0 = true; no page can change it; "Reset to
//      defaults" and restoring a backup without an answer keep it.
//   3. Welcome page (real js/core/welcome-page.js): opens for a new installation only.
// Outcomes (C38): PASS / FINDINGS (fails) / DID NOT RUN (fails).

import fs from 'fs';
import path from 'path';

const ROOT = path.resolve(import.meta.dirname, '..');
function JSON_CLONE(v) { return v === undefined ? v : JSON.parse(JSON.stringify(v)); }   // plain storage-value copy
function read(rel) { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); }

// ── Settings ──────────────────────────────────────────────────────────────────
const CONFIG = Object.freeze({
    BAND: [ 'gotoPicker', 'gotoCookieClicker', 'gotoMatrixPanel', 'gotoPrivacyInspector', 'gotoSettingsDashboard' ],   // owner 2026-12-29
    LINES: [ 'gotoWorryFree', 'gotoAdCleaner' ],
    MENU_ITEM_OF: { gotoAdCleaner: 'AD_CLEANER', gotoPicker: 'PICKER', gotoCookieClicker: 'COOKIE_CLICKER',
        gotoMatrixPanel: 'DYNAMIC_FILTERING', gotoPrivacyInspector: 'PRIVACY_INSPECTOR' },   // the rest has no menu item
    LINE_RE: /<span id="(goto\w+)" class="menuItem/g,
    BUTTON_RE: /<button id="(goto\w+)" class="toolButton"([^>]*)>([\s\S]*?)<\/button>/g,
    HIDING_LEFTOVERS_RE: /powerToolHidden|arePowerTools|powerToolsExpanded'|CONTEXT_MENU_TOOL_IDS|OFFER_OFF/,
    SHIPPED: [ 'js', 'popup', 'dashboard', 'welcome' ],
    SECURITY_KEY: 'securityConfig',   // chrome.storage.local key
    RELOAD_WAIT_MS: 20,
});

console.log('=== Popup tools, advanced-user answer, welcome page (11.5.0) ===');
let failures = 0;
function check(label, ok, detail = '') {
    console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}${detail ? ` — ${detail}` : ''}`);
    if ( !ok ) { failures++; }
}
function didNotRun(reason) {
    console.log(`DID NOT RUN: ${reason}\nA check that did not run has not passed.`);
    process.exit(1);
}

// ── chrome mock (storage only is used by the modules under test) ──────────────
const local = new Map();
function mkArea(store) { return {
    get: async keys => {
        if ( keys === null || keys === undefined ) { return Object.fromEntries(store); }
        const names = typeof keys === 'string' ? [ keys ] : Array.isArray(keys) ? keys : Object.keys(keys);
        return Object.fromEntries(names.filter(k => store.has(k)).map(k => [ k, JSON_CLONE(store.get(k)) ]));
    },
    set: async obj => { for ( const [ k, v ] of Object.entries(obj) ) { store.set(k, JSON_CLONE(v)); } },
    remove: async keys => { for ( const k of (typeof keys === 'string' ? [ keys ] : keys) ) { store.delete(k); } },
    clear: async () => { store.clear(); },
    setAccessLevel: async () => {},
}; }
const session = new Map();
globalThis.self = globalThis;
globalThis.chrome = globalThis.browser = {
    runtime: { getManifest: () => ({ version: '11.0.0' }), getURL: p => p, lastError: null, id: 'test', onMessage: { addListener() {} } },
    storage: { local: mkArea(local), session: mkArea(session), onChanged: { addListener() {} } },
    declarativeNetRequest: {
        updateDynamicRules: async () => {}, getDynamicRules: async () => [],
        getSessionRules: async () => [], updateSessionRules: async () => {},
        updateEnabledRulesets: async () => {}, getEnabledRulesets: async () => [],
        isRegexSupported: async () => ({ isSupported: true }),
    },
    scripting: {
        getRegisteredContentScripts: async () => [], registerContentScripts: async () => {},
        updateContentScripts: async () => {}, unregisterContentScripts: async () => {}, executeScript: async () => [],
    },
    tabs: { query: async () => [], get: async () => ({}), sendMessage: async () => {} },
    permissions: { contains: async () => true, getAll: async () => ({ origins: [ '<all_urls>' ] }) },
    action: { setIcon() {}, setBadgeText() {}, setTitle() {}, setBadgeBackgroundColor() {} },
    alarms: { create() {}, clear: async () => true, get: async () => undefined, onAlarm: { addListener() {} } },
};
globalThis.fetch = async url => ({ json: async () => JSON.parse(read(String(url).replace(/^\//, ''))), text: async () => read(String(url).replace(/^\//, '')) });


// Additions for this test: tabs opened, extension reloads.
const openedTabs = [];
globalThis.chrome.tabs.create = async o => { openedTabs.push(o); return {}; };
globalThis.chrome.runtime.reload = () => {};
globalThis.chrome.runtime.getManifest = () => JSON.parse(read('manifest.json'));

// ── 1. One set, one order ─────────────────────────────────────────────────────
console.log('--- 1. one set, one order ---');
const popupHtml = read('popup/popup.html');
const { UI_NAMES } = await import(path.join(ROOT, 'js/data/ui-names.js'));
const lines = [ ...popupHtml.matchAll(CONFIG.LINE_RE) ].map(m => m[1]);
const buttons = [ ...popupHtml.matchAll(CONFIG.BUTTON_RE) ];
check('popup text lines as the owner decided', JSON.stringify(lines) === JSON.stringify(CONFIG.LINES), lines.join(','));
check('icon band as the owner decided', JSON.stringify(buttons.map(m => m[1])) === JSON.stringify(CONFIG.BAND), buttons.map(m => m[1]).join(','));
for ( const [ , id, attributes, body ] of buttons ) {
    const word = UI_NAMES[body.match(/data-ui-name="(\w+)"/)?.[1]];
    const title = UI_NAMES[attributes.match(/data-ui-title="(\w+)"/)?.[1]];
    check(`${id}: icon, word and hover name`, body.includes('<svg') && Boolean(word) && Boolean(title), `${word} / ${title}`);
    check(`${id}: ${id === 'gotoSettingsDashboard' ? 'works everywhere' : 'needs a web page, starts disabled'}`,
        /data-needs-page disabled/.test(attributes) === (id !== 'gotoSettingsDashboard'));
}
const bg = read('js/workflow/background.js');
const start = bg.indexOf('const CONTEXT_MENU_ITEMS');
if ( start === -1 ) { didNotRun('CONTEXT_MENU_ITEMS not found in js/workflow/background.js'); }
const menuOrder = [ ...bg.slice(start, bg.indexOf(']);', start)).matchAll(/id: CONTEXT_MENU_IDS\.([A-Z_]+)/g) ].map(m => m[1]);
const popupOrder = [ ...lines, ...buttons.map(m => m[1]) ].map(id => CONFIG.MENU_ITEM_OF[id]).filter(Boolean);
check('right-click menu = popup tools, same order', menuOrder.length !== 0 && menuOrder.join() === popupOrder.join(), menuOrder.join(','));
const leftovers = CONFIG.SHIPPED.flatMap(dir => fs.readdirSync(path.join(ROOT, dir), { recursive: true }).map(f => path.join(dir, String(f))))
    .filter(f => /\.(js|html|css)$/.test(f) && CONFIG.HIDING_LEFTOVERS_RE.test(read(f)));
check('nothing hides a tool any more', leftovers.length === 0, leftovers.join(', '));

// ── 2. The kept answer ────────────────────────────────────────────────────────
console.log('--- 2. the kept answer ---');
try {
    const { ADVANCED_USER_ANSWER_KEY: KEY } = await import(path.join(ROOT, 'js/data/advanced-user-answer.js'));
    async function loadWith(saved, tag) {
        local.clear(); session.clear();
        if ( saved !== undefined ) { local.set(CONFIG.SECURITY_KEY, JSON_CLONE(saved)); }
        const cfg = await import(`${path.join(ROOT, 'js/data/config.js')}?case=${tag}`);
        await cfg.loadRulesetConfig();
        await new Promise(r => setTimeout(r, 0));   // let fire-and-forget writes land
        return { live: cfg.securityConfig[KEY], stored: local.get(CONFIG.SECURITY_KEY)?.[KEY], all: local.get(CONFIG.SECURITY_KEY) };
    }
    for ( const [ label, saved, expected ] of [
        [ 'new install: never asked', undefined, null ],
        [ 'saved "not advanced" stays', { [KEY]: false, powerToolsExpanded: true }, false ],
        [ 'saved "advanced" stays', { [KEY]: true, powerToolsExpanded: true }, true ],
        [ 'settings from before 11.0.0: advanced', { seamlessCookieBannerAction: 'decline' }, true ],
        [ 'saved "never asked" stays', { [KEY]: null }, null ],
    ] ) {
        const got = await loadWith(saved, label);
        check(label, got.live === expected && got.stored === expected, JSON.stringify([ got.live, got.stored ]));
        check(`${label} — the retired "power tools open" state is released`, Object.hasOwn(got.all, 'powerToolsExpanded') === false);
    }

    local.clear(); session.clear();
    const cfg = await import(path.join(ROOT, 'js/data/config.js'));
    const security = await import(path.join(ROOT, 'js/workflow/security-routes.js'));
    const settings = await import(path.join(ROOT, 'js/workflow/settings-routes.js'));
    cfg.securityConfig[KEY] = false;
    await security.handleSetSecurityConfig({ key: KEY, value: true });
    check('no page can change it', cfg.securityConfig[KEY] === false);
    await settings.handleImportAllSettings({ payload: { securityConfig: { [KEY]: null, deleteHistoryOnStart: false } } });
    check('a backup without an answer keeps it (and restores the rest)', cfg.securityConfig[KEY] === false && cfg.securityConfig.deleteHistoryOnStart === false);
    await settings.handleImportAllSettings({ payload: { securityConfig: { [KEY]: true } } });
    check('a backup with an answer brings it along', cfg.securityConfig[KEY] === true);
    const reset = await settings.handleResetAllSettings();
    check('"Reset to defaults" keeps the answer and nothing else', reset.ok === true
        && JSON.stringify(Object.fromEntries(local)) === JSON.stringify({ [CONFIG.SECURITY_KEY]: { [KEY]: true } }), JSON.stringify(Object.fromEntries(local)));
} catch ( err ) {
    didNotRun(`the answer part failed (${err.stack})`);
}

// ── 3. Welcome page ───────────────────────────────────────────────────────────
console.log('--- 3. welcome page ---');
try {
    const welcome = await import(path.join(ROOT, 'js/core/welcome-page.js'));
    check('new installation only', welcome.isNewInstall({ reason: 'install' }, true) === true
        && [ { reason: 'update' }, { reason: 'chrome_update' }, {}, undefined ].every(d => welcome.isNewInstall(d, true) === false));
    check('not for someone who has settings already', welcome.isNewInstall({ reason: 'install' }, false) === false);
    await welcome.openWelcomePage();
    check('opens one tab with an existing page', openedTabs.length === 1 && fs.existsSync(path.join(ROOT, openedTabs[0].url)), JSON.stringify(openedTabs));
    globalThis.chrome.tabs.create = async () => { throw new Error('no window'); };
    const log = console.error; let logged = 0; console.error = () => { logged++; };
    try { await welcome.openWelcomePage(); } finally { console.error = log; }
    check('a refusal is logged, not thrown', logged === 1);
    check('background.js opens it from onInstalled', /onInstalled\.addListener\(details => \{[\s\S]{0,500}if \( isNewInstall\(details, process\.firstRun\) \) \{ openWelcomePage\(\); \}/.test(bg));
} catch ( err ) {
    didNotRun(`welcome-page.js failed (${err.stack})`);
}

console.log(failures === 0 ? 'PASS' : `FINDINGS: ${failures} failing check(s)`);
process.exit(failures === 0 ? 0 : 1);
