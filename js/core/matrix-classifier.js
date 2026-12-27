/*
 * matrix-classifier.js — Pure per-domain classification for the Matrix panel
 *
 * Public interface:
 *   etldPlusOne(url)                 — eTLD+1 host extraction, '' on failure
 *   isBuiltinWhitelisted(host)       — true if host is on BUILTIN_DOMAINS
 *   whitelistFlagsOf(host)           — its { script, frame } flags there, or null
 *
 * Adapted from 3P-Matrix-lite's core/rule-classifier.js — trimmed to the
 * exact-match/suffix-match domain lookup this fork's Matrix panel needs for
 * its whitelist colour, with the TLD-whitelist/blacklist/CDN-match/
 * level-based wouldBlock() machinery deliberately not ported (see
 * js/data/matrix-constants.js's header for why — this Matrix panel has no
 * level/mode system).
 *
 * No state, no caching — every function is a pure host -> value mapping
 * over the frozen data in matrix-constants.js. No init/clear/release guard
 * needed: a pure function has nothing to initialise, clear or release.
 */

import {
    MULTI_PART_SUFFIXES,
    BUILTIN_DOMAINS,
} from '../data/matrix-constants.js';

/******************************************************************************/

const IP_ADDRESS_RE = /^(?:[\d.]+|\[.+\])$/;   // IPv4 or [IPv6], as the URL API writes them

export function etldPlusOne(url) {
    try {
        const hostname = new URL(url).hostname.toLowerCase();
        if ( IP_ADDRESS_RE.test(hostname) ) { return hostname; }   // (next version) "10.0.0.1" is no name with a domain "0.1"
        const labels = hostname.split('.');
        if ( labels.length <= 2 ) { return hostname; }
        const last2 = labels.slice(-2).join('.');
        if ( MULTI_PART_SUFFIXES.indexOf(last2) !== -1 && labels.length >= 3 ) {
            return labels.slice(-3).join('.');
        }
        return last2;
    } catch {
        return '';
    }
}

/******************************************************************************/
// Exact-match-priority lookup, longest-suffix-wins among suffix matches —
// same semantics as rule-classifier.js's _findEntryInMap(), ported as-is:
// a more specific subdomain's own narrower flags must never be silently
// overridden by a broader parent-domain entry that also happens to match.
/******************************************************************************/

function findEntryInMap(host, map) {
    if ( Object.prototype.hasOwnProperty.call(map, host) ) {
        return map[host];
    }
    let bestKey = null;
    for ( const key of Object.keys(map) ) {
        if ( host.endsWith('.' + key) ) {
            if ( !bestKey || key.length > bestKey.length ) { bestKey = key; }
        }
    }
    return bestKey ? map[bestKey] : null;
}

/******************************************************************************/

export function isBuiltinWhitelisted(host) {
    return findEntryInMap(host, BUILTIN_DOMAINS) !== null;
}

// (next version) { script, frame }: which of the two the built-in whitelist allows for this host; null = not on it.
export function whitelistFlagsOf(host) {
    return findEntryInMap(host, BUILTIN_DOMAINS);
}
