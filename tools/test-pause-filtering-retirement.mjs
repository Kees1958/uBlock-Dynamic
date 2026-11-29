#!/usr/bin/env node
// tools/test-pause-filtering-retirement.mjs — (11.1.8) "Pause filtering…" removed: the ONE upgrade step, HARD check,
// against the REAL js/core/pause-filtering-retirement.js + js/core/mode-manager.js with only the browser APIs mocked (C42).
// Storage is filled in the OLD shape the removed js/core/temp-disable-manager.js wrote (C32: tested against the old shape):
//   1. fresh install (nothing stored): nothing changes, returns false
//   2. a timed pause: the saved default filtering mode comes back, the expiry job leaves the queue, the state is deleted,
//      the content scripts are registered again; other jobs stay
//   3. an "until browser restart" pause over a default of OFF: OFF stays (the person's own default), the state is deleted
//   4. a corrupt saved mode: filtering comes back (BASIC)
//   5. idempotent: a second run finds nothing
//   6. a failing step leaves the state for the next start (deleted LAST)
//   7. wiring: runVersionMigration() calls it, and does not save the new version when it failed
// Exit 0 = pass, 1 = failed assertion, 2 = could not run (C38).
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

// ── Config ────────────────────────────────────────────────────────────────────────────────────────
const ROOT = path.resolve(import.meta.dirname, '..');
const MODULE = 'js/core/pause-filtering-retirement.js';
const OLD_STATE_KEY = 'tempDisable';            // what the removed temp-disable-manager.js stored
const OLD_JOB_NAME = 'tempDisableExpire';       // its deferred job
const JOBS_KEY = 'deferredJobs';                // js/data/alarms.js queue
const OTHER_JOB = Object.freeze({ name: 'pruneCSSCache', time: 1 });
const MODE = Object.freeze({ NONE: 0, BASIC: 1 });
const EXIT_PASS = 0, EXIT_FAIL = 1, EXIT_DID_NOT_RUN = 2;

let failures = 0;
function check(name, ok, detail = '') {
    console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
    if ( !ok ) { failures += 1; }
}
function didNotRun(msg) { console.log(`DID NOT RUN: ${msg}`); process.exit(EXIT_DID_NOT_RUN); }
function read(rel) { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); }
function clone(v) { return v === undefined ? v : JSON.parse(JSON.stringify(v)); }

