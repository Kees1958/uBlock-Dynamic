#!/usr/bin/env node
// ── tools/test-scriptlet-split.mjs ────────────────────────────────────────────────────
// The division of the scriptlet rules over files and registrations (11.4.1; tools/build/scriptlet-split.mjs,
// js/core/scripting-manager.js — the registrations come from the REAL registration code, on a stand-in browser):
//   1. on every page all registrations together run exactly the rules of the enabled lists, each once: every site the lists
//      name, its "www." form, "name.*" rules on common, uncommon and unknown endings, filtering switched off for a site,
//      and filtering on for a few sites only (reverse mode);
//   2. joining the files and dividing them again gives the same files; damaged or mixed-up files are refused;
//   3. a list with only rare, or only "name.*" rules works; no registration names a missing file or a file twice.
// Usage: node tools/test-scriptlet-split.mjs [--against <git ref>]   (compare with the undivided files of an older commit)
// Reads files only; everything is allocated per run and nothing is left behind.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { decodeDispatchSource, decodeLibrarySource, encodeDispatchTables, renderScriptletFile } from './build/scriptlet-dispatch-layout.mjs';
import { joinList, renderSingleFile, scriptletDataOf, selectSeparateNames, singleFileParts, splitList } from './build/scriptlet-split.mjs';
import { SCRIPTLET_ENTITY_GLOBAL, SCRIPTLET_LIBRARY_ENTITY_FILE, SCRIPTLET_LIBRARY_FILE, SCRIPTLET_LIBRARY_GLOBAL } from '../js/data/scriptlet-library.js';

