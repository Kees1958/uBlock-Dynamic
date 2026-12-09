// ── ad-cleaner.js ────────────────────────────────────────────────────────────
// (11.0.0, owner's design 2026-11-19) "Ad leftover cleaner" — the ONE place for its file names, limits, the selector
// hash and the exception lookup, shared by the build (tools/build/ad-cleaner-sources.mjs), the service worker
// (js/workflow/ad-cleaner-routes.js) and the tests. On demand only: nothing runs until the person starts it from the
// popup or the right-click menu, and then only in that tab's top frame.
//   Data: generic element hiding from EasyList (easylist_general_hide.txt) and AdGuard Base (general_elemhide.txt,
//   banner_sizes.txt), minus both lists' exceptions (easylist_allowlist_general_hide.txt, AdGuard's allowlist.txt),
//   built into AD_CLEANER_DATA_FILE (tools/build/ad-cleaner-sources.mjs):
//     { version, hashes: { "<hash>": [ selector, ... ] },   — selectors that start with an id or class, by that token
//       unkeyed: [ selector, ... ],                         — the rest (attribute / tag selectors), tested directly
//       exceptions: { "<hostname>": [ selector, ... ] },    — per-site exceptions (only listed selectors)
//       exemptSites: [ hostname, ... ],                     — sites where generic hiding is known to break them:
//                                                             the cleaner does not run there (and their subdomains)
//       counts: { ... } }                                   — build report
//   Page script: js/scripting/ad-cleaner.js (the former uBOL css-generic.js, repurposed) — keeps its own copy of
//   adCleanerHash() (a content script cannot import), proven equal by tools/test-ad-cleaner.mjs.
//
// Public interface:
//   AD_CLEANER_DATA_FILE, AD_CLEANER_DATA_VERSION, AD_CLEANER_SCRIPT_FILES, AD_CLEANER_DATA_GLOBAL, AD_CLEANER_KEEP_MAX,
//   AD_CLEANER_HASH_TYPES
//   adCleanerHash(type, token)          — 16-bit hash of an id/class token (type = AD_CLEANER_HASH_TYPES.*)
//   adCleanerKeyOf(selector)            — { type, token } of a selector's leading id/class, or null (unkeyed)
//   adCleanerExceptionsFor(host, map)   — the exception selectors for a hostname and its parent domains
//   isAdCleanerSiteExempt(host, list)   — the hostname or a parent domain is on the whole-site exception list
//   isAdCleanerData(data)               — shape check of a parsed data file
//   AD_PLACEHOLDER_WORDS, AD_PLACEHOLDER_LABELS — (11.2.0) the empty-ad-placeholder heuristic's words (MIRRORED in the
//                                         page script, proven equal by tools/test-ad-cleaner.mjs)
//   isAdPlaceholderSelector(selector)   — (11.2.0) a selector the page script may ask to keep for an empty placeholder
//   CHECKED_PLACEHOLDER_TAGS, CHECKED_LABEL_PLACES — (11.2.1) re-checked placeholders: allowed box tags, label places
//   isReadableClassName(cls)            — (11.2.1) a class a person could have written (not a generated hash class);
//                                         MIRRORED in the page script, proven equal by tools/test-ad-cleaner.mjs
//   isCheckedPlaceholderRequest(req)    — (11.2.1) shape check of the page script's { tag, cls, place } report
//   buildCheckedPlaceholderRule(req)    — (11.2.1) the compiled procedural rule that hides that box only while it
//                                         is still empty and still labelled as an ad (null for a refused request)
//
// Pure data + pure functions: nothing to initialise, clear or release.
// ─────────────────────────────────────────────────────────────────────────────

// The built data file (extension-relative; written by the build, read by the service worker on each launch/keep).
export const AD_CLEANER_DATA_FILE = 'rulesets/ad-cleaner.json';
// Bumped when the data file's shape changes; the service worker refuses another version.
// 2 (11.0.0, owner 2026-11-19): exemptSites added with AdGuard's lists and exceptions.
export const AD_CLEANER_DATA_VERSION = 2;
// Injected, in this order, into the tab's top frame (ISOLATED world) after the data global is set.
export const AD_CLEANER_SCRIPT_FILES = Object.freeze([ '/js/scripting/css-api.js', '/js/scripting/ad-cleaner.js' ]);
// Page global the launch sets and the page script reads and deletes at once (isolated world: the page cannot see it).
export const AD_CLEANER_DATA_GLOBAL = '__usd_ad_cleaner_data_7c41e2';
// Most selectors one Apply (was "Remove them") may save (a busy page matches tens; the cap stops a runaway message).
export const AD_CLEANER_KEEP_MAX = 500;
// Hash "type" seeds: '#' for ids, '.' for classes (the same seeds uBOL's generic cosmetic filter used).
export const AD_CLEANER_HASH_TYPES = Object.freeze({ ID: 0x23, CLASS: 0x2E });

