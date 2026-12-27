/*
 * matrix-record.js — What a page's third-party hosts really did: how many requests, and how many were blocked
 * (next version, owner 2026-12-26). Counts what Chrome reports PER REQUEST. It never works out from filter files what
 * "should" be blocked: that is how the window used to show youtube.com as blocked while it loaded (rules for one
 * site, rules on part of an address and allow rules cannot be judged per domain).
 *
 * Public interface:
 *   createRecord()                                 — an empty record
 *   clearRecord(record)                            — empties it (a new page in the tab, or the session ended)
 *   noteRequest(record, { requestId, host, column })            — a request started
 *   noteBlocked(record, { requestId, host, column, elsewhere }) — that request was stopped
 *   noteFinished(record, requestId)                — that request ended (its bookkeeping is dropped)
 *   failureKind(error)                             — FAILURE.CLIENT | FAILURE.UNREACHABLE | null for a webRequest error
 *   isReplacedByExtension(redirectUrl)             — true when a redirect hands the page a stand-in file
 *   recordToPlain(record) / recordFromPlain(plain) — for chrome.storage.session (a worker restart keeps the counts)
 *
 * A record: { hosts: Map<host, { seen, blocked, elsewhere }>, requests: Map<requestId, host> }; the three are
 * { [column]: count }. `elsewhere` counts the blocked requests that are certainly not blocked by this extension.
 *
 * Guards: at most MATRIX_HOSTS_MAX hosts (later ones are not recorded, the ones on screen keep counting) and
 * MATRIX_REQUESTS_MAX open requests (oldest dropped). All state lives in the record the caller owns.
 */

import { MATRIX_HOSTS_MAX, MATRIX_REQUESTS_MAX } from '../data/matrix-constants.js';

export const FAILURE = Object.freeze({
    CLIENT: 'client',             // stopped by an extension, by Safe Browsing or by the browser's own blocker
    UNREACHABLE: 'unreachable',   // no such name, or nothing answers there: a DNS filter, or a server that is gone
});

// Chrome's error text → kind. Any other error (aborted by the page, no network, a bad answer) says nothing about blocking.
const FAILURE_BY_ERROR = new Map([
    [ 'net::ERR_BLOCKED_BY_CLIENT',        FAILURE.CLIENT ],
    [ 'net::ERR_BLOCKED_BY_ADMINISTRATOR', FAILURE.UNREACHABLE ],   // a policy on this computer: never one of our rules
    [ 'net::ERR_NAME_NOT_RESOLVED',        FAILURE.UNREACHABLE ],   // DNS filter: "this name does not exist"
    [ 'net::ERR_CONNECTION_REFUSED',       FAILURE.UNREACHABLE ],   // DNS filter: name sent to 0.0.0.0 or 127.0.0.1
    [ 'net::ERR_ADDRESS_INVALID',          FAILURE.UNREACHABLE ],
    [ 'net::ERR_ADDRESS_UNREACHABLE',      FAILURE.UNREACHABLE ],
]);

// A stand-in is a file of an extension or a data: address. Every other redirect (http → https, a tracking parameter
// removed, a server's own redirect) leads to the web and is NOT a block.
const STAND_IN_SCHEMES = Object.freeze([ 'chrome-extension:', 'data:' ]);

export function failureKind(error) {
    return FAILURE_BY_ERROR.get(error) ?? null;
}

export function isReplacedByExtension(redirectUrl) {
    return typeof redirectUrl === 'string' && STAND_IN_SCHEMES.some(scheme => redirectUrl.startsWith(scheme));
}

export function createRecord() {
    return { hosts: new Map(), requests: new Map() };
}

export function clearRecord(record) {
    record.hosts.clear();
    record.requests.clear();
}

// The counters of a host; null when the record is full.
function countersOf(record, host) {
    let counters = record.hosts.get(host);
    if ( counters === undefined ) {
        if ( record.hosts.size >= MATRIX_HOSTS_MAX ) { return null; }
        counters = { seen: {}, blocked: {}, elsewhere: {} };
        record.hosts.set(host, counters);
    }
    return counters;
}

function increase(counts, column) {
    counts[column] = (counts[column] ?? 0) + 1;
}

export function noteRequest(record, { requestId, host, column }) {
    // One request that is sent on (http → https, a removed parameter) starts again under the same id: count it once per host.
    if ( record.requests.get(requestId) === host ) { return; }
    const counters = countersOf(record, host);
    if ( counters === null ) { return; }
    if ( record.requests.size >= MATRIX_REQUESTS_MAX ) {
        record.requests.delete(record.requests.keys().next().value);
    }
    record.requests.set(requestId, host);
    increase(counters.seen, column);
}

export function noteBlocked(record, { requestId, host, column, elsewhere }) {
    const counters = countersOf(record, host);
    if ( counters === null ) { return; }
    // Its start was missed (the worker was restarting): count it now, so blocked never exceeds seen.
    if ( record.requests.get(requestId) !== host && (counters.seen[column] ?? 0) <= (counters.blocked[column] ?? 0) ) {
        increase(counters.seen, column);
    }
    increase(counters.blocked, column);
    if ( elsewhere ) { increase(counters.elsewhere, column); }
}

export function noteFinished(record, requestId) {
    record.requests.delete(requestId);
}

export function recordToPlain(record) {
    return Object.fromEntries(record.hosts);
}

export function recordFromPlain(plain) {
    const record = createRecord();
    for ( const [ host, stored ] of Object.entries(plain ?? {}) ) {
        record.hosts.set(host, {
            seen: { ...stored?.seen },
            blocked: { ...stored?.blocked },
            elsewhere: { ...stored?.elsewhere },
        });
    }
    return record;
}
