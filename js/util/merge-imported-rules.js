// ── merge-imported-rules.js ──────────────────────────────────────────────────
// (11.4.0, owner 2026-12-29) Import ABP rules, "Import rules" (a file): adds only what is not in the box yet. Until then
// importing the same file twice doubled every rule.
//
// Public interface:
//   mergeImportedRules(existingText, importedText, dateLabel)
//     — pure: { text, added, skipped }. added / skipped count RULES, not comments. text = the box's new content; it is
//       the existing text, unchanged, when the file holds no new rule.
//
// What is the same rule: the same line, apart from spaces around it. Two rules that differ in writing but do the same are
// both kept (safe: a double rule does no harm, a dropped rule does).
// - A refused rule stands in the box as "!<rule>" with "! Rejected: <reason>" beneath it: it counts as present, so a file
//   never brings it back. A rule the user switched off by hand (a "!" before it) does not count: importing adds it.
// - Comments of the file go along with new rules only, and not when the box already has the same comment line.
// - The existing text is never changed, also when it holds double rules itself.
//
// Pure functions: nothing to initialise, clear or release.
// ─────────────────────────────────────────────────────────────────────────────

import { REJECTED_LINE_PREFIX } from '../data/editor-annotations.js';

// ── Settings (one place) ─────────────────────────────────────────────────────
const LINE_BREAK_RE = /\r\n|\r|\n/;
const COMMENT_CHAR = '!';
const HEADER_RE = /^\[Adblock/i;                             // "[Adblock Plus 2.0]", the first line of many lists
const COMMENT_MARK_RE = /^!\s*/;                             // what a refused rule got in front of it
const REJECTED_MARK = REJECTED_LINE_PREFIX.trim();

function isRule(line) { return line !== '' && line.startsWith(COMMENT_CHAR) === false && HEADER_RE.test(line) === false; }
function isRejectedNote(line) { return line?.startsWith(REJECTED_MARK) === true; }
function trimmedLines(text) { return String(text ?? '').split(LINE_BREAK_RE).map(line => line.trim()); }

// The rule a line stands for: itself, the refused rule behind a "!", or null for a comment or an empty line.
function ruleOf(lines, i) {
    if ( isRule(lines[i]) ) { return lines[i]; }
    const refused = lines[i].startsWith(COMMENT_CHAR) && isRejectedNote(lines[i]) === false && isRejectedNote(lines[i + 1]);
    return refused ? lines[i].replace(COMMENT_MARK_RE, '') : null;
}

export function mergeImportedRules(existingText, importedText, dateLabel) {
    const existing = String(existingText ?? '').trim();
    const present = trimmedLines(existing);
    const knownRules = new Set(present.map((line, i) => ruleOf(present, i)).filter(rule => rule !== null));
    const knownComments = new Set(present.filter(line => line !== '' && isRule(line) === false));

    const incoming = trimmedLines(importedText);
    const kept = [];
    let added = 0;
    let skipped = 0;
    for ( const [ i, line ] of incoming.entries() ) {
        if ( isRejectedNote(line) ) { continue; }             // an old verdict: the box judges the rule again itself
        const rule = ruleOf(incoming, i);
        if ( rule === null ) {
            const emptyTwice = line === '' && (kept.length === 0 || kept.at(-1) === '');
            if ( emptyTwice === false && knownComments.has(line) === false ) { kept.push(line); }
            continue;
        }
        if ( knownRules.has(rule) ) { skipped += 1; continue; }
        knownRules.add(rule);                                 // also a double inside the file itself
        kept.push(rule);
        added += 1;
    }
    if ( added === 0 ) { return { text: existing, added, skipped }; }
    const news = kept.join('\n').trim();
    const text = existing === '' ? news : `${existing}\n\n! ── Imported ${dateLabel} ──\n${news}`;
    return { text, added, skipped };
}
