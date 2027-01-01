// ── welcome.js ───────────────────────────────────────────────────────────────
// (11.5.0, owner's decision 2026-12-29) The welcome page's behaviour. It shows what uBD chose (language filter, cookie
// banners) and saves a change at once, through the same messages the popup and the prompt use — no setting of its own.
// (11.5.2, owner) What is cleared at browser start is explained here and chosen on the Options tab.
//   Cookie banners: a choice here, or Done, answers the question the Seamless surfing prompt would otherwise ask once on
//   a website (js/core/seamless-cookie-prompt.js). Closing the tab without Done leaves that question open.
//
// State owned: `state` (below), for the life of the page. Resources: one visibilitychange listener, released on pagehide.
// ─────────────────────────────────────────────────────────────────────────────
import { browser, localWrite, runtime, sendMessage } from '../js/data/ext.js';
import { dom, qs$ } from '../js/ui/dom.js';
import { languageShortName, shownLanguageRows } from '../js/data/language-filter-label.js';
import {
    MSG_COOKIE_CLICKER_AUTODENY_GET, MSG_COOKIE_CLICKER_AUTODENY_START, MSG_GET_ENABLED_RULESETS,
    MSG_GET_LANGUAGE_FILTER_COUNTRIES, MSG_SEAMLESS_COOKIE_PROMPT_DISMISS,
} from '../js/data/message-types.js';
import { COOKIE_BANNER_CHOICES, tabLabel } from '../js/data/ui-names.js';
import { loadRulesetDetailsMap } from '../js/data/ruleset-details-loader.js';

// ── Settings (one place) ──
// Settings tabs this page opens (js/data/ui-names.js DASHBOARD_TABS panes), through the key dashboard/dashboard.js reads.
const ACTIVE_PANE_KEY = 'dashboard.activePane';
const LANGUAGES_PANE = 'filterlists';
const OPTIONS_PANE = 'security';
const LANGUAGE_CATEGORY = 'language-filter';          // ruleset-details.json category
const COOKIE_RADIO_NAME = 'cookieBannerAction';
const TEXT = Object.freeze({
    languagesOn:   'Chosen from your browser: ',
    languagesNone: 'English is included. No extra filter is on for the language of your browser.',
    notSaved:      'That could not be saved. Please try again, or change it later in the settings.',
});

const state = {
    cookieAnswered: false,   // a cookie-banner choice was saved on this page
    closing: false,          // GUARD (race): Done was pressed
};

/******************************************************************************/

function showStatus(text) {
    const el = qs$('#saveStatus');
    el.textContent = text;
    el.hidden = text === '';
}

// Saves one change. On a failure the control goes back (`undo`), so the page never shows something that is not stored.
async function save(message, undo) {
    try {
        // sendMessage() (js/data/ext.js) answers undefined when it gave up; both messages saved here always answer.
        if ( await sendMessage(message) === undefined ) { throw new Error('no answer from the background'); }
        showStatus('');
        return true;
    } catch (reason) {
        console.error('[uBlock-Dynamic] welcome page: not saved:', message.what, reason);
        undo();
        showStatus(TEXT.notSaved);
        return false;
    }
}

/******************************************************************************/
// 1. Languages

async function renderLanguages() {
    const [ details, enabled, countries ] = await Promise.all([
        loadRulesetDetailsMap(),
        sendMessage({ what: MSG_GET_ENABLED_RULESETS }),
        sendMessage({ what: MSG_GET_LANGUAGE_FILTER_COUNTRIES }),
    ]);
    // A filter without locales (the English one for small websites) answers no browser language: not named here.
    const entries = [ ...details.values() ].filter(e => e.category === LANGUAGE_CATEGORY && (e.locales ?? []).length > 0);
    const names = shownLanguageRows(entries, new Set(Array.isArray(enabled) ? enabled : []), countries)
        .map(({ entry, country }) => languageShortName(entry, country));
    qs$('#languageLine').textContent = names.length === 0 ? TEXT.languagesNone : `${TEXT.languagesOn}${names.join(', ')}.`;
}

function onVisible() {
    if ( document.visibilityState !== 'visible' ) { return; }   // back from the settings tab: show what was chosen there
    renderLanguages().catch(reason => { console.error('[uBlock-Dynamic] welcome page: languages:', reason); });
}

/******************************************************************************/
// 2. Cookie banners

function renderCookieChoices(current) {
    const box = qs$('#cookieChoices');
    box.replaceChildren(...COOKIE_BANNER_CHOICES.map(({ action, label, explain }) => {
        const row = document.createElement('label');
        row.className = 'choice';
        const input = document.createElement('input');
        Object.assign(input, { type: 'radio', name: COOKIE_RADIO_NAME, value: action, checked: action === current });
        const words = document.createElement('span');
        const name = document.createElement('strong');
        name.textContent = label;
        const more = document.createElement('small');
        more.textContent = explain;
        words.append(name, more);
        row.append(input, words);
        return row;
    }));
    let stored = current;
    box.addEventListener('change', async ev => {
        const wanted = ev.target.value;
        const saved = await save({ what: MSG_COOKIE_CLICKER_AUTODENY_START, cookieBannerAction: wanted }, ( ) => {
            for ( const input of box.querySelectorAll('input') ) { input.checked = input.value === stored; }
        });
        if ( saved === false ) { return; }
        stored = wanted;
        state.cookieAnswered = true;
    });
}

/******************************************************************************/
// Buttons

async function openSettings(pane) {
    // A failed write only means that the settings open on another tab.
    await localWrite(ACTIVE_PANE_KEY, pane).catch(reason => { console.error('[uBlock-Dynamic] welcome page: settings tab:', reason); });
    runtime.openOptionsPage();
}
dom.on('#changeLanguages', 'click', ( ) => { openSettings(LANGUAGES_PANE); });
dom.on('#openOptions', 'click', ( ) => { openSettings(OPTIONS_PANE); });

dom.on('#done', 'click', async ( ) => {
    if ( state.closing ) { return; }
    state.closing = true;
    // Done = agreeing with what is shown: the prompt need not ask again. Failing is harmless (it then asks once); sendMessage() logs it.
    if ( state.cookieAnswered === false ) {
        await sendMessage({ what: MSG_SEAMLESS_COOKIE_PROMPT_DISMISS });
    }
    const tab = await browser.tabs.getCurrent();
    if ( tab?.id !== undefined ) { await browser.tabs.remove(tab.id); }
});

/******************************************************************************/

async function init() {
    for ( const el of document.querySelectorAll('[data-tab-label]') ) { el.textContent = tabLabel(el.dataset.tabLabel); }
    const session = await sendMessage({ what: MSG_COOKIE_CLICKER_AUTODENY_GET });
    renderCookieChoices(session?.cookieBannerAction);
    await renderLanguages();
    document.addEventListener('visibilitychange', onVisible);
    self.addEventListener('pagehide', ( ) => { document.removeEventListener('visibilitychange', onVisible); }, { once: true });
}

init().catch(reason => {
    console.error('[uBlock-Dynamic] welcome page:', reason);
    showStatus(TEXT.notSaved);
});
