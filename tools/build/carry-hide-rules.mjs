// ── tools/build/carry-hide-rules.mjs ──────────────────────────────────────────────────
// (11.4.2; next version: for every filter list) The fast (skip-review) update's step for hide rules: writes into the Bad filter fixes
// rule file what changed in each list's hide rules since the published normal files (js/core/hide-rule-carrier.js). Those are still
// the ones of the last FULL release, so the difference is always complete, whatever fast updates came between.
// Public interface: carryHideRuleChanges(freshDir, publishedDir, listIds) — { summary, dataFiles }; throws when it cannot be done
//   safely. `listIds`: only these lists are brought up to date, the others keep what the published package carried (empty = all).
// Dependencies: js/core/hide-rule-carrier.js. Reads and writes files only; no state is kept.
import fs from 'node:fs';
import path from 'node:path';
import { QUICKFIXES_RULESET_ID } from '../../js/core/builtin-exemption-carriers.js';
import { buildHideRuleCarrier, diffHideRules, isHideRuleCarrier, readHideRuleCarrier } from '../../js/core/hide-rule-carrier.js';
import { encodeSiteTable } from '../../js/util/cosmetic-specific-data.js';

// ── Settings (one place) ──
const INDEX_FILE = 'cosmetic-files.json';               // every list with a hide-rule file, and that file's version stamp
const RULE_FILE = `${QUICKFIXES_RULESET_ID}.json`;      // holds the one carrier
const REFUSED_SHOWN = 10;                               // sites named per list in the summary
function dataFileOf(id) { return `${id}-cosmetic-specific.json`; }

function read(dir, name) { return JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')); }

export function carryHideRuleChanges(freshDir, publishedDir, listIds = new Set()) {
    function isAsked(id) { return listIds.size === 0 || listIds.has(id); }
    // GUARD: published code that does not know the carrier would ignore the changes silently.
    const publishedCarrier = readHideRuleCarrier(read(publishedDir, RULE_FILE));
    if ( publishedCarrier === null ) { throw new Error('the published package has no hide-rule carrier for all lists — hide rules need a full release first'); }
    // The Bad filter fixes rules themselves are only new when that list was asked for.
    const rules = read(isAsked(QUICKFIXES_RULESET_ID) ? freshDir : publishedDir, RULE_FILE);
    const at = rules.findIndex(isHideRuleCarrier);
    if ( at < 0 ) { throw new Error(`${RULE_FILE}: no hide-rule carrier in it`); }

    const publishedVersions = new Map(read(publishedDir, INDEX_FILE).map(e => [ e.id, e.v ]));
    const freshIds = new Set(read(freshDir, INDEX_FILE).map(e => e.id));
    const lists = {}, lines = [], dataFiles = new Set();
    for ( const [ id, of ] of publishedVersions ) {
        if ( isAsked(id) === false ) {
            if ( Object.hasOwn(publishedCarrier.lists, id) ) { lists[id] = publishedCarrier.lists[id]; }
            continue;
        }
        // A list without hide rules in this build: all its sites are withdrawn.
        const now = freshIds.has(id) ? read(freshDir, dataFileOf(id)) : encodeSiteTable(new Map());
        const { sites, refused } = diffHideRules(read(publishedDir, dataFileOf(id)), now);
        const changed = Object.keys(sites).length;
        if ( changed > 0 ) { lists[id] = { of, sites }; }
        if ( refused.length === 0 ) { dataFiles.add(dataFileOf(id)); }
        if ( changed + refused.length > 0 ) {
            lines.push(`  ${id}: ${changed} site(s)` + (refused.length > 0 ? `; NOT carried (a character that is not plain ASCII or a "<", or too many rules; needs a full release): ${refused.slice(0, REFUSED_SHOWN).join(', ')}${refused.length > REFUSED_SHOWN ? ` and ${refused.length - REFUSED_SHOWN} more` : ''}` : ''));
        }
    }
    for ( const id of freshIds ) {   // a fast update cannot add a file
        if ( publishedVersions.has(id) === false && isAsked(id) ) { lines.push(`  ${id}: has hide rules for the first time — needs a full release`); }
    }
    rules[at] = buildHideRuleCarrier(rules[at].id, lists);
    // Same layout as a full build while there is nothing to carry, so an unchanged file stays byte-identical; otherwise one rule per
    // line, because the indented form would make the carried data about three times as large.
    const text = Object.keys(lists).length === 0 ? JSON.stringify(rules, null, 2) : `[\n${rules.map(r => JSON.stringify(r)).join(',\n')}\n]`;
    fs.writeFileSync(path.join(freshDir, RULE_FILE), text, 'utf8');
    return { dataFiles, summary: [ 'Hide rules carried along (changed sites per list):', ...(lines.length > 0 ? lines : [ '  none' ]) ].join('\n') };
}
