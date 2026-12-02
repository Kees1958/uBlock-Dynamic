// ── cmp-loader-blocks.js ─────────────────────────────────────────────────────
// (10.7.16, owner's decision 2026-11-19) Recognized CMPs whose consent dialog is handled by BLOCKING the CMP's own
// loader script, instead of clicking a button in it. The one place these loaders are listed.
//
// (11.3.1, owner's decision) Not only for CMPs we cannot click: in DECLINE mode, blocking is the stronger answer for any
// CMP whose sites keep working without it (no banner, nothing for its partners to read). Added per CMP after a live
// check that sites still work with the CMP blocked; the click rule stays as the fallback (e.g. a first-party copy).
//
// Why a block instead of a click: Sourcepoint draws its dialog inside its own cross-origin iframe
// (cdn.privacy-mgmt.com). The click bundles recognize Sourcepoint in the page, but its buttons live in that
// iframe, so on sites like bbc.com and nrc.nl nothing gets clicked. Blocking the loader means the dialog never
// appears and the site gets no answer — the same outcome as declining.
//
// When it applies (owner's decisions 2026-11-19, enforced by js/core/cmp-loader-block-manager.js):
//   - only while Seamless surfing is active AND set to DECLINE cookie banners (js/data/cookie-banner-action.js);
//     in ACCEPT mode the dialog is left alone so it can be accepted;
//   - on every site, EXCEPT a site with a saved cookie-clicker rule (standing rule: saved rules prevail) and
//     anything whose own higher-priority allow wins (Allow list, site turned off, "@@site$worryfree", a
//     default-list @@) — see CMP_LOADER_BLOCK_PRIORITY in js/core/dnr-budgets.js.
//
// Entry fields:
//   cmp           — display name; matches that CMP's `name` in vendor/autoconsent/rules/rules.json
//   urlFilter     — DNR urlFilter for the loader script (path-anchored, so a self-hosted copy is covered too)
//   resourceTypes — DNR resource types the block covers (script only: nothing else of the CMP is touched)
//
// (11.3.1, owner's decision 2026-12-01) LEARNED SITE RULES: when one of these blocks stops a THIRD-PARTY CMP script on a
// site in decline mode, js/core/cmp-learned-blocks.js saves a per-site 3P-code block for that CMP's domain (a DNR tracking
// filter rule labelled "Cookie banner block" in Manage custom rules). Only the two urlFilter shapes used here are
// understood there: '||host^', '/path^' and (11.3.2) '||host/path' with '*' wildcards.
// At most CMP_LOADER_BLOCK_RULES_MAX entries (js/core/dnr-budgets.js) — one DNR rule id each.
//
// Pure data: no imports, no state — nothing to initialise, clear or release.
// ─────────────────────────────────────────────────────────────────────────────

export const CMP_LOADER_BLOCKS = Object.freeze([
    Object.freeze({
        cmp: 'Sourcepoint',
        // Sourcepoint's standard consent-message loader; confirmed by the owner on bbc.com and nrc.nl. Path-anchored,
        // so a first-party copy (e.g. Schibsted's cmp.<site> hosts) is covered too — 11.0.0: vg.no
        // confirmed loading cmp.vg.no/unified/wrapperMessagingWithoutDetection.js.
        urlFilter: '/wrapperMessagingWithoutDetection.js^',
        resourceTypes: Object.freeze([ 'script' ]),
    }),
    Object.freeze({
        cmp: 'AppConsent',
        // (11.3.1, owner's decision 2026-12-01) SFBX's AppConsent: loader.js and core.bundle.js (tcf2 / tcf2-clear) all
        // come from cdn.appconsent.io — read live on station-drivers.com; a user's matrix override blocking
        // appconsent.io there left the site working. Blocking the host stops the whole CMP before its banner frame
        // exists.
        urlFilter: '||cdn.appconsent.io^',
        resourceTypes: Object.freeze([ 'script' ]),
    }),
    Object.freeze({
        cmp: 'Didomi',
        // (11.3.1, owner's decision 2026-12-01) Didomi serves its SDK (loader.js) from sdk.privacy-center.org and its API
        // from api.privacy-center.org (Didomi developer docs, "Getting started"). The owner's own rule
        // ||privacy-center.org^$domain=nrc.nl leaves nrc.nl working. A site that serves Didomi from its own domain
        // (Didomi's custom-domain option) is not covered; the click rule stays the fallback there.
        urlFilter: '||privacy-center.org^',
        resourceTypes: Object.freeze([ 'script' ]),
    }),
    // (11.3.2, owner's decision 2026-12-02) Six more CMPs, chosen by how the cookie lists treat them: AdGuard / EasyList /
    // uBO block each one's script per site on many sites with few or no breakage exceptions (counts 2026-12-02: sites
    // blocked / exceptions). Every exception site is exempt (js/data/cmp-loader-block-exemptions.generated.js). The
    // urlFilter is the lists' own pattern where they block only part of a host.
    Object.freeze({
        cmp: 'InMobi CMP',                       // 701 / 14 — InMobi Choice, successor of Quantcast Choice
        urlFilter: '||cmp.inmobi.com^',
        resourceTypes: Object.freeze([ 'script' ]),
    }),
    Object.freeze({
        cmp: 'Quantcast Choice',                 // 643 / 22
        urlFilter: '||cmp.quantcast.com^',
        resourceTypes: Object.freeze([ 'script' ]),
    }),
    Object.freeze({
        cmp: 'iubenda',                          // 297 / 0 — only the cookie solution; cdn.iubenda.com also serves policy embeds
        urlFilter: '||cdn.iubenda.com/cs/',
        resourceTypes: Object.freeze([ 'script' ]),
    }),
    Object.freeze({
        cmp: 'iubenda',                          // 21 / 0 — the cookie solution's newer host
        urlFilter: '||cs.iubenda.com^',
        resourceTypes: Object.freeze([ 'script' ]),
    }),
    Object.freeze({
        cmp: 'Ketch',                            // 178 / 0 — the lists block only its boot loader
        urlFilter: '||global.ketchcdn.com/web/v*/config/*/boot.js',
        resourceTypes: Object.freeze([ 'script' ]),
    }),
    Object.freeze({
        cmp: 'Google Funding Choices',           // 141 / 0
        urlFilter: '||fundingchoicesmessages.google.com^',
        resourceTypes: Object.freeze([ 'script' ]),
    }),
    Object.freeze({
        cmp: 'Transcend',                        // 61 / 2 — the banner UI only; airgap.js (Transcend's request gate) is
        urlFilter: '||transcend-cdn.com/*/ui.js', //   allowed everywhere by AdGuard, blocking it can break the site
        resourceTypes: Object.freeze([ 'script' ]),
    }),
]);
