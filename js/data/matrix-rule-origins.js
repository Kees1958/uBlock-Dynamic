// ── matrix-rule-origins.js ───────────────────────────────────────────────────
// (11.3.1, owner's decision 2026-12-01) Who made a DNR tracking filter rule (a matrix override). The one place the
// origin values, their labels and their length limits are declared — read by js/core/matrix-block-rules.js (storage,
// import validation), js/core/cmp-learned-blocks.js (writer) and dashboard/custom-rules.js (label column).
//
// A rule without an origin is the user's own (Matrix panel click or import). A rule the user changes in the Matrix panel
// loses its origin: from then on it is the user's rule.
//
// Pure data: no imports, no state — nothing to initialise, clear or release.
// ─────────────────────────────────────────────────────────────────────────────

export const MATRIX_RULE_ORIGINS = Object.freeze({
    // Saved by Seamless surfing in DECLINE mode when a CMP loader block (js/data/cmp-loader-blocks.js) stopped that CMP
    // on the site — see js/core/cmp-learned-blocks.js.
    COOKIE_BANNER: 'cookie-banner',
});

// Label shown in Manage custom rules, and its hover text (no code names in hover texts — tools/check-hover-text-no-code-refs.mjs).
export const MATRIX_RULE_ORIGIN_LABELS = Object.freeze({
    [MATRIX_RULE_ORIGINS.COOKIE_BANNER]: Object.freeze({
        label: 'Cookie banner block',
        title: 'Saved by Seamless surfing while it was set to decline cookie banners: this site loaded the cookie '
            + 'banner of {cmp} from this domain, so its scripts stay blocked here. Delete the rule to get the banner back.',
    }),
});

// Longest CMP display name accepted from storage or an imported file (input guard).
export const MATRIX_RULE_CMP_NAME_MAX = 40;

export function isMatrixRuleOrigin(value) {
    return Object.values(MATRIX_RULE_ORIGINS).includes(value);
}
