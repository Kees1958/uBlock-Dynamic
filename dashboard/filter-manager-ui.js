// ── filter-manager-ui.js ────────────────────────────────────────────────────────
// Dashboard "Filter (block) lists" and "Import ABP rules" tabs: the ABP-import editor (save, file import/export,
// "saved but not applied" notice) and the filter-list / language-filter toggles.
// ─────────────────────────────────────────────────────────────────────────────
import { sendMessage } from '../js/data/ext.js';
import { formatSandboxApplyNotice } from '../js/data/editor-annotations.js';
import { dom, qs$ } from '../js/ui/dom.js';
import { languageRowLabel, shownLanguageRows } from '../js/data/language-filter-label.js';
import { loadRulesetDetailsMap } from '../js/data/ruleset-details-loader.js';
import { TRACKING_FILTERS, TRACKING_FILTER_RULESET_IDS } from '../js/data/tracking-filters.js';
import { checkImportFileSize } from '../js/util/input-limits.js';
import { mergeImportedRules } from '../js/core/merge-imported-rules.js';

/******************************************************************************/

async function startsSandboxEditor() {
    if ( startsSandboxEditor.editor ) { return; }

    const { FilterEditor } = await import('../js/ui/filter-editor.js');

    const SandboxFilterEditor = class extends FilterEditor {
        async saveContent() {
            if ( this.contentChanged() === false ) { return; }
            const result = await sendMessage({ what: 'setSandboxFilters', text:  this.getContent() });
            // (10.7.6) Show what was STORED: refused lines come back commented out with "! Rejected: <reason>"
            // beneath (red). Until now the editor kept the typed text, so the reason only appeared after the
            // dashboard was reopened — a refused line looked accepted.
            const stored = await sendMessage({ what: 'getSandboxFilters' });
            if ( typeof stored === 'string' && stored !== this.getContent() ) { this.setContent(stored); }
            reportSandboxApplyResult(result, stored);
            await super.saveContent();
        }
        async loadContent() {
            const text = await sendMessage({ what: 'getSandboxFilters' });
            await super.loadContent(text);
        }
        updateView(...args) {
            super.updateView(...args);
            const count = this.getContent().split('\n').reduce((n, line) => {
                const t = line.trim();
                if ( t === '' ) { return n; }
                if ( t.charAt(0) === '!' || t.charAt(0) === '#' ) { return n; }
                return n + 1;
            }, 0);
            dom.text('#sandboxRuleCount', count !== 0 ? `${count}` : '');
        }
    }

    startsSandboxEditor.editor = new SandboxFilterEditor(qs$('#sandboxEditor .cm-container'));
    await startsSandboxEditor.editor.loadContent();
}

export async function initSandboxEditor() {
    return startsSandboxEditor();
}

startsSandboxEditor();

/******************************************************************************/
// Import ABP rules tab — Export/Import for the sandbox editor's own raw
// text. Same Blob/download + hidden-file-input pattern as custom-rules.js's
// exportCustomRules()/importCustomRulesFromFile() (C21) — .txt, not JSON,
// since this is plain filter-list text, not a structured payload.
//
// Import APPENDS rather than replaces — never destroys existing content
// on import, only adds to it (with a separator comment marking where the
// imported text starts) — explicit design choice given the destructive-
// replace shape is the more failure-prone one for a raw-text editor like
// this. Goes through the editor's own public API only (setContent()/
// loadContent() — see js/ui/filter-editor.js) — never a raw DOM write to
// the CodeMirror container, which would desync the editor's own internal
// view state from what's actually rendered.
// (11.4.1) Rules that are already in the box are skipped (js/core/merge-imported-rules.js).
/******************************************************************************/

const elSandboxIoStatus = qs$('#sandboxIoStatus');

function showSandboxIoStatus(message, isError = false) {
    elSandboxIoStatus.textContent = message;
    elSandboxIoStatus.classList.toggle('error', isError);
    elSandboxIoStatus.hidden = false;
}

// (10.7.6) countRejectedLines() / formatSandboxApplyNotice() / formatRulesNotAppliedMessage() live in
// js/data/editor-annotations.js (pure, shared with settings-io.js and testable in Node).

