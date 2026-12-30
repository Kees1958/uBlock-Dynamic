// ── language-filter-label.js ─────────────────────────────────────────────────
// (11.5.0) Which language rows are on, and what they are called — moved here out of dashboard/filter-manager-ui.js, so the
// Filter (block) lists tab and the welcome page (welcome/welcome.js) always show the same names (one source, C21).
//
// Public interface:
//   languageRowLabel(entry, country)                       — the row's name. `entry`: a ruleset-details.json language filter;
//                                                            `country`: one of its `countries` (a combined filter) or undefined
//   languageShortName(entry, country)                      — the same without " language", for use in a sentence
//   shownLanguageRows(entries, enabledIds, storedCountries) — [ { entry, country } ] for the language filters that are on. A
//                                                            combined filter gives its stored countries; with none stored, one
//                                                            row under its own name.
//
// Pure functions: nothing to initialise, clear or release.
// ─────────────────────────────────────────────────────────────────────────────

const LANGUAGE_LABEL_SUFFIX = ' language';

// (10.4.5, owner's decision) Rows are named by LANGUAGE ("German language"), without source names; a country row
// that covers several languages (Bosnia and Herzegovina, Kosovo — `showCountry`) by the country's name.
export function languageRowLabel(entry, country) {
    const language = languageOf(entry, country);
    return language !== '' ? `${language}${LANGUAGE_LABEL_SUFFIX}` : (country?.name ?? entry?.name ?? '');
}

function languageOf(entry, country) {
    if ( country ) { return country.showCountry === true ? '' : (country.language ?? ''); }
    return entry?.language ?? '';
}

// The bare name, for a sentence: "Dutch, Bosnia and Herzegovina".
export function languageShortName(entry, country) {
    return languageOf(entry, country) || (country?.name ?? entry?.name ?? '');
}

export function shownLanguageRows(entries, enabledIds, storedCountries) {
    return entries.filter(entry => enabledIds.has(entry.id)).flatMap(entry => {
        const stored = storedCountries?.[entry.id] ?? [];
        const countries = (entry.countries ?? []).filter(c => stored.includes(c.id));
        return countries.length === 0 ? [ { entry, country: undefined } ] : countries.map(country => ({ entry, country }));
    });
}
