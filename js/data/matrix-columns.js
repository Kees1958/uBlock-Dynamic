// ── matrix-columns.js ────────────────────────────────────────────────────────
// (next version, owner 2026-12-26) The seven request columns of the DNR tracking filter window, declared ONCE.
//
// Read by:
//   js/core/matrix-record.js — which column a request counts in (columnOfType)
//   js/core/matrix-rows.js   — the cells of a row, in this order
//   matrix/matrix-panel.js   — the column headers and their hover texts
//
// Same columns as 3P Matrix, so a user of both reads the same grid.
//
// Pure data: no imports, no state — nothing to initialise, clear or release.
// ─────────────────────────────────────────────────────────────────────────────

function column(key, label, title, types) {
    return Object.freeze({ key, label: Object.freeze(label), title, types: Object.freeze(types) });
}

// `label` is one or two header lines. `types` are Chrome's request type names.
export const MATRIX_COLUMNS = Object.freeze([
    column('image',  [ 'Image', 'Media' ],         'Images, audio, video and plugin objects', [ 'image', 'media', 'object' ]),
    column('css',    [ 'StyleSheet', 'Font' ],     'Style sheets and web fonts',              [ 'stylesheet', 'font' ]),
    column('script', [ 'Script' ],                 'Scripts',                                 [ 'script' ]),
    column('frame',  [ 'Frame' ],                  'Frames (embedded pages)',                 [ 'sub_frame' ]),
    column('xhr',    [ 'XHR', 'Fetch' ],           'Data requested by scripts',               [ 'xmlhttprequest' ]),
    column('socket', [ 'WebSocket', 'Transport' ], 'Live connections',                        [ 'websocket', 'webtransport' ]),
    column('other',  [ 'Other' ],                  'Pings, reports and all other requests',   []),
]);

// Every type not named above — also one a future Chrome adds — counts here.
const FALLBACK_COLUMN = 'other';

const COLUMN_BY_TYPE = new Map(MATRIX_COLUMNS.flatMap(c => c.types.map(type => [ type, c.key ])));

export function columnOfType(type) {
    return COLUMN_BY_TYPE.get(type) ?? FALLBACK_COLUMN;
}
