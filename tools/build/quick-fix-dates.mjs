// ── tools/build/quick-fix-dates.mjs ───────────────────────────────────────────────────
// (11.4.2, owner 2026-12-29) Dates in the hand-written Bad filter fixes list, only for tidying up: which fixes are old enough
// to check whether the site still needs them. The build names them; it never drops one.
//   ! 2026-12-29 why this fix exists      <- a comment that starts with a date
//   example.com##.ad-box                  <- every rule below it, up to the next empty line, has that date
// Public interface: findOldFixes(text, nowMs) — { old: [ { date, note, rules } ], undated: <number of rules> }
// Dependencies: none. Pure: nothing to initialise, clear or release.

// ── Settings (one place) ──
export const QUICK_FIX_DATES_CONFIG = Object.freeze({
    MAX_AGE_DAYS: 183,                                   // about six months
    DATE_COMMENT_RE: /^!\s*(\d{4}-\d{2}-\d{2})\b\s*(.*)$/,
});
const MS_PER_DAY = 24 * 60 * 60 * 1000;

export function findOldFixes(text, nowMs) {
    const C = QUICK_FIX_DATES_CONFIG;
    const blocks = [];
    let block = null, undated = 0;
    for ( const raw of text.split('\n') ) {
        const line = raw.trim();
        const dated = C.DATE_COMMENT_RE.exec(line);
        if ( dated !== null && Number.isNaN(Date.parse(dated[1])) === false ) {
            block = { date: dated[1], note: dated[2], rules: 0 };
            blocks.push(block);
        } else if ( line === '' ) {
            block = null;
        } else if ( line.startsWith('!') === false && line.startsWith('[') === false ) {
            if ( block === null ) { undated++; } else { block.rules++; }
        }
    }
    return { old: blocks.filter(b => b.rules > 0 && nowMs - Date.parse(b.date) > C.MAX_AGE_DAYS * MS_PER_DAY), undated };
}