// djb2 variant over at most 8 sampled characters, 16 bits — from uBOL css-generic.js (hashFromStr). A collision only
// makes a selector a candidate; the page script then checks it really matches, so collisions cost time, never hide
// anything wrong. MIRRORED in js/scripting/ad-cleaner.js.
export function adCleanerHash(type, s) {
    const len = s.length;
    const step = len + 7 >>> 3;
    let hash = (type << 5) + type ^ len;
    for ( let i = 0; i < len; i += step ) {
        hash = (hash << 5) + hash ^ s.charCodeAt(i);
    }
    return hash & 0xFFFF;
}

// A selector that starts with `#token` or `.token` can only match when an element with that id/class exists, so it is
// indexed by that token. A token with a CSS escape is left unkeyed (its page spelling differs from the selector text).
const LEADING_TOKEN_RE = /^([#.])([\w-]+)(?![\w\\-])/;
export function adCleanerKeyOf(selector) {
    const m = LEADING_TOKEN_RE.exec(selector);
    if ( m === null ) { return null; }
    return { type: m[1] === '#' ? AD_CLEANER_HASH_TYPES.ID : AD_CLEANER_HASH_TYPES.CLASS, token: m[2] };
}

// EasyList exceptions name a site and apply to its subdomains too (example.com covers www.example.com).
export function adCleanerExceptionsFor(hostname, exceptions) {
    const out = [];
    if ( typeof hostname !== 'string' || exceptions === null || typeof exceptions !== 'object' ) { return out; }
    let h = hostname.toLowerCase();
    for (;;) {
        const list = Object.hasOwn(exceptions, h) ? exceptions[h] : undefined;
        if ( Array.isArray(list) ) { out.push(...list); }
        const dot = h.indexOf('.');
        if ( dot === -1 ) { break; }
        h = h.slice(dot + 1);
    }
    return out;
}

export function isAdCleanerSiteExempt(hostname, exemptSites) {
    if ( typeof hostname !== 'string' || Array.isArray(exemptSites) === false ) { return false; }
    let h = hostname.toLowerCase();
    for (;;) {
        if ( exemptSites.includes(h) ) { return true; }
        const dot = h.indexOf('.');
        if ( dot === -1 ) { return false; }
        h = h.slice(dot + 1);
    }
}

// ── (11.2.0, owner's reports 2026-11-29: volkskrant.nl, edition.cnn.com) Empty ad placeholders ─────────────────────
// After the list selectors have hidden the ads themselves, sites keep the space they reserved for them: CNN's
// div.ad-slot-header__wrapper (276 px tall, its ad slot hidden, only "Ad Feedback" text), Volkskrant's
// div.h1-container (120 px, its slot #h1 empty, "Advertentie" drawn by CSS). The page script finds such a box: it takes
// space, shows nothing but an ad label, and an ad word is in its own or a descendant's id / class / data-* — or an ad
// label is. Keeping one for the site saves a selector of one of the shapes below, built from that ad word, never from a
// generated class name.
// Whole tokens of id / class / data-* names and values (split at every non-letter-or-digit and at camelCase humps).
// (11.3.9, owner 2026-12-09) + adbanner(s), adslots, adcontainers: joined spellings; ad-slot / ad-banner match via 'ad'.
export const AD_PLACEHOLDER_WORDS = Object.freeze([
    'ad', 'ads', 'adv', 'advert', 'adverts', 'advertisement', 'advertising', 'advertentie', 'advertenties',
    'adslot', 'adunit', 'adcontainer', 'adwrapper', 'adbox', 'adspace', 'dfp', 'gpt', 'sponsor', 'sponsored',
    'adbanner', 'adbanners', 'adslots', 'adcontainers',
    'anzeige', 'werbung', 'reklame', 'reklama', 'publicite', 'publicidad', 'pubblicita',
    'sponsorship', 'promoted', 'advertorial', 'gesponsord', 'gesponsert',
]);
// Whole visible texts (text or CSS ::before/::after content, lower case, spaces collapsed) that only LABEL an ad space.
/** @public the one source the page script's copy mirrors — js/scripting/ad-cleaner.js cannot import; proven equal by tools/test-ad-cleaner.mjs */
export const AD_PLACEHOLDER_LABELS = Object.freeze([
    'ad', 'ads', 'advertisement', 'advertising', 'advertentie', 'advertenties', 'ad feedback', 'sponsored',
    'gesponsord', 'gesponsert', 'anzeige', 'werbung', 'publicité', 'publicidad', 'pubblicità', 'reklama', 'reklame',
    'annonse', 'annons', 'mainos', 'annonce', 'promoted', 'advertorial', 'sponsored content',
]);
// (11.3.0, owner's request — tech.ufdmedia.com aside.takeover-banner[data-sponsor-content]) Sponsored boxes: a box whose
// OWN id / class / data-* (name or value) carries one of these words is an ad even WITH content (image, link, short
// text), unlike the empty placeholders above. Only these strong words — "ad" / "ads" alone are too common for boxes with
// content (a page wrapper div[data-page-ads]). Plural "sponsors" is NOT a word here: a conference's sponsor list stays.
/** @public the one source the page script's copy mirrors — js/scripting/ad-cleaner.js cannot import; proven equal by tools/test-ad-cleaner.mjs */
export const SPONSORED_BOX_WORDS = Object.freeze([
    'sponsor', 'sponsored', 'sponsorship', 'promoted', 'advertorial', 'gesponsord', 'gesponsert',
]);
// The selector shapes a kept placeholder may have: `tag.class`, `#id`, `tag[data-x="v"]`, and the same three inside
// `tag:has(> …)` for a box whose ad signal sits on its direct child. Identifiers: CSS name characters only.
const PLACEHOLDER_IDENT = '-?[A-Za-z_][\\w-]*';
const PLACEHOLDER_INNER = `(?:[a-z][a-z0-9]*\\.${PLACEHOLDER_IDENT}|#${PLACEHOLDER_IDENT}|[a-z][a-z0-9]*\\[data-[a-z0-9-]+(?:="[\\w -]{1,64}")?\\])`;
const PLACEHOLDER_SELECTOR_RE = new RegExp(`^(?:${PLACEHOLDER_INNER}|[a-z][a-z0-9]*:has\\(> ${PLACEHOLDER_INNER}\\))$`);
const PLACEHOLDER_SELECTOR_MAX_LEN = 160;
function adWordTokens(text) {
    return String(text).replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
}
export function isAdPlaceholderSelector(selector) {
    if ( typeof selector !== 'string' || selector.length > PLACEHOLDER_SELECTOR_MAX_LEN ) { return false; }
    if ( PLACEHOLDER_SELECTOR_RE.test(selector) === false ) { return false; }
    // The ad word must be in the selector itself — the reason it may be kept.
    return adWordTokens(selector).some(t => AD_PLACEHOLDER_WORDS.includes(t));
}

export function isAdCleanerData(data) {
    return data !== null && typeof data === 'object'
        && data.version === AD_CLEANER_DATA_VERSION
        && data.hashes !== null && typeof data.hashes === 'object'
        && Array.isArray(data.unkeyed)
        && data.exceptions !== null && typeof data.exceptions === 'object'
        && Array.isArray(data.exemptSites);
}

// ── (11.2.1, owner's decision 2026-11-30) Re-checked placeholders ─────────────────────────────────────────────────────
// A box with no ad word in its own name (Volkskrant: div.h1-container > div#h1, "Advertentie" drawn by CSS ::before)
// used to be hidden for that page view only. Apply now saves it for the site through its READABLE class, as a procedural
// rule that repeats the page script's test on every visit (js/scripting/css-procedural-api.js re-runs it on every page
// change and shows the box again when it no longer matches):
//   - no content element inside (CHECKED_CONTENT_SELECTOR) — a picture, frame, link or form field means real content;
//   - no text other than an ad label (`:not(:has-text(/…/))`);
//   - and still labelled as an ad, where the page script found the label (CHECKED_LABEL_PLACES).
// The page script reports only { tag, cls, place }; the service worker builds the rule here — a page never sends a rule.
export const CHECKED_PLACEHOLDER_TAGS = Object.freeze([ 'div', 'section', 'aside', 'span', 'li', 'figure' ]);
export const CHECKED_LABEL_PLACES = Object.freeze({
    BOX_BEFORE:    'box-before',      // the box's own ::before content is an ad label
    BOX_AFTER:     'box-after',       // ...its own ::after
    INSIDE_BEFORE: 'inside-before',   // an element inside the box (Volkskrant's #h1) has it as ::before
    INSIDE_AFTER:  'inside-after',    // ...as ::after
    TEXT:          'text',            // the box's whole text is an ad label
});
// MIRROR of the page script's PLACEHOLDER_CONTENT_TAGS (lower case) plus links: any of these inside = real content.
const CHECKED_CONTENT_SELECTOR = 'img, picture, video, audio, iframe, canvas, svg, object, embed, input, select, textarea, button, a';
// Readable class: lower case, starts with a letter, words joined by - or _ (h1-container, top-banner__box). A generated
// class (Volkskrant's _1jlvvjg0, emotion's css-1x2y3z, styled-components' sc-AbCdE) fails: leading underscore, upper
// case, or a word of READABLE_HASH_WORD_MIN_LEN+ characters with a digit in it (styled-jsx's jsx-3456789 too).
const READABLE_CLASS_RE = /^[a-z][a-z0-9]*(?:(?:-|_|--|__)[a-z0-9]+)*$/;
const READABLE_CLASS_MAX_LEN = 48;
const READABLE_HASH_WORD_MIN_LEN = 4;
export function isReadableClassName(cls) {
    if ( typeof cls !== 'string' || cls.length > READABLE_CLASS_MAX_LEN || READABLE_CLASS_RE.test(cls) === false ) { return false; }
    return cls.split(/[-_]+/).every(w => w.length < READABLE_HASH_WORD_MIN_LEN || /\d/.test(w) === false);
}
export function isCheckedPlaceholderRequest(req) {
    return req !== null && typeof req === 'object'
        && CHECKED_PLACEHOLDER_TAGS.includes(req.tag)
        && isReadableClassName(req.cls)
        && Object.values(CHECKED_LABEL_PLACES).includes(req.place);
}
function regexEscape(s) { return s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&'); }
const LABEL_ALTERNATION = AD_PLACEHOLDER_LABELS.map(regexEscape).join('|');
// Text of the box that is NOT (nothing or one ad label): matching it means real text, so the rule must not hide.
const NON_LABEL_TEXT_RE = `/^(?!\\s*(?:${LABEL_ALTERNATION})?\\s*$)/i`;
// The whole text is one ad label.
const LABEL_TEXT_RE = `/^\\s*(?:${LABEL_ALTERNATION})\\s*$/i`;
// CSS content is reported with its quotes: "Advertentie".
const LABEL_CONTENT_RE = [ `^"(?:${LABEL_ALTERNATION})"$`, 'i' ];
const LABEL_CONTENT_RAW = `/^"(?:${LABEL_ALTERNATION})"$/i`;

// The compiled form is what js/core/ext-selector-compiler.js produces for `raw` (the picker's format, stored as JSON in
// the custom filters); tools/test-ad-cleaner.mjs compiles `raw` with the real compiler and requires the same object.
export function buildCheckedPlaceholderRule(req) {
    if ( isCheckedPlaceholderRequest(req) === false ) { return null; }
    const base = `${req.tag}.${req.cls}:not(:has(${CHECKED_CONTENT_SELECTOR}))`;
    const baseRaw = `${req.tag}.${req.cls}:not(:has(${CHECKED_CONTENT_SELECTOR.replace(/, /g, ',')}))`;
    const notText = [ 'not', { selector: '', tasks: [ [ 'has-text', NON_LABEL_TEXT_RE.replace(/\\\\/g, '\\') ] ] } ];
    const notTextRaw = `:not(:has-text(${NON_LABEL_TEXT_RE.replace(/\\\\/g, '\\')}))`;
    const pseudo = req.place.endsWith('after') ? 'after' : 'before';
    const cssTask = [ `matches-css-${pseudo}`, { name: 'content', pseudo, value: LABEL_CONTENT_RE } ];
    const cssRaw = `:matches-css-${pseudo}(content: ${LABEL_CONTENT_RAW})`;
    let tasks, raw;
    switch ( req.place ) {
    case CHECKED_LABEL_PLACES.TEXT:
        tasks = [ [ 'has-text', LABEL_TEXT_RE.replace(/\\\\/g, '\\') ] ];
        raw = `${baseRaw}:has-text(${LABEL_TEXT_RE.replace(/\\\\/g, '\\')})`;
        break;
    case CHECKED_LABEL_PLACES.BOX_BEFORE:
    case CHECKED_LABEL_PLACES.BOX_AFTER:
        tasks = [ notText, cssTask ];
        raw = `${baseRaw}${notTextRaw}${cssRaw}`;
        break;
    default:   // INSIDE_BEFORE / INSIDE_AFTER
        tasks = [ notText, [ 'has', { selector: '*', tasks: [ cssTask ] } ] ];
        raw = `${baseRaw}${notTextRaw}:has(*${cssRaw})`;
        break;
    }
    return JSON.stringify({ selector: base, tasks, raw });
}
