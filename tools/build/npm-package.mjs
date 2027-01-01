// ── tools/build/npm-package.mjs ───────────────────────────────────────────────────────
// (next version) Reading one file out of an npm package: the registry's own sha512 is checked, then a minimal gzip + tar reader
// (Node's zlib only). Moved here from scriptlet-corelibs.mjs, because the Korean filter list is published as a package too.
//
// Public interface: fetchLatestPackageMeta(name), fetchPackageTarball(name, meta), readPackageFile(tgz, file, label)
// Dependencies: ../lib/fetch-with-retry.mjs. No state: nothing to initialise, clear or release.
import crypto from 'crypto';
import zlib from 'zlib';
import { fetchWithTimeout, withRetry } from '../lib/fetch-with-retry.mjs';

// ── Settings (one place) ──
const REGISTRY_URL = 'https://registry.npmjs.org/';
const TAR_BLOCK = 512;                    // POSIX ustar: header and content are padded to this
const TAR_NAME_END = 100;                 // header bytes 0-99: file name
const TAR_SIZE = Object.freeze([ 124, 136 ]);   // header bytes: size, octal text
const PACKAGE_ROOT = 'package/';          // every npm tarball is laid out as package/<path>

function verifyTarballIntegrity(name, tgzBuffer, integrity) {
    const m = /^sha512-(.+)$/.exec(integrity ?? '');
    if ( m === null ) { throw new Error(`registry gave no sha512 integrity for ${name} (${integrity})`); }
    const actual = crypto.createHash('sha512').update(tgzBuffer).digest('base64');
    if ( actual !== m[1] ) {
        throw new Error(`${name} tarball does not match the registry's sha512 integrity — refusing to use it`);
    }
}

export async function fetchLatestPackageMeta(name) {
    return withRetry(`npm registry lookup for ${name}`, async signal => {
        const m = await (await fetchWithTimeout(`${REGISTRY_URL}${name}/latest`, signal)).json();
        if ( typeof m?.version !== 'string' || typeof m?.dist?.tarball !== 'string' ) { throw new Error('unexpected registry response shape'); }
        return m;
    });
}

// Download + integrity check form ONE retried attempt: a corrupted or truncated download is retried, not just a failed connection.
export async function fetchPackageTarball(name, meta) {
    return withRetry(`${name}@${meta.version} tarball`, async signal => {
        const buf = Buffer.from(await (await fetchWithTimeout(meta.dist.tarball, signal)).arrayBuffer());
        verifyTarballIntegrity(name, buf, meta.dist.integrity);
        return buf;
    });
}

export function readPackageFile(tgz, file, label) {
    const tar = zlib.gunzipSync(tgz);
    const targetName = `${PACKAGE_ROOT}${file}`;
    let offset = 0;
    while ( offset + TAR_BLOCK <= tar.length ) {
        const header = tar.subarray(offset, offset + TAR_BLOCK);
        if ( header.every(b => b === 0) ) { break; }  // end-of-archive marker
        const name = header.subarray(0, TAR_NAME_END).toString('utf8').replace(/\0.*$/, '');
        const size = parseInt(header.subarray(...TAR_SIZE).toString('utf8').replace(/\0.*$/, '').trim(), 8) || 0;
        const contentStart = offset + TAR_BLOCK;
        if ( name === targetName ) { return tar.subarray(contentStart, contentStart + size).toString('utf8'); }
        offset = contentStart + Math.ceil(size / TAR_BLOCK) * TAR_BLOCK;
    }
    throw new Error(`${targetName} not found in ${label} tarball`);
}
