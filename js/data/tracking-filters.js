// ── tracking-filters.js ──────────────────────────────────────────────────────
// (11.2.1, owner's decision 2026-11-30) The TRACKING FILTERS — the second group on the Filter lists tab
// ("Tracking filters", under "Advertising filters"). Ordinary on/off filter lists: each row switches its own
// static ruleset through js/core/static-rulesets.js setRulesetEnabled(), exactly like an advertising list, and
// is independent of Seamless surfing. All five are on by default (manifest `enabled: true`).
//
// Until 11.2.0 they blocked only during a Seamless surfing session, each with its own on/off setting in
// securityConfig (`worryFree…Enabled`) and a session "off-switch" allow rule (js/core/worry-free-extra-manager.js,
// removed). `retiredSettingKey` names that old setting: a stored `false` is converted ONCE into this list's
// ruleset being switched off (js/core/tracking-filters-retirement.js), so an unticked row stays unticked.
//
// Public interface:
//   TRACKING_FILTERS                     — rows in panel order: { rulesetId, retiredSettingKey, label? }
//   TRACKING_FILTER_RULESET_IDS          — derived: the five ruleset ids
//   PENDING_TRACKING_CHOICES_STORAGE_KEY — storage key holding converted choices until they are applied
//   pickRetiredTrackingChoices(saved)    — pure: an old securityConfig object -> { rulesetId: false, ... }
//
// Dependencies: none. State owned by this module: none.
// ─────────────────────────────────────────────────────────────────────────────

// Panel row order = order here. `label` only where the ruleset's central name (ruleset-details.json, generated from
// tools/build/filter-lists.mjs) is not the row text: the removeparam list is AdGuard Base's companion there.
export const TRACKING_FILTERS = Object.freeze([
    Object.freeze({ rulesetId: 'ruleset_hagezi_light',             retiredSettingKey: 'worryFreeHageziEnabled' }),
    Object.freeze({ rulesetId: 'ruleset_peterlowe',                retiredSettingKey: 'worryFreePeterloweEnabled' }),
    Object.freeze({ rulesetId: 'ruleset_kees1958',                 retiredSettingKey: 'worryFreeKees1958Enabled' }),
    Object.freeze({ rulesetId: 'ruleset_adguard_tracking_servers', retiredSettingKey: 'worryFreeAdguardTrackingEnabled' }),
    Object.freeze({ rulesetId: 'ruleset_adguard_base_removeparam', retiredSettingKey: 'worryFreeAdguardRemoveparamEnabled',
                    label: 'AdGuard remove tracking parameters' }),
]);

export const TRACKING_FILTER_RULESET_IDS = Object.freeze(TRACKING_FILTERS.map(f => f.rulesetId));

// Written by js/data/config.js while it loads settings that still hold the old keys (they are dropped from
// securityConfig right after), read and released by js/core/tracking-filters-retirement.js once applied.
export const PENDING_TRACKING_CHOICES_STORAGE_KEY = 'pendingTrackingFilterChoices';

// Only an explicit `false` is a choice to carry over: every list is on by default, so `true` or a missing key
// needs nothing. Anything that is not a plain object yields {} (GUARD — input validation, C6: also used for an
// imported backup).
export function pickRetiredTrackingChoices(saved) {
    const choices = {};
    if ( saved === null || typeof saved !== 'object' ) { return choices; }
    for ( const { rulesetId, retiredSettingKey } of TRACKING_FILTERS ) {
        if ( saved[retiredSettingKey] === false ) { choices[rulesetId] = false; }
    }
    return choices;
}
