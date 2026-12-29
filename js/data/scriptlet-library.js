/*
 * scriptlet-library.js — Single source of truth for the scriptlet files: names, page globals, and which file runs where.
 *
 * Every scriptlet function used by any filter list stands once in a library file, keyed by its scriptlet name; a list's data
 * file holds only its keys, rows and arguments and calls the functions by name. (Up to 10.4.4 every list carried its own copy
 * of every function.) Library, data files and end file run in one MAIN-world registration (js/core/scripting-manager.js), in
 * that order, at document_start: before any page script, so the page never sees the library object. A data file without its
 * library (should never happen) does nothing.
 *
 * Which registration runs where (tools/build/scriptlet-split.mjs divides the rules; every rule is in exactly one of them):
 *   SITES  — site rules, on the sites the lists name (SCRIPTLET_SITES_FILE): shared library + every enabled list's data + end.
 *   RARE   — (11.4.1) site rules of a scriptlet that only few sites use: one registration per scriptlet, on those sites, with
 *            self-contained files (one function + the list's rows + clean-up).
 *   ENTITY — "name.*" rules (any TLD), which no match pattern can express: on every page. (11.4.1) So it is kept light: its own
 *            small library, without the large functions that only a few of these rules call, and no longer an exclude list of
 *            every site of SITES (16,000 patterns that Chrome compared on every page). Its own page global and end file, as it
 *            now runs on the same page as SITES and Chrome runs a file only once per page.
 *   HEAVY  — (11.4.1) the "name.*" rules that call such a large function. For the common endings the addresses are written
 *            out (name.com, name.nl …), one registration per scriptlet. Pages with any other ending get all of these files
 *            through one registration (HEAVY-REST), so no address is missed.
 *
 * Read by: js/core/scripting-manager.js (registration) and tools/build/* (generation, checks), so the build
 * and the runtime can never disagree on a file name or a global's name.
 * Pure data — nothing to initialise, clear or release.
 */

// ── Shared library (SITES) ────────────────────────────────────────────────────────────────────────
// First file of the registration, and the last: the end file removes the library global before page scripts can run.
export const SCRIPTLET_LIBRARY_FILE = 'rulesets/scriptlet-library.js';
export const SCRIPTLET_LIBRARY_END_FILE = 'rulesets/scriptlet-library-end.js';

// ── Light library for the "name.*" rules (ENTITY) ─────────────────────────────────────────────────
export const SCRIPTLET_LIBRARY_ENTITY_FILE = 'rulesets/scriptlet-library-entity.js';
export const SCRIPTLET_LIBRARY_ENTITY_END_FILE = 'rulesets/scriptlet-library-entity-end.js';

// ── Page globals ──────────────────────────────────────────────────────────────────────────────────
// Property name of a library on the page's global object for the few microseconds between the library file and its end.
// Constants (not per-build random, so a rebuild with the same input stays byte-identical — tools/verify-build-unchanged.mjs).
// Each its own name: "a second copy of the library keeps the first", so with one shared name the registration that ran
// first would decide which functions the other's data files find.
export const SCRIPTLET_LIBRARY_GLOBAL = '__usd_scriptlets_7f3a9c2e';
export const SCRIPTLET_ENTITY_GLOBAL = '__usd_scriptlets_entity_c84d20f6';
export const SCRIPTLET_SINGLE_GLOBAL = '__usd_scriptlets_single_5b1e8d47';   // the self-contained files (RARE, HEAVY)

// ── Files per list (all optional except for at least one; listed in rulesets/scriptlet-files.json) ─
//   file        `rulesets/<id>-scriptlets.js`                          site rules of the shared library
//   entityFile  `rulesets/<id>${SCRIPTLET_ENTITY_DATA_SUFFIX}`         "name.*" rules of the light library
//   rare        [ { name, file, sites } ]  `rulesets/<id>${SCRIPTLET_RARE_FILE_MARK}<scriptlet name>.js`
//   heavy       [ { name, file, keys } ]   `rulesets/<id>${SCRIPTLET_HEAVY_FILE_MARK}<scriptlet name>.js`
export const SCRIPTLET_ENTITY_DATA_SUFFIX = '-scriptlets-entity.js';
export const SCRIPTLET_RARE_FILE_MARK = '-scriptlet-rare-';
export const SCRIPTLET_HEAVY_FILE_MARK = '-scriptlet-heavy-';

// Generated: { "<list id>": [ "<site>", ... ] } — every site key of each list's `file`: where SITES runs.
export const SCRIPTLET_SITES_FILE = 'rulesets/scriptlet-sites.json';

// (11.4.1) Last label of the addresses most visits go to. HEAVY writes a "name.*" rule out for each of these; a page with
// any other ending gets HEAVY-REST. A longer list makes unusual endings faster and every page a little slower (more patterns).
export const SCRIPTLET_COMMON_ENDINGS = Object.freeze([
    // generic
    'com', 'net', 'org', 'info', 'biz', 'io', 'co', 'tv', 'me', 'ai', 'app', 'dev', 'gov', 'edu', 'cc', 'to', 'gg', 'fm', 'ly',
    'xyz', 'online', 'site', 'shop', 'store', 'club', 'top', 'live', 'news', 'blog', 'pro', 'cloud', 'tech', 'space',
    // Europe
    'eu', 'nl', 'be', 'lu', 'de', 'at', 'ch', 'fr', 'es', 'pt', 'it', 'pl', 'cz', 'sk', 'hu', 'ro', 'bg', 'gr', 'hr', 'si', 'rs',
    'uk', 'ie', 'se', 'no', 'dk', 'fi', 'is', 'ee', 'lv', 'lt', 'ua', 'ru', 'tr',
    // Americas, Oceania, Asia
    'us', 'ca', 'mx', 'br', 'ar', 'cl', 'pe', 'uy', 'au', 'nz', 'jp', 'kr', 'cn', 'tw', 'hk', 'in', 'id', 'vn', 'th', 'il', 'ir',
]);
