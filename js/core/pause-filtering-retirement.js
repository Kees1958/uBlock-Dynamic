// ── pause-filtering-retirement.js ────────────────────────────────────────────
// (11.1.8, owner's decision 2026-11-29) "Pause filtering…" was REMOVED (it did not work completely). This module is the
// ONE upgrade step for it, run from js/workflow/background.js runVersionMigration():
//   a pause still running at the update ends the way the pause itself ended — the default filtering mode it saved goes
//   back, its expiry job leaves the deferred-jobs queue, its stored state is deleted, and the content scripts are
//   registered again for the restored mode.
// Idempotent: with nothing stored it does nothing, so a second run (or a fresh install) is a no-op and no marker is
// needed. The key is deliberately NOT in js/data/config.js RETIRED_STORAGE_KEYS: that list is cleared on every load,
// BEFORE this step runs, which would lose the saved filtering mode.
//
// Public interface:
//   retirePauseFiltering()   — the upgrade step; returns true when a running pause was ended
//
// State owned by this module: none. Errors propagate to the caller (C5), which logs them; the stored state is deleted
// only after the mode is restored, so a failed run is retried at the next start.
// Remove this module (and its call) together with the next clean-up of old conversion code.
// ─────────────────────────────────────────────────────────────────────────────

import { localRead, localRemove } from '../data/ext.js';
import { removeJob } from '../data/alarms.js';
import { MODE_BASIC, MODE_NONE, setDefaultFilteringMode } from './mode-manager.js';
import { registerContentScripts } from './scripting-manager.js';

// Storage key and deferred-job name the removed js/core/temp-disable-manager.js used — declared here only to release them.
const RETIRED_PAUSE_STORAGE_KEY = 'tempDisable';
const RETIRED_PAUSE_JOB_NAME = 'tempDisableExpire';
// The filtering modes a saved previousDefaultMode may hold (js/core/mode-manager.js); anything else restores BASIC.
const VALID_FILTERING_MODES = Object.freeze([ MODE_NONE, MODE_BASIC ]);
const FALLBACK_FILTERING_MODE = MODE_BASIC;

export async function retirePauseFiltering() {
    const state = await localRead(RETIRED_PAUSE_STORAGE_KEY);
    if ( state === undefined || state === null ) { return false; }
    const saved = state?.previousDefaultMode;
    const restoreMode = VALID_FILTERING_MODES.includes(saved) ? saved : FALLBACK_FILTERING_MODE;
    await removeJob(RETIRED_PAUSE_JOB_NAME);
    await setDefaultFilteringMode(restoreMode);
    await registerContentScripts();
    await localRemove(RETIRED_PAUSE_STORAGE_KEY);   // LAST: a failure above leaves it, so the step is retried
    return true;
}
