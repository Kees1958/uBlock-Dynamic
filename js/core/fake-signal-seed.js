// ── fake-signal-seed.js ──────────────────────────────────────────────────────
// (11.3.0, owner's decisions 2026-11-30) The seed a Fake rule's page script draws its values from
// (js/data/fake-signals.js). seed = first 32 bits of SHA-256(session key | site domain | technique):
//   - the session key is 32 random bytes made on first use after a browser start and kept in chrome.storage.session,
//     which Chrome clears at every restart — so one site sees the same fake value all session, and a new one after a
//     restart; it is never written to local storage and never exported with the settings;
//   - the site domain (eTLD+1, privacy-rule-scope.js siteDomainOf) — two sites never share a value;
//   - the technique — changing one rule never changes another's values (JShelter issue 23: one shared generator made
//     values depend on call order).
//
// Public interface:
//   fakeSignalSeedFor(siteDomain, technique) — async: the seed as a decimal string, or null when it cannot be made
//                                              (the page script then does nothing)
//   releaseFakeSignalSessionKey()            — drops the in-memory copy (the stored key stays for the session)
//
// GUARDS — init: the key is created once; concurrent first callers share one in-flight promise, and a failed attempt
// is forgotten so the next call retries. clear/release: the in-memory copy is a cache of the session-storage value
// only; the browser releases the stored key at restart.
// ─────────────────────────────────────────────────────────────────────────────

import { sessionRead, sessionWrite } from '../data/ext.js';

// chrome.storage.session key holding the hex session key.
const SESSION_KEY_STORAGE_KEY = 'fakeSignalSessionKey';
// Size of the session key: 32 random bytes, as JShelter / Brave use.
const SESSION_KEY_BYTES = 32;
// Hex characters per byte.
const HEX_PER_BYTE = 2;
// Separates the three parts hashed together, so 'a.b' + 'c' never equals 'a' + 'b.c'.
const SEED_PART_SEPARATOR = '|';
const VALID_KEY_RE = new RegExp(`^[0-9a-f]{${SESSION_KEY_BYTES * HEX_PER_BYTE}}$`);

let sessionKeyPromise = null;   // in-memory cache of the stored key (a promise, so first callers share it)

function toHex(bytes) {
    return Array.from(bytes, b => b.toString(16).padStart(HEX_PER_BYTE, '0')).join('');
}

async function loadOrCreateSessionKey() {
    const stored = await sessionRead(SESSION_KEY_STORAGE_KEY);
    if ( typeof stored === 'string' && VALID_KEY_RE.test(stored) ) { return stored; }
    const key = toHex(crypto.getRandomValues(new Uint8Array(SESSION_KEY_BYTES)));
    await sessionWrite(SESSION_KEY_STORAGE_KEY, key);
    return key;
}

function getSessionKey() {
    if ( sessionKeyPromise === null ) {
        sessionKeyPromise = loadOrCreateSessionKey().catch(reason => {
            sessionKeyPromise = null;   // GUARD: a failed attempt is not cached — the next call retries
            throw reason;
        });
    }
    return sessionKeyPromise;
}

export async function fakeSignalSeedFor(siteDomain, technique) {
    if ( typeof siteDomain !== 'string' || siteDomain === '' || typeof technique !== 'string' || technique === '' ) {
        return null;
    }
    try {
        const key = await getSessionKey();
        const data = new TextEncoder().encode([ key, siteDomain, technique ].join(SEED_PART_SEPARATOR));
        const hash = new DataView(await crypto.subtle.digest('SHA-256', data));
        // The seed: the hash's first 4 bytes as one unsigned 32-bit number, in decimal (FAKE_SEED_PATTERN).
        return String(hash.getUint32(0, false));
    } catch (reason) {
        console.warn('[uBlock-Dynamic] fakeSignalSeedFor: no seed, the fake is skipped for this frame', reason);
        return null;
    }
}

/** @public test hook and service-worker hygiene: forget the in-memory copy (the stored key is kept) */
export function releaseFakeSignalSessionKey() {
    sessionKeyPromise = null;
}
