// ── fake-signals.js ──────────────────────────────────────────────────────────
// (11.3.0, owner's decisions 2026-11-30) Fake values instead of blocking — design doc "uBD — Fake values instead of
// blocking, with an identifiability indicator", phase 1. A fingerprinting script gets a slightly wrong but stable
// answer instead of an error: the page keeps working and the value stops linking you across sites and sessions.
// Strength: Balanced only (small, stable changes per site and session, like JShelter's and Brave's default).
//
// A Fake rule is an ordinary custom scriptlet rule { hostname, name: FAKE_SCRIPTLET_NAME, args: [ technique ] },
// saved by the Fingerprint inspector for the site's domain (11.2.2) and listed in Manage custom rules. At injection
// js/core/custom-scriptlets.js adds the seed (js/core/fake-signal-seed.js) as the second argument and injects the
// page-world file FAKE_SCRIPTLET_FILE instead of a library scriptlet. The page file MIRRORS the technique names and
// FAKE_SEED_PATTERN (a page-world script cannot import); tools/test-fake-signals.mjs proves them equal.
//
// Identifiability (how much a technique on its own narrows you down among all browsers) is declared once here per
// Fingerprint inspector category, beside the breakage rating in js/data/scriptlet-rule-labels.js.
//
// Public interface:
//   FAKE_SCRIPTLET_NAME, FAKE_SCRIPTLET_FILE — the rule name and the page-world file it runs
//   FAKE_TECHNIQUES                          — technique keys (the rule's only stored argument)
//   FAKE_TECHNIQUE_INFO                      — per technique: label, the API it answers, why it is low risk
//   FAKE_SEED_PATTERN                        — what a valid seed argument looks like
//   fakeRuleFor(technique)                   — pure: { name, args } or null
//   fakeTechniqueOf(rule)                    — pure: the technique of a Fake rule, or null
//   IDENTIFIABILITY_LEVELS, IDENTIFIABILITY_RANK, IDENTIFIABILITY_MARKER, CATEGORY_IDENTIFIABILITY
//   identifiabilityOf(category)              — pure: { level, reason } or null
//
// Pure data + pure functions: nothing to initialise, clear or release.
// ─────────────────────────────────────────────────────────────────────────────

// The rule name. Prefixed so it can never collide with an AdGuard / uBO scriptlet name.
export const FAKE_SCRIPTLET_NAME = 'ubd-fake-signal';
// The page-world file that applies one technique (MAIN world, injected per frame).
export const FAKE_SCRIPTLET_FILE = '/js/scripting/fake-signal.js';

export const FAKE_TECHNIQUES = Object.freeze({
    CANVAS: 'canvas',                  // 2D canvas readback: a few pixels ±1
    AUDIO: 'audio',                    // audio sample readback: noise far below hearing
    CPU_CORES: 'cpu-cores',            // navigator.hardwareConcurrency: a common value, never above the real one
    DEVICE_MEMORY: 'device-memory',    // navigator.deviceMemory: a common value, never above the real one
    BATTERY: 'battery',                // navigator.getBattery(): "charging, 100 %"
});

// Seed argument: a decimal unsigned 32-bit number (js/core/fake-signal-seed.js). Anything else -> the page file
// does nothing (GUARD: never a throw, never an unseeded fake).
/** @public the rule js/scripting/fake-signal.js SEED_PATTERN mirrors (a page-world script cannot import); proven equal by tools/test-fake-signals.mjs */
export const FAKE_SEED_PATTERN = /^\d{1,10}$/;

export const FAKE_TECHNIQUE_INFO = Object.freeze({
    [FAKE_TECHNIQUES.CANVAS]: Object.freeze({
        label: 'Canvas drawing test — fake',
        api: 'toDataURL, toBlob, getImageData',
        reason: 'Only what a script reads back changes, by one step in a few pixels; what you see is untouched. A site that reads its own drawing back (a photo editor) may see a hardly visible change.',
    }),
    [FAKE_TECHNIQUES.AUDIO]: Object.freeze({
        label: 'Audio sound card fingerprint — fake',
        api: 'getChannelData, copyFromChannel, getFloatFrequencyData',
        reason: 'Adds noise far below hearing to what a script reads back; sound still plays normally.',
    }),
    [FAKE_TECHNIQUES.CPU_CORES]: Object.freeze({
        label: 'CPU core count — fake',
        api: 'hardwareConcurrency',
        reason: 'Answers a common core count, never more than you have, so work is never spread over cores that are not there.',
    }),
    [FAKE_TECHNIQUES.DEVICE_MEMORY]: Object.freeze({
        label: 'Device memory — fake',
        api: 'deviceMemory',
        reason: 'Answers a common memory size, never more than you have, so a site never picks a heavier version than your device handles.',
    }),
    [FAKE_TECHNIQUES.BATTERY]: Object.freeze({
        label: 'Battery status — fake',
        api: 'getBattery',
        reason: 'Answers "charging, fully charged", what most desktops report; a site does not switch to a power-saving mode.',
    }),
});

