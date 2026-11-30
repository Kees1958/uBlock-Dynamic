// ── privacy-rule-scope.js ────────────────────────────────────────────────────
// (11.2.2, owner's decision 2026-11-30) How wide a Fingerprint inspector rule is saved. Before, every rule was saved for
// the exact page hostname, and a "Hidden 1x1 tracking frame" / "Tracking pixel image" rule for the exact address
// (origin + path) — one new rule per article read. Now, decided in ONE place for every caller (Select, Block All, and
// the one-time conversion of rules saved before 11.2.2):
//   SITE  — the rule is saved for the site's domain (www.nu.nl -> nu.nl, edition.cnn.com -> cnn.com), so it also covers
//           the site's subdomains (custom-scriptlets.js hostnameMatches()). An IP address or a single-label host stays.
//   ADDRESS (prevent-element-src-loading only — it stops EVERY element of that tag whose address contains the match,
//           whatever its size):
//     - a third-party source: its whole host (https://cdn.flipboard.com/) — UNLESS websites need that host (payment,
//       sign-in, CAPTCHA, players, or a tracker exception / Privacy Badger / Disconnect / Ghostery "needed" entry:
//       breakage-risk.js RISK_HIGH or RISK_MEDIUM, the same verdict the DNR tracking filter shows): then the exact
//       address stays, so e.g. Stripe's payment frame on cnn.com keeps working;
//     - a same-site source: (11.3.0, owner's decision — per-folder rules still piled up on nu.nl) its whole host
//       (https://www.nu.nl/), like a third-party source. Trade-off accepted: the site's own frames / images from that
//       host are stopped too (e.g. its own video player frame); the rule is per site and removable.
//       (11.2.2 saved the first path folder, https://www.nu.nl/sport/; the update converts those to the host.)
//
// Public interface:
//   siteDomainOf(hostname)              — pure: the domain a rule is saved for
//   elementSrcMatch(srcUrl, siteDomain, riskOf) — pure: the address match for prevent-element-src-loading, or null
//   scopePrivacyRule(rule, riskOf)      — pure: { hostname, name, args } -> the same rule, saved as wide as decided
//                                         (and a retired mitigation replaced — the beacon one, 11.2.2; the Block rules
//                                         that have a Fake, 11.3.0)
//   isElementSrcRuleCovering(rule, entryHost, tag, url) — pure: does a saved rule already stop this element
//
// `riskOf(host)` is injected (breakage-risk.js breakageRiskOf, after its data is loaded) so this module stays pure and
// testable. State owned: none.
// ─────────────────────────────────────────────────────────────────────────────

import { etldPlusOne } from './matrix-classifier.js';
import { RISK_HIGH, RISK_MEDIUM } from '../data/scriptlet-rule-labels.js';
import { FAKE_TECHNIQUES, fakeRuleFor } from '../data/fake-signals.js';

