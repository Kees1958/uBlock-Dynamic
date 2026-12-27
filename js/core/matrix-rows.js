/*
 * matrix-rows.js — Record + choices → the rows of the DNR tracking filter window (next version, owner 2026-12-26).
 *
 * Public interface:
 *   buildRows({ hosts, domainOf, findChoice, facts }) → rows, sorted by domain name
 *     hosts       Map<host, { seen, blocked, elsewhere }>  (matrix-record.js)
 *     domainOf    (host) → the domain a host belongs to
 *     findChoice  (name) → the stored { all, code, origin, cmp } of a name on this site, or undefined
 *     facts       (name) → { owner, known, whitelist: { script, frame } }   (known: one of KNOWN)
 *   KNOWN — values of the "Known tracker" column
 *
 *   row  { name, isDomain, owner, known, choice, partChoice, origin, cmp, elsewhere, cells, children }
 *     choice      'allow' | 'block' | null — the user's choice for everything from this name
 *     partChoice  the same for scripts and frames only (saved by an older version, or by the cookie banner blocks)
 *     elsewhere   nothing of this name loaded, and at least one request was stopped outside this extension
 *     cells       one per MATRIX_COLUMNS: { count, blocked, whitelisted }
 *     children    the subdomains of a domain row ([] on a subdomain row); a domain row counts them too
 *
 * Pure: no state, no Chrome API — nothing to initialise, clear or release.
 */

import { MATRIX_COLUMNS } from '../data/matrix-columns.js';

export const KNOWN = Object.freeze({ TRACKER: 'tracker', NEEDED: 'needed', NONE: '' });

function total(counts) {
    return Object.values(counts).reduce((sum, count) => sum + count, 0);
}

// Nothing of this host loaded, and at least one of its requests was stopped outside this extension.
function isStoppedElsewhere({ seen, blocked, elsewhere }) {
    return total(elsewhere) > 0 && total(blocked) >= total(seen);
}

function cellsOf(counters, whitelist) {
    return MATRIX_COLUMNS.map(({ key }) => {
        const count = counters.seen[key] ?? 0;
        const blocked = Math.min(counters.blocked[key] ?? 0, count);
        return { count, blocked, whitelisted: count > 0 && blocked === 0 && whitelist[key] === true };
    });
}

function choiceFields(choice) {
    return {
        choice: choice?.all ?? null,
        partChoice: choice?.code ?? null,
        origin: choice?.origin ?? '',
        cmp: choice?.cmp ?? '',
    };
}

function hostRow(host, { hosts, findChoice, facts }) {
    const { known, whitelist } = facts(host);
    const counters = hosts.get(host);
    return {
        name: host, isDomain: false, owner: '', known,
        ...choiceFields(findChoice(host)),
        elsewhere: isStoppedElsewhere(counters),
        cells: cellsOf(counters, whitelist),
        children: [],
    };
}

// The cells of a domain are the totals of its hosts. Allowed by the whitelist only when that holds for EVERY host
// that has requests in the column.
function sumCells(rows) {
    return MATRIX_COLUMNS.map((column, i) => {
        const used = rows.map(row => row.cells[i]).filter(cell => cell.count > 0);
        return {
            count: used.reduce((sum, cell) => sum + cell.count, 0),
            blocked: used.reduce((sum, cell) => sum + cell.blocked, 0),
            whitelisted: used.length > 0 && used.every(cell => cell.whitelisted),
        };
    });
}

function domainRow(domain, hostRows, { findChoice, facts }) {
    const { owner, known } = facts(domain);
    // A needed subdomain marks its domain too: the subdomains are folded away at first.
    const isNeeded = known === KNOWN.NEEDED || hostRows.some(row => row.known === KNOWN.NEEDED);
    return {
        name: domain, isDomain: true, owner, known: isNeeded ? KNOWN.NEEDED : known,
        ...choiceFields(findChoice(domain)),
        elsewhere: hostRows.every(row => row.elsewhere),
        cells: sumCells(hostRows),
        children: hostRows.filter(row => row.name !== domain),
    };
}

export function buildRows(input) {
    const hostsByDomain = new Map();
    for ( const host of input.hosts.keys() ) {
        const domain = input.domainOf(host);
        hostsByDomain.set(domain, [ ...(hostsByDomain.get(domain) ?? []), host ]);
    }
    return [ ...hostsByDomain.keys() ].sort().map(domain => {
        const hostRows = hostsByDomain.get(domain).sort().map(host => hostRow(host, input));
        return domainRow(domain, hostRows, input);
    });
}
