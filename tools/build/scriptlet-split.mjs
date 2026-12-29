// ── tools/build/scriptlet-split.mjs ───────────────────────────────────────────────────
// Divides one list's scriptlet rules over the files Chrome loads, so a page only gets code it can use. Which file runs
// where: js/data/scriptlet-library.js. From the list's full table (every site and "name.*" key) come:
//   main   — site rules that call a scriptlet of the shared library;
//   rare   — per rare scriptlet: the site rules that call it, in a self-contained file;
//   entity — "name.*" rules that call a scriptlet of the light entity library;
//   heavy  — per large scriptlet that few "name.*" rules call: those rules, in a self-contained file.
// The four hold every rule once: a site row that a "name.*" key of the SAME rule already covers is left out, because
// the site files and the entity files now run on the same page.
// A self-contained file = library with that one function + rows + end file, in one text, under SCRIPTLET_SINGLE_GLOBAL. Built
// from the same renderers as the shared files, so the run-time policy guard and the round-trip checks are the same.
//
// Public interface:
//   SPLIT_CONFIG                          — every limit, one place
//   selectSeparateNames(texts, bodies)    — { rare: Set, heavy: Set } over all lists (texts: full data files; bodies: name -> source)
//   splitList(text, names)                — { mainText|null, sites, rare: [{ name, dataText, sites }], entityText|null,
//                                             entityNames, heavy: [{ name, dataText, keys }] }
//   renderSingleFile(name, body, dataText) / singleFileParts(text) — a self-contained file, and its parts back
//   joinList(fileTag, parts)              — the full data file again, from [{ dataText, libGlobal }] (a list carried over)
//   scriptletDataOf(fileName, text)       — { id, dataText, libGlobal } of any shipped scriptlet data file, else null
//                                           (used by the checks, so none of them overlooks a file)
// Dependencies: scriptlet-dispatch-layout.mjs, js/data/scriptlet-library.js. Pure functions: everything is allocated
// inside the call and nothing is kept, so there is nothing to initialise, clear or release.

import {
    DISPATCH_LAYOUT_CONFIG, decodeDispatchSource, decodeLibrarySource, encodeDispatchTables, renderLibraryEndFile,
    renderLibraryFile, renderScriptletFile, verifyRoundTrip,
} from './scriptlet-dispatch-layout.mjs';
import {
    SCRIPTLET_ENTITY_DATA_SUFFIX, SCRIPTLET_ENTITY_GLOBAL, SCRIPTLET_HEAVY_FILE_MARK, SCRIPTLET_LIBRARY_GLOBAL,
    SCRIPTLET_RARE_FILE_MARK, SCRIPTLET_SINGLE_GLOBAL,
} from '../../js/data/scriptlet-library.js';

// ── Settings (one place) ──────────────────────────────────────────────────────────────────────────
export const SPLIT_CONFIG = Object.freeze({
    // Rare: named by fewer than this many different sites, over all lists together.
    RARE_MAX_SITES: 100,
    // Heavy: source text of at least this many characters, called by at most this many "name.*" keys over all lists.
    // Each key costs one match pattern per ending in SCRIPTLET_COMMON_ENDINGS; a small function is cheaper in the library.
    HEAVY_MIN_SOURCE_CHARS: 4096,
    HEAVY_MAX_KEYS: 30,
    // Between the three parts of a self-contained file. The generated parts never hold a raw line break followed by this.
    PART_SEP: '\n/*--*/\n',
});
const DATA_FILE_SUFFIX = '-scriptlets.js';
const JS_SUFFIX = '.js';
const LABEL_SEP = '.';

function isEntity(key) { return key.endsWith(DISPATCH_LAYOUT_CONFIG.ENTITY_SUFFIX); }

// Does the "name.*" key match this site and so every page of it? The generated lookup tries, at each level of the page's
// host name, that level with its last label replaced by "*".
function entityCovers(entityKey, site) {
    const host = entityKey.slice(0, -1) + site.slice(site.lastIndexOf(LABEL_SEP) + 1);
    return site === host || site.endsWith(LABEL_SEP + host);
}