// ── Settings (one place) ──
const TEST_CONFIG = Object.freeze({
    ROOT: path.resolve(import.meta.dirname, '..'),
    // Endings tried for every "name.*" rule: common ones, uncommon ones, one no list can name.
    ENTITY_ENDINGS: [ 'com', 'nl', 'uk', 'to', 'xyz', 'sx', 'invalid' ],
    // List selections: all, the default list alone, two lists whose sites and rules overlap.
    SELECTIONS: [ null, [ 'ruleset_adguard_base' ], [ 'ruleset_adguard_german', 'ruleset_adguard_antiadblock' ] ],
    // Kept always-on by the registration code, whatever the selection says (ALWAYS_ON_RULESETS).
    ALWAYS_ON: [ 'ruleset_adguard_base', 'ruleset_annoyances' ],
    IP_RE: /^[\d.]+$/,   // an address has no "www." form
    MAX_REPORTED: 5,
});
function read(p) { return fs.readFileSync(path.join(TEST_CONFIG.ROOT, p), 'utf8'); }
let failures = 0;
function check(label, ok, detail = '') {
    console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}${detail ? ` — ${detail}` : ''}`);
    if ( !ok ) { failures++; }
}
function throws(fn) { try { fn(); return false; } catch { return true; } }

// The rows a data file runs on a page (same walk as the generated lookup), as "list|scriptlet|arguments".
function rowsOn(decoded, host) {
    const rows = new Map();
    for ( let p = host; ; ) {
        for ( const key of [ p, `${p.slice(0, p.lastIndexOf('.'))}.*` ] ) {
            for ( const [ fn, row, args ] of decoded.entries.get(key) ?? [] ) { rows.set(row, `${decoded.fileTag}|${decoded.fnNames[fn]}|${JSON.stringify(args)}`); }
        }
        const i = p.indexOf('.');
        if ( i < 0 || p.slice(i + 1).includes('.') === false ) { break; }
        p = p.slice(i + 1);
    }
    return [ ...rows.values() ];
}
// Chrome's matching for the pattern forms the registrations use.
function matcher(patterns) {
    const exact = new Set(), tree = new Set();
    let everything = false;
    for ( const p of patterns ) {
        const host = p === '<all_urls>' ? '*' : p.slice(p.indexOf('://') + 3, -'/*'.length);
        if ( host === '*' ) { everything = true; } else if ( host.startsWith('*.') ) { tree.add(host.slice(2)); } else { exact.add(host); }
    }
    return host => {
        if ( everything || exact.has(host) ) { return true; }
        for ( let p = host; ; p = p.slice(p.indexOf('.') + 1) ) { if ( tree.has(p) ) { return true; } if ( p.includes('.') === false ) { return false; } }
    };
}
function inScope(scope) {
    const yes = matcher(scope.matches), no = matcher(scope.excludeMatches ?? []);
    return host => yes(host) && no(host) === false;
}

// ── The real registration code on a stand-in browser ──
let enabledRulesets = [];
const registered = new Map();
globalThis.self = globalThis;
globalThis.chrome = globalThis.browser = {
    runtime: { id: 'test', getURL: p => p, getManifest: () => JSON.parse(read('manifest.json')), onMessage: { addListener() {} }, sendMessage: async () => {} },
    storage: Object.fromEntries([ 'local', 'session', 'sync', 'managed' ].map(area => [ area, {
        get: async () => ({}), set: async () => {}, remove: async () => {}, onChanged: { addListener() {} },
    } ])),
    declarativeNetRequest: { getEnabledRulesets: async () => enabledRulesets, getDynamicRules: async () => [], getSessionRules: async () => [], updateDynamicRules: async () => {}, updateSessionRules: async () => {} },
    scripting: {
        getRegisteredContentScripts: async f => [ ...registered.values() ].filter(d => !f?.ids || f.ids.includes(d.id)),
        registerContentScripts: async list => { for ( const d of list ) { registered.set(d.id, globalThis.structuredClone(d)); } },
        updateContentScripts: async list => { for ( const d of list ) { registered.set(d.id, { ...registered.get(d.id), ...globalThis.structuredClone(d) }); } },
        unregisterContentScripts: async ({ ids } = {}) => { for ( const id of ids ?? [ ...registered.keys() ] ) { registered.delete(id); } },
    },
    tabs: { query: async () => [] }, action: {}, permissions: { contains: async () => true }, i18n: { getMessage: () => '' },
};
globalThis.fetch = async url => ({ ok: true, json: async () => JSON.parse(read(String(url).replace(/^\//, ''))) });
const { registerScriptletContentScripts } = await import('../js/core/scripting-manager.js');
const { readFilteringModeDetails } = await import('../js/core/mode-manager.js');

const entries = JSON.parse(read('rulesets/scriptlet-files.json'));
const decodedByFile = new Map();   // "/rulesets/x.js" -> its decoded data
const partsOf = new Map(entries.map(e => [ e.id, [] ]));
for ( const e of entries ) {
    for ( const file of [ e.file, e.entityFile, ...(e.rare ?? []).map(r => r.file), ...(e.heavy ?? []).map(h => h.file) ].filter(Boolean) ) {
        const part = scriptletDataOf(path.basename(file), read(file));
        partsOf.get(e.id).push(part);
        decodedByFile.set(`/${file}`, decodeDispatchSource(part.dataText, part.libGlobal));
    }
}
const against = process.argv.includes('--against') ? process.argv[process.argv.indexOf('--against') + 1] : null;
const full = new Map(entries.map(e => [ e.id, against === null ? joinList(e.id, partsOf.get(e.id))
    : execFileSync('git', [ 'show', `${against}:rulesets/${e.id}-scriptlets.js` ], { cwd: TEST_CONFIG.ROOT, encoding: 'utf8', maxBuffer: 1 << 26 }) ]));
const fullDecoded = new Map([ ...full ].map(([ id, text ]) => [ id, decodeDispatchSource(text) ]));

// 1 — every page runs exactly the rules, each once.
async function comparePages(label, lists, isOn) {
    registered.clear();
    enabledRulesets = lists;
    await registerScriptletContentScripts();
    const regs = [ ...registered.values() ].filter(d => d.id.startsWith('ag-scriptlets-'))
        .map(d => ({ id: d.id, js: d.js, on: inScope(d), files: d.js.map(f => decodedByFile.get(f)).filter(Boolean) }));
    const listed = regs.flatMap(r => r.js);
    check(`${label}: every registered file exists`, regs.length > 0 && listed.every(f => fs.existsSync(path.join(TEST_CONFIG.ROOT, f))) && regs.every(r => r.id !== 'ag-scriptlets-main'),
        `${regs.length} registrations, ${regs.reduce((n, r) => n + registered.get(r.id).matches.length, 0)} patterns`);
    // Chrome runs a file once per page: only the heavy files may be in two registrations, which never share a page.
    const twice = [ ...new Set(listed.filter((f, i) => listed.indexOf(f) !== i)) ];
    check(`${label}: no file is in two registrations that can share a page`, twice.every(f => f.includes('-scriptlet-heavy-')));
    const used = [ ...new Set([ ...lists, ...TEST_CONFIG.ALWAYS_ON ]) ].map(id => fullDecoded.get(id));
    const pages = new Set();
    for ( const key of used.flatMap(d => [ ...d.entries.keys() ]) ) {
        if ( key.endsWith('.*') === false ) { pages.add(key); if ( TEST_CONFIG.IP_RE.test(key) === false ) { pages.add(`www.${key}`); } continue; }
        for ( const e of TEST_CONFIG.ENTITY_ENDINGS ) { pages.add(`${key.slice(0, -1)}${e}`); pages.add(`m.${key.slice(0, -1)}${e}`); }
    }
    const wrong = [];
    let runs = 0;
    for ( const host of pages ) {
        const want = isOn(host) ? used.flatMap(d => rowsOn(d, host)).sort() : [];
        const got = regs.filter(r => r.on(host)).flatMap(r => r.files.flatMap(d => rowsOn(d, host))).sort();
        runs += got.length;
        if ( JSON.stringify(got) !== JSON.stringify(want) ) { wrong.push(host); }
    }
    check(`${label}: ${pages.size} pages run exactly the lists' rules, each once`, wrong.length === 0 && runs > 0,
        wrong.length === 0 ? `${runs} rules run` : `${wrong.length} wrong, e.g. ${wrong.slice(0, TEST_CONFIG.MAX_REPORTED).join(', ')}`);
}
function under(host, sites) { return sites.some(s => host === s || host.endsWith(`.${s}`)); }
const allIds = entries.map(e => e.id);
for ( const selection of TEST_CONFIG.SELECTIONS ) { await comparePages(selection === null ? 'all lists' : selection.join(' + '), selection ?? allIds, () => true); }
const someHeavy = entries.flatMap(e => e.heavy ?? []).flatMap(h => h.keys).slice(0, 3).map(k => `${k.slice(0, -1)}com`);
const someSites = [ 'cnn.com', ...entries.flatMap(e => e.rare ?? []).flatMap(r => r.sites).filter(s => !TEST_CONFIG.IP_RE.test(s)).slice(0, 5), ...someHeavy ];
readFilteringModeDetails.cache = { none: new Set(someSites), basic: new Set([ 'all-urls' ]) };
await comparePages('sites switched off', allIds, host => under(host, someSites) === false);
readFilteringModeDetails.cache = { none: new Set([ 'all-urls' ]), basic: new Set(someSites) };
await comparePages('filtering on for a few sites only', allIds, host => under(host, someSites));

