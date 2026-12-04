#!/usr/bin/env node
/*
 * build-autodeny-bundle.mjs — compiles js/scripting/autodeny-snippets.generated.js
 *
 * Reads (read-only, vendored — D2):
 *   vendor/autoconsent/eval-snippets.js  — FNS, the reject-all action functions
 *   vendor/autoconsent/rules/rules.json  — CMP detection signatures + which
 *                                          FNS key each one maps to
 *
 * Writes:
 *   js/scripting/autodeny-snippets.generated.js — a single static file,
 *   registered MAIN-world by js/core/scripting-manager.js's
 *   registerCookieClickerAutoDenyContentScriptsImpl() ONLY while a
 *   session is active (D11) — see that function's own header.
 *
 * Guard: fails loudly (non-zero exit) if
 * eval-snippets.js's content hash doesn't match the recorded value below —
 * a deliberate trip-wire so an accidental, unreviewed edit to the
 * vendored file can't silently ship. Run with --update-hash after a
 * conscious, reviewed change to eval-snippets.js to record the new hash.
 *
 * Usage:
 *   node tools/build-autodeny-bundle.mjs               # build, verify hash
 *   node tools/build-autodeny-bundle.mjs --update-hash  # record new hash, then build
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { COOKIE_LOOP_GUARD } from '../js/data/cookie-loop-guard.js';   // (11.3.1) inlined into the bundle

/******************************************************************************/
// Config — declared once, here.
/******************************************************************************/

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const EVAL_SNIPPETS_PATH = join(ROOT, 'vendor/autoconsent/eval-snippets.js');
const RULES_PATH = join(ROOT, 'vendor/autoconsent/rules/rules.json');
// (10.7.1) Two bundles from ONE template — the person's cookie-clean-up setting picks which one is registered
// (js/data/cookie-banner-action.js). Each lists exactly the FNS it calls: decline = every rule's `action`,
// accept = ACCEPT_FN with each rule's `accept` data. Paths must match COOKIE_BANNER_BUNDLES there.
const ACCEPT_FN = 'EVAL_ACCEPT_ALL';
const BUNDLES = Object.freeze([
    Object.freeze({ mode: 'decline', outputPath: join(ROOT, 'js/scripting/autodeny-snippets.generated.js'),
        fileName: 'autodeny-snippets.generated.js', what: 'decline ("reject all")' }),
    Object.freeze({ mode: 'accept', outputPath: join(ROOT, 'js/scripting/autoaccept-snippets.generated.js'),
        fileName: 'autoaccept-snippets.generated.js', what: 'accept ("accept all")' }),
]);

// RECORDED_HASH — the sha256 of eval-snippets.js at the last conscious,
// reviewed re-vendor. Update ONLY via `--update-hash`, never by hand —
// see this file's own header for why the trip-wire exists at all.
const RECORDED_HASH = '8e96255e45e4e30ecbdf509373ff76328dac4a0a4eef07c38a8c13d6a3fe8cc4'; // vendor/autoconsent/eval-snippets.js @ 11.3.4 (EVAL_DPG_PRIVACY_GATE: DPG's in-page gate in a random-id shadow host drops untrusted clicks — press, then hide + release the body scroll lock; 11.3.2: Fides waits for its banner, no whole-page scopes)

// Must match js/scripting/cookie-clicker-click.js's own
// PRECEDENCE_MARKER_ATTR constant exactly (D5) — the DOM attribute the
// two different-JS-world scripts use as their one shared signal.
const PRECEDENCE_MARKER_ATTR = 'data-ubol-cookie-clicker-rule';
// (10.4.9) Set by js/scripting/cookie-clicker-precedence.js (must match its PRECEDENCE_PENDING_ATTR) while it is
// still deciding whether this frame belongs to a cookie-clicker rule site. Present = "not decided yet": the bundle
// skips this pass and retries on its normal schedule — so it can never act before that decision.
const PRECEDENCE_PENDING_ATTR = 'data-ubol-cookie-clicker-pending';

// D4 — bounded retry/poll: CMP globals may not exist yet at the moment
// this script first runs. RETRY_INTERVAL_MS between attempts,
// RETRY_MAX_ATTEMPTS total, giving a RETRY_INTERVAL_MS * RETRY_MAX_ATTEMPTS
// = 1500 * 8 = 12s window — comfortably covers a CMP script that's still
// loading, bounded so a page that never shows a recognized CMP doesn't
// leave a live interval running for the rest of its lifetime.
const RETRY_INTERVAL_MS = 1500;
const RETRY_MAX_ATTEMPTS = 8;

