/*******************************************************************************

    uBlock-Stripped-Dynamic - a Chrome MV3 content blocker
    Copyright (C) 2026-present Kees1958
    Copyright (C) 2014-present Raymond Hill

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU General Public License for more details.

    You should have received a copy of the GNU General Public License
    along with this program.  If not, see {http://www.gnu.org/licenses/}.

    Home: https://github.com/Kees1958/uBol-stripped

    Based on uBlock Origin Lite (https://github.com/gorhill/uBlock), modified in
    2026 for uBlock-Stripped-Dynamic — see CHANGELOG.md for the changes.

*/

// ── ad-cleaner.js ────────────────────────────────────────────────────────────
// (11.0.0) "Ad leftover cleaner" ((11.1.8) "Ad & cookie leftover cleaner"; (11.3.10) its cookie step is the site's deny
// hide rules only — hidden here, saved by Apply, nothing clicked) — page script, injected ON DEMAND into a tab's top frame (ISOLATED world) by
// js/workflow/ad-cleaner-routes.js, after css-api.js and after the launch set the data global (js/data/ad-cleaner.js).
// Repurposed from uBOL's generic cosmetic filter (css-generic.js): the same id/class survey, hash lookup and
// mutation-driven re-survey — now run once on request, verifying each candidate, reporting what it hid, and ending
// through one path.
//
// Lifecycle (one state vector, `run`):
//   [scanning] ──first survey──► [watching] ──idle / nothing more / time limit / Apply / Undo / Close / page left──► [stopped]
//   Every end goes through stopRun(reason): clears every timer, disconnects the observer, releases the data.
//   (11.2.1, owner's decision) Three buttons, always shown, in every state: Apply (save what can be saved for this site
//   and end), Undo (show everything again and end), Close (end; the hiding stays for this visit). The Stop button is
//   gone (the shorter watch ends by itself); a button that has nothing to do is disabled, never hidden.
//   A second launch in the same page ends the first run (Undo of its hiding) before starting.
//
// Reports (owner 2026-11-19 — "keep it simple, the main message"):
//   the person  — the in-page panel: how many ad leftovers were found (and hidden), and whether it is still looking;
//   background  — only on Apply (was "Remove them"; MSG adCleanerKeep: the matched selectors; the hostname is taken from
//                 the sender by the background, never from this script);
//   console     — one line per run with the stop reason.
// ─────────────────────────────────────────────────────────────────────────────