// ── Mocked chrome API ─────────────────────────────────────────────────────────────────────────────
const local = new Map();
const session = new Map();
let registrations = 0;
let failModeWrite = false;   // simulates a failing step: writing the restored filtering mode
const MODE_STORAGE_KEY = 'filteringModeDetails';   // js/core/mode-manager.js
function mkArea(store) { return {
    get: async keys => {
        if ( keys === null || keys === undefined ) { return Object.fromEntries(store); }
        const names = typeof keys === 'string' ? [ keys ] : Array.isArray(keys) ? keys : Object.keys(keys);
        return Object.fromEntries(names.filter(k => store.has(k)).map(k => [ k, clone(store.get(k)) ]));
    },
    set: async obj => {
        if ( failModeWrite && store === local && Object.hasOwn(obj, MODE_STORAGE_KEY) ) { throw new Error('simulated storage failure'); }
        for ( const [ k, v ] of Object.entries(obj) ) { store.set(k, clone(v)); }
    },
    remove: async keys => { for ( const k of (typeof keys === 'string' ? [ keys ] : keys) ) { store.delete(k); } },
    clear: async () => { store.clear(); },
    setAccessLevel: async () => {},
}; }
globalThis.self = globalThis;
globalThis.chrome = globalThis.browser = {
    runtime: { getManifest: () => ({ version: '11.1.8' }), getURL: p => p, lastError: null, id: 'test', onMessage: { addListener() {} } },
    storage: { local: mkArea(local), session: mkArea(session), onChanged: { addListener() {} } },
    declarativeNetRequest: {
        updateDynamicRules: async () => {}, getDynamicRules: async () => [], getSessionRules: async () => [],
        updateSessionRules: async () => {}, updateEnabledRulesets: async () => {}, getEnabledRulesets: async () => [],
        isRegexSupported: async () => ({ isSupported: true }),
    },
    scripting: {
        getRegisteredContentScripts: async () => [],
        registerContentScripts: async () => { registrations += 1; },
        updateContentScripts: async () => {}, unregisterContentScripts: async () => {}, executeScript: async () => [],
    },
    tabs: { query: async () => [], get: async () => ({}), sendMessage: async () => {} },
    permissions: { contains: async () => true, getAll: async () => ({ origins: [ '<all_urls>' ] }) },
    action: { setIcon() {}, setBadgeText() {}, setTitle() {}, setBadgeBackgroundColor() {} },
    alarms: { create() {}, clear: async () => true, get: async () => undefined, onAlarm: { addListener() {} } },
};
globalThis.fetch = async url => ({ json: async () => JSON.parse(read(String(url).replace(/^\//, ''))), text: async () => read(String(url).replace(/^\//, '')) });

let mod, modes;
try {
    mod = await import(pathToFileURL(path.join(ROOT, MODULE)).href);
    modes = await import(pathToFileURL(path.join(ROOT, 'js/core/mode-manager.js')).href);
} catch ( err ) {
    didNotRun(`cannot import the modules under test (${err.message})`);
}

async function setup({ pause, defaultMode }) {
    local.clear(); session.clear(); registrations = 0; failModeWrite = false;
    await modes.setDefaultFilteringMode(defaultMode);
    if ( pause !== undefined ) {
        local.set(OLD_STATE_KEY, clone(pause));
        if ( pause.untilMs !== null ) { local.set(JOBS_KEY, [ OTHER_JOB, { name: OLD_JOB_NAME, time: pause.untilMs } ]); }
    }
    registrations = 0;
}
function jobNames() { return (local.get(JOBS_KEY) ?? []).map(j => j.name); }

console.log('=== Pause filtering retirement (11.1.8) ===');
try {
    // 1. Fresh install
    await setup({ defaultMode: MODE.BASIC });
    const fresh = await mod.retirePauseFiltering();
    check('fresh install: nothing to do', fresh === false && await modes.getDefaultFilteringMode() === MODE.BASIC && registrations === 0);

    // 2. Timed pause over a default of BASIC (the pause had set the default to NONE)
    await setup({ pause: { untilMs: Date.now() + 60_000, previousDefaultMode: MODE.BASIC, startedAtMs: Date.now() }, defaultMode: MODE.NONE });
    const timed = await mod.retirePauseFiltering();
    check('timed pause: filtering comes back', timed === true && await modes.getDefaultFilteringMode() === MODE.BASIC);
    check('timed pause: its expiry job leaves the queue, other jobs stay', jobNames().includes(OLD_JOB_NAME) === false && jobNames().includes(OTHER_JOB.name),
        JSON.stringify(jobNames()));
    check('timed pause: the stored state is deleted', local.has(OLD_STATE_KEY) === false);
    check('timed pause: content scripts registered again', registrations > 0);

    // 3. Until-restart pause over the person's own default of OFF
    await setup({ pause: { untilMs: null, previousDefaultMode: MODE.NONE, startedAtMs: Date.now() }, defaultMode: MODE.NONE });
    await mod.retirePauseFiltering();
    check('until-restart pause over a default of OFF: OFF stays', await modes.getDefaultFilteringMode() === MODE.NONE && local.has(OLD_STATE_KEY) === false);

    // 4. Corrupt saved mode
    await setup({ pause: { untilMs: null, previousDefaultMode: 'basic?', startedAtMs: 0 }, defaultMode: MODE.NONE });
    await mod.retirePauseFiltering();
    check('corrupt saved mode: filtering comes back (BASIC)', await modes.getDefaultFilteringMode() === MODE.BASIC);

    // 5. Idempotent
    check('second run: nothing left to do', await mod.retirePauseFiltering() === false);

    // 6. Failure: state kept for the next start
    await setup({ pause: { untilMs: null, previousDefaultMode: MODE.BASIC, startedAtMs: 0 }, defaultMode: MODE.NONE });
    failModeWrite = true;
    let threw = false;
    try { await mod.retirePauseFiltering(); } catch { threw = true; }
    check('a failing step throws and keeps the stored state for the retry', threw && local.has(OLD_STATE_KEY));
} catch ( err ) {
    didNotRun(`retirement run failed (${err.message})`);
}

// 7. Wiring
const bg = read('js/workflow/background.js');
const migration = bg.slice(bg.indexOf('async function runVersionMigration'), bg.indexOf('async function enableLocaleLanguageFilter'));
check('runVersionMigration() calls the retirement', /await retirePauseFiltering\(\);/.test(migration));
check('a failed retirement skips saving the version (retried at the next start)',
    /retryAtNextStart = true;[\s\S]*if \( retryAtNextStart \) \{ return; \}[\s\S]*rulesetConfig\.version = currentVersion;[\s\S]*await saveRulesetConfig\(\);/.test(migration));
check('the old key is not cleared before the step can read it', /'tempDisable'/.test(read('js/data/config.js')) === false);

process.exit(failures === 0 ? EXIT_PASS : EXIT_FAIL);
