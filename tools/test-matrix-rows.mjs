#!/usr/bin/env node
// tools/test-matrix-rows.mjs — (next version) the DNR tracking filter window: counts, choices and rows, without a browser.
//
// Why: the window used to guess from the filter files what "should" be blocked and showed youtube.com as blocked while
// it loaded. Now it counts what Chrome reports. This drives the REAL modules (C42):
//   Record  — js/core/matrix-record.js: one request counts once, redirects, blocked, restart, limits
//   Choice  — js/core/matrix-choice.js: the most precise name wins, and the DNR numbers say the same
//   Rows    — js/core/matrix-rows.js: totals, whitelist colour, "!!!", yellow
// Exit 0 = pass, 1 = failed assertion.
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = path.resolve(import.meta.dirname, '..');
const EXIT_PASS = 0, EXIT_FAIL = 1;
function load(rel) { return import(pathToFileURL(path.join(ROOT, rel)).href); }

const R = await load('js/core/matrix-record.js');
const C = await load('js/core/matrix-choice.js');
const { KNOWN, buildRows } = await load('js/core/matrix-rows.js');
const { MATRIX_COLUMNS, columnOfType } = await load('js/data/matrix-columns.js');
const { MATRIX_HOSTS_MAX, MATRIX_REQUESTS_MAX } = await load('js/data/matrix-constants.js');

