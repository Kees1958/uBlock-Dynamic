// ── tools/build/world-languages.mjs ───────────────────────────────────────────────────
// (11.5.2, owner's decision 2027-01-01) The language filters that only the WORLD scope has (build-options.mjs): Dynamic Ad
// Shield. uBlock Dynamic (WEST) never builds them. Each becomes two rulesets, like every other language filter: the filter and
// its unsafe-rule companion.
//
// Left out of every list here: hide rules that name a script's address (script[src…]). A script is never visible, so such a
// rule hides nothing, and the address looks like remote code to the Chrome Web Store.
//
// Public interface: WORLD_LANGUAGES, WORLD_SPLIT_LISTS, WORLD_UNSAFE_COMPANIONS, worldLanguageLists()
// Dependencies: fetch-helpers.mjs, list-directives.mjs, npm-package.mjs. No state.
import { applyScriptletTrustGate, fetchListText } from './fetch-helpers.mjs';
import { fetchLatestPackageMeta, fetchPackageTarball, readPackageFile } from './npm-package.mjs';
import { applyListDirectives } from './list-directives.mjs';

// ── Settings (one place) ──
const GITHUB = 'https://raw.githubusercontent.com/';
const ADGUARD = `${GITHUB}AdguardTeam/FiltersRegistry/master/filters/`;
const COMPANION_SUFFIX = '_unsafe';
const SCRIPT_ADDRESS_HIDE_RULE_RE = /#@?\??#[^#]*\bscript\[(?:data-)?src/i;
// "copyOf": the file stands in AdGuard's repository but is somebody else's list. Trusted scriptlets are accepted from AdGuard's
// own lists only (js/data/scriptlet-policy.js, decided by address), so such a list is judged under its own name.
const SOURCE = Object.freeze({
    adguard: dir => ({ url: `${ADGUARD}${dir}/filter.txt` }),
    copyOf:  (owner, dir) => ({ url: `${ADGUARD}ThirdParty/${dir}/filter.txt`, judgedAs: owner }),
    github:  file => ({ url: `${GITHUB}${file}` }),
    npm:     (pkg, file) => ({ npm: pkg, file, url: `https://www.npmjs.com/package/${pkg}` }),
});

// Smallest first (rules counted 2026-12-29).
export const WORLD_LANGUAGES = Object.freeze([
    { id: 'vietnamese', language: 'Vietnamese', by: 'ABPVN',           locales: [ 'vi' ],       source: SOURCE.github('abpvn/abpvn/master/filter/abpvn_ublock.txt') },
    { id: 'persian',    language: 'Persian',    by: 'PersianBlocker',  locales: [ 'fa' ],       source: SOURCE.copyOf('PersianBlocker', 'filter_235_PersianBlocker') },
    { id: 'thai',       language: 'Thai',       by: 'EasyList',        locales: [ 'th' ],       source: SOURCE.github('easylist-thailand/easylist-thailand/master/subscription/easylist-thailand.txt') },
    { id: 'arabic',     language: 'Arabic',     by: 'Liste AR',        locales: [ 'ar' ],       source: SOURCE.github('easylist/listear/master/Liste_AR.txt') },
    { id: 'hebrew',     language: 'Hebrew',     by: 'EasyList',        locales: [ 'he', 'iw' ], source: SOURCE.github('easylist/EasyListHebrew/master/EasyListHebrew.txt') },
    { id: 'korean',     language: 'Korean',     by: 'filterslists-KO', locales: [ 'ko' ],       source: SOURCE.npm('@filteringdev/filterslists-ko', 'dist/filterslist-uBlockOrigin-classic.txt') },
    { id: 'turkish',    language: 'Turkish',    by: 'AdGuard',         locales: [ 'tr' ],       source: SOURCE.adguard('filter_13_Turkish') },
    { id: 'ukrainian',  language: 'Ukrainian',  by: 'AdGuard',         locales: [ 'uk' ],       source: SOURCE.adguard('filter_23_Ukrainian') },
    { id: 'japanese',   language: 'Japanese',   by: 'AdGuard',         locales: [ 'ja' ],       source: SOURCE.adguard('filter_7_Japanese') },
    { id: 'indonesian', language: 'Indonesian', by: 'ABPindo',         locales: [ 'id', 'ms' ], source: SOURCE.github('ABPindo/indonesianadblockrules/master/subscriptions/abpindo.txt') },
    { id: 'indian',     language: 'Indian languages', by: 'IndianList',
      locales: [ 'as', 'bn', 'gu', 'hi', 'kn', 'ml', 'mr', 'ne', 'pa', 'si', 'ta', 'te' ],      source: SOURCE.copyOf('IndianList', 'filter_253_IndianList') },
    { id: 'chinese',    language: 'Chinese',    by: 'AdGuard',         locales: [ 'zh' ],       source: SOURCE.adguard('filter_224_Chinese') },
    { id: 'russian',    language: 'Russian',    by: 'AdGuard',         locales: [ 'ru', 'be', 'kk' ], source: SOURCE.adguard('filter_1_Russian') },
].map(l => Object.freeze({ ...l, rulesetId: `ruleset_world_${l.id}` })));

// (next version) Not languages: the two halves that uBlock Dynamic ships inside another list (filter-lists.mjs).
export const WORLD_SPLIT_LISTS = Object.freeze({
    AD_SHIELD:   Object.freeze({ id: 'ruleset_world_adshield', name: 'Block Ad-Shield anti-adblock (HaGeZi and uBlock Origin)' }),
    ADULT_SITES: Object.freeze({ id: 'ruleset_world_adult_sites', name: 'Advertisements on the top 25 adult sites' }),
});

// ruleset id -> its unsafe-rule companion, as js/data/ruleset-companions.js UNSAFE_RULE_COMPANIONS has it for the other lists.
// An extension that ships WORLD adds these pairs there, so switching a filter switches its companion too.
export const WORLD_UNSAFE_COMPANIONS = Object.freeze(Object.fromEntries(
    [ ...WORLD_LANGUAGES.map(l => l.rulesetId), ...Object.values(WORLD_SPLIT_LISTS).map(l => l.id) ].map(id => [ id, `${id}${COMPANION_SUFFIX}` ])));

async function fetchSource({ url, npm, file, judgedAs }) {
    if ( npm === undefined ) { return applyScriptletTrustGate(judgedAs ?? url, await fetchListText(url)); }
    const meta = await fetchLatestPackageMeta(npm);
    const text = readPackageFile(await fetchPackageTarball(npm, meta), file, `${npm}@${meta.version}`);
    return applyScriptletTrustGate(url, applyListDirectives(url, text));
}

export function withoutScriptAddressRules(text) {
    return text.split('\n').filter(line => SCRIPT_ADDRESS_HIDE_RULE_RE.test(line) === false).join('\n');
}

// The entries for FILTER_LISTS (filter-lists.mjs), built only for the WORLD scope.
export function worldLanguageLists() {
    return WORLD_LANGUAGES.map(l => ({
        id:       l.rulesetId,
        name:     `${l.language} filter (${l.by})`,
        language: l.language,
        category: 'language-filter',
        url:      l.source.url,
        customFetch: async ( ) => withoutScriptAddressRules(await fetchSource(l.source)),
        locales:  [ ...l.locales ],
        enabled:  false,
    }));
}
