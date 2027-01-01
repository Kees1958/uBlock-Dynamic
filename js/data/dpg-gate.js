// ── dpg-gate.js ──────────────────────────────────────────────────────────────
// (11.5.2, owner's decision 2027-01-01) DPG Media's consent gate (nu.nl, volkskrant.nl, tweakers.net …): where it is
// shown and which page scripts answer it. The site's own server sends a visitor without a stored answer to a gate page
// (GATE_HOSTS), or the site draws the same gate in its own page (DPG_SITES). Its buttons only accept real mouse clicks:
// DPG cancels every other click with one listener. So two scripts, both only while Seamless surfing runs:
//   KEY    (MAIN world, before the page's own scripts) leaves that one listener out;
//   ANSWER (ISOLATED world) presses "Alles weigeren" in Decline mode, "Akkoord" in the accepting modes.
// Replaces the built-in "Akkoord" rule of the Cookie consent clicker, which also ran in Decline mode.
//
// Read by: js/core/scripting-manager.js (registration, in the same pass as the other cookie-banner scripts).
// Pure data: no imports, no state — nothing to initialise, clear or release.
// ─────────────────────────────────────────────────────────────────────────────

// The gate's own pages: the Dutch and Belgian titles, and the address uBlock Origin's cookie list also names.
export const DPG_GATE_HOSTS = Object.freeze([ 'myprivacy.dpgmedia.nl', 'myprivacy.dpgmedia.be', 'myprivacy.dpgmediagroup.net' ]);

// DPG's titles, for the gate inside the page. A title without that gate costs one short look (nothing is pressed when
// the gate's own buttons are not there).
export const DPG_SITES = Object.freeze([
    // Netherlands
    'nu.nl', 'ad.nl', 'volkskrant.nl', 'trouw.nl', 'parool.nl', 'destentor.nl', 'tubantia.nl', 'gelderlander.nl', 'bd.nl',
    'ed.nl', 'bndestem.nl', 'pzc.nl', 'indebuurt.nl', 'tweakers.net', 'libelle.nl', 'margriet.nl', 'vtwonen.nl',
    'donaldduck.nl', 'autotrack.nl', 'buienradar.nl', 'qmusic.nl', 'rtl.nl',
    // Belgium
    'hln.be', 'demorgen.be', '7sur7.be', 'humo.be', 'dagallemaal.be', 'goedgevoel.be', 'vtm.be', 'vtmgo.be', 'qmusic.be',
]);

// Content-script ids — must not collide with any other id in js/core/scripting-manager.js.
export const DPG_GATE_KEY_CS_ID = 'ubol-dpg-gate-key';
export const DPG_GATE_ANSWER_CS_ID = 'ubol-dpg-gate-answer';
export const DPG_GATE_KEY_JS = '/js/scripting/dpg-gate-key.js';
export const DPG_GATE_ANSWER_JS = '/js/scripting/dpg-gate-answer.js';