// 2 — join and split.

const names = { rare: new Set(entries.flatMap(e => (e.rare ?? []).map(r => r.name))), heavy: new Set(entries.flatMap(e => (e.heavy ?? []).map(h => h.name))) };
check('dividing the joined files again gives the same rules per file', entries.every(e => {
    const s = splitList(joinList(e.id, partsOf.get(e.id)), names);
    function same(list, now, field) { return JSON.stringify((list ?? []).map(x => [ x.name, x[field] ])) === JSON.stringify(now.map(x => [ x.name, x[field] ])); }
    return (s.mainText === null) === (e.file === undefined) && (s.entityText === null) === (e.entityFile === undefined)
        && (s.mainText === null || s.mainText === read(e.file)) && same(e.rare, s.rare, 'sites') && same(e.heavy, s.heavy, 'keys');
}));
const [ a, b ] = entries.filter(e => (e.rare ?? []).length > 0);
check('a damaged self-contained file is refused', throws(() => singleFileParts(read(a.rare[0].file).slice(0, -1))));
check('files of two lists cannot be joined', throws(() => joinList(a.id, [ ...partsOf.get(a.id), partsOf.get(b.id)[0] ])));
check('a file with another function than its rows call is refused', throws(() => renderSingleFile('noop', 'function f(){}', singleFileParts(read(a.rare[0].file)).dataText)));

for ( const [ field, file, g ] of [ [ 'file', SCRIPTLET_LIBRARY_FILE, SCRIPTLET_LIBRARY_GLOBAL ], [ 'entityFile', SCRIPTLET_LIBRARY_ENTITY_FILE, SCRIPTLET_ENTITY_GLOBAL ] ] ) {
    const called = new Set(entries.filter(e => e[field]).flatMap(e => decodeDispatchSource(read(e[field]), g).fnNames));
    check(`${file} holds exactly the functions its data files call`, JSON.stringify(decodeLibrarySource(read(file), g).names) === JSON.stringify([ ...called ].sort()), `${called.size}`);
}

// 3 — small and odd lists.
function table(keys) { return renderScriptletFile([ 'x' ], encodeDispatchTables(new Map(keys.map(k => [ k, [ [ 0, 0, [] ] ] ]))), keys.some(k => k.endsWith('.*')), 'ruleset_x'); }
const large = new Map([ [ 'x', 'x'.repeat(5000) ] ]);
const onlyRare = splitList(table([ 'a.com' ]), selectSeparateNames([ table([ 'a.com' ]) ], large));
check('a list with only a rare rule has no shared data file', onlyRare.mainText === null && onlyRare.rare.length === 1 && onlyRare.sites.length === 0);
const covered = splitList(table([ 'kat.*', 'kat.com', 'www.kat.nl', 'kat.co.uk', 'other.com' ]), selectSeparateNames([ table([ 'kat.*' ]) ], large));
const crossed = splitList(table([ 'play.kat.*', 'kat.to', 'other.com' ]), selectSeparateNames([ table([ 'play.kat.*' ]) ], new Map([ [ 'x', '' ] ])));
check('a site that covers a part of the same rule\'s "name.*" key goes to the entity file', JSON.stringify(crossed.sites) === '["other.com"]' &&
    JSON.stringify([ ...decodeDispatchSource(crossed.entityText, SCRIPTLET_ENTITY_GLOBAL).entries.keys() ]) === '["kat.to","play.kat.*"]');
check('a site that the same rule\'s "name.*" key covers is left out, others stay', JSON.stringify(covered.sites) === '["kat.co.uk","other.com"]' && covered.heavy.length === 1);

if ( failures !== 0 ) { console.log(`\nFAIL: ${failures} problem(s) with the division of the scriptlet rules.`); process.exit(1); }
console.log('\nPASS: every page runs exactly the scriptlet rules of the enabled lists, each once.');