(function adLeftoverCleaner() {

if ( window.top !== window.self ) { return; }   // top frame only (the launch targets frame 0; defense in depth)

/******************************************************************************/
// Config — every constant this file uses, declared once, here.

// MIRROR of js/data/ad-cleaner.js (a content script cannot import) — proven equal by tools/test-ad-cleaner.mjs.
const AD_CLEANER_DATA_GLOBAL = '__usd_ad_cleaner_data_7c41e2';
const AD_CLEANER_NAME = 'Ad & cookie leftover cleaner';  // MIRROR of js/data/ui-names.js AD_CLEANER_NAME
const RUN_GLOBAL = '__usd_ad_cleaner_run_7c41e2';         // the running instance in this page (isolated world)
const MSG_KEEP = 'adCleanerKeep';                          // MIRROR of js/data/message-types.js MSG_AD_CLEANER_KEEP
const HASH_TYPE_ID = 0x23;                                 // '#'
const HASH_TYPE_CLASS = 0x2E;                              // '.'

const SURVEY_TIME_SLICE_MS = 4;     // longest one survey pass may run before yielding (uBOL value)
const SURVEY_NODE_SLICE = 64;       // elements handled per inner step (uBOL value)
const PROCESS_DELAY_MS = 64;        // page changes are batched this long before a survey (uBOL value)
// (11.2.1, owner's report "the search sometimes hangs") Shorter watch: busy pages (news tickers) never go idle, so the
// panel said "Still looking for more…" for up to the old 60 s limit. Was 30 000 / 5 000 / 60 000.
const IDLE_STOP_MS = 8000;          // stop watching after this long without page changes
const IDLE_CHECK_MS = 2000;         // how often "has the page gone idle?" is checked
// (11.3.10) The cookie step's inputs: most deny hide selectors taken from the launch, most page resource URLs sent on
// Apply (the service worker caps and re-checks both: js/core/cleaner-cookie-deny.js).
const COOKIE_SELECTORS_MAX = 200;
const RESOURCE_URLS_MAX = 500;
const RESOURCE_SCRIPT_TYPE = 'script';   // performance entries of loaded scripts: where a cookie-banner loader shows up
const MAX_RUN_MS = 20000;           // GUARD — hard limit: a run never watches longer than this
const MISS_STOP_MIN_SURVEYS = 64;   // only judge "nothing more to find" after this many surveys (uBOL value)
const MISS_STOP_RATIO = 0.95;       // ...and when this share of them found nothing (uBOL value)
const UNKEYED_CHUNK = 100;          // unkeyed selectors tested together per querySelector call
const HIDE_DECLARATION = '{display:none!important;}';
const PANEL_TOP_PX = 16;            // panel position / size / layer — same values as start-notice.js
const PANEL_MAX_WIDTH_PX = 460;
const PANEL_Z_INDEX = 2147483647;
const LOG_PREFIX = '[uBlock-Dynamic] ad leftover cleaner:';

// ── (11.2.0) Empty ad placeholders — config ───────────────────────────────────────────────────────────────────────────
// MIRROR of js/data/ad-cleaner.js AD_PLACEHOLDER_WORDS / AD_PLACEHOLDER_LABELS — proven equal by tools/test-ad-cleaner.mjs.
// (11.3.9, owner 2026-12-09) + adbanner(s), adslots, adcontainers: joined spellings; ad-slot / ad-banner match via 'ad'.
const AD_PLACEHOLDER_WORDS = Object.freeze([
    'ad', 'ads', 'adv', 'advert', 'adverts', 'advertisement', 'advertising', 'advertentie', 'advertenties',
    'adslot', 'adunit', 'adcontainer', 'adwrapper', 'adbox', 'adspace', 'dfp', 'gpt', 'sponsor', 'sponsored',
    'adbanner', 'adbanners', 'adslots', 'adcontainers',
    'anzeige', 'werbung', 'reklame', 'reklama', 'publicite', 'publicidad', 'pubblicita',
    'sponsorship', 'promoted', 'advertorial', 'gesponsord', 'gesponsert',
]);
const AD_PLACEHOLDER_LABELS = Object.freeze([
    'ad', 'ads', 'advertisement', 'advertising', 'advertentie', 'advertenties', 'ad feedback', 'sponsored',
    'gesponsord', 'gesponsert', 'anzeige', 'werbung', 'publicité', 'publicidad', 'pubblicità', 'reklama', 'reklame',
    'annonse', 'annons', 'mainos', 'annonce', 'promoted', 'advertorial', 'sponsored content',
]);
// (11.3.0) MIRROR of js/data/ad-cleaner.js SPONSORED_BOX_WORDS — boxes with these words are ads even with content.
const SPONSORED_BOX_WORDS = Object.freeze([
    'sponsor', 'sponsored', 'sponsorship', 'promoted', 'advertorial', 'gesponsord', 'gesponsert',
]);
const SPONSORED_BOX_TAGS = Object.freeze(new Set([ 'DIV', 'SECTION', 'ASIDE', 'LI', 'FIGURE' ]));   // never a landmark or a link
const SPONSORED_BOX_MAX_TEXT = 280;   // characters of visible text, at most: a real story or a sponsor list is longer
const PLACEHOLDER_MIN_WIDTH_PX = 100;     // a box narrower than this is no reserved ad space
const PLACEHOLDER_MIN_HEIGHT_PX = 40;     // ...nor one lower than this
const PLACEHOLDER_MAX_HEIGHT_PX = 1200;   // a taller box is page layout, never one ad space
const PLACEHOLDER_MAX_DESCENDANTS = 60;   // a box with more elements inside is no empty placeholder (also bounds the cost)
const PLACEHOLDER_MAX_SCAN = 20000;       // elements looked at per pass, at most
const PLACEHOLDER_DELAY_MS = 400;         // after a pass hid list matches: their CSS is inserted asynchronously
const PLACEHOLDER_MARK_ATTR = 'data-usd-ad-placeholder';   // marks a hidden placeholder for this page view
const PLACEHOLDER_HIDE_CSS = `[${PLACEHOLDER_MARK_ATTR}]{display:none!important;}`;
// (11.2.1) Re-checked placeholders — MIRROR of js/data/ad-cleaner.js CHECKED_PLACEHOLDER_TAGS / CHECKED_LABEL_PLACES /
// isReadableClassName(), proven equal by tools/test-ad-cleaner.mjs. The service worker builds the rule from the report.
const CHECKED_PLACEHOLDER_TAGS = Object.freeze([ 'div', 'section', 'aside', 'span', 'li', 'figure' ]);
const CHECKED_LABEL_PLACES = Object.freeze({
    BOX_BEFORE: 'box-before', BOX_AFTER: 'box-after', INSIDE_BEFORE: 'inside-before', INSIDE_AFTER: 'inside-after', TEXT: 'text',
});
const READABLE_CLASS_RE = /^[a-z][a-z0-9]*(?:(?:-|_|--|__)[a-z0-9]+)*$/;
const READABLE_CLASS_MAX_LEN = 48;
const READABLE_HASH_WORD_MIN_LEN = 4;
function isReadableClassName(cls) {
    if ( typeof cls !== 'string' || cls.length > READABLE_CLASS_MAX_LEN || READABLE_CLASS_RE.test(cls) === false ) { return false; }
    return cls.split(/[-_]+/).every(w => w.length < READABLE_HASH_WORD_MIN_LEN || /\d/.test(w) === false);
}
// Never a placeholder: the page itself and its landmarks (a header with an empty ad slot still holds the menu).
const PLACEHOLDER_NEVER_TAGS = Object.freeze(new Set([ 'HTML', 'BODY', 'MAIN', 'HEADER', 'NAV', 'FOOTER', 'FORM', 'ARTICLE', 'DIALOG' ]));
// Rendered elements that are content, not an empty box.
const PLACEHOLDER_CONTENT_TAGS = Object.freeze(new Set([
    'IMG', 'PICTURE', 'VIDEO', 'AUDIO', 'IFRAME', 'CANVAS', 'SVG', 'OBJECT', 'EMBED', 'INPUT', 'SELECT', 'TEXTAREA', 'BUTTON',
]));
const PLACEHOLDER_PSEUDOS = Object.freeze([ '::before', '::after' ]);
// (11.1.8) The panel's cookie line, by outcome. (11.3.10, owner 2026-12-09) Deny rules only: the launch sends the site's
// decline hide rules as data.cookieSelectors (js/core/cleaner-cookie-deny.js); this script hides them with its own CSS
// (Undo shows them again). Nothing is clicked, so the site's consent never changes and the site does not reload.
const COOKIE_TEXT = Object.freeze({
    hidden: 'Cookie banner hidden.',
    none:   '',   // the site has no deny rule, or none matched: nothing to say (only show what happened)
});

// ── (11.0.2) GUARD: the extension was reloaded or updated under this page ─────────────────────────────────────────────
// Scripts left in an open page then lose their connection: chrome.runtime.id becomes undefined and
// chrome.runtime.sendMessage() THROWS synchronously ("Extension context invalidated."), which a .catch() cannot see —
// it surfaced on chrome://extensions as an error with no context. sendToExtension() always returns a promise: it
// resolves to undefined once the extension is gone, and rejects (never throws) on any other failure. Same pattern as
// css-specific.js cacheWrite(). Page scripts cannot import, so this block is copied word for word into every page
// script that messages the extension; tools/test-content-script-context.mjs keeps the copies identical.
function isExtensionGone() {
    try {
        return chrome.runtime?.id === undefined;
    } catch {
        return true;   // benign: no runtime at all means the same — the extension is gone
    }
}
function sendToExtension(msg) {
    if ( isExtensionGone() ) { return Promise.resolve(); }
    try {
        return chrome.runtime.sendMessage(msg);
    } catch (reason) {
        return Promise.reject(reason);
    }
}
// ── end GUARD ──────────────────────────────────────────────────────────────────────────────────────────────────────────

const PHASES = Object.freeze({ SCANNING: 'scanning', WATCHING: 'watching', STOPPED: 'stopped' });
// Why a run ended — one code each; the panel shows the plain line, the console the code.
const STOP_REASONS = Object.freeze({
    IDLE:      'idle',           // the page stopped changing
    NOTHING:   'nothing-more',   // surveys kept finding nothing
    TIME:      'time-limit',     // MAX_RUN_MS reached
    USER:      'closed',         // Close button (11.2.1: the Stop button was removed)
    UNDO:      'undone',         // Undo button
    KEPT:      'kept',           // Apply (label since 11.2.1; "Remove them" 11.0.4, "Keep for this site" before; key unchanged)
    LEFT:      'page-left',      // navigated away
    RESTARTED: 'restarted',      // a new launch replaced this run
    NO_DATA:   'no-data',        // launched without (valid) data
    EXEMPT:    'site-exempt',    // the lists say generic hiding breaks this site
    GONE:      'extension-gone', // (11.0.2) the extension was reloaded or updated under this page
});
const STATUS_TEXT = Object.freeze({
    watching: 'Still looking for more…',
    [STOP_REASONS.IDLE]: 'Done.',
    [STOP_REASONS.NOTHING]: 'Done.',
    [STOP_REASONS.TIME]: 'Done. Run it again to catch ads that load later.',
    [STOP_REASONS.GONE]: 'Stopped: the extension was updated. Reload the page to run it again.',
});

/******************************************************************************/
// MIRROR of js/data/ad-cleaner.js adCleanerHash() — proven equal by tools/test-ad-cleaner.mjs.

function adCleanerHash(type, s) {
    const len = s.length;
    const step = len + 7 >>> 3;
    let hash = (type << 5) + type ^ len;
    for ( let i = 0; i < len; i += step ) {
        hash = (hash << 5) + hash ^ s.charCodeAt(i);
    }
    return hash & 0xFFFF;
}

/******************************************************************************/
// Re-launch guard: end (and undo) a run still active in this page before starting a new one.

const previous = self[RUN_GLOBAL];
if ( previous !== undefined && typeof previous.replace === 'function' ) { previous.replace(); }

const data = self[AD_CLEANER_DATA_GLOBAL];
self[AD_CLEANER_DATA_GLOBAL] = undefined;   // release at once: one launch, one read

/******************************************************************************/
// The state vector — everything this run owns, in one place.

const run = {
    owner: 'ad-leftover-cleaner',
    phase: PHASES.SCANNING,
    stopReason: null,
    startedAt: Date.now(),
    lastDomChange: Date.now(),
    // matching state (released by stopRun)
    selectorMap: new Map(),        // hash -> [ selector ] still to try
    unkeyed: [],                   // unkeyed selectors not matched yet
    candidates: new Set(),         // keyed selectors whose id/class was seen but did not match yet
    exceptions: new Set(),         // selectors EasyList exempts on this site
    seenHashes: new Set(),
    pendingHashes: new Set(),
    pendingNodes: [],
    pendingNodeSet: new Set(),
    surveyCount: 0,
    missCount: 0,
    // results (kept until the panel closes)
    matched: new Set(),            // selectors that really matched — what Keep saves
    insertedCss: [],               // every CSS text inserted — what Undo removes
    hiddenCount: 0,
    placeholders: new Set(),       // (11.2.0) the empty ad placeholders hidden in this page view (elements)
    placeholderSelectors: new Set(),   // (11.2.0) ...and the ones of them that can be kept for the site (ad-word selectors)
    checkedPlaceholders: new Map(),    // (11.2.1) key -> { tag, cls, place }: boxes saved as a re-checked rule
    unsavedPlaceholderCount: 0,        // (11.2.1) hidden boxes with neither — for the Apply message
    placeholderCssInserted: false,
    cookieSelectors: [],           // (11.3.10) the site's deny hide rules from the launch — hidden now, saved by Apply
    cookieHiddenCount: 0,          // (11.3.10) elements they hid — shown on the panel
    // resources (released by stopRun / closePanel)
    observer: null,
    processTimer: undefined,
    idleTimer: undefined,
    maxTimer: undefined,
    placeholderTimer: undefined,   // (11.2.0) the delayed placeholder pass
    panel: null,                   // { host, root, listeners: [ [ target, type, fn, opts ] ] }
};

/******************************************************************************/
// Matching

function hashesFromNode(node) {
    const id = node.id;
    if ( typeof id === 'string' && id !== '' ) { addHash(HASH_TYPE_ID, id.trim()); }
    const cls = node.getAttribute('class');   // getAttribute, not classList (uBO perf note, issues #2076)
    if ( typeof cls !== 'string' ) { return; }
    for ( const token of cls.split(/\s+/) ) {
        if ( token !== '' ) { addHash(HASH_TYPE_CLASS, token); }
    }
}

function addHash(type, token) {
    const hash = adCleanerHash(type, token);
    if ( run.seenHashes.has(hash) ) { return; }
    run.seenHashes.add(hash);
    run.pendingHashes.add(hash);
}

function nextNodes(out) {
    for ( const added of run.pendingNodes ) {
        if ( run.pendingNodeSet.has(added) ) { continue; }
        run.pendingNodeSet.add(added);
        if ( added.firstElementChild === null ) { continue; }
        for ( const descendant of added.querySelectorAll('[id],[class]') ) { run.pendingNodeSet.add(descendant); }
    }
    run.pendingNodes.length = 0;
    for ( const node of run.pendingNodeSet ) {
        run.pendingNodeSet.delete(node);
        out.push(node);
        if ( out.length === SURVEY_NODE_SLICE ) { break; }
    }
}

function matches(selector) {
    try { return document.querySelector(selector) !== null; } catch { return false; }   // invalid in this browser: never matches
}

// Candidates of this survey: selectors keyed by a newly seen id/class, plus earlier candidates that did not match yet.
function takeCandidates() {
    for ( const hash of run.pendingHashes ) {
        const list = run.selectorMap.get(hash);
        if ( list === undefined ) { continue; }
        run.selectorMap.delete(hash);
        for ( const selector of list ) {
            if ( run.exceptions.has(selector) === false ) { run.candidates.add(selector); }
        }
    }
    run.pendingHashes.clear();
}

function newMatches() {
    const found = [];
    for ( const selector of run.candidates ) {
        if ( matches(selector) ) { run.candidates.delete(selector); found.push(selector); }
    }
    // Unkeyed selectors: one combined query per chunk first, each one only inside a chunk that matched something.
    for ( let i = 0; i < run.unkeyed.length; i += UNKEYED_CHUNK ) {
        const chunk = run.unkeyed.slice(i, i + UNKEYED_CHUNK);
        let any = true;
        try { any = document.querySelector(chunk.join(',')) !== null; } catch { any = true; }   // one invalid: test each
        if ( any === false ) { continue; }
        for ( const selector of chunk ) {
            if ( matches(selector) ) { found.push(selector); }
        }
    }
    if ( found.length !== 0 ) {
        const hit = new Set(found);
        run.unkeyed = run.unkeyed.filter(s => hit.has(s) === false);
    }
    return found;
}

function hide(selectors) {
    for ( const selector of selectors ) {
        run.matched.add(selector);
        run.hiddenCount += document.querySelectorAll(selector).length;
    }
    const css = `${selectors.join(',\n')}${HIDE_DECLARATION}`;
    run.insertedCss.push(css);
    self.cssAPI.insert(css);
}

// (11.3.10) The site's cookie deny hide rules: one CSS rule per selector (one bad selector cannot void the others),
// through the same insert and Undo list as the ad leftovers.
function countMatches(selector) {
    try { return document.querySelectorAll(selector).length; } catch { return 0; }   // benign: an invalid selector hides nothing
}
function countCookieHidden() {
    run.cookieHiddenCount = run.cookieSelectors.reduce((n, sel) => n + countMatches(sel), 0);
}
function hideCookieBanner() {
    if ( run.cookieSelectors.length === 0 ) { return; }
    const css = run.cookieSelectors.map(sel => `${sel}${HIDE_DECLARATION}`).join('\n');
    run.insertedCss.push(css);
    self.cssAPI.insert(css);
    countCookieHidden();
}
// (11.3.10) The page's loaded scripts, for the known cookie-banner loaders Apply turns into blocks.
function loadedScriptUrls() {
    try {
        return performance.getEntriesByType('resource')
            .filter(e => e.initiatorType === RESOURCE_SCRIPT_TYPE && typeof e.name === 'string')
            .map(e => e.name).slice(0, RESOURCE_URLS_MAX);
    } catch {
        return [];   // benign: no timeline, no blocks — the hide rules are still saved
    }
}

function survey() {
    if ( run.phase === PHASES.STOPPED ) { return; }
    // (11.0.2) The extension was reloaded or updated under this page: end the run cleanly instead of failing on the
    // next hide (that failure was the uncaught "Extension context invalidated." seen on chrome://extensions).
    if ( isExtensionGone() ) { stopRun(STOP_REASONS.GONE); return; }
    const deadline = performance.now() + SURVEY_TIME_SLICE_MS;
    const nodes = [];
    for (;;) {
        nextNodes(nodes);
        if ( nodes.length === 0 ) { break; }
        for ( const node of nodes ) { hashesFromNode(node); }
        nodes.length = 0;
        if ( performance.now() >= deadline ) { scheduleSurvey(); break; }   // more left: continue next tick
    }
    run.surveyCount += 1;
    takeCandidates();
    const found = newMatches();
    if ( found.length === 0 ) {
        run.missCount += 1;
        if ( run.surveyCount >= MISS_STOP_MIN_SURVEYS && run.missCount / run.surveyCount >= MISS_STOP_RATIO ) {
            stopRun(STOP_REASONS.NOTHING);
        }
    } else {
        hide(found);
    }
    schedulePlaceholderPass();
    if ( run.phase === PHASES.SCANNING ) { run.phase = PHASES.WATCHING; }
    renderPanel();
}

/******************************************************************************/
// (11.2.0, owner's reports 2026-11-29: volkskrant.nl, edition.cnn.com) Empty ad placeholders — the space a site keeps
// for an ad after the ad itself is hidden. A box qualifies when it:
//   - is rendered and at least PLACEHOLDER_MIN_WIDTH_PX x PLACEHOLDER_MIN_HEIGHT_PX, at most PLACEHOLDER_MAX_HEIGHT_PX
//     tall, and not a landmark (PLACEHOLDER_NEVER_TAGS);
//   - shows nothing: no rendered content element (PLACEHOLDER_CONTENT_TAGS), no link, no text and no CSS ::before /
//     ::after content other than an ad label (AD_PLACEHOLDER_LABELS), at most PLACEHOLDER_MAX_DESCENDANTS elements;
//   - has an ad signal on its SPINE — the box itself and, while an element has exactly one child element, that child:
//     an AD_PLACEHOLDER_WORDS token in id / class / data-*, or an ad label as CSS content. Never from a child among
//     siblings: a lazily loaded section (CNN's headline "stack": an empty ad slot beside headlines not rendered yet) is
//     no ad space although it is empty for a moment.
// (11.3.0, owner's request) Also a SPONSORED box with content: same size limits and never-tags, its own id / class /
// data-* carries a SPONSORED_BOX_WORDS word (sponsor, sponsored, promoted, advertorial …), at most
// PLACEHOLDER_MAX_DESCENDANTS elements and SPONSORED_BOX_MAX_TEXT characters of text (isSponsoredBox()).
// The outermost such box is hidden (one CSS rule on a marker attribute, released by Undo). A box whose ad word is its
// own (or its direct child's) id / class / data-* also gets a selector Apply can keep for the site. (11.2.1) Any other
// box with a readable class gets a re-checked rule instead (js/data/ad-cleaner.js buildCheckedPlaceholderRule()).

function adWordTokens(text) {
    return String(text).replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
}
function hasAdWord(text, words = AD_PLACEHOLDER_WORDS) { return adWordTokens(text).some(t => words.includes(t)); }
function isAdLabel(text) {
    const t = String(text).replace(/^["']|["']$/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
    return t === '' || AD_PLACEHOLDER_LABELS.includes(t);
}
function pseudoText(el, pseudo) {
    const c = getComputedStyle(el, pseudo).content;
    return c === 'none' || c === 'normal' || c === '' ? '' : c;
}
function isRendered(el) { return el.getClientRects().length !== 0; }

// The ad word of an element's own id / class / data-* (name or value), as a keepable selector part — or null.
// (11.3.0) `words`: AD_PLACEHOLDER_WORDS (default) or the strong SPONSORED_BOX_WORDS.
function adWordSelectorPart(el, words = AD_PLACEHOLDER_WORDS) {
    const tag = el.tagName.toLowerCase();
    if ( el.id && hasAdWord(el.id, words) && /^-?[A-Za-z_][\w-]*$/.test(el.id) ) { return `#${el.id}`; }
    for ( const cls of el.classList ) {
        if ( hasAdWord(cls, words) && /^-?[A-Za-z_][\w-]*$/.test(cls) ) { return `${tag}.${cls}`; }
    }
    for ( const attr of el.attributes ) {
        if ( attr.name.startsWith('data-') === false || /^data-[a-z0-9-]+$/.test(attr.name) === false ) { continue; }
        if ( attr.name === PLACEHOLDER_MARK_ATTR ) { continue; }   // our own marker is no signal of the site's
        if ( hasAdWord(attr.name, words) ) { return `${tag}[${attr.name}]`; }
        if ( hasAdWord(attr.value, words) && /^[\w -]{1,64}$/.test(attr.value) ) { return `${tag}[${attr.name}="${attr.value}"]`; }
    }
    return null;
}

// (11.3.0, owner's request) A sponsored box: its OWN id / class / data-* carries a SPONSORED_BOX_WORDS word; content is
// allowed (image, link), but few elements and little text — a real story or a sponsor list is longer. Size limits and
// the never-tags are checked by the caller (isPlaceholderBox).
function isSponsoredBox(el) {
    if ( SPONSORED_BOX_TAGS.has(el.tagName) === false ) { return false; }
    if ( adWordSelectorPart(el, SPONSORED_BOX_WORDS) === null ) { return false; }
    if ( el.getElementsByTagName('*').length > PLACEHOLDER_MAX_DESCENDANTS ) { return false; }
    return el.textContent.replace(/\s+/g, ' ').trim().length <= SPONSORED_BOX_MAX_TEXT;
}
function hasAdSignal(el) {
    if ( adWordSelectorPart(el) !== null ) { return true; }
    return PLACEHOLDER_PSEUDOS.some(p => { const t = pseudoText(el, p); return t !== '' && isAdLabel(t); });
}

// The ad signal on the box's spine (see the section comment).
function hasSpineAdSignal(box) {
    for ( let el = box; el !== null; el = el.childElementCount === 1 ? el.firstElementChild : null ) {
        if ( hasAdSignal(el) ) { return true; }
    }
    return false;
}

// Shows nothing but ad labels? Also reports whether the box carries an ad signal.
function emptyBoxInfo(box) {
    const inside = box.querySelectorAll('*');
    if ( inside.length > PLACEHOLDER_MAX_DESCENDANTS ) { return null; }
    for ( const node of box.childNodes ) {
        if ( node.nodeType === 3 && isAdLabel(node.textContent) === false ) { return null; }
    }
    for ( const p of PLACEHOLDER_PSEUDOS ) { if ( isAdLabel(pseudoText(box, p)) === false ) { return null; } }
    for ( const el of inside ) {
        if ( isRendered(el) === false ) { continue; }
        if ( PLACEHOLDER_CONTENT_TAGS.has(el.tagName) || (el.tagName === 'A' && el.textContent.trim() !== '') ) { return null; }
        for ( const node of el.childNodes ) {
            if ( node.nodeType === 3 && isAdLabel(node.textContent) === false ) { return null; }
        }
        for ( const p of PLACEHOLDER_PSEUDOS ) { if ( isAdLabel(pseudoText(el, p)) === false ) { return null; } }
    }
    return { signal: hasSpineAdSignal(box) };
}
function isPlaceholderBox(el) {
    if ( PLACEHOLDER_NEVER_TAGS.has(el.tagName) || PLACEHOLDER_CONTENT_TAGS.has(el.tagName) ) { return false; }   // a frame or picture is content
    if ( el.hasAttribute(PLACEHOLDER_MARK_ATTR) ) { return false; }
    if ( run.panel !== null && el.contains(run.panel.host) ) { return false; }
    const r = el.getBoundingClientRect();
    if ( r.width < PLACEHOLDER_MIN_WIDTH_PX || r.height < PLACEHOLDER_MIN_HEIGHT_PX || r.height > PLACEHOLDER_MAX_HEIGHT_PX ) { return false; }
    const info = emptyBoxInfo(el);
    if ( info !== null && info.signal ) { return true; }
    return isSponsoredBox(el);   // (11.3.0) a sponsored box with content
}
// (11.2.1) Where the box's ad label is — the place the saved rule checks again on later visits — or null.
function labelPlaceOf(box) {
    if ( isAdLabelContent(pseudoText(box, '::before')) ) { return CHECKED_LABEL_PLACES.BOX_BEFORE; }
    if ( isAdLabelContent(pseudoText(box, '::after')) ) { return CHECKED_LABEL_PLACES.BOX_AFTER; }
    for ( const el of box.querySelectorAll('*') ) {
        if ( isAdLabelContent(pseudoText(el, '::before')) ) { return CHECKED_LABEL_PLACES.INSIDE_BEFORE; }
        if ( isAdLabelContent(pseudoText(el, '::after')) ) { return CHECKED_LABEL_PLACES.INSIDE_AFTER; }
    }
    const text = box.textContent.replace(/\s+/g, ' ').trim();
    return text !== '' && isAdLabel(text) ? CHECKED_LABEL_PLACES.TEXT : null;
}
function isAdLabelContent(content) { return content !== '' && isAdLabel(content); }
// (11.2.1) A box without an ad-word selector: its first readable class, for a rule the service worker builds and that
// re-checks the box on every visit — or null (then it stays hidden for this visit only).
function checkedPlaceholderOf(box) {
    const tag = box.tagName.toLowerCase();
    if ( CHECKED_PLACEHOLDER_TAGS.includes(tag) === false ) { return null; }
    const cls = [ ...box.classList ].find(isReadableClassName);
    const place = labelPlaceOf(box);
    return cls === undefined || place === null ? null : { tag, cls, place };
}

// A keepable selector: the box's own ad word, else its only child's (as `tag:has(> …)`), else none.
function placeholderSelector(box) {
    const own = adWordSelectorPart(box);
    if ( own !== null ) { return own; }
    if ( box.childElementCount !== 1 ) { return null; }
    const part = adWordSelectorPart(box.firstElementChild);
    return part !== null ? `${box.tagName.toLowerCase()}:has(> ${part})` : null;
}

function placeholderPass() {
    run.placeholderTimer = undefined;
    if ( run.phase === PHASES.STOPPED || document.body === null ) { return; }
    const found = [];
    const all = document.body.getElementsByTagName('*');
    const limit = Math.min(all.length, PLACEHOLDER_MAX_SCAN);
    for ( let i = 0; i < limit; i++ ) {
        const el = all[i];
        if ( found.some(f => f.contains(el)) ) { continue; }   // inside a box already found: the outer one counts
        if ( isPlaceholderBox(el) ) { found.push(el); }
    }
    if ( found.length === 0 ) { return; }
    for ( const box of found ) {
        box.setAttribute(PLACEHOLDER_MARK_ATTR, '');
        run.placeholders.add(box);
        const selector = placeholderSelector(box);
        if ( selector !== null ) { run.placeholderSelectors.add(selector); continue; }
        const checked = checkedPlaceholderOf(box);   // (11.2.1)
        if ( checked !== null ) { run.checkedPlaceholders.set(`${checked.tag}.${checked.cls}|${checked.place}`, checked); }
        else { run.unsavedPlaceholderCount += 1; }
    }
    run.hiddenCount += found.length;
    if ( run.placeholderCssInserted === false ) {
        run.placeholderCssInserted = true;
        run.insertedCss.push(PLACEHOLDER_HIDE_CSS);
        self.cssAPI.insert(PLACEHOLDER_HIDE_CSS);
    }
    renderPanel();
}
function schedulePlaceholderPass() {
    if ( run.placeholderTimer !== undefined || run.phase === PHASES.STOPPED ) { return; }
    run.placeholderTimer = self.setTimeout(placeholderPass, PLACEHOLDER_DELAY_MS);
}
// Undo / release: the markers go with the CSS rule.
function releasePlaceholders() {
    for ( const box of run.placeholders ) { box.removeAttribute(PLACEHOLDER_MARK_ATTR); }
    run.placeholders.clear();
    run.placeholderSelectors.clear();
    run.checkedPlaceholders.clear();
    run.unsavedPlaceholderCount = 0;
    run.placeholderCssInserted = false;
}

function scheduleSurvey() {
    if ( run.processTimer !== undefined || run.phase === PHASES.STOPPED ) { return; }
    run.processTimer = self.setTimeout(( ) => {
        run.processTimer = undefined;
        survey();
    }, PROCESS_DELAY_MS);
}

function onMutations(mutations) {
    for ( const mutation of mutations ) {
        if ( mutation.type === 'childList' ) {
            for ( const added of mutation.addedNodes ) {
                if ( added.nodeType !== 1 || added.parentElement === null ) { continue; }
                if ( run.panel !== null && added === run.panel.host ) { continue; }   // our own panel
                run.pendingNodes.push(added);
            }
        } else {
            hashesFromNode(mutation.target);
        }
    }
    run.lastDomChange = Date.now();
    scheduleSurvey();
}

function checkIdle() {
    run.idleTimer = undefined;
    if ( run.phase === PHASES.STOPPED ) { return; }
    if ( Date.now() - run.lastDomChange >= IDLE_STOP_MS ) { stopRun(STOP_REASONS.IDLE); return; }
    run.idleTimer = self.setTimeout(checkIdle, IDLE_CHECK_MS);
}

/******************************************************************************/
// The one end path. Safe to call more than once (the second call does nothing).

function stopRun(reason) {
    if ( run.phase === PHASES.STOPPED ) { return; }
    run.phase = PHASES.STOPPED;
    run.stopReason = reason;
    for ( const key of [ 'processTimer', 'idleTimer', 'maxTimer', 'placeholderTimer' ] ) {
        if ( run[key] !== undefined ) { self.clearTimeout(run[key]); run[key] = undefined; }
    }
    if ( run.observer !== null ) {
        run.observer.disconnect();
        run.observer.takeRecords();
        run.observer = null;
    }
    // release the matching data; the results (matched, insertedCss) stay for Undo / Keep
    run.selectorMap.clear();
    run.unkeyed = [];
    run.candidates.clear();
    run.exceptions.clear();
    run.seenHashes.clear();
    run.pendingHashes.clear();
    run.pendingNodes.length = 0;
    run.pendingNodeSet.clear();
    console.info(`${LOG_PREFIX} stopped (${reason}) — ${run.matched.size} selectors matched, ` +
        `${run.hiddenCount} elements hidden, ${run.surveyCount} surveys, ${Date.now() - run.startedAt} ms`);
    countCookieHidden();   // (11.3.10) a banner that arrived during the run is counted too
    renderPanel();
}

function undoHiding() {
    for ( const css of run.insertedCss ) {
        sendToExtension({ what: 'removeCSS', css }).catch(reason => {
            console.warn(`${LOG_PREFIX} could not show hidden elements again:`, reason);
        });
    }
    run.insertedCss.length = 0;
    releasePlaceholders();   // (11.2.0)
}

// Release everything: the run, its panel, and this page's pointer to it.
function finish() {
    stopRun(run.stopReason ?? STOP_REASONS.USER);
    closePanel();
    run.matched.clear();
    run.placeholderSelectors.clear();   // (11.2.0) the markers stay while the page keeps the hidden boxes (no Undo)
    run.checkedPlaceholders.clear();    // (11.2.1)
    run.placeholders.clear();
    run.cookieSelectors = [];           // (11.3.10) RELEASE
    if ( self[RUN_GLOBAL] === instance ) { self[RUN_GLOBAL] = undefined; }
}

/******************************************************************************/
// Panel — same host shape and colours as js/scripting/start-notice.js (proven in both modes; STYLE_GUIDE_*.md).

function listen(target, type, fn, opts) {
    target.addEventListener(type, fn, opts);
    run.panel.listeners.push([ target, type, fn, opts ]);
}

function buildPanel() {
    const host = document.createElement('div');
    host.setAttribute('popover', 'manual');
    host.style.cssText = `all:initial;position:fixed;top:${PANEL_TOP_PX}px;left:50%;` +
        `transform:translateX(-50%);z-index:${PANEL_Z_INDEX};`;
    const root = host.attachShadow({ mode: 'closed' });
    root.innerHTML = `
        <style>
            :host { all: initial; }
            .panel {
                --surface-1: 240 240 242;
                --border-1:  184 184 192;
                --ink-1:     32 18 58;
                background: rgb(var(--surface-1));
                border: 1px solid rgb(var(--border-1));
                border-radius: 8px;
                box-shadow: 0 4px 16px rgb(0 0 0 / 25%);
                box-sizing: border-box;
                color: rgb(var(--ink-1));
                font: 15px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
                max-width: ${PANEL_MAX_WIDTH_PX}px;
                padding: 12px 16px;
                width: max-content;
            }
            .title { font-weight: 600; }
            .row { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; }
            button {
                background: transparent;
                border: 1px solid rgb(var(--border-1));
                border-radius: 6px;
                color: rgb(var(--ink-1));
                cursor: pointer;
                font: inherit;
                padding: 4px 12px;
            }
            button:disabled { cursor: default; opacity: 0.45; }
            .cookie[hidden] { display: none; }
            @media (prefers-color-scheme: dark) {
                .panel {
                    --surface-1: 27 27 35;
                    --border-1:  81 81 98;
                    --ink-1:     226 226 229;
                }
            }
        </style>
        <div class="panel" role="status">
            <div class="title"></div>
            <div class="cookie" hidden></div>
            <div class="message"></div>
            <div class="status"></div>
            <div class="row">
                <button type="button" data-action="apply">Apply</button>
                <button type="button" data-action="undo">Undo</button>
                <button type="button" data-action="close">Close</button>
            </div>
        </div>
    `;
    root.querySelector('.title').textContent = AD_CLEANER_NAME;
    run.panel = { host, root, listeners: [], done: false };
    listen(root.querySelector('.row'), 'click', onPanelClick);
    document.documentElement.appendChild(host);
    try { host.showPopover(); } catch { /* fallback: plain fixed element */ }
}

function setText(selector, text) {
    const el = run.panel.root.querySelector(selector);
    if ( el !== null ) { el.textContent = text; }
}

// (11.2.1) Every button is always shown; one with nothing to do is disabled.
function enableButton(action, enabled) {
    const el = run.panel.root.querySelector(`button[data-action="${action}"]`);
    if ( el !== null ) { el.disabled = enabled === false; }
}

// (11.1.8) The cookie line is shown once a deny hide rule matched (11.3.10); it stays on every later render.
function renderCookieLine() {
    const el = run.panel.root.querySelector('.cookie');
    if ( el === null ) { return; }
    const text = run.cookieHiddenCount > 0 ? COOKIE_TEXT.hidden : COOKIE_TEXT.none;
    el.textContent = text;
    el.hidden = text === '';
}

function renderPanel() {
    if ( run.panel === null || run.panel.done ) { return; }
    renderCookieLine();
    const n = run.hiddenCount;
    setText('.message', n === 0 ? 'No ad leftovers found.' : `Found ${n} ad leftover${n === 1 ? '' : 's'}.`);
    const stopped = run.phase === PHASES.STOPPED;
    setText('.status', stopped ? (STATUS_TEXT[run.stopReason] ?? '') : STATUS_TEXT.watching);
    enableButton('apply', n !== 0 || run.cookieSelectors.length !== 0);   // (11.3.10) the cookie rules alone can be saved
    enableButton('undo', run.insertedCss.length !== 0);
    enableButton('close', true);
}

// A final message with only Close enabled (after Apply, or when the cleaner cannot run here).
function renderDone(message) {
    if ( run.panel === null ) { return; }
    run.panel.done = true;
    renderCookieLine();
    setText('.message', message);
    setText('.status', '');
    enableButton('apply', false);
    enableButton('undo', false);
    enableButton('close', true);
}

function closePanel() {
    if ( run.panel === null ) { return; }
    for ( const [ target, type, fn, opts ] of run.panel.listeners ) { target.removeEventListener(type, fn, opts); }
    try { run.panel.host.hidePopover(); } catch { /* not shown as a popover, or already hidden */ }
    run.panel.host.remove();
    run.panel = null;
}

// (11.2.1) Apply. Saves what CAN be saved: list matches and the ad spaces the site names as such. An empty box without
// an ad name of its own (the owner's report: "Found 8", no save button) cannot be found again on a later visit, so it
// stays hidden for this visit only — and the panel says so instead of offering no way to save.
const APPLY_TEXT = Object.freeze({
    all:     'Applied: removed on this site from now on. The page reloads.',
    partly:  n => `Applied: saved for this site. ${n} of them have no name to save them by and stay hidden for this visit only. The page reloads.`,
    none:    'These have no name to save them by: hidden for this visit only.',
    failed:  'Could not save this for this site.',
});
async function applyForSite() {
    const selectors = [ ...run.matched ];
    const placeholders = [ ...run.placeholderSelectors ];   // (11.2.0) checked by the background (isAdPlaceholderSelector)
    const checked = [ ...run.checkedPlaceholders.values() ];   // (11.2.1) the background builds the re-checked rules
    const unsaved = run.unsavedPlaceholderCount;
    const cookieSelectors = [ ...run.cookieSelectors ];   // (11.3.10)
    stopRun(STOP_REASONS.KEPT);
    if ( selectors.length === 0 && placeholders.length === 0 && checked.length === 0 && cookieSelectors.length === 0 ) {
        renderDone(APPLY_TEXT.none);
        return;
    }
    let response;
    try {
        response = await sendToExtension({ what: MSG_KEEP, selectors, placeholders, checked, cookieSelectors,
            resourceUrls: loadedScriptUrls() });
    } catch (reason) {
        console.warn(`${LOG_PREFIX} apply failed:`, reason);
    }
    if ( response?.ok !== true ) { renderDone(APPLY_TEXT.failed); return; }
    renderDone(unsaved === 0 ? APPLY_TEXT.all : APPLY_TEXT.partly(unsaved));
}

function onPanelClick(ev) {
    if ( ev.isTrusted !== true ) { return; }   // the page cannot press these buttons
    const action = ev.target instanceof Element ? ev.target.closest('button')?.dataset.action : undefined;
    switch ( action ) {
    case 'apply': applyForSite(); break;
    case 'undo': stopRun(STOP_REASONS.UNDO); undoHiding(); finish(); break;
    case 'close': stopRun(STOP_REASONS.USER); finish(); break;
    default: break;
    }
}

function onPageHide() {
    stopRun(STOP_REASONS.LEFT);
    finish();
}

/******************************************************************************/
// Start

const instance = Object.freeze({
    // called by a newer launch in the same page: end this run and undo its hiding (the new run hides them again)
    replace() { stopRun(STOP_REASONS.RESTARTED); undoHiding(); finish(); },
});

function isValidData(d) {
    return d !== null && typeof d === 'object' && d.hashes !== null && typeof d.hashes === 'object'
        && Array.isArray(d.unkeyed) && Array.isArray(d.exceptions);
}

function start() {
    self[RUN_GLOBAL] = instance;
    // (11.1.8) Read before any early end, so even "not used on this website" still hides the cookie banner (11.3.10).
    // (11.3.10) The cookie deny hide rules: only strings, capped (the service worker sent them; still checked here).
    run.cookieSelectors = Array.isArray(data?.cookieSelectors)
        ? data.cookieSelectors.filter(sel => typeof sel === 'string' && sel !== '').slice(0, COOKIE_SELECTORS_MAX)
        : [];
    buildPanel();
    listen(self, 'pagehide', onPageHide);
    if ( isValidData(data) === false || self.cssAPI === undefined || document.documentElement === null ) {
        stopRun(STOP_REASONS.NO_DATA);
        renderDone('Could not run here.');
        return;
    }
    hideCookieBanner();   // (11.3.10) also on a site where generic hiding is exempt: these are the site's own rules
    if ( data.exempt === true ) {
        stopRun(STOP_REASONS.EXEMPT);
        renderDone('Not used on this website: it is known to break it.');
        return;
    }
    for ( const [ hash, list ] of Object.entries(data.hashes) ) {
        if ( Array.isArray(list) ) { run.selectorMap.set(Number(hash), list); }
    }
    run.unkeyed = data.unkeyed.filter(s => typeof s === 'string' && data.exceptions.includes(s) === false);
    for ( const s of data.exceptions ) { run.exceptions.add(s); }
    run.observer = new MutationObserver(onMutations);
    run.observer.observe(document, { attributeFilter: [ 'class', 'id' ], attributes: true, childList: true, subtree: true });
    run.idleTimer = self.setTimeout(checkIdle, IDLE_CHECK_MS);
    run.maxTimer = self.setTimeout(( ) => { run.maxTimer = undefined; stopRun(STOP_REASONS.TIME); }, MAX_RUN_MS);
    run.pendingNodes.push(document.documentElement);
    survey();
}

start();

/******************************************************************************/

})();

void 0;