// The scriptlet whose second argument is an address (privacy/privacy-inspector.js elementSrcRule()).
export const ELEMENT_SRC_SCRIPTLET = 'prevent-element-src-loading';
// (11.2.2, owner's decision) Mitigations the inspector no longer saves, and their replacement. The beacon one threw on
// every read of navigator.sendBeacon (broke nos.nl / bnr.nl); the replacement is a do-nothing that answers "sent".
// Applied by scopePrivacyRule(), so the one-time conversion turns a saved old rule into the new one.
// (11.3.0, owner's decision) Where a Fake exists, Block is dropped completely — saved Block rules for those signals are
// converted to the Fake (canvas 2D, both audio contexts, CPU cores, device memory, battery, gamepads). Two audio rules on one
// site become one Fake rule (the conversion merges equal rules). WebGL and the old no-argument prevent-canvas (which
// also stops WebGL) have no fake yet and stay.
function retired(fromName, fromArgs, to) {
    return Object.freeze({ from: Object.freeze({ name: fromName, args: Object.freeze(fromArgs) }), to: Object.freeze(to) });
}
const RETIRED_MITIGATIONS = Object.freeze([
    retired('abort-on-property-read', [ 'navigator.sendBeacon' ], { name: 'set-constant', args: Object.freeze([ 'navigator.sendBeacon', 'trueFunc' ]) }),
    retired('prevent-canvas', [ '2d' ], fakeRuleFor(FAKE_TECHNIQUES.CANVAS)),
    retired('abort-on-property-read', [ 'OfflineAudioContext' ], fakeRuleFor(FAKE_TECHNIQUES.AUDIO)),
    retired('abort-on-property-read', [ 'AudioContext' ], fakeRuleFor(FAKE_TECHNIQUES.AUDIO)),
    retired('abort-on-property-read', [ 'navigator.hardwareConcurrency' ], fakeRuleFor(FAKE_TECHNIQUES.CPU_CORES)),
    retired('abort-on-property-read', [ 'navigator.deviceMemory' ], fakeRuleFor(FAKE_TECHNIQUES.DEVICE_MEMORY)),
    retired('abort-on-property-read', [ 'navigator.getBattery' ], fakeRuleFor(FAKE_TECHNIQUES.BATTERY)),
    retired('abort-on-property-read', [ 'navigator.getGamepads' ], fakeRuleFor(FAKE_TECHNIQUES.GAMEPADS)),
]);
function replaceRetiredMitigation(rule) {
    const args = Array.isArray(rule.args) ? rule.args : [];
    const hit = RETIRED_MITIGATIONS.find(m => m.from.name === rule.name && m.from.args.join('\u0000') === args.join('\u0000'));
    return hit === undefined ? rule : { ...rule, name: hit.to.name, args: [ ...hit.to.args ] };
}

// Breakage-risk verdicts that mean "websites need this host": the exact address is kept for those.
const NEEDED_HOST_RISKS = Object.freeze([ RISK_HIGH, RISK_MEDIUM ]);
const IPV4_RE = /^\d{1,3}(?:\.\d{1,3}){3}$/;

export function siteDomainOf(hostname) {
    const h = typeof hostname === 'string' ? hostname.toLowerCase() : '';
    // GUARD: '*' (all sites), an IP address, an IPv6 literal or a single label is kept as it is.
    if ( h === '' || h === '*' || IPV4_RE.test(h) || h.includes(':') || h.includes('.') === false ) { return h; }
    return etldPlusOne(`https://${h}/`) || h;
}

export function elementSrcMatch(srcUrl, siteDomain, riskOf) {
    let u;
    try { u = new URL(srcUrl); } catch { return null; }
    if ( u.protocol !== 'https:' && u.protocol !== 'http:' ) { return null; }
    const exact = `${u.origin}${u.pathname}`;
    // (11.3.0) Same site: the whole host (owner's decision; was the first path folder).
    if ( siteDomainOf(u.hostname) === siteDomain ) { return `${u.origin}/`; }
    const risk = typeof riskOf === 'function' ? riskOf(u.hostname) : undefined;
    return NEEDED_HOST_RISKS.includes(risk) ? exact : `${u.origin}/`;
}

export function scopePrivacyRule(original, riskOf) {
    const rule = replaceRetiredMitigation(original);
    const hostname = siteDomainOf(rule.hostname);
    if ( rule.name !== ELEMENT_SRC_SCRIPTLET || Array.isArray(rule.args) === false || typeof rule.args[1] !== 'string' ) {
        return { ...rule, hostname };
    }
    const match = elementSrcMatch(rule.args[1], hostname, riskOf);
    return match === null ? { ...rule, hostname } : { ...rule, hostname, args: [ rule.args[0], match, ...rule.args.slice(2) ] };
}

// Mirrors how the scriptlet itself matches: the rule's site covers the page's host, the tag is the same and the
// element's address contains the rule's match (a saved match is always an address prefix, so startsWith is exact).
export function isElementSrcRuleCovering(rule, entryHost, tag, url) {
    if ( rule?.name !== ELEMENT_SRC_SCRIPTLET || Array.isArray(rule.args) === false ) { return false; }
    const h = typeof entryHost === 'string' ? entryHost.toLowerCase() : '';
    const siteOk = rule.hostname === '*' || h === rule.hostname || h.endsWith(`.${rule.hostname}`);
    return siteOk && rule.args[0] === tag && typeof url === 'string' && typeof rule.args[1] === 'string'
        && url.startsWith(rule.args[1]);
}
