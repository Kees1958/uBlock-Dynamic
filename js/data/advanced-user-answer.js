// ── advanced-user-answer.js ──────────────────────────────────────────────────
// (11.5.0, owner's decision 2026-12-29) The "I am an advanced user" check box is gone: every user sees every tool. The
// ANSWER people gave to it is kept, because it tells who may be better off with Dynamic Ad Shield (the simpler sister
// extension): once that is available, a user who did not choose "advanced" gets the advice to try it.
//
// The answer is a RECORD, not a setting. Nothing in uBD behaves differently because of it, and it is never changed by hand:
//   true  — chose advanced, or already used uBD before 11.0.0 (switched on for them then, js/data/config.js)
//   false — was offered the check box (11.0.0 - 11.4.x) and did not tick it
//   null  — installed 11.5.0 or later: never asked
// Lifecycle (C41): Created by js/data/config.js (default null; users from before 11.0.0: true); Read by nothing yet (the
// advice comes with Dynamic Ad Shield); Updated only by "Restore settings" when the backup holds a real answer; Deleted
// never — "Reset to defaults" carries it over (js/workflow/settings-routes.js).
//
// Public interface:
//   ADVANCED_USER_ANSWER_KEY        — its securityConfig key (the old setting's own key, so stored answers stay valid)
//   isAdvancedUserAnswer(value)     — true for a real answer (true / false), false for "never asked"
//
// Pure data + one pure function: nothing to initialise, clear or release.
// ─────────────────────────────────────────────────────────────────────────────

export const ADVANCED_USER_ANSWER_KEY = 'advancedUser';

export function isAdvancedUserAnswer(value) {
    return typeof value === 'boolean';
}
