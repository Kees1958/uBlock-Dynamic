// ── tools/build/cmp-loader-exemptions.mjs ───────────────────────────────────
// (11.3.2, owner's decision 2026-12-02) KNOWN-BREAKAGE EXEMPTIONS for the decline-mode CMP loader blocks
// (js/data/cmp-loader-blocks.js). The cookie lists keep exception rules (@@) for sites where blocking a CMP's script
// broke the site — AdGuard alone keeps 183 for Didomi. Every such site is exempted from that CMP's block here, so the
// block never repeats a breakage the list maintainers already found.
//
// Output: js/data/cmp-loader-block-exemptions.generated.js — { [cmp]: [ hostnames ] }, read by
// js/core/cmp-loader-block-manager.js (added to the rule's excludedInitiatorDomains next to the saved-rule sites).
//
// Which exception belongs to which block: the exception's host lies on or under the block's host (or the other way
// round), or — for a path block such as '/wrapperMessagingWithoutDetection.js^' — the exception holds that path.
// Kept: the positive $domain= hostnames of such an exception. Left out and counted in the report: exceptions without
// $domain= (generic — they cannot become a per-site exemption), $app= (apps), negated domains, and wildcard domains
// such as kleber.* (DNR initiator domains take plain hostnames only).
//
// Run: during the ruleset build (stepWriteCookieNotices), or alone: node tools/build/cmp-loader-exemptions.mjs
// GUARDS: every download through fetchListText (retry, timeout, not-near-empty); a source that yields no exception at
// all is reported, never fatal; the output is fully rewritten each run (nothing stale survives).
// ─────────────────────────────────────────────────────────────────────────────

import fs from 'fs/promises';
import path from 'path';
import { pathToFileURL } from 'url';
import { ROOT } from './build-paths.mjs';
import { fetchListText } from './fetch-helpers.mjs';
import { CMP_LOADER_BLOCKS } from '../../js/data/cmp-loader-blocks.js';
import { PLAIN_HOSTNAME_RE } from '../../js/util/utils.js';

// ── Declared constants ────────────────────────────────────────────────────────
export const CMP_EXEMPTION_SOURCES = Object.freeze([
    Object.freeze({ name: 'AdGuard Cookie Notices allowlist',
        url: 'https://raw.githubusercontent.com/AdguardTeam/AdguardFilters/master/AnnoyancesFilter/Cookies/sections/cookies_allowlist.txt' }),
    Object.freeze({ name: 'uBO annoyances-cookies',
        url: 'https://raw.githubusercontent.com/uBlockOrigin/uAssets/master/filters/annoyances-cookies.txt' }),
    Object.freeze({ name: 'EasyList Cookie specific block',
        url: 'https://raw.githubusercontent.com/easylist/easylist/master/easylist_cookie/easylist_cookie_specific_block.txt' }),
    Object.freeze({ name: 'EasyList Cookie allowlist',
        url: 'https://raw.githubusercontent.com/easylist/easylist/master/easylist_cookie/easylist_cookie_allowlist.txt' }),
]);
export const CMP_EXEMPTIONS_FILE = 'js/data/cmp-loader-block-exemptions.generated.js';
const EXCEPTION_PREFIX = '@@';
const HOST_ANCHOR = '||';
const DOMAIN_OPTION_RE = /(?:^|,)domain=([^,]+)/;
const APP_OPTION_RE = /(?:^|,)app=/;
const MAX_EXEMPTIONS_PER_CMP = 2000;   // sanity bound: far above today's largest (Didomi, ~190)

// ── Matching an exception to a loader block ───────────────────────────────────
function blockKey(entry) {
    const f = entry.urlFilter;
    if ( f.startsWith(HOST_ANCHOR) ) { return { host: f.slice(2).split(/[/^*|]/)[0] }; }
    return { path: f.replace(/\^$/, '') };
}
function exceptionTarget(pattern) {
    if ( pattern.startsWith(HOST_ANCHOR) ) {
        const rest = pattern.slice(2);
        const host = rest.split(/[/^*|]/)[0];
        return { host, pathPart: rest.slice(host.length) };
    }
    return { host: '', pathPart: pattern };
}
function exceptionHits(key, target) {
    if ( key.host ) {
        const h = target.host;
        return h !== '' && (h === key.host || h.endsWith(`.${key.host}`) || key.host.endsWith(`.${h}`));
    }
    return target.pathPart.includes(key.path) || target.host.includes(key.path);
}