let failures = 0;
function same(name, actual, expected) {
    const ok = JSON.stringify(actual) === JSON.stringify(expected);
    console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}${ok ? '' : ` — got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`}`);
    if ( ok === false ) { failures += 1; }
}
let nextId = 0;
function request(host, column = 'script') { nextId += 1; return { requestId: String(nextId), host, column }; }
function loaded(record, ...args) { const r = request(...args); R.noteRequest(record, r); R.noteFinished(record, r.requestId); }
function blocked(record, elsewhere, ...args) {
    const r = request(...args);
    R.noteRequest(record, r); R.noteBlocked(record, { ...r, elsewhere }); R.noteFinished(record, r.requestId);
}

// ── Columns ──────────────────────────────────────────────────────────────────
same('types → columns', [ 'image', 'media', 'font', 'sub_frame', 'websocket', 'webtransport', 'ping', 'a_future_type' ].map(columnOfType),
    [ 'image', 'image', 'css', 'frame', 'socket', 'socket', 'other', 'other' ]);

// ── Record ───────────────────────────────────────────────────────────────────
{
    const record = R.createRecord();
    const r = request('a.x.net');
    R.noteRequest(record, r);
    R.noteRequest(record, r);   // http → https: Chrome starts the same request again
    R.noteRequest(record, { ...r, host: 'b.y.net' });   // sent on to another host
    same('one request counts once per host', [ record.hosts.get('a.x.net').seen, record.hosts.get('b.y.net').seen ], [ { script: 1 }, { script: 1 } ]);
    R.noteBlocked(record, { ...request('late.net'), elsewhere: false });
    same('a block whose start was missed still counts 1 of 1', record.hosts.get('late.net'), { seen: { script: 1 }, blocked: { script: 1 }, elsewhere: {} });
    const copy = R.recordFromPlain(JSON.parse(JSON.stringify(R.recordToPlain(record))));
    same('a worker restart keeps the counts', [ ...copy.hosts ], [ ...record.hosts ]);
    same('a broken stored record gives an empty one', R.recordFromPlain(undefined).hosts.size, 0);
    for ( let i = 0; i < MATRIX_HOSTS_MAX + 5; i++ ) { loaded(record, `h${i}.net`); }
    same('hosts are capped', record.hosts.size, MATRIX_HOSTS_MAX);
    for ( let i = 0; i < MATRIX_REQUESTS_MAX + 5; i++ ) { R.noteRequest(record, request('a.x.net')); }
    same('open requests are capped', record.requests.size, MATRIX_REQUESTS_MAX);
    R.clearRecord(record);
    same('clearRecord() releases everything', [ record.hosts.size, record.requests.size ], [ 0, 0 ]);
}
same('error kinds', [ 'net::ERR_BLOCKED_BY_CLIENT', 'net::ERR_NAME_NOT_RESOLVED', 'net::ERR_CONNECTION_REFUSED', 'net::ERR_ABORTED' ].map(R.failureKind),
    [ R.FAILURE.CLIENT, R.FAILURE.UNREACHABLE, R.FAILURE.UNREACHABLE, null ]);
same('only a stand-in file is a block', [ 'chrome-extension://x/noop.js', 'data:text/plain,', 'https://x.net/a' ].map(R.isReplacedByExtension), [ true, true, false ]);

// ── Choice ───────────────────────────────────────────────────────────────────
const choices = {
    'x.net': { all: 'allow', code: null }, 'ads.x.net': { all: 'block', code: null },
    'y.net': { all: 'block', code: null }, 'img.y.net': { all: 'allow', code: null },
    'z.net': { all: 'allow', code: 'block' },
};
function find(name) { return choices[name]; }
const CHOICE_CASES = [
    [ 'x.net', 'image', 'allow' ], [ 'a.ads.x.net', 'script', 'block' ], [ 'b.x.net', 'script', 'allow' ],
    [ 'y.net', 'image', 'block' ], [ 'img.y.net', 'script', 'allow' ],
    [ 'z.net', 'script', 'block' ], [ 'z.net', 'image', 'allow' ], [ 'unknown.net', 'image', null ],
];
for ( const [ host, type, expected ] of CHOICE_CASES ) { same(`choice for ${type} from ${host}`, C.effectiveChoice(host, type, find), expected); }
// The same cases answered the way Chrome does it: of all rules that match, the highest number wins.
function byPriority(host, type) {
    const rules = C.hostAndParents(host).filter(name => choices[name]).flatMap(name => Object.values(C.MATRIX_SCOPES)
        .filter(scope => choices[name][scope] && (scope === C.MATRIX_SCOPES.ALL || C.CODE_RESOURCE_TYPES.includes(type)))
        .map(scope => ({ action: choices[name][scope], priority: C.matrixRulePriority(name, scope) })));
    return rules.sort((a, b) => b.priority - a.priority)[0]?.action ?? null;
}
same('the DNR numbers give the same answers', CHOICE_CASES.map(([ host, type ]) => byPriority(host, type)), CHOICE_CASES.map(c => c[2]));

// ── Rows ─────────────────────────────────────────────────────────────────────
{
    const record = R.createRecord();
    loaded(record, 'x.net'); loaded(record, 'b.x.net'); blocked(record, false, 'ads.x.net');
    loaded(record, 'js.pay.net'); loaded(record, 'js.pay.net', 'image');
    blocked(record, true, 'gone.net'); blocked(record, true, 'half.net'); loaded(record, 'half.net');
    blocked(record, true, 'one.mix.net'); blocked(record, false, 'two.mix.net');
    const rows = buildRows({
        hosts: record.hosts,
        domainOf: host => host.split('.').slice(-2).join('.'),
        findChoice: find,
        facts: name => ({
            owner: name === 'x.net' ? 'X Inc' : '',
            known: name.endsWith('js.pay.net') ? KNOWN.NEEDED : KNOWN.NONE,
            whitelist: name.endsWith('pay.net') ? { script: true, frame: true } : {},
        }),
    });
    function row(name) { return rows.flatMap(r => [ r, ...r.children ]).find(r => r.name === name); }
    function cell(name, key) { return row(name).cells[MATRIX_COLUMNS.findIndex(c => c.key === key)]; }
    same('one row per domain, sorted', rows.map(r => r.name), [ 'gone.net', 'half.net', 'mix.net', 'pay.net', 'x.net' ]);
    same('the subdomains fold open; the domain itself is not repeated', row('x.net').children.map(r => r.name), [ 'ads.x.net', 'b.x.net' ]);
    same('the domain holds the totals', cell('x.net', 'script'), { count: 3, blocked: 1, whitelisted: false });
    same('choices per name', [ row('x.net').choice, row('ads.x.net').choice, row('b.x.net').choice ], [ 'allow', 'block', null ]);
    same('company name on the domain only', [ row('x.net').owner, row('b.x.net').owner ], [ 'X Inc', '' ]);
    same('green: a script the whitelist allows, not an image', [ cell('pay.net', 'script').whitelisted, cell('pay.net', 'image').whitelisted ], [ true, false ]);
    same('"!!!" of a subdomain also marks its domain', row('pay.net').known, KNOWN.NEEDED);
    same('yellow: only when nothing of that name loaded', [ row('gone.net').elsewhere, row('half.net').elsewhere ], [ true, false ]);
    same('a domain is yellow only when all its hosts are', [ row('mix.net').elsewhere, row('one.mix.net').elsewhere, row('two.mix.net').elsewhere ], [ false, true, false ]);
}

console.log(failures === 0 ? '\nPASS: the matrix shows what Chrome reported.' : `\nFAIL: ${failures} problem(s)`);
process.exit(failures === 0 ? EXIT_PASS : EXIT_FAIL);