// (11.3.2, owner's decisions 2026-12-02: nytimes.com / Fides) DECLINE MODE — SHARED "BANNER FIRST, THEN ANY REJECT
// BUTTON IN IT". For every CMP whose action is a hand-written reject function (not those that manage their own
// waiting, REJECT_SELF_MANAGED_ACTIONS):
//   1. its banner (rule.detect.selector) is not on the page yet → not ready, retry (a CMP's script object such as
//      window.Fides exists BEFORE the banner is drawn — acting then and calling it done left NYT's banner untouched);
//   2. the CMP's own reject function runs; a click it makes (watched for the duration of the call), or the banner
//      going away (an API decline), is an answer;
//   3. otherwise the bundle looks INSIDE that banner only (never the whole page) for a button whose id, class, label
//      or text means reject (REJECT_WORDS) and that does not mean accept / settings (NOT_REJECT_WORDS); a settings
//      screen is never opened;
//   4. still nothing after REJECT_FALLBACK_WAIT_PASSES passes → the banner is only hidden (no answer = declined).
const REJECT_SELF_MANAGED_ACTIONS = Object.freeze([ 'EVAL_DECLINE_BY_SELECTORS', 'EVAL_APPCONSENT_REJECT', 'EVAL_HIDE_ONLY',
    'EVAL_DPG_PRIVACY_GATE' ]);   // (11.3.4) waits for its own gate; its banner lives in a shadow root (no detect.selector)
const REJECT_FALLBACK_WAIT_PASSES = 3;
// "No" in the languages the shipped CMP rules meet; negated consent ("do not accept") counts as reject.
const REJECT_WORDS = String.raw`\b(reject|decline|deny|refuse|disagree|opt.?out)|do ?n[o']t (accept|agree|consent)|`
    + String.raw`only (necessary|essential|required)|ablehnen|verweigern|nur (notwendige|essenzielle|erforderliche)|`
    + String.raw`weigeren|afwijzen|alleen (noodzakelijke|functionele|essenti)|niet akkoord|refuser|rejeter|`
    + String.raw`continu(e|er) (without|sans) accept|rechazar|rifiuta|rejeitar|recusar|odrzu|avvisa|afvis|hylk|odmítn|elutasít`;
// Never a "no": accepting, agreeing, allowing, or opening settings / more options.
const NOT_REJECT_WORDS = String.raw`\b(accept|agree|allow|ok|got it)\b|akzept|zustimm|erlaub|accepte|aceptar|accett|`
    + String.raw`accepteren|akkoord gaan|toestaan|setting|preferen|manage|customi|\boptions\b|einstellung|instelling|`
    + String.raw`paramètr|parametr|configur|impostaz|personali|more|details|info|policy|richtlijn`;

/******************************************************************************/

function computeHash(text) {
    return createHash('sha256').update(text, 'utf8').digest('hex');
}