// One list's text → per-CMP sets (merged into `out`), with counts of what was left out (into `report`).
export function collectExemptions(text, out, report) {
    const keys = CMP_LOADER_BLOCKS.map(entry => ({ cmp: entry.cmp, key: blockKey(entry) }));
    for ( const raw of text.split('\n') ) {
        const line = raw.trim();
        if ( line.startsWith(EXCEPTION_PREFIX) === false ) { continue; }
        const body = line.slice(EXCEPTION_PREFIX.length);
        const dollar = body.lastIndexOf('$');
        const pattern = dollar === -1 ? body : body.slice(0, dollar);
        const options = dollar === -1 ? '' : body.slice(dollar + 1);
        const target = exceptionTarget(pattern);
        for ( const { cmp, key } of keys ) {
            if ( exceptionHits(key, target) === false ) { continue; }
            if ( APP_OPTION_RE.test(options) ) { report.app += 1; continue; }
            const m = DOMAIN_OPTION_RE.exec(options);
            if ( m === null ) { report.generic.push(`${cmp}: ${line}`); continue; }
            const set = out.get(cmp) ?? new Set();
            for ( const d of m[1].split('|') ) {
                const host = d.toLowerCase();
                if ( host.startsWith('~') ) { report.negated += 1; continue; }
                if ( PLAIN_HOSTNAME_RE.test(host) === false ) { report.wildcard.push(`${cmp}: ${host}`); continue; }
                set.add(host);
            }
            out.set(cmp, set);
        }
    }
}

export async function buildCmpLoaderExemptions() {
    const out = new Map();
    const report = { app: 0, negated: 0, generic: [], wildcard: [], emptySources: [] };
    for ( const source of CMP_EXEMPTION_SOURCES ) {
        const before = [ ...out.values() ].reduce((n, s) => n + s.size, 0);
        collectExemptions(await fetchListText(source.url), out, report);
        const after = [ ...out.values() ].reduce((n, s) => n + s.size, 0);
        if ( after === before ) { report.emptySources.push(source.name); }
    }
    const exemptions = {};
    for ( const entry of CMP_LOADER_BLOCKS ) {
        const list = [ ...(out.get(entry.cmp) ?? []) ].sort();
        if ( list.length > MAX_EXEMPTIONS_PER_CMP ) {
            throw new Error(`cmp-loader-exemptions: ${entry.cmp} has ${list.length} exemptions (> ${MAX_EXEMPTIONS_PER_CMP}) — a list format may have changed`);
        }
        exemptions[entry.cmp] = list;
    }
    return { exemptions, report };
}

export async function writeCmpLoaderExemptions() {
    const { exemptions, report } = await buildCmpLoaderExemptions();
    const body = `// GENERATED by tools/build/cmp-loader-exemptions.mjs — do not edit by hand.
// (11.3.2) Sites where the cookie lists keep an exception for a CMP's script (blocking it broke the site): exempted
// from that CMP's decline-mode loader block (js/data/cmp-loader-blocks.js). Sources: ${CMP_EXEMPTION_SOURCES.map(s => s.name).join(', ')}.
export const CMP_LOADER_BLOCK_EXEMPTIONS = Object.freeze(${JSON.stringify(exemptions, null, 4).replace(/\n/g, '\n')});
`;
    const file = path.join(ROOT, CMP_EXEMPTIONS_FILE);
    await fs.writeFile(file, body);
    return { file: CMP_EXEMPTIONS_FILE, bytes: Buffer.byteLength(body), exemptions, report };
}

// CLI
if ( import.meta.url === pathToFileURL(process.argv[1]).href ) {
    const r = await writeCmpLoaderExemptions();
    for ( const [ cmp, list ] of Object.entries(r.exemptions) ) { console.log(`  ${cmp}: ${list.length} exempt sites`); }
    console.log(`  wrote ${r.file} (${(r.bytes / 1024).toFixed(1)} KB); left out: ${r.report.app} app, ${r.report.negated} negated, `
        + `${r.report.wildcard.length} wildcard (${r.report.wildcard.join(', ')}), ${r.report.generic.length} generic:`);
    for ( const g of r.report.generic ) { console.log(`    generic exception (not a per-site exemption): ${g}`); }
}
