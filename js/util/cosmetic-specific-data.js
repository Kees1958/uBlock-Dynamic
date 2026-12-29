/*
 * cosmetic-specific-data.js — (11.4.2) the compact format of a list's site-specific hide rules
 * (rulesets/<id>-cosmetic-specific.json), in one place for the build and the service worker.
 *
 * The page script js/scripting/css-specific.js reads this format from storage:
 *   hostnames[i] -> selectorLists[selectorListRefs[i]] = "0,1,~2": indexes into `selectors`; a bitwise-complemented
 *   (negative) index is an EXCEPTION: that exact selector is not hidden on the site, whichever list hides it.
 *
 * CRITICAL, verified against js/scripting/isolated-api.js binarySearch(): `hostnames` is sorted by LENGTH first, then
 * alphabetically. Any other order gives wrong or missing matches without an error.
 *
 * Public interface (a "site table" is Map<site, { hide: string[], unhide: string[] }>):
 *   encodeSiteTable(table)   — site table -> data object (without version stamp); an empty table gives an empty object
 *   decodeSiteTable(data)    — data object -> site table (`regexes`, never written by our build, are not part of it)
 *   shortHash(text)          — short, non-cryptographic content hash, for "did this change?" only
 *
 * Dependencies: none. Pure functions: everything is allocated inside the call, nothing is kept.
 */

const ENTITY_SUFFIX = '.*';   // a "name.*" key: any ending

export function encodeSiteTable(table) {
    const selectorIndex = new Map(), selectors = [];
    const listIndex = new Map(), selectorLists = [];
    function indexOf(map, list, value) {
        let i = map.get(value);
        if ( i === undefined ) { i = list.length; list.push(value); map.set(value, i); }
        return i;
    }
    const rows = [];
    for ( const [ hostname, { hide, unhide } ] of table ) {
        const indices = [
            ...hide.map(s => indexOf(selectorIndex, selectors, s)),
            ...unhide.map(s => ~indexOf(selectorIndex, selectors, s)),
        ];
        if ( indices.length === 0 ) { continue; }
        rows.push({ hostname, ref: indexOf(listIndex, selectorLists, indices.join(',')) });
    }
    rows.sort((a, b) => a.hostname.length - b.hostname.length || (a.hostname < b.hostname ? -1 : a.hostname > b.hostname ? 1 : 0));
    return {
        hostnames: rows.map(r => r.hostname),
        selectorListRefs: rows.map(r => r.ref),
        selectorLists,
        selectors,
        hasEntities: rows.some(r => r.hostname.endsWith(ENTITY_SUFFIX)),
        regexes: [],
    };
}

export function decodeSiteTable(data) {
    const table = new Map();
    data.hostnames.forEach((hostname, i) => {
        const entry = { hide: [], unhide: [] };
        for ( const index of JSON.parse(`[${data.selectorLists[data.selectorListRefs[i]]}]`) ) {
            if ( index >= 0 ) { entry.hide.push(data.selectors[index]); } else { entry.unhide.push(data.selectors[~index]); }
        }
        table.set(hostname, entry);
    });
    return table;
}

export function shortHash(text) {
    let h = 0;
    for ( let i = 0, n = text.length; i < n; i++ ) { h = (Math.imul(31, h) + text.charCodeAt(i)) | 0; }
    return (h >>> 0).toString(36);
}
