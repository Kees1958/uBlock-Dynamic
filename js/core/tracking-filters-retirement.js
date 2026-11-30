// ── tracking-filters-retirement.js ───────────────────────────────────────────
// (11.2.1, owner's decision 2026-11-30) The tracking filters no longer depend on Seamless surfing: they are
// ordinary on/off lists (js/data/tracking-filters.js). This module is the ONE upgrade step for that, run from
// js/workflow/background.js runVersionMigration():
//   1. RELEASE the session "off-switch" allow rules the removed js/core/worry-free-extra-manager.js kept above
//      each list. Chrome normally clears session rules on an update; nothing here relies on that. A leftover one
//      would keep a list's domains unblocked although its row is ticked.
//   2. APPLY the converted choices: a row the user had unticked (old setting `false`, saved aside by
//      js/data/config.js while loading) switches that list's ruleset off through setRulesetEnabled(), which also
//      switches its allow companion and persists the choice like a click on the row would.
//   3. RELEASE the saved-aside choices — only after every one was applied.
// Idempotent: with nothing saved aside it only repeats step 1 (a no-op for ids that are not there), so a second
// run or a fresh install changes nothing and no marker is needed.
//
// Public interface:
//   retireSeamlessTrackingSwitches()  — the upgrade step; returns the number of lists switched off
//
// State owned by this module: none. Errors propagate to the caller (C5), which logs them and retries the whole
// migration at the next start; the saved-aside choices stay until they are applied.
// Remove this module (and its call) together with the next clean-up of old conversion code.
// ─────────────────────────────────────────────────────────────────────────────

import { dnr } from '../data/ext-compat.js';
import { localRead, localRemove } from '../data/ext.js';
import { PENDING_TRACKING_CHOICES_STORAGE_KEY, TRACKING_FILTER_RULESET_IDS } from '../data/tracking-filters.js';
import { setRulesetEnabled } from './static-rulesets.js';
import {
    WORRY_FREE_ADGUARD_TRACKING_RULES_BASE_ID, WORRY_FREE_DISCONNECT_OTHER_RULES_RETIRED_BASE_ID,
    WORRY_FREE_KEES1958_RULES_BASE_ID, WORRY_FREE_PETERLOWE_RULES_BASE_ID,
    WORRY_FREE_ADGUARD_REMOVEPARAM_RULES_BASE_ID, WORRY_FREE_HAGEZI_RULES_BASE_ID,
} from './dnr-budgets.js';

// The session rule ids the removed off-switch manager could leave behind (ids stay reserved in dnr-budgets.js).
const RETIRED_OFF_SWITCH_RULE_IDS = Object.freeze([
    WORRY_FREE_ADGUARD_TRACKING_RULES_BASE_ID,
    WORRY_FREE_KEES1958_RULES_BASE_ID,
    WORRY_FREE_PETERLOWE_RULES_BASE_ID,
    WORRY_FREE_ADGUARD_REMOVEPARAM_RULES_BASE_ID,
    WORRY_FREE_HAGEZI_RULES_BASE_ID,
    WORRY_FREE_DISCONNECT_OTHER_RULES_RETIRED_BASE_ID,   // removed 10.7.1, released by the old manager until now
]);

export async function retireSeamlessTrackingSwitches() {
    await dnr.updateSessionRules({ removeRuleIds: [ ...RETIRED_OFF_SWITCH_RULE_IDS ] });   // 1. RELEASE

    const pending = await localRead(PENDING_TRACKING_CHOICES_STORAGE_KEY);
    if ( pending === undefined || pending === null ) { return 0; }
    let switchedOff = 0;
    if ( typeof pending === 'object' ) {
        for ( const [ rulesetId, enabled ] of Object.entries(pending) ) {
            // GUARD (C6): only the five tracking lists, only an explicit "off" (the default is on).
            if ( TRACKING_FILTER_RULESET_IDS.includes(rulesetId) === false || enabled !== false ) { continue; }
            const result = await setRulesetEnabled(rulesetId, false);                              // 2. APPLY
            if ( result?.ok !== true ) { throw new Error(`${rulesetId} not switched off: ${result?.error}`); }
            switchedOff++;
        }
    }
    await localRemove(PENDING_TRACKING_CHOICES_STORAGE_KEY);                                        // 3. RELEASE (last)
    return switchedOff;
}
