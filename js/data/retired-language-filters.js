// ── retired-language-filters.js ──────────────────────────────────────────────
// (next version, owner's decision 2027-01-01) A language filter that became a ROW of another one: Portuguese is now part of the Spanish &
// Portuguese filter. Converts the choices stored before, in the extension's storage and in a settings backup.
//
// Two stored things describe a language filter (js/core/static-rulesets.js, js/core/language-filter-countries.js):
//   overrides — { rulesetId: true | false }     the switch
//   countries — { rulesetId: [ rowId, … ] }     the rows shown for a filter with rows
//
// Public interface:
//   convertRetiredLanguageChoices(overrides, countries) — { overrides, countries } converted copies, or null when there is
//                                                         nothing to convert. Running it again on its own result gives null.
// Read by: js/core/static-rulesets.js (every start), js/workflow/settings-routes.js (restoring a backup).
// Pure: no imports, no state — nothing to initialise, clear or release.
// ─────────────────────────────────────────────────────────────────────────────

// retired filter -> the filter and the row it became
const RETIRED_INTO_ROW = Object.freeze({
    ruleset_easylist_portuguese: Object.freeze({ into: 'ruleset_adguard_spanish', row: 'pt' }),
});
// A filter that had no rows before: its own old choice means this row.
const FORMER_SINGLE_ROW = Object.freeze({ ruleset_adguard_spanish: 'es' });

export function convertRetiredLanguageChoices(overrides, countries) {
    const outOverrides = { ...overrides }, outCountries = { ...countries };
    let changed = false;
    function addRow(id, row) {
        const rows = outCountries[id] ?? [];
        if ( rows.includes(row) === false ) { outCountries[id] = [ ...rows, row ]; }
    }
    for ( const [ id, row ] of Object.entries(FORMER_SINGLE_ROW) ) {
        if ( outOverrides[id] === true && (outCountries[id] ?? []).length === 0 ) { addRow(id, row); changed = true; }
    }
    for ( const [ retired, { into, row } ] of Object.entries(RETIRED_INTO_ROW) ) {
        if ( Object.hasOwn(outOverrides, retired) === false ) { continue; }
        if ( outOverrides[retired] === true ) { outOverrides[into] = true; addRow(into, row); }
        delete outOverrides[retired];
        changed = true;
    }
    return changed ? { overrides: outOverrides, countries: outCountries } : null;
}
