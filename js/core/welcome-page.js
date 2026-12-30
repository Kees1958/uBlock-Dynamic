// ── welcome-page.js ──────────────────────────────────────────────────────────
// (11.5.0, owner's decision 2026-12-29) Opens the welcome page (welcome/welcome.html) once, for a NEW installation only:
// never after an update, a browser update or "Reset to defaults" (Chrome reports those with another reason, or not at all).
//
// Public interface:
//   isNewInstall(details, noSettingsYet) — runtime.onInstalled's details + "no stored settings at this start" -> boolean
//   openWelcomePage()                    — opens the page in a new tab; a failure is logged, never thrown (uBD works without the page)
//
// State owned: none. Resources: none held (the tab belongs to the person).
// ─────────────────────────────────────────────────────────────────────────────
import { browser, runtime } from '../data/ext.js';

const WELCOME_PAGE = '/welcome/welcome.html';
const NEW_INSTALL_REASON = 'install';   // runtime.OnInstalledReason

// Both must hold: Chrome can report 'install' again for a user who has settings already (seen in a browser test: an
// extension loaded from the command line, at every start; a repaired installation is another case).
export function isNewInstall(details, noSettingsYet) {
    return details?.reason === NEW_INSTALL_REASON && noSettingsYet === true;
}

export async function openWelcomePage() {
    try {
        await browser.tabs.create({ url: runtime.getURL(WELCOME_PAGE), active: true });
    } catch (reason) {
        console.error('[uBlock-Dynamic] welcome page not opened:', reason);
    }
}
