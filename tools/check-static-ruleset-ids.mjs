// New check (this session, from a real bug): js/core/static-rulesets.js's
// own header states the invariant in plain words — "The list of valid IDs
// is STATIC_RULESET_IDS (must match manifest.json rule_resources)" — but
// nothing ever actually verified it. Four ruleset ids
// (ruleset_disconnect_ads, ruleset_ghostery_ads, ruleset_disconnect_other,
// ruleset_ghostery_other) were declared in manifest.json and rendered as
// real, toggleable rows in the dashboard, but missing from
// STATIC_RULESET_IDS — every toggle click for one of them silently no-op'd
// at setRulesetEnabled()'s own validation guard, so the checkbox always
// reverted to Chrome's real (unchanged) DNR state on refresh. Caught by
// manual code review, not by any automated check — this check exists so
// the next drift in either direction (a new manifest entry not added
// here, or a stale entry left here after a manifest removal) fails loudly
// instead of shipping silently.
//
// Cross-checks BOTH directions — the module's own stated invariant is
// exact equality, not "at least" in either direction — and imports the
// real STATIC_RULESET_IDS export rather than regex-scraping the source
// file, so this can never drift from what the code actually does (same
// reasoning as this project's B15/C21 "verify against the real
// implementation, not a hand-copy" convention).
import fs from 'fs';
import path from 'path';
import { pathToFileURL } from 'url';

const ROOT = path.resolve(import.meta.dirname, '..');

console.log('=== Static ruleset ID cross-reference (manifest.json <-> static-rulesets.js) ===');

const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
const manifestIds = (manifest.declarative_net_request?.rule_resources ?? []).map(r => r.id);

// static-rulesets.js's own import chain (ext.js -> ext-compat.js) reads
// self.browser/self.chrome at module-load time — reuse the exact mock
// shape test-core-modules-dry-run.mjs already established for this same
// situation, rather than re-deriving a new one.
globalThis.chrome = {
    storage: { local: { get: () => Promise.resolve({}), set: () => Promise.resolve() } },
    runtime: { getURL: p => `chrome-extension://test/${p}` },
};
globalThis.browser = globalThis.chrome;
globalThis.self = globalThis;

const mod = await import(pathToFileURL(path.join(ROOT, 'js/core/static-rulesets.js')).href);
const staticIds = mod.STATIC_RULESET_IDS;

const manifestSet = new Set(manifestIds);
const staticSet = new Set(staticIds);

// ── Documented allowlist — manifest ids deliberately NOT in STATIC_RULESET_IDS ──────────────────────────
// (11.2.1) EMPTY. Until 11.2.0 three tracker lists (AdGuard tracking servers, Peter Lowe, AdGuard remove tracking
// parameters) were switched by a Worry-free session off-switch instead of setRulesetEnabled(), and the shared
// ruleset_tracking_servers_allowlist had no switch at all. The tracking filters are ordinary on/off lists now
// (js/data/tracking-filters.js) and each one's exceptions are its own companion, switched with it — so EVERY manifest
// id must be in STATIC_RULESET_IDS. Kept as an (empty) named set so a future exception has to be written down here.
const WORRY_FREE_SUPPRESSION_ONLY_IDS = new Set([]);
const ALWAYS_ON_HIDDEN_IDS = new Set([]);
const NOT_TOGGLED_IDS = new Set([ ...WORRY_FREE_SUPPRESSION_ONLY_IDS, ...ALWAYS_ON_HIDDEN_IDS ]);

const missingFromStatic = manifestIds.filter(id => !staticSet.has(id) && !NOT_TOGGLED_IDS.has(id));
const missingFromManifest = staticIds.filter(id => !manifestSet.has(id));

// A manifest id can't be BOTH in STATIC_RULESET_IDS AND the allowlist —
// that would mean the allowlist itself has drifted stale (e.g. someone
// added a real setRulesetEnabled() entry for one of these 7 without
// removing it from this allowlist). Catch that explicitly rather than
// letting it silently pass as "fine either way".
const allowlistDrift = [ ...NOT_TOGGLED_IDS ].filter(id => staticSet.has(id));

let ok = true;

if ( missingFromStatic.length > 0 ) {
    ok = false;
    console.log(`FAIL: declared in manifest.json but missing from STATIC_RULESET_IDS (setRulesetEnabled() silently no-ops for these — this is exactly the bug this check exists to catch):`);
    for ( const id of missingFromStatic ) { console.log(`  - ${id}`); }
} else {
    console.log(`PASS: every manifest.json rule_resources id (${manifestIds.length}) is present in STATIC_RULESET_IDS.`);
}

if ( missingFromManifest.length > 0 ) {
    ok = false;
    console.log(`FAIL: present in STATIC_RULESET_IDS but not declared in manifest.json (stale entry — updateEnabledRulesets() will throw for the whole batch if this id is ever toggled):`);
    for ( const id of missingFromManifest ) { console.log(`  - ${id}`); }
} else {
    console.log(`PASS: every STATIC_RULESET_IDS entry (${staticIds.length}) is declared in manifest.json.`);
}

if ( new Set(staticIds).size !== staticIds.length ) {
    ok = false;
    console.log('FAIL: STATIC_RULESET_IDS contains a duplicate entry.');
}

if ( allowlistDrift.length > 0 ) {
    ok = false;
    console.log(`FAIL: these ids are in BOTH STATIC_RULESET_IDS and this check's WORRY_FREE_SUPPRESSION_ONLY_IDS allowlist — the allowlist is stale, remove them from it:`);
    for ( const id of allowlistDrift ) { console.log(`  - ${id}`); }
}

console.log(ok ? 'PASS: static-ruleset-ids check' : 'FAIL: static-ruleset-ids check');
process.exitCode = ok ? 0 : 1;
