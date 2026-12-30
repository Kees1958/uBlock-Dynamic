// ── ui-names-apply.js ────────────────────────────────────────────────────────
// (10.5.0) Fills every <span data-ui-name="KEY"></span> in a page from js/data/ui-names.js's
// UI_NAMES, so HTML never carries a typed copy of a feature or tab name (C39a). An unknown key is
// a programming error and is reported loudly instead of leaving an empty span.
//
// No state: runs once per call over the given root; nothing to initialise, clear or release.
// ─────────────────────────────────────────────────────────────────────────────

import { UI_NAMES } from '../data/ui-names.js';

const UI_NAME_SELECTOR = '[data-ui-name]';     // attribute that marks a derived-name placeholder
const UI_TITLE_SELECTOR = '[data-ui-title]';   // (11.5.0) the same for a hover text (title)

function uiName(key, attribute) {
    if ( Object.hasOwn(UI_NAMES, key) ) { return UI_NAMES[key]; }
    console.error(`[uBlock-Dynamic] applyUiNames: unknown ${attribute} "${key}"`);
    return undefined;
}

export function applyUiNames(root = document) {
    for ( const el of root.querySelectorAll(UI_NAME_SELECTOR) ) {
        el.textContent = uiName(el.dataset.uiName, 'data-ui-name') ?? el.textContent;
    }
    for ( const el of root.querySelectorAll(UI_TITLE_SELECTOR) ) {
        el.title = uiName(el.dataset.uiTitle, 'data-ui-title') ?? el.title;
    }
}
