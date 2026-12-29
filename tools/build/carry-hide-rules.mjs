// ── tools/build/carry-hide-rules.mjs ──────────────────────────────────────────────────
// (11.4.2) The fast (skip-review) update's step for hide rules: writes into the freshly built rule file of the Bad filter fixes
// list what changed in its hide rules since the published normal file (js/core/hide-rule-carrier.js). The published package's
// normal file is still the one of the last FULL release, so the difference is always complete, whatever fast updates came between.
// Public interface: carryHideRuleChanges(freshDir, publishedDir) — { summary, dataFile }; throws when it cannot be done safely
// Dependencies: js/core/hide-rule-carrier.js. Reads and writes files only; no state is kept.
import fs from 'node:fs';
import path from 'node:path';
import { QUICKFIXES_RULESET_ID } from '../../js/core/builtin-exemption-carriers.js';
import { buildHideRuleCarrier, diffHideRules, isHideRuleCarrier, readHideRuleCarrier } from '../../js/core/hide-rule-carrier.js';

export function carryHideRuleChanges(freshDir, publishedDir) {
    const dataFile = `${QUICKFIXES_RULESET_ID}-cosmetic-specific.json`, ruleFile = `${QUICKFIXES_RULESET_ID}.json`;
    function read(dir, name) { return JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')); }
    // GUARD: published code that does not know the carrier would ignore the changes silently.
    if ( readHideRuleCarrier(read(publishedDir, ruleFile)) === null ) { throw new Error('the published package has no hide-rule carrier — hide rules need a full release first'); }
    const published = read(publishedDir, dataFile);
    const { sites, refused } = diffHideRules(published, read(freshDir, dataFile));
    const rules = read(freshDir, ruleFile);
    const at = rules.findIndex(isHideRuleCarrier);
    if ( at < 0 ) { throw new Error(`${ruleFile}: this build wrote no hide-rule carrier`); }
    rules[at] = buildHideRuleCarrier(rules[at].id, published.v, sites);
    fs.writeFileSync(path.join(freshDir, ruleFile), JSON.stringify(rules, null, 2), 'utf8');
    const changed = Object.keys(sites);
    return {
        dataFile: refused.length === 0 ? dataFile : null,
        summary: `Hide rules of the Bad filter fixes list carried along for ${changed.length} changed site(s): ${changed.join(', ') || 'none'}.` +
            (refused.length > 0 ? `\nNOT carried (a character that is not plain ASCII or a "<", or too many rules; needs a full release): ${refused.join(', ')}` : ''),
    };
}