// Shows the failure next to the editor; a later successful save clears an earlier failure notice
// (an ordinary info notice, e.g. "Exported ABP rules.", is left alone).
function reportSandboxApplyResult(result, storedText) {
    const notice = formatSandboxApplyNotice(result, storedText);
    if ( notice !== null ) {
        showSandboxIoStatus(notice.text, notice.isError);
        return;
    }
    if ( elSandboxIoStatus.classList.contains('error') ) {
        elSandboxIoStatus.hidden = true;
        elSandboxIoStatus.classList.remove('error');
    }
}

async function exportSandboxFilters() {
    const text = await sendMessage({ what: 'getSandboxFilters' });
    const blob = new Blob([ text ?? '' ], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const date = new Date().toISOString().slice(0, 10);
    const a = dom.create('a');
    a.href = url;
    a.download = `uBlock-Dynamic-abp-import-${date}.txt`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    self.setTimeout(() => URL.revokeObjectURL(url), DOWNLOAD_URL_REVOKE_DELAY_MS);
    showSandboxIoStatus('Exported ABP rules.');
}

async function importSandboxFiltersFromFile(file) {
    // (11.0.2, C50) Size checked before the file is read.
    const sizeCheck = checkImportFileSize(file);
    if ( sizeCheck.ok === false ) {
        showSandboxIoStatus(`Import failed — ${sizeCheck.error}.`, true);
        return;
    }
    let importedText;
    try {
        importedText = await file.text();
    } catch (reason) {
        showSandboxIoStatus(`Import failed — could not read the file (${reason.message}).`, true);
        return;
    }
    importedText = (importedText ?? '').trim();
    if ( importedText === '' ) {
        showSandboxIoStatus('Nothing to import — the file was empty.', true);
        return;
    }
    const existingText = await sendMessage({ what: 'getSandboxFilters' });
    const merged = mergeImportedRules(existingText, importedText, new Date().toISOString().slice(0, 10));
    if ( merged.added === 0 ) {                               // nothing to save, so nothing to compile again
        showSandboxIoStatus(merged.skipped === 0 ? 'Nothing to import — the file has no rules.' : 'Nothing to import — all rules in the file are already here.');
        return;
    }
    const result = await sendMessage({ what: 'setSandboxFilters', text: merged.text });
    // Refresh the editor's own displayed content from the now-confirmed
    // backend state — treats the editor as a view of that state, same
    // as its own initial loadContent() call above.
    await startsSandboxEditor.editor?.loadContent();
    const notice = formatSandboxApplyNotice(result, await sendMessage({ what: 'getSandboxFilters' }));
    if ( notice?.isError ) {
        showSandboxIoStatus(notice.text, true);
        return;
    }
    const counts = `${merged.added} rule${merged.added === 1 ? '' : 's'} added${merged.skipped === 0 ? '' : `, ${merged.skipped} already there and skipped`}.`;
    showSandboxIoStatus(notice ? `${counts} ${notice.text}` : counts);
}

dom.on('#exportSandboxFilters', 'click', ev => {
    if ( ev.isTrusted !== true ) { return; }
    exportSandboxFilters();
});

dom.on('#importSandboxFilters', 'click', ev => {
    if ( ev.isTrusted !== true ) { return; }
    qs$('#importSandboxFiltersFile').click();
});

dom.on('#importSandboxFiltersFile', 'change', async ev => {
    const file = ev.target.files?.[0];
    ev.target.value = '';
    if ( !file ) { return; }
    await importSandboxFiltersFromFile(file);
});

/******************************************************************************/
// Static ruleset toggles + language filter dropdown
/******************************************************************************/

import {
    MSG_GET_ENABLED_RULESETS,
    MSG_SET_RULESET_ENABLED,
    MSG_GET_LANGUAGE_FILTER_COUNTRIES,
    MSG_SET_LANGUAGE_FILTER_COUNTRIES,
} from '../js/data/message-types.js';
import { DOWNLOAD_URL_REVOKE_DELAY_MS } from '../js/data/timing-constants.js';

// (10.7.6, audit 10.7.5 D-9) Every filter-list switch goes through here: Chrome can refuse to switch a list on (too
// many lists on, or the static rule budget used up). The refusal is shown above the lists and the caller sets its
// switch back — before, it was only logged and the switch showed "on" for a list that was not active.
// Returns true when the list is now in the requested state.
const elFilterListsStatus = qs$('#filterListsStatus');
// The rulesets that are on, as this page knows them. INIT: initRulesetToggles(); kept current here; RELEASE: with the page.
const rulesetsOn = new Set();
async function requestRulesetEnabled(id, enabled, shownName) {
    const result = await sendMessage({ what: MSG_SET_RULESET_ENABLED, id, enabled });
    if ( result?.ok === false ) {
        const name = shownName ?? (await loadRulesetDetails()).get(id)?.name ?? id;
        elFilterListsStatus.textContent = `"${name}" could not be switched ${enabled ? 'on' : 'off'}: ${result.error}`;
        elFilterListsStatus.classList.add('error');
        elFilterListsStatus.hidden = false;
        return false;
    }
    elFilterListsStatus.hidden = true;   // a later success clears an earlier refusal
    if ( enabled ) { rulesetsOn.add(id); } else { rulesetsOn.delete(id); }
    return true;
}

// The individually-selectable "default" filter lists, in panel row order (10.1.1: ids only). The
// DISPLAY NAME of each row now comes from the central names in ruleset-details.json (generated from
// tools/build/filter-lists.mjs), the same source the language filters and the DNR monitor use, so a
// rename is made once, in the build config. The id list itself stays hand-maintained on purpose: these
// are a curated subset of always-visible rows (no add/remove dropdown) that also feed the aggregate
// summary line (updateFilterGroupSummary()), and most other 'default'-category rulesets (e.g.
// ruleset_peterlowe) have no row here. Folding that into a generated list would need an explicit
// "show in this panel" flag per entry, which is a real option but not one this change made unasked.
const DEFAULT_FILTER_IDS = Object.freeze([
    // Row order in the panel = order here. (11.2.1) Shown under "Advertising filters"; the tracking filters (HaGeZi
    // Light among them) are the second group, declared in js/data/tracking-filters.js.
    'ruleset_adguard_base',
    // (10.0.7) always-on Built-in default, moved out of the Worry-free rows.
    'ruleset_annoyances',
    'ruleset_adguard_antiadblock',
    'ruleset_antiadmiral',
    'ruleset_badfilter_quickfixes',
]);

// Language-filter labels (10.0.5): no longer a hand-maintained map here —
// every id's display name, and the full set of ids to show at all, now
// comes from ruleset-details.json's `category: 'language-filter'`
// entries (see tools/build/build-steps.mjs). A new country/language
// filter added to tools/build/filter-lists.mjs appears here automatically
// on the next build — no edit to this file or dashboard.html required.

/******************************************************************************/

// ── Combined language filters (10.4.5, owner's decision) ───────────────────
// A combined filter (Balkan, Baltic states, Spanish & Portuguese — ruleset-details.json `countries`) is ONE stored ruleset shown as
// separate rows. (next version, owner 2027-01-01) That is internal: for the user every row is a language of its own, with its own
// switch. The shared ruleset is on while at least one of its rows is on (applyLanguageRows()); rows that are on are stored.
// Which countries were added lives in the service worker (js/core/language-filter-countries.js).
const COUNTRY_OPTION_SEPARATOR = '|';   // dropdown value of a country: "<ruleset id>|<country id>"

function languageOptionValue(id, countryId) {
    return countryId ? `${id}${COUNTRY_OPTION_SEPARATOR}${countryId}` : id;
}

// The ids of the rows of one combined filter that are switched on (the DOM is the dashboard's view of the stored list).
function switchedOnRowIds(id) {
    return [ ...document.querySelectorAll(`#languageFilterRows .language-filter-row[data-ruleset="${id}"][data-country]`) ]
        .filter(row => row.querySelector('.ruleset-toggle')?.checked === true)
        .map(row => row.dataset.country);
}

// Brings a combined filter in line with the rows that are on: the ruleset first (Chrome can refuse), then the stored rows.
// Chrome is asked only when the ruleset's state changes: that takes about a second. False = refused, nothing stored.
async function applyLanguageRows(id, rowIds, shownName) {
    const on = rowIds.length > 0;
    if ( on !== rulesetsOn.has(id) && await requestRulesetEnabled(id, on, shownName) === false ) { return false; }
    await sendMessage({ what: MSG_SET_LANGUAGE_FILTER_COUNTRIES, rulesetId: id, countryIds: rowIds });
    return true;
}

// Changes to language rows run one after another: two quick clicks on rows of the same filter would overwrite each other.
// INIT: a settled promise. Holds only the last change; a failed one is logged and does not stop the next. RELEASE: with the page.
let lastLanguageChange = Promise.resolve();
function inTurn(change) {
    lastLanguageChange = lastLanguageChange.then(change).catch(err => { console.error('[uBlock-Dynamic] language filter change failed:', err); });
    return lastLanguageChange;
}

// Render one language filter row with a toggle and a remove (×) button. `country` is set for a country row of
// a combined filter, undefined for an ordinary language filter (and for a combined filter that is on without
// any stored country row — shown as one row under its own name so its state is never hidden).
function renderLanguageFilterRow(id, entry, enabled, country) {
    const container = qs$('#languageFilterRows');
    if ( !container ) { return; }

    const row = document.createElement('div');
    row.className = 'static-filter-row language-filter-row';
    row.dataset.ruleset = id;
    if ( country ) { row.dataset.country = country.id; }

    const nameSpan = document.createElement('span');
    nameSpan.className = 'static-filter-name';
    const label = languageRowLabel(entry, country) || id;
    nameSpan.textContent = label;

    // Toggle — this row only; another row of the same combined filter keeps its own state.
    const toggleLabel = document.createElement('label');
    toggleLabel.className = 'static-filter-toggle';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.className = 'ruleset-toggle';
    cb.dataset.ruleset = id;
    cb.checked = enabled;
    cb.addEventListener('change', () => inTurn(async () => {
        cb.disabled = true;
        const done = country
            ? await applyLanguageRows(id, switchedOnRowIds(id), label)
            : await requestRulesetEnabled(id, cb.checked, label);
        if ( done === false ) { cb.checked = !cb.checked; }
        cb.disabled = false;
        updateLanguageFiltersSummary();
    }));
    const track = document.createElement('span');
    track.className = 'toggle-track';
    const thumb = document.createElement('span');
    thumb.className = 'toggle-thumb';
    track.appendChild(thumb);
    toggleLabel.append(cb, track);

    // Remove button — removes the row; the ruleset is turned off when no row of it is left.
    const removeBtn = document.createElement('button');
    removeBtn.className = 'language-filter-remove';
    removeBtn.title = country ? `Remove ${country.name}` : 'Remove this language filter';
    removeBtn.textContent = '×';
    removeBtn.addEventListener('click', () => inTurn(async () => {
        row.remove();
        const opt = qs$(`#languageFilterSelect option[value="${languageOptionValue(id, country?.id)}"]`);
        if ( opt ) { opt.disabled = false; }
        if ( country ) { await applyLanguageRows(id, switchedOnRowIds(id), label); } else { await requestRulesetEnabled(id, false, label); }
        updateLanguageFiltersSummary();
    }));

    row.append(nameSpan, toggleLabel, removeBtn);
    container.appendChild(row);

    // Mark dropdown option as already added
    const opt = qs$(`#languageFilterSelect option[value="${languageOptionValue(id, country?.id)}"]`);
    if ( opt ) { opt.disabled = true; }
}

// Sums rawLineCount/ruleCount across only the language filter rows
// currently in the DOM AND toggled on — same shape as
// updateFilterGroupSummary(), same
// rawLineCount-not-domainCount reasoning (see updateFilterGroupSummary()'s
// own inline comment). A language filter can be added-then-toggled-off
// without being removed (the switch vs. the × button are two different
// actions), so this checks .checked, not just row presence.
async function updateLanguageFiltersSummary() {
    const el = qs$('#languageFiltersSummary');
    if ( !el ) { return; }
    const details = await loadRulesetDetails();
    let rawLines = 0;
    let rules = 0;
    const counted = new Set();   // (10.4.5) several country rows can share one ruleset: count it once
    for ( const cb of document.querySelectorAll('#languageFilterRows .ruleset-toggle') ) {
        if ( cb.checked !== true || counted.has(cb.dataset.ruleset) ) { continue; }
        counted.add(cb.dataset.ruleset);
        const entry = details.get(cb.dataset.ruleset);
        if ( !entry ) { continue; }
        rawLines += entry.rawLineCount ?? 0;
        rules    += entry.ruleCount ?? 0;
    }
    if ( rawLines === 0 && rules === 0 ) {
        el.textContent = '';
        return;
    }
    el.textContent = `Total of ${rawLines.toLocaleString()} raw filter lines blocked with ` +
        `DNR ${rules.toLocaleString()} rules `;
    const marker = document.createElement('span');
    marker.className = 'static-filter-footnote-marker';
    marker.textContent = '(hover over for info)';
    marker.title = 'Only counts the language filters enabled above, in addition to the built-in filter lists\' own totals.';
    el.appendChild(marker);
}

/******************************************************************************/
// Default filter rows + aggregate "N domains blocked with N rules" summary
/******************************************************************************/

// ruleset-details.json is a build-time-generated, bundled extension file
// (tools/build/run-full.mjs writes it fresh every build — domainCount/
// paramCount/ruleCount are real numbers from what was actually shipped,
// not estimated). Fetch-and-cache moved to js/data/ruleset-details-
// loader.js (10.0.5) — the Matrix panel needs the same data (ruleset id
// -> human name, for its "more info" rule-summary line) and previously
// had no path to it at all; this is the single shared implementation
// both pages now import, rather than a second hand-copied fetch (C21).
// The BUG FIX this used to document in place (v9.2.0 — cache the
// in-flight PROMISE, not a not-yet-populated Map, so two concurrent
// callers can't race) carried over unchanged into the shared module.
const loadRulesetDetails = loadRulesetDetailsMap;

// ── Filter groups (11.2.1) ──────────────────────────────────────────────────
// The two always-visible groups of on/off lists on this tab — "Advertising filters" and "Tracking filters" — declared
// once here: rows, summary line, the order of ids and the info text of the summary. Both are ordinary filter lists,
// switched through requestRulesetEnabled() (until 11.2.0 the tracking rows were Seamless surfing settings).
// `labels` only where a row's text is not the ruleset's central name (ruleset-details.json).
const ADVERTISING_SUMMARY_INFO = 'For performance reasons, generic (cosmetic) rules are dropped. Rules are kept only for websites in Europe (except Moldova, Belarus, Ukraine and Russia), the Americas, Australia and New Zealand. '
    + 'This extension uses AdGuard\'s way of organizing filter lists and uBO-lite\'s way of applying them — almost all of AdGuard\'s functionality, with uBO-lite\'s speed and memory usage.';
const TRACKING_SUMMARY_INFO = 'Counts only the lists ticked above. Each list brings its own exceptions for websites that would '
    + 'otherwise break (AdGuard and EFF Privacy Badger); they are switched on and off with it.';
const FILTER_GROUPS = Object.freeze([
    Object.freeze({ rowsSelector: '#defaultFilterRows',  summarySelector: '#defaultFiltersSummary',
        ids: DEFAULT_FILTER_IDS, labels: new Map(), info: ADVERTISING_SUMMARY_INFO }),
    Object.freeze({ rowsSelector: '#trackingFilterRows', summarySelector: '#trackingFiltersSummary',
        ids: TRACKING_FILTER_RULESET_IDS,
        labels: new Map(TRACKING_FILTERS.filter(f => f.label !== undefined).map(f => [ f.rulesetId, f.label ])),
        info: TRACKING_SUMMARY_INFO }),
]);

// Render one row — plain checkbox + label (not the toggle-switch styling — that's kept only for language filters,
// which are dynamically added/removed from a dropdown and pair naturally with a switch + remove button; these rows
// are permanent, so a plain checkbox matches the rest of this panel).
function renderFilterRow(group, id, enabled, name) {
    const container = qs$(group.rowsSelector);
    if ( !container ) { return; }

    const row = document.createElement('div');
    row.className = 'static-filter-row';
    row.dataset.ruleset = id;

    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.id = `filterRow_${id}`;
    cb.className = 'ruleset-toggle';
    cb.dataset.ruleset = id;
    cb.checked = enabled;
    // Wiring (message send + summary refresh) happens once, uniformly, in initRulesetToggles()'s own
    // `.ruleset-toggle` loop below — not here, to avoid double-attaching a change listener (this row is appended to
    // the DOM before that loop runs, so it's already included in it).

    const nameLabel = document.createElement('label');
    nameLabel.className = 'static-filter-name';
    nameLabel.htmlFor = cb.id;
    nameLabel.textContent = group.labels.get(id) ?? name ?? id;   // central name; raw id only if it is missing

    row.append(cb, nameLabel);
    container.appendChild(row);
}

// Sums rawLineCount/ruleCount across only the CURRENTLY-ENABLED lists of one group — "blocked" should reflect what's
// actually active right now, and this doubles as a live debugging aid: toggle a list off, watch the totals drop.
// Deliberately rawLineCount, NOT domainCount: domainCount only counts the coalesced-domain-shaped subset of rules
// (ruleset_adguard_base has thousands of DNR rules but far fewer domainCount, since most of its rules are per-URL-path
// patterns), so it understated such a list. rawLineCount is honest for ANY list shape: every non-comment line fetched
// from upstream, computed once at build time, never re-derived here.
async function updateFilterGroupSummary(group) {
    const el = qs$(group.summarySelector);
    if ( !el ) { return; }
    const details = await loadRulesetDetails();
    let rawLines = 0;
    let rules = 0;
    for ( const id of group.ids ) {
        const cb = document.querySelector(`${group.rowsSelector} .ruleset-toggle[data-ruleset="${id}"]`);
        if ( !cb || cb.checked !== true ) { continue; }
        const entry = details.get(id);
        if ( !entry ) { continue; }
        rawLines += entry.rawLineCount ?? 0;
        rules    += entry.ruleCount ?? 0;
    }
    el.textContent = `Total of ${rawLines.toLocaleString()} raw filter lines blocked with ` +
        `DNR ${rules.toLocaleString()} rules `;
    // Native title-attribute tooltip — same mechanism matrix/matrix-panel.js uses for its hover explanations (C21).
    const marker = document.createElement('span');
    marker.className = 'static-filter-footnote-marker';
    marker.textContent = '(hover over for info)';
    marker.title = group.info;
    el.appendChild(marker);
}

function updateFilterGroupSummaries() {
    for ( const group of FILTER_GROUPS ) { updateFilterGroupSummary(group); }
}

/******************************************************************************/

async function initRulesetToggles() {
    const enabled = await sendMessage({ what: MSG_GET_ENABLED_RULESETS });
    const enabledSet = new Set(Array.isArray(enabled) ? enabled : []);
    for ( const id of enabledSet ) { rulesetsOn.add(id); }

    // Advertising and tracking filter rows (11.2.1: FILTER_GROUPS) — always visible, individually toggleable.
    const groupDetails = await loadRulesetDetails();
    for ( const group of FILTER_GROUPS ) {
        for ( const id of group.ids ) {
            renderFilterRow(group, id, enabledSet.has(id), groupDetails.get(id)?.name);
        }
    }
    updateFilterGroupSummaries();

    // Core static filter checkboxes (always-visible rows in HTML)
    for ( const cb of document.querySelectorAll('.ruleset-toggle') ) {
        cb.checked  = enabledSet.has(cb.dataset.ruleset);
        cb.disabled = false;

        cb.addEventListener('change', async () => {
            cb.disabled = true;
            if ( await requestRulesetEnabled(cb.dataset.ruleset, cb.checked) === false ) { cb.checked = !cb.checked; }
            cb.disabled = false;
            // Both group summaries: cheap enough to always refresh rather than branch on which row this is.
            updateFilterGroupSummaries();
        });
    }

    // Language filters — the full catalog now comes from ruleset-
    // details.json's category: 'language-filter' entries (10.0.5), not a
    // hardcoded id/name map here. A new country filter added at build
    // time (tools/build/filter-lists.mjs) shows up here with no edit to
    // this file or dashboard.html.
    const details = await loadRulesetDetails();
    const languageEntries = [ ...details.values() ].filter(e => e.category === 'language-filter');

    // Dropdown — one flat, alphabetical list of language names (10.0.6,
    // per explicit request: "only show language filters"). Previously
    // grouped into AdGuard/EasyList optgroups by id prefix, but that
    // distinction stopped being meaningful once a filter's content can
    // combine more than one source (see ruleset_easylist_bulgarian's own
    // comment — its id keeps the 'easylist' prefix for storage-key
    // stability even though it's no longer EasyList-only content, which
    // is exactly why grouping by id prefix would now be actively
    // misleading, not just redundant).
    // (10.4.5) A combined filter contributes one option PER COUNTRY (its countries are what people look for),
    // never one for the filter itself.
    const select = qs$('#languageFilterSelect');
    if ( select ) {
        const options = languageEntries.flatMap(entry => Array.isArray(entry.countries)
            ? entry.countries.map(c => ({ value: languageOptionValue(entry.id, c.id), label: languageRowLabel(entry, c) }))
            : [ { value: entry.id, label: languageRowLabel(entry) } ]);
        options.sort((a, b) => a.label.localeCompare(b.label));
        for ( const o of options ) {
            const opt = document.createElement('option');
            opt.value = o.value;
            opt.textContent = o.label;
            select.appendChild(opt);
        }

        select.addEventListener('change', () => {
            const [ id, countryId ] = select.value.split(COUNTRY_OPTION_SEPARATOR);
            if ( !id ) { return; }
            select.value = '';
            inTurn(async () => {
                const entry = details.get(id);
                const country = (entry?.countries ?? []).find(c => c.id === countryId);
                // (10.7.6) The list is switched on FIRST: when Chrome refuses, nothing else changes (no row, no stored row).
                const label = languageRowLabel(entry, country);
                if ( country ) {
                    // A leftover group row (on without stored rows) is replaced by the language rows.
                    const groupRow = qs$(`#languageFilterRows .language-filter-row[data-ruleset="${id}"]:not([data-country])`);
                    if ( await applyLanguageRows(id, [ ...switchedOnRowIds(id), country.id ], label) === false ) { return; }
                    groupRow?.remove();
                } else if ( await requestRulesetEnabled(id, true, label) === false ) { return; }
                renderLanguageFilterRow(id, entry, true, country);
                updateLanguageFiltersSummary();
            });
        });
    }

    // Render rows for any language filters already enabled (e.g. after reload) — js/data/language-filter-label.js.
    const storedCountries = await sendMessage({ what: MSG_GET_LANGUAGE_FILTER_COUNTRIES }) ?? {};
    for ( const { entry, country } of shownLanguageRows(languageEntries, enabledSet, storedCountries) ) {
        renderLanguageFilterRow(entry.id, entry, true, country);
    }
    updateLanguageFiltersSummary();
}

initRulesetToggles();

// "Block login-with" — feature removed entirely in v8.5.7, per explicit
// request (see CHANGELOG). Previously (v8.3.16) only its manual checkbox
// had been removed while the underlying toggle stayed driven
// automatically by Worry-free mode; now the whole mechanism is gone —
// see js/core/ruleset-manager.js and js/core/dnr-budgets.js's
// LOGIN_WITH_RULES_RETIRED_BASE_ID for the migration cleanup this left
// behind for existing installs.

// (11.2.1) The Worry-free / Seamless surfing tracker-list checkboxes (WORRY_FREE_TOGGLE_IDS, initWorryFreeToggles(),
// updateWorryFreeFiltersSummary()) were removed: those lists are the "Tracking filters" group above (FILTER_GROUPS).

// (10.3.0) The editable familiar-TLD ("safer region") list editor was removed with the feature.
