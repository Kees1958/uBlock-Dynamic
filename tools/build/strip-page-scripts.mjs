// ── tools/build/strip-page-scripts.mjs ────────────────────────────────────────────────
// The page scripts in the EXTENSION zip carry no comments (review M1, owner 2026-12-09). Comments are ~42 % of js/scripting/
// (388 -> 225 KB), and these scripts load in every page and frame. The repo and the tools/docs zips keep the commented source.
// terser with comment removal ONLY (no renaming, no compression: the code is the same and stays readable for the Chrome Web
// Store review); terser is pinned exactly in package.json, so the same source always gives the same output.
// (11.4.2) One place for tools/package-release.mjs (writes the package) and tools/build-safe-filters.mjs (compares the working
// tree with a published package): until then the latter compared commented with stripped files and refused every fast update.
//
// Public interface:
//   isStripped(rel)             — does the package carry a stripped copy of this file? (rel = path relative to the root)
//   strippedText(source, rel)   — the text the package carries
// Dependencies: terser (developer-only). No state: nothing to initialise, clear or release.
import path from 'node:path';
import { minify_sync } from 'terser';

// ── Settings (one place) ──
const STRIP_DIRS = Object.freeze([ 'js/scripting/' ]);   // folders whose .js files are stripped
const STRIP_EXT = '.js';
const TERSER_STRIP_OPTIONS = Object.freeze({
    compress: false,
    mangle: false,
    module: false,                                         // js/scripting/ files are classic scripts
    format: { comments: false, beautify: true, indent_level: 2, quote_style: 3 },   // 3 = keep each string's quotes
});

export function isStripped(rel) {
    const p = rel.split(path.sep).join('/');
    return p.endsWith(STRIP_EXT) && STRIP_DIRS.some(d => p.startsWith(d));
}

export function strippedText(source, rel) {
    const out = minify_sync({ [rel]: source }, TERSER_STRIP_OPTIONS);
    if ( typeof out.code !== 'string' ) { throw new Error(`terser gave no output for ${rel}`); }
    return `${out.code}\n`;
}