function loadFns(source) {
    // Extract the FNS object literal's function bodies WITHOUT executing
    // the vendored file as a module import (this script has no bundler
    // and eval-snippets.js's own `export` statement isn't meaningful
    // outside a module context anyway).
    //
    // FIX (8.2.25): the original approach was a naive non-greedy regex
    // (`([\s\S]*?)\n\s*},`) that stopped at the FIRST `\n<indent>},` it
    // found — fine for every function that was a single flat try/catch,
    // but broke the instant a function contained its own nested closure
    // ending in the same shape (e.g. `setTimeout(() => { ... }, 300);`,
    // added this version for Quantcast/CookieFirst/Cookie Script/Ketch —
    // each of those has an inner `}, <ms>);` that the old regex matched
    // as if it were the OUTER function's own closing brace, silently
    // truncating the extracted body mid-function and producing invalid
    // JS in the generated bundle). Replaced with real brace-depth
    // counting: find each `KEY: function() {`, then walk forward
    // tracking `{`/`}` depth (skipping the contents of any string
    // literal, so a `{`/`}` character INSIDE a string — e.g. inside one
    // of the CSS selector strings these functions are full of — never
    // miscounts) until depth returns to zero, which is the function's
    // real closing brace regardless of how much nesting is inside it.
    // BUG FIXED (v8.6.2): character class was [A-Z_]+ — didn't allow
    // digits, so any EVAL_ constant name containing one (EVAL_
    // TYPO3COOKIEMAN_REJECT's "3", EVAL_STCMPV2_REJECT's "2") silently
    // failed to match this header pattern at all, permanently skipping
    // that function — not a brace-counting bug (the depth-counter below
    // never even got a chance to run for these two), the header regex
    // itself just never found them. Confirmed by testing the exact old
    // pattern directly against the real file before concluding this was
    // the cause, not guessed. Caught via tools/self-test.mjs's own
    // rules.json-vs-bundle count check surfacing a genuine 44-vs-42
    // mismatch, itself only newly visible after removing that check's
    // own now-defunct cookie-clicker-detect.js comparison (v8.6.2) which
    // had been sitting alongside it.
    const fns = {};
    // (10.7.1) an optional single parameter — EVAL_ACCEPT_ALL(rule) — is captured and re-emitted.
    const headerRe = /(EVAL_[A-Z0-9_]+):\s*function\s*\(\s*([a-z]*)\s*\)\s*\{/g;
    let m;
    while ( (m = headerRe.exec(source)) !== null ) {
        const key = m[1];
        const param = m[2];
        const bodyStart = headerRe.lastIndex; // just past the opening '{'
        let depth = 1;
        let i = bodyStart;
        let inString = null; // one of `'`, `"`, or '`' while inside a string/template literal, else null
        for ( ; i < source.length && depth > 0; i++ ) {
            const ch = source[i];
            if ( inString !== null ) {
                if ( ch === '\\' ) { i++; continue; } // skip escaped char, including an escaped quote
                if ( ch === inString ) { inString = null; }
                continue;
            }
            // FIX (8.2.25, round 2): `//` line comments must be skipped
            // entirely, not scanned character-by-character — an ordinary
            // English apostrophe in a comment ("doesn't", "CMP's own",
            // etc., which this project's own comments use constantly)
            // was being misread as OPENING a string literal, silently
            // swallowing every real `{`/`}` until the next apostrophe
            // happened to close it — sometimes hundreds of lines and
            // several whole functions later. Confirmed as the actual
            // cause of a real, shipped bug: EVAL_TERMLY_REJECT's own
          // comment ("scoped to `document` here") plus later comments'
            // ordinary contractions left the scanner's string-tracking
            // state corrupted for the rest of the file, truncating
            // extraction at 7 of 24 functions with no error until the
            // generated bundle failed to even parse.
            if ( ch === '/' && source[i + 1] === '/' ) {
                const nl = source.indexOf('\n', i);
                i = nl === -1 ? source.length : nl; // for-loop's own i++ lands just past the newline
                continue;
            }
            if ( ch === '\'' || ch === '"' || ch === '`' ) { inString = ch; continue; }
            if ( ch === '{' ) { depth++; }
            else if ( ch === '}' ) { depth--; }
        }
        // i is now just past the function's real closing '}'; body is
        // everything between bodyStart and that closing brace (exclusive).
        fns[key] = { param, body: source.slice(bodyStart, i - 1) };
        headerRe.lastIndex = i; // resume scanning after this function
    }
    return fns;
}

function main() {
    const updateHash = process.argv.includes('--update-hash');

    const evalSnippetsSource = readFileSync(EVAL_SNIPPETS_PATH, 'utf8');
    const actualHash = computeHash(evalSnippetsSource);

    if ( updateHash === false && RECORDED_HASH !== '__PENDING__' && actualHash !== RECORDED_HASH ) {
        console.error(
            '[build-autodeny-bundle] eval-snippets.js content hash mismatch.\n' +
            `  recorded: ${RECORDED_HASH}\n` +
            `  actual:   ${actualHash}\n` +
            'This means the vendored file changed without a conscious re-vendor step.\n' +
            'Review the change, then re-run with --update-hash if intentional.'
        );
        process.exit(1);
    }
    if ( updateHash ) {
        console.log(`[build-autodeny-bundle] Recorded hash: ${actualHash}`);
        console.log('Paste this into RECORDED_HASH at the top of this script.');
    }

    const fns = loadFns(evalSnippetsSource);
    const rulesDoc = JSON.parse(readFileSync(RULES_PATH, 'utf8'));

    if ( fns[ACCEPT_FN] === undefined ) {
        console.error(`[build-autodeny-bundle] ${ACCEPT_FN} missing from eval-snippets.js`);
        process.exit(1);
    }
    for ( const bundle of BUNDLES ) {
        writeBundle(bundle, fns, rulesDoc);
    }
}

// One generated file per mode — same template; only the action table and the rules' action field differ.
function writeBundle({ mode, outputPath, fileName, what }, fns, rulesDoc) {
    const actionable = rulesDoc.rules.filter(r => r.action !== null && fns[r.action] !== undefined);
    const rulesForBundle = actionable.map(r => ({ name: r.name, detect: r.detect, hideSelector: r.hideSelector ?? null,
        // (11.3.4) a rule may keep its own function in the accept bundle (acceptAction: a gate whose only answer is a
        // shadow-DOM "accept", e.g. DPG Media) — otherwise every rule accepts through ACCEPT_FN with its accept data.
        action: mode === 'accept' ? (r.acceptAction ?? ACCEPT_FN) : r.action,
        ...(mode === 'accept' ? { accept: r.accept ?? {} } : {}),
        // (11.3.1) EVAL_DECLINE_BY_SELECTORS reads its buttons from the rule — only rules that use it carry them.
        ...(mode !== 'accept' && r.decline ? { decline: r.decline } : {}) }));
    const usedKeys = [ ...new Set(rulesForBundle.map(r => r.action)) ];
    const fnsBody = usedKeys
        .map(key => `    ${key}: function(${fns[key].param}) {${fns[key].body}\n    },`)
        .join('\n');

    const output = `/*
 * ${fileName} — BUILD-TIME GENERATED, DO NOT EDIT BY HAND.
 * Mode: ${what} — the bundle registered while the person ${mode === 'accept' ? 'DOES' : 'does NOT'} delete cookies at every
 * browser start (js/data/cookie-banner-action.js).
 * Regenerate via: node tools/build-autodeny-bundle.mjs
 * Source: vendor/autoconsent/eval-snippets.js + vendor/autoconsent/rules/rules.json
 *
 * LICENSE — MIXED, per-entry (see THIRD_PARTY_LICENSES.md and
 * vendor/autoconsent/rules/rules.json's own _provenance field): some of
 * the functions/rules compiled into this file are adapted from
 * duckduckgo/autoconsent's own MPL-2.0 code, others independently
 * hand-authored. vendor/autoconsent/LICENSE (MPL-2.0 text) covers the
 * former, per MPL-2.0 §3.1's own directory-level-notice allowance.
 *
 * Registered MAIN-world, allFrames:true, ONLY while a "Never consent"
 * session is active — js/core/scripting-manager.js's
 * registerCookieClickerAutoDenyContentScriptsImpl() (D11: registration-
 * presence IS the gate, no in-bundle runtime skip check).
 */
(() => {
    "use strict";

    // Precedence (D5) — a saved per-site cookie-clicker rule always wins;
    // see js/scripting/cookie-clicker-click.js's own PRECEDENCE_MARKER_ATTR
    // comment for why a DOM attribute is this cross-world signal.
    const PRECEDENCE_MARKER_ATTR = ${JSON.stringify(PRECEDENCE_MARKER_ATTR)};
    const PRECEDENCE_PENDING_ATTR = ${JSON.stringify(PRECEDENCE_PENDING_ATTR)};
    const RETRY_INTERVAL_MS = ${RETRY_INTERVAL_MS};
    const RETRY_MAX_ATTEMPTS = ${RETRY_MAX_ATTEMPTS};
    // (11.3.2) Decline mode's shared reject fallback — see REJECT_FALLBACK_WAIT_PASSES in the builder for the rules.
    const USE_REJECT_FALLBACK = ${mode !== 'accept'};
    const REJECT_SELF_MANAGED_ACTIONS = ${JSON.stringify(REJECT_SELF_MANAGED_ACTIONS)};
    const REJECT_FALLBACK_WAIT_PASSES = ${REJECT_FALLBACK_WAIT_PASSES};
    const REJECT_RE = new RegExp(${JSON.stringify(REJECT_WORDS)}, 'i');
    const NOT_REJECT_RE = new RegExp(${JSON.stringify(NOT_REJECT_WORDS)}, 'i');
    // (11.3.1, owner's decision 2026-12-01) Click-loop guard — values from js/data/cookie-loop-guard.js (how it counts:
    // that file). After LOOP_MAX_LOADS loads in a row that started right after our own action on this page, this load
    // does not act: the banner is only hidden (no answer is given), so a CMP whose button reloads the page cannot loop.
    const LOOP_KEY = ${JSON.stringify(COOKIE_LOOP_GUARD.SEAMLESS_KEY)};
    const LOOP_NAV_MS = ${COOKIE_LOOP_GUARD.NAV_MS};
    const LOOP_MAX_LOADS = ${COOKIE_LOOP_GUARD.MAX_LOADS};
    // (11.3.2) Remembered loop sites: the isolated precedence script sets LOOP_HOLD_ATTR on a remembered site (hide
    // only from the first load); this bundle sets LOOP_TRIPPED_ATTR when its own guard trips, which that script reports.
    const LOOP_HOLD_ATTR = ${JSON.stringify(COOKIE_LOOP_GUARD.HOLD_ATTR)};
    const LOOP_TRIPPED_ATTR = ${JSON.stringify(COOKIE_LOOP_GUARD.TRIPPED_ATTR)};
    // (8.2.21) — after the fast retry window above gives up, fall back to
    // a much lower-frequency, MutationObserver-driven watch for up to
    // this long before finally giving up for good. Exists specifically
    // for two realistic cases neither previous window covered: an SPA
    // that swaps in new content (including a consent banner) well after
    // the original page load, and a third-party CMP script that's simply
    // slower than RETRY_MAX_ATTEMPTS * RETRY_INTERVAL_MS on a particular
    // page (ad-heavy article pages vary a lot). Generous enough to cover
    // realistic article-reading dwell time, but still finite — this file
    // must never watch indefinitely for the lifetime of a long-lived tab.
    const EXTENDED_WATCH_MS = 5 * 60 * 1000; // 5 minutes

    const FNS = {
${fnsBody}
    };

    const RULES = ${JSON.stringify(rulesForBundle, null, 4)};

    // Opt-in debug logging — reuses the EXACT SAME cookie
    // cookie-clicker-click.js already established for this project
    // (per ARCHITECTURE.md's reuse-not-reinvent principle), so one flag
    // toggles diagnostics for both the manual click interpreter and this
    // generic auto-deny bundle:
    //   document.cookie = 'uBolCookieClickerDebug=1; path=/; max-age=3600'
    // then reload. Plain cookie, not sessionStorage — see that file's own
    // header for why (DevTools console context can default to a
    // sandboxed third-party iframe).
    let DEBUG = false;
    try {
        DEBUG = document.cookie.split('; ').includes('uBolCookieClickerDebug=1');
    } catch {}
    function logDebug(...args) {
        if ( DEBUG === false ) { return; }
        console.info('[uBlock-Dynamic autodeny]', location.hostname, ...args);
    }

    function hasPrecedenceMarker() {
        try {
            return document.documentElement.hasAttribute(PRECEDENCE_MARKER_ATTR);
        } catch {
            return false; // guard: a denied DOM read never blocks the generic fallback
        }
    }

    // (10.4.9) The precedence decision for this frame is still pending (see PRECEDENCE_PENDING_ATTR).
    function isPrecedencePending() {
        try {
            return document.documentElement.hasAttribute(PRECEDENCE_PENDING_ATTR);
        } catch {
            return false; // guard: a denied DOM read never blocks the generic fallback
        }
    }

    // Cosmetic-hide fallback (v8.2.8 — Option A, see NEVER-CONSENT-
    // DESIGN.md's own note on this decision): applied AFTER firing the
    // real reject action above, never instead of it — this never records
    // or implies any consent choice, it's a pure, reversible CSS
    // display:none on the CMP's own banner root element (reusing
    // rule.hideSelector when present, else rule.detect.selector — see
    // rules.json's own header on why these two are sometimes
    // deliberately DIFFERENT: hideSelector (8.2.14) can be broader/less
    // CMP-specific than what's safe to also use for detection, e.g.
    // Sourcepoint's own backdrop on bbc.com using generic class names
    // like '.message-overlay' that would risk false-positive DETECTION
    // on an unrelated site if used for that purpose too).
    function hideBannerContainer(rule) {
        const selector = rule.hideSelector || rule.detect.selector;
        if ( !selector ) { return false; }
        let hidAny = false;
        try {
            const nodes = document.querySelectorAll(selector);
            for ( const node of nodes ) {
                node.style.setProperty('display', 'none', 'important');
                hidAny = true;
            }
        } catch {}
        return hidAny;
    }

    // ── (11.3.2) Decline mode: banner first, then any reject button inside it ─────────────────────────────────────
    function isShown(el) {
        try { return el.isConnected && el.getClientRects().length !== 0; } catch { return false; }
    }
    function shownBanner(rule) {
        const selector = rule.detect.selector;
        if ( !selector ) { return null; }
        try {
            for ( const el of document.querySelectorAll(selector) ) { if ( isShown(el) ) { return el; } }
        } catch {}
        return null;
    }
    // The CMP's own function, with every click it makes watched (capture listener, ALWAYS removed: finally).
    function runWatchingClicks(fn, rule) {
        let clicked = false;
        function onClick() { clicked = true; }
        document.addEventListener('click', onClick, true);
        let outcome;
        try { outcome = fn(rule); } catch (reason) { logDebug(\`\${rule.action} threw:\`, reason); }
        finally { document.removeEventListener('click', onClick, true); }
        return { outcome, clicked };
    }
    function labelOf(el) {
        return [ el.id, typeof el.className === 'string' ? el.className : '', el.getAttribute('aria-label'),
            el.getAttribute('title'), el.getAttribute('data-testid'), el.textContent ]
            .filter(Boolean).join(' ').replace(/\\s+/g, ' ').trim();
    }
    function findRejectIn(banner) {
        const roots = [ banner ];
        if ( banner.shadowRoot ) { roots.push(banner.shadowRoot); }
        for ( const root of roots ) {
            for ( const el of root.querySelectorAll('button, [role="button"], a[href="#"], a:not([href])') ) {
                const label = labelOf(el);
                if ( label === '' || isShown(el) === false ) { continue; }
                if ( REJECT_RE.test(label) && NOT_REJECT_RE.test(label.replace(REJECT_RE, '')) === false ) { return el; }
            }
        }
        return null;
    }
    // Returns 'answered' | 'not-ready' | 'give-up' (hide only). Pass counter lives on the page-lifetime rule object.
    function declineWithFallback(fn, rule) {
        const banner = shownBanner(rule);
        if ( banner === null ) { return 'not-ready'; }
        const { clicked } = runWatchingClicks(fn, rule);
        if ( clicked || isShown(banner) === false ) { return 'answered'; }
        const reject = findRejectIn(banner);
        if ( reject !== null ) {
            logDebug(\`"\${rule.name}": own reject not found, pressing "\${labelOf(reject).slice(0, 60)}" in its banner\`);
            reject.click();
            return 'answered';
        }
        // Banner shown, no reject anywhere in it (yet): its buttons may still be rendering — wait a few passes.
        rule.fallbackPasses = (rule.fallbackPasses ?? 0) + 1;
        return rule.fallbackPasses >= REJECT_FALLBACK_WAIT_PASSES ? 'give-up' : 'not-ready';
    }

    // INIT: read once per load. Every storage access guarded — denied storage means no guard, never a throw.
    function readLoopRun() {
        try {
            const v = JSON.parse(self.sessionStorage.getItem(LOOP_KEY) ?? 'null');
            if ( v === null || typeof v.count !== 'number' || typeof v.lastClickAt !== 'number' ) { return 0; }
            const startedAt = performance.timeOrigin;
            return startedAt >= v.lastClickAt && startedAt - v.lastClickAt <= LOOP_NAV_MS ? v.count : 0;
        } catch {
            return 0;
        }
    }
    const loopRunAtLoad = readLoopRun();
    const loopTrippedThisLoad = loopRunAtLoad >= LOOP_MAX_LOADS;
    function isHeldBack() {
        if ( loopTrippedThisLoad ) { return true; }
        try { return document.documentElement.hasAttribute(LOOP_HOLD_ATTR); } catch { return false; }
    }
    let trippedSignalled = false;   // signal once per load, and only when THIS load's guard tripped
    function signalTripped() {
        if ( trippedSignalled || loopTrippedThisLoad === false ) { return; }
        trippedSignalled = true;
        try { document.documentElement.setAttribute(LOOP_TRIPPED_ATTR, '1'); } catch {}
    }
    let actionCountedThisLoad = false;   // one count per load, however many CMPs act on it
    // actedAt: taken BEFORE the action ran — a click that navigates starts the next page (its timeOrigin) before the
    // action returns, so a time taken afterwards would lie after that start and the next load would not count.
    function countActionThisLoad(actedAt) {
        if ( actionCountedThisLoad ) { return; }
        actionCountedThisLoad = true;
        try {
            self.sessionStorage.setItem(LOOP_KEY, JSON.stringify({ count: loopRunAtLoad + 1, lastClickAt: actedAt }));
        } catch {}
    }

    function matchesRule(rule) {
        try {
            if ( rule.detect.global && window[rule.detect.global] !== undefined ) { return true; }
            if ( rule.detect.selector && document.querySelector(rule.detect.selector) ) { return true; }
            // (11.3.4) a banner inside an OPEN shadow root on one of <body>'s children (random host id, e.g. DPG Media)
            if ( rule.detect.shadowSelector && document.body ) {
                for ( const host of document.body.children ) {
                    if ( host.shadowRoot && host.shadowRoot.querySelector(rule.detect.shadowSelector) ) { return true; }
                }
            }
        } catch {}
        return false;
    }

    function tryOnce() {
        if ( hasPrecedenceMarker() ) {
            logDebug('precedence marker present — a saved rule covers this frame, not firing generic bundle');
            return { precedence: true, matched: [] };
        }
        if ( isPrecedencePending() ) {
            logDebug('precedence decision still pending for this frame — skipping this pass, retrying later');
            return { precedence: false, matched: [] };
        }
        const matched = [];
        for ( const rule of RULES ) {
            if ( matchesRule(rule) === false ) { continue; }
            const fn = FNS[rule.action];
            if ( typeof fn !== 'function' ) {
                logDebug(\`matched CMP "\${rule.name}" but no action fn "\${rule.action}" found — bundle/rules mismatch\`);
                continue;
            }
            if ( isHeldBack() ) {
                signalTripped();   // (11.3.2) the precedence script asks the service worker to remember this site
                // (11.3.1) Loop guard: this page came back right after our action LOOP_MAX_LOADS times — hide only.
                const hid = hideBannerContainer(rule);
                if ( hid ) {
                    console.warn(loopTrippedThisLoad
                        ? \`[uBlock-Dynamic] Seamless surfing: "\${rule.name}" brought the page back after each of \${LOOP_MAX_LOADS} answers, so its banner is only hidden now.\`
                        : \`[uBlock-Dynamic] Seamless surfing: this site is remembered for reloading after an answer, so the "\${rule.name}" banner is only hidden.\`);
                    matched.push({ name: rule.name, cosmeticHide: true, loopGuard: true });
                }
                continue;
            }
            logDebug(\`matched CMP "\${rule.name}" — firing \${rule.action}\`);
            let outcome;
            const actedAt = Date.now();   // (11.3.1) loop guard — see countActionThisLoad()
            if ( USE_REJECT_FALLBACK && REJECT_SELF_MANAGED_ACTIONS.includes(rule.action) === false ) {
                // (11.3.2) banner first, own reject, then any reject button in the banner — see declineWithFallback()
                const result = declineWithFallback(fn, rule);
                outcome = result === 'not-ready' ? false : true;
            } else {
                try { outcome = fn(rule); } catch (reason) { logDebug(\`\${rule.action} threw:\`, reason); }
            }
            // (11.2.0) An action that returns false found the CMP (e.g. its global) but not its banner yet: not a
            // match — the retries go on until the banner is there. Every other result (undefined included) is a match.
            if ( outcome === false ) {
                logDebug(\`"\${rule.name}" detected, banner not on the page yet — retrying\`);
                continue;
            }
            countActionThisLoad(actedAt);   // (11.3.1) loop guard: this load acted
            const cosmeticHide = hideBannerContainer(rule);
            if ( cosmeticHide ) { logDebug(\`also cosmetically hid "\${rule.name}"'s banner container (Option A fallback)\`); }
            matched.push({ name: rule.name, cosmeticHide });
        }
        if ( matched.length === 0 ) { logDebug('no known CMP matched on this pass'); }
        return { precedence: false, matched };
    }

    // GUARD — init/clear/release around every piece of state this file
    // owns: the fast-retry interval, the extended-watch MutationObserver
    // (8.2.21), and its own overall timeout — all torn down together
    // from this single stop(), whichever condition ends the session
    // first (a match, precedence, or either window's own budget
    // expiring). Same convention cookie-clicker-click.js's own
    // stopObserving() documents for its own MutationObserver.
    let attempts = 0;
    let intervalHandle;
    let observerHandle;
    let extendedWatchTimeoutHandle;
    function stop() {
        if ( intervalHandle !== undefined ) {
            clearInterval(intervalHandle);
            intervalHandle = undefined;
        }
        if ( observerHandle !== undefined ) {
            observerHandle.disconnect();
            observerHandle = undefined;
        }
        if ( extendedWatchTimeoutHandle !== undefined ) {
            clearTimeout(extendedWatchTimeoutHandle);
            extendedWatchTimeoutHandle = undefined;
        }
    }

    // Re-injection guard (8.2.21) — mirrors js/scripting/cookie-clicker-
    // picker.js's own self.__uBolCookieClickerPicker sentinel pattern
    // exactly. This file can genuinely be injected twice into the SAME
    // already-loaded frame without a navigation in between — e.g. the
    // person re-opens the action dialog and clicks "Never consent" again
    // on a tab where a previous instance's extended watch is still
    // running. Without this guard, two independent instances would run
    // concurrently in the same frame: each polling/observing and
    // potentially firing a reject action redundantly, wasting resources
    // and risking a double-fire against some CMP's own idempotency-
    // sensitive flow. Tearing down the PREVIOUS instance first, rather
    // than letting both run, keeps exactly one live instance per frame
    // at all times.
    if ( self.__uBolAutodenyBundle ) {
        self.__uBolAutodenyBundle.stop();
    }
    self.__uBolAutodenyBundle = { stop };

    function startExtendedWatch() {
        // MutationObserver — catches a banner that appears well after the
        // fast-retry window gave up, without needing to poll tightly for
        // the whole EXTENDED_WATCH_MS budget. Guarded: if the browser
        // denies observer creation for some reason, this degrades to
        // "no extended watch" rather than throwing into the caller.
        try {
            observerHandle = new MutationObserver(() => {
                const r = tryOnce();
                if ( r.precedence || r.matched.length > 0 ) { stop(); }
            });
            observerHandle.observe(document.documentElement, { childList: true, subtree: true });
        } catch {
            observerHandle = undefined;
        }
        // Hard overall cap — see EXTENDED_WATCH_MS's own comment above on
        // why this must stay finite.
        extendedWatchTimeoutHandle = self.setTimeout(() => {
            logDebug(\`gave up after extended watch window (\${EXTENDED_WATCH_MS / 1000}s) — no known CMP ever matched\`);
            stop();
        }, EXTENDED_WATCH_MS);
    }

    logDebug('bundle injected, running immediate pass');
    const immediateResult = tryOnce();
    if ( immediateResult.precedence === false && immediateResult.matched.length === 0 ) {
        intervalHandle = setInterval(() => {
            attempts += 1;
            const r = tryOnce();
            if ( r.precedence || r.matched.length > 0 ) {
                stop();
                return;
            }
            if ( attempts >= RETRY_MAX_ATTEMPTS ) {
                logDebug(\`fast-retry window ended after \${RETRY_MAX_ATTEMPTS} attempts — falling back to a longer, lower-frequency watch (SPA content changes / slow-loading CMP scripts)\`);
                stop(); // clears the fast interval only — observer/timeout not yet set
                startExtendedWatch();
            }
        }, RETRY_INTERVAL_MS);
    }
    // Completion value (8.2.7) — collected per-frame by the caller's own
    // executeScript() return value (same InjectionResult mechanism a
    // one-off detection script would rely on for the same reason — see
    // e.g. how js/workflow/cookie-clicker-routes.js's own
    // handleCookieClickerLaunchPicker() used to collect a per-frame
    // result this same way, before that specific detection pass was
    // removed as dead weight in v8.6.2), so
    // js/workflow/cookie-clicker-routes.js's handleCookieClickerAutoDenyStart()
    // can report the REAL immediate-pass outcome back to the on-page
    // toast — not just "the message was sent", which told the person
    // nothing about whether an actual click happened. Only reflects the
    // IMMEDIATE, synchronous pass; a later retry-loop or extended-watch
    // match isn't reflected here, since execution has already returned to
    // the caller by then — the toast's own copy accounts for this (see
    // that file's own comment).
    return immediateResult;
})();
`;

    writeFileSync(outputPath, output, 'utf8');
    console.log(`[build-autodeny-bundle] Wrote ${outputPath} (${rulesForBundle.length} CMP rule(s), ${usedKeys.length} action fn(s)).`);
}

main();
