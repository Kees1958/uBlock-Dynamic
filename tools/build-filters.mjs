#!/usr/bin/env node
// tools/build-filters.mjs — (next version, owner's decision 2027-01-01) the ONE command that builds the filters, shared by uBlock
// Dynamic and Dynamic Ad Shield. Run from the repo root:
//
//   node tools/build-filters.mjs FULL                          everything, for a normal release
//   node tools/build-filters.mjs SAFE --baseline <zip>         only safe rules, for a fast update (no full review);
//                                                              <zip> = the last PUBLISHED extension package
//   … add WEST or WORLD to choose the countries and languages; left out = this extension's own (tools/filter-build.config.json)
//
// The words and their meaning: tools/build/build-options.mjs. The work: tools/build/run-full.mjs, tools/build/run-safe.mjs.
//
// Another scope than this extension's own is built in a separate copy (dist/filters-<SCOPE>/, never packaged), so trying
// WORLD can never put a world filter into uBlock Dynamic.
//
// Resources: that copy. CLEAR: emptied at the start of each such run. It stays afterwards, as the result to look at.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { ROOT } from './build/build-paths.mjs';

const COPY_DIR_PREFIX = path.join('dist', 'filters-');
const CONFIG_FILE = path.join('tools', 'filter-build.config.json');
const NOT_COPIED = new Set([ '.git', 'node_modules', 'dist', 'coverage', '_metadata' ]);
const LINKED_DIR = 'node_modules';   // the copy uses the same installed tools

function buildInSeparateCopy(options, product) {
    const copy = path.join(ROOT, `${COPY_DIR_PREFIX}${options.scope}`);
    fs.rmSync(copy, { recursive: true, force: true });
    fs.mkdirSync(copy, { recursive: true });
    for ( const name of fs.readdirSync(ROOT) ) {
        if ( NOT_COPIED.has(name) === false ) { fs.cpSync(path.join(ROOT, name), path.join(copy, name), { recursive: true }); }
    }
    if ( fs.existsSync(path.join(ROOT, LINKED_DIR)) ) { fs.symlinkSync(path.join(ROOT, LINKED_DIR), path.join(copy, LINKED_DIR), 'dir'); }
    fs.writeFileSync(path.join(copy, CONFIG_FILE), `${JSON.stringify({ product: `${product.name} (${options.scope} copy)`, scope: options.scope }, null, 2)}\n`);
    console.log(`${options.scope} is not ${product.name}'s own scope (${product.scope}): building in ${path.relative(ROOT, copy)}, nothing here changes.`);
    const words = [ options.rules, options.scope, ...(options.baseline === null ? [] : [ '--baseline', options.baseline ]), ...options.rulesetIds ];
    const r = spawnSync(process.execPath, [ ...process.execArgv, path.join(copy, 'tools', 'build-filters.mjs'), ...words ], { cwd: copy, stdio: 'inherit' });
    return r.status ?? 1;
}

let module;
try {
    module = await import('./build/build-options.mjs');
} catch ( err ) {
    console.error(`Nothing was built: ${err.message}\nUsage: node tools/build-filters.mjs [FULL | SAFE --baseline <zip>] [WEST | WORLD]`);
    process.exit(1);
}
const { PRODUCT, RULES, buildOptions } = module;
console.log(`Filter build: ${buildOptions.rules} rules, ${buildOptions.scope} scope, for ${PRODUCT.name}.`);
if ( buildOptions.scope !== PRODUCT.scope ) {
    process.exitCode = buildInSeparateCopy(buildOptions, PRODUCT);
} else if ( buildOptions.rules === RULES.SAFE ) {
    await import('./build/run-safe.mjs');
} else {
    await import('./build/run-full.mjs');
}