const TECHNIQUE_SET = new Set(Object.values(FAKE_TECHNIQUES));

export function fakeRuleFor(technique) {
    return TECHNIQUE_SET.has(technique) ? { name: FAKE_SCRIPTLET_NAME, args: [ technique ] } : null;
}

export function fakeTechniqueOf(rule) {
    if ( rule === null || typeof rule !== 'object' || rule.name !== FAKE_SCRIPTLET_NAME ) { return null; }
    const technique = Array.isArray(rule.args) ? rule.args[0] : undefined;
    return TECHNIQUE_SET.has(technique) ? technique : null;
}

// ── Identifiability ──────────────────────────────────────────────────────────
export const IDENTIFIABILITY_LEVELS = Object.freeze({ HIGH: 'high', MEDIUM: 'medium', LOW: 'low' });
// "Most identifying first" sorts by this rank (higher first).
export const IDENTIFIABILITY_RANK = Object.freeze({ high: 3, medium: 2, low: 1 });
// Shapes, not colours, so the marker is never confused with the red / yellow / green breakage badge.
export const IDENTIFIABILITY_MARKER = Object.freeze({ high: '●●●', medium: '●●○', low: '●○○' });

const H = IDENTIFIABILITY_LEVELS.HIGH;
const M = IDENTIFIABILITY_LEVELS.MEDIUM;
const L = IDENTIFIABILITY_LEVELS.LOW;
const HIGH_REASON = 'Answers differ per device, often per graphics driver or sound stack: on its own this narrows you down a lot.';
const MEDIUM_REASON = 'A handful of common answers: telling together with other signals.';
const LOW_REASON = 'Nearly everyone gives the same answer.';
const TRACKING_REASON = 'Tracking, not fingerprinting: it sends data out but does not describe your device.';

// One entry per Fingerprint inspector category (privacy/privacy-inspector.js CATEGORIES) — the test checks all of them.
export const CATEGORY_IDENTIFIABILITY = Object.freeze({
    'canvas':            Object.freeze({ level: H, reason: HIGH_REASON }),
    'webgl':             Object.freeze({ level: H, reason: HIGH_REASON }),
    'webgl-fingerprint': Object.freeze({ level: H, reason: 'The graphics card model and driver: one of the most telling single values.' }),
    'audio':             Object.freeze({ level: H, reason: HIGH_REASON }),
    'webrtc':            Object.freeze({ level: H, reason: 'Can reveal your real IP address, even behind a VPN.' }),
    'tz-fingerprint':    Object.freeze({ level: M, reason: MEDIUM_REASON }),
    'legit-signals':     Object.freeze({ level: M, reason: 'CPU cores, memory, touch points: a handful of common answers, telling together with others.' }),
    'permissions':       Object.freeze({ level: M, reason: MEDIUM_REASON }),
    'navigator-plugins': Object.freeze({ level: L, reason: 'Chrome reports the same five PDF plugins for everyone.' }),
    'device':            Object.freeze({ level: L, reason: LOW_REASON }),
    'idle':              Object.freeze({ level: L, reason: LOW_REASON }),
    'nfc':               Object.freeze({ level: L, reason: LOW_REASON }),
    'clipboard':         Object.freeze({ level: L, reason: 'Not a device fingerprint: the risk is what is read, not who you are.' }),
    'beacon':            Object.freeze({ level: L, reason: TRACKING_REASON }),
    'tracking-ping':     Object.freeze({ level: L, reason: TRACKING_REASON }),
    'tracking-frame':    Object.freeze({ level: L, reason: TRACKING_REASON }),
    'tracking-pixel':    Object.freeze({ level: L, reason: TRACKING_REASON }),
});

export function identifiabilityOf(category) {
    return typeof category === 'string' && Object.hasOwn(CATEGORY_IDENTIFIABILITY, category)
        ? CATEGORY_IDENTIFIABILITY[category] : null;
}