// Tables here map a key to [ scriptlet name, row id, arguments ] entries.
function namedTableOf(text, libGlobal) {
    const decoded = decodeDispatchSource(text, libGlobal);
    const table = new Map([ ...decoded.entries ].map(([ key, list ]) => [ key, list.map(([ fn, row, args ]) => [ decoded.fnNames[fn], row, args ]) ]));
    return { table, fileTag: decoded.fileTag, rowCount: decoded.rowTable.length };
}
function namesIn(table) { return [ ...new Set([ ...table.values() ].flatMap(list => list.map(([ name ]) => name))) ].sort(); }
function renderNamedTable(table, fileTag, libGlobal) {
    const names = namesIn(table);
    const indexOf = new Map(names.map((n, i) => [ n, i ]));
    const byHostname = new Map([ ...table ].map(([ key, list ]) => [ key, list.map(([ n, row, args ]) => [ indexOf.get(n), row, args ]) ]));
    const text = renderScriptletFile(names, encodeDispatchTables(byHostname), [ ...table.keys() ].some(isEntity), fileTag, libGlobal);
    verifyRoundTrip(byHostname, text, libGlobal);
    return text;
}
function addTo(table, key, entry) {
    if ( table.has(key) === false ) { table.set(key, []); }
    table.get(key).push(entry);
}

// The reverse: the site covers a part of the pages the "name.*" key matches (site kat.to, key play.kat.*).
function siteCovers(site, entityKey) {
    return (LABEL_SEP + entityKey.slice(0, -1) + site.slice(site.lastIndexOf(LABEL_SEP) + 1)).endsWith(LABEL_SEP + site);
}

// Divides a full table over the site files and the entity files, so that no page runs a rule from both. A site key that a
// "name.*" key of the same rule covers is left out. One that covers a part of such a key goes along to the entity files:
// within one file the lookup runs a rule only once.
function siteAndEntityTables(table) {
    const entityKeysOf = new Map();   // row id -> its "name.*" keys
    for ( const [ key, list ] of table ) {
        if ( isEntity(key) ) { for ( const [ , row ] of list ) { addTo(entityKeysOf, row, key); } }
    }
    const sites = new Map(), entities = new Map();
    for ( const [ key, list ] of table ) {
        for ( const entry of list ) {
            if ( isEntity(key) ) { addTo(entities, key, entry); continue; }
            const sameRule = entityKeysOf.get(entry[1]) ?? [];
            if ( sameRule.some(e => entityCovers(e, key)) ) { continue; }
            addTo(sameRule.some(e => siteCovers(key, e)) ? entities : sites, key, entry);
        }
    }
    return { sites, entities };
}

export function selectSeparateNames(texts, bodies) {
    const sitesOf = new Map(), entityKeysOf = new Map();   // scriptlet name -> Set of keys, all lists together
    for ( const text of texts ) {
        const { sites, entities } = siteAndEntityTables(namedTableOf(text).table);
        for ( const [ source, target ] of [ [ sites, sitesOf ], [ entities, entityKeysOf ] ] ) {
            for ( const [ key, list ] of source ) {
                for ( const [ name ] of list ) {
                    if ( target.has(name) === false ) { target.set(name, new Set()); }
                    target.get(name).add(key);
                }
            }
        }
    }
    const C = SPLIT_CONFIG;
    return {
        rare: new Set([ ...sitesOf ].filter(([ , keys ]) => keys.size < C.RARE_MAX_SITES).map(([ name ]) => name)),
        heavy: new Set([ ...entityKeysOf ].filter(([ name, keys ]) => keys.size <= C.HEAVY_MAX_KEYS &&
            (bodies.get(name) ?? '').length >= C.HEAVY_MIN_SOURCE_CHARS).map(([ name ]) => name)),
    };
}

