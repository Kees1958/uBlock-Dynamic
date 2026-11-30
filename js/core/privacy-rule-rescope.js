// ── privacy-rule-rescope.js ──────────────────────────────────────────────────
// (11.2.2, owner's decision 2026-11-30) The ONE upgrade step that widens the Fingerprint inspector rules saved before
// 11.2.2 the same way new ones are saved (js/core/privacy-rule-scope.js): site domain instead of hostname, a tracking
// frame / pixel for its source host (11.3.0; was host or folder) — and merges the per-article rules that become one. Run from
// js/workflow/background.js runVersionMigration(); idempotent (a second run writes nothing).
//
// Public interface:
//   rescopeFingerprintInspectorRules() — returns { before, after } (rule counts)
//
// Resources: INIT loads the breakage data (needed to keep the exact address for hosts websites need) under its own
// owner; RELEASE in `finally`, so the data is dropped even when the conversion fails (unless another owner holds it).
// ─────────────────────────────────────────────────────────────────────────────

import { BREAKAGE_RISK_OWNERS, breakageRiskOf, ensureBreakageRiskDataReady, releaseBreakageRiskData } from './breakage-risk.js';
import { rescopeCustomScriptletRules } from './custom-scriptlets.js';
import { scopePrivacyRule } from './privacy-rule-scope.js';

export async function rescopeFingerprintInspectorRules() {
    await ensureBreakageRiskDataReady(BREAKAGE_RISK_OWNERS.CONVERSION);   // INIT
    try {
        return await rescopeCustomScriptletRules(rule => scopePrivacyRule(rule, breakageRiskOf));
    } finally {
        releaseBreakageRiskData(BREAKAGE_RISK_OWNERS.CONVERSION);          // RELEASE
    }
}
