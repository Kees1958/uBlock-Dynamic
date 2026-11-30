#!/usr/bin/env node
// tools/build/probe-skip.mjs — (11.2.2) writes the Fingerprint inspector's per-browser skip files
// (js/data/browser-handled-signals.js PROBE_SKIP_FILES) from probeSkipSource(), the one source of their content.
// tools/test-browser-handled-signals.mjs fails when a written file differs from what this would write now.
import fs from 'node:fs';
import path from 'node:path';
import { PROBE_SKIP_FILES, probeSkipSource } from '../../js/data/browser-handled-signals.js';

const ROOT = path.resolve(import.meta.dirname, '../..');
for ( const [ browserKey, file ] of Object.entries(PROBE_SKIP_FILES) ) {
    const target = path.join(ROOT, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, probeSkipSource(browserKey));
    console.log(`wrote ${file}`);
}