export function splitList(text, { rare, heavy }) {
    const { table, fileTag } = namedTableOf(text);
    const main = new Map(), entity = new Map(), rareTables = new Map(), heavyTables = new Map();
    const { sites, entities } = siteAndEntityTables(table);
    for ( const [ source, shared, separate, names ] of [ [ sites, main, rareTables, rare ], [ entities, entity, heavyTables, heavy ] ] ) {
        for ( const [ key, list ] of source ) {
            for ( const entry of list ) {
                if ( names.has(entry[0]) === false ) { addTo(shared, key, entry); continue; }
                if ( separate.has(entry[0]) === false ) { separate.set(entry[0], new Map()); }
                addTo(separate.get(entry[0]), key, entry);
            }
        }
    }
    function singles(tables, keysField) {
        return [ ...tables.keys() ].sort().map(name => ({
            name, dataText: renderNamedTable(tables.get(name), fileTag, SCRIPTLET_SINGLE_GLOBAL), [keysField]: [ ...tables.get(name).keys() ].sort(),
        }));
    }
    return {
        mainText: main.size === 0 ? null : renderNamedTable(main, fileTag, SCRIPTLET_LIBRARY_GLOBAL),
        mainNames: namesIn(main), sites: [ ...main.keys() ].sort(),
        rare: singles(rareTables, 'sites'),
        entityText: entity.size === 0 ? null : renderNamedTable(entity, fileTag, SCRIPTLET_ENTITY_GLOBAL),
        entityNames: namesIn(entity),
        heavy: singles(heavyTables, 'keys'),
    };
}

export function renderSingleFile(name, body, dataText) {
    const text = [ renderLibraryFile([ [ name, body ] ], SCRIPTLET_SINGLE_GLOBAL), dataText, renderLibraryEndFile(SCRIPTLET_SINGLE_GLOBAL) ].join(SPLIT_CONFIG.PART_SEP);
    if ( singleFileParts(text).dataText !== dataText ) { throw new Error(`renderSingleFile: "${name}" does not read back`); }
    return text;
}

export function singleFileParts(text) {
    const parts = String(text).split(SPLIT_CONFIG.PART_SEP);
    if ( parts.length !== 3 || parts[2] !== renderLibraryEndFile(SCRIPTLET_SINGLE_GLOBAL) ) {
        throw new Error('singleFileParts: not a self-contained scriptlet file (library, data, end)');
    }
    const [ libraryText, dataText ] = parts;
    const published = decodeLibrarySource(libraryText, SCRIPTLET_SINGLE_GLOBAL).names;
    const called = decodeDispatchSource(dataText, SCRIPTLET_SINGLE_GLOBAL).fnNames;
    if ( published.length !== 1 || JSON.stringify(published) !== JSON.stringify(called) ) {
        throw new Error(`singleFileParts: publishes ${published.join()} but calls ${called.join()}`);
    }
    return { libraryText, dataText };
}

export function joinList(fileTag, parts) {
    const table = new Map();
    let offset = 0;   // each part numbers its rows from 0: shift them apart
    for ( const { dataText, libGlobal } of parts ) {
        const part = namedTableOf(dataText, libGlobal);
        if ( part.fileTag !== fileTag ) { throw new Error(`joinList: ${part.fileTag} rows for ${fileTag}`); }
        for ( const [ key, list ] of part.table ) {
            for ( const [ name, row, args ] of list ) { addTo(table, key, [ name, row + offset, args ]); }
        }
        offset += part.rowCount;
    }
    return renderNamedTable(table, fileTag, SCRIPTLET_LIBRARY_GLOBAL);
}

export function scriptletDataOf(fileName, text) {
    for ( const [ suffix, libGlobal ] of [ [ DATA_FILE_SUFFIX, SCRIPTLET_LIBRARY_GLOBAL ], [ SCRIPTLET_ENTITY_DATA_SUFFIX, SCRIPTLET_ENTITY_GLOBAL ] ] ) {
        if ( fileName.endsWith(suffix) ) { return { id: fileName.slice(0, -suffix.length), dataText: text, libGlobal }; }
    }
    if ( fileName.endsWith(JS_SUFFIX) === false ) { return null; }
    for ( const mark of [ SCRIPTLET_RARE_FILE_MARK, SCRIPTLET_HEAVY_FILE_MARK ] ) {
        const at = fileName.indexOf(mark);
        if ( at > 0 ) { return { id: fileName.slice(0, at), dataText: singleFileParts(text).dataText, libGlobal: SCRIPTLET_SINGLE_GLOBAL }; }
    }
    return null;
}
