/*
 * matrix-panel.js — draws the DNR tracking filter window (next version, owner 2026-12-26: new design)
 *
 * The background counts what Chrome reports and builds the rows (js/core/matrix-panel.js, js/core/matrix-rows.js); this
 * file only draws them and sends clicks back. It decides nothing about blocking.
 *
 * One row per third-party domain with the totals of its subdomains, which fold open under it. Two buttons per row: Allow
 * and Block, for the website shown at the top only. The chosen button is filled; the same button again undoes it.
 *
 * State of this window, all released with it: the last session and rows received, the open domains, one element per
 * drawn row (reused, so a click is never lost to a redraw), the clock, the poll and the broadcast channel.
 */

import { sendMessage } from '../js/data/ext.js';
import { BROADCAST_CHANNEL_NAME } from '../js/data/broadcast.js';
import { MATRIX_COLUMNS } from '../js/data/matrix-columns.js';
import { MATRIX_RULE_ORIGIN_LABELS } from '../js/data/matrix-rule-origins.js';
import { DEFAULT_SESSION_TIMEOUT_MS } from '../js/data/timing-constants.js';
import {
    MSG_GET_MATRIX_DATA,
    MSG_MATRIX_CLOSED,
    MSG_MATRIX_ROWS,
    MSG_MATRIX_SET_CHOICE,
    MSG_RELOAD_MATRIX_TAB,
    MSG_START_MATRIX,
    MSG_STOP_MATRIX,
} from '../js/data/message-types.js';

/******************************************************************************/
// Config
/******************************************************************************/

const POLL_MS = 15_000;               // "does the session still exist?" — a second way to notice its end
const CLOCK_TICK_MS = 1_000;
const CLOCK_WARNING_MS = 60_000;      // the clock turns to its warning colour
const STOP_MESSAGE_TIMEOUT_MS = 1_500;

const TEXT = Object.freeze({
    HEAD_NAME: [ 'Third party' ],
    HEAD_CHOICE: [ 'Allow', 'Block' ],
    HEAD_KNOWN: [ 'Known', 'tracker' ],
    HEAD_KNOWN_TITLE: 'yes: on the tracker list of DuckDuckGo. !!!: many pages need it to work',
    KNOWN: { tracker: 'yes', needed: '!!!', '': '' },
    ELSEWHERE: 'Blocked outside uBlock Dynamic, or not reachable. Allowing won\'t help.',
    CHOOSE: { allow: 'Allow everything from', block: 'Block everything from' },
    CHOSEN: { allow: 'Allowed by you.', block: 'Blocked by you.' },
    CHOSEN_PART: { allow: 'Only scripts and frames are allowed.', block: 'Only scripts and frames are blocked.' },
    UNDO: 'Click again to undo.',
});

/******************************************************************************/
// Elements and state
/******************************************************************************/

function byId(id) { return document.getElementById(id); }
const elHost = byId('panelHost');
const elTimer = byId('timerDisplay');
const elReload = byId('btnReload');
const elExit = byId('btnExit');
const elHead = byId('matrixHead');
const elBody = byId('matrixBody');
const elEmpty = byId('emptyState');
const rowTemplate = byId('rowTemplate');

let session = null;                // the website these rows belong to
let rows = [];                     // as received (js/core/matrix-rows.js)
const openDomains = new Set();     // domains whose subdomains are shown
const drawnRows = new Map();       // row name → its <tr>
let clock = null;
let poll = null;

/******************************************************************************/
// Header row
/******************************************************************************/

function headCell(lines, title = '', className = '') {
    const th = document.createElement('th');
    th.scope = 'col';
    th.title = title;
    th.className = className;
    lines.forEach((line, i) => {
        if ( i > 0 ) { th.append(document.createElement('br')); }
        th.append(line);
    });
    return th;
}

function drawHead() {
    const tr = document.createElement('tr');
    tr.append(
        headCell(TEXT.HEAD_NAME, '', 'head-name'),
        headCell(TEXT.HEAD_CHOICE),
        headCell(TEXT.HEAD_KNOWN, TEXT.HEAD_KNOWN_TITLE, 'head-known'),
        ...MATRIX_COLUMNS.map(column => headCell(column.label, column.title))
    );
    elHead.replaceChildren(tr);
}

/******************************************************************************/
// Rows
/******************************************************************************/

function setData(element, name, value) {
    if ( value ) { element.dataset[name] = value; } else { delete element.dataset[name]; }
}

function createRow() {
    const tr = rowTemplate.content.firstElementChild.cloneNode(true);
    for ( const { key } of MATRIX_COLUMNS ) {
        const td = document.createElement('td');
        td.className = 'count-cell';
        td.dataset.column = key;
        tr.append(td);
    }
    return tr;
}

function originTitle(row) {
    const origin = MATRIX_RULE_ORIGIN_LABELS[row.origin];
    return origin === undefined ? '' : ` ${origin.label}.`;
}

function drawChoice(button, row) {
    const { action } = button.dataset;
    const chosen = row.choice === action ? 'all' : row.partChoice === action ? 'code' : '';
    setData(button, 'chosen', chosen);
    button.setAttribute('aria-pressed', String(chosen !== ''));
    button.title = chosen === 'all' ? `${TEXT.CHOSEN[action]} ${TEXT.UNDO}`
        : chosen === 'code' ? `${TEXT.CHOSEN_PART[action]}${originTitle(row)} ${TEXT.UNDO}`
            : `${TEXT.CHOOSE[action]} ${row.name} on ${session.site}`;
}

function drawCount(td, { count, blocked, whitelisted }) {
    td.textContent = count === 0 ? '' : blocked > 0 && blocked < count ? `${blocked}/${count}` : String(count);
    setData(td, 'state', blocked > 0 ? 'blocked' : whitelisted ? 'whitelisted' : '');
    td.title = blocked > 0 ? `${blocked} of ${count} blocked` : '';
}

function drawRow(tr, row) {
    const isOpen = openDomains.has(row.name);
    tr.dataset.name = row.name;
    tr.dataset.level = row.isDomain ? 'domain' : 'host';
    setData(tr, 'elsewhere', row.elsewhere ? 'yes' : '');

    const fold = tr.querySelector('.fold');
    fold.hidden = row.isDomain === false;
    setData(fold, 'empty', row.children.length === 0 ? 'yes' : '');
    fold.setAttribute('aria-expanded', String(isOpen));

    const name = tr.querySelector('.name');
    name.textContent = row.name;
    tr.querySelector('.owner').textContent = row.owner;
    tr.querySelector('.name-cell').title = [ row.name, row.owner, row.elsewhere ? TEXT.ELSEWHERE : '' ].filter(Boolean).join('\n');

    for ( const button of tr.querySelectorAll('.choice') ) { drawChoice(button, row); }

    const known = tr.querySelector('.known-cell');
    known.textContent = TEXT.KNOWN[row.known];
    setData(known, 'known', row.known);

    tr.querySelectorAll('.count-cell').forEach((td, i) => { drawCount(td, row.cells[i]); });
}

// The rows on screen, top to bottom. Names are unique: a domain is never listed among its own subdomains.
function visibleRows() {
    return rows.flatMap(row => [ row, ...(openDomains.has(row.name) ? row.children : []) ]);
}

function draw() {
    const shown = visibleRows();
    const names = new Set(shown.map(row => row.name));
    for ( const [ name, tr ] of drawnRows ) {
        if ( names.has(name) ) { continue; }
        tr.remove();
        drawnRows.delete(name);
    }
    shown.forEach((row, i) => {
        const tr = drawnRows.get(row.name) ?? createRow();
        drawnRows.set(row.name, tr);
        drawRow(tr, row);
        if ( elBody.children[i] !== tr ) { elBody.insertBefore(tr, elBody.children[i] ?? null); }
    });
    elHost.textContent = session.host;
    elEmpty.hidden = rows.length > 0;
}

function receive(data) {
    if ( session !== null && session.site !== data.session.site ) { openDomains.clear(); }   // another website
    ({ session, rows } = data);
    draw();
}

/******************************************************************************/
// Clicks
/******************************************************************************/

function rowNamed(name) {
    return visibleRows().find(row => row.name === name);
}

// The same button again undoes its choice. A half-filled one then leaves the other choice of that name, if there is one.
function nextAction(row, action) {
    if ( row.choice === action ) { return null; }
    return row.partChoice === action ? row.choice : action;
}

async function onBodyClick(event) {
    const name = event.target.closest('tr')?.dataset.name;
    const row = name === undefined ? undefined : rowNamed(name);
    if ( event.isTrusted !== true || row === undefined ) { return; }
    if ( event.target.closest('.fold') ) {
        if ( openDomains.delete(name) === false ) { openDomains.add(name); }
        draw();
        return;
    }
    const button = event.target.closest('.choice');
    if ( button === null ) { return; }
    const answer = await sendMessage({
        what: MSG_MATRIX_SET_CHOICE, site: session.site, name, action: nextAction(row, button.dataset.action),
    });
    if ( answer?.ok !== true ) { console.warn('[uBlock-Dynamic] Choice not saved:', answer?.error); }
}

async function onReloadClick() {
    elReload.disabled = true;   // GUARD: one reload at a time
    try {
        const answer = await sendMessage({ what: MSG_RELOAD_MATRIX_TAB });
        if ( answer?.ok !== true ) { console.warn('[uBlock-Dynamic] Page not reloaded:', answer?.error); }
    } finally {
        elReload.disabled = false;
    }
}

/******************************************************************************/
// Clock, poll and close
/******************************************************************************/

function drawClock() {
    const remaining = Math.max(0, DEFAULT_SESSION_TIMEOUT_MS - (Date.now() - session.startTime));
    const seconds = Math.ceil(remaining / 1000);
    elTimer.textContent = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
    elTimer.classList.toggle('warning', remaining <= CLOCK_WARNING_MS);
    if ( remaining === 0 ) { stopAndClose(); }
}

// GUARD (release): everything this window started; closing the window would do it too.
function release() {
    clearInterval(clock);
    clearInterval(poll);
    channel.close();
    drawnRows.clear();
    openDomains.clear();
}

async function stopAndClose() {
    release();
    await Promise.race([
        sendMessage({ what: MSG_STOP_MATRIX }),
        new Promise(resolve => { setTimeout(resolve, STOP_MESSAGE_TIMEOUT_MS); }),
    ]).catch(reason => { console.warn('[uBlock-Dynamic] Stop message:', reason); });
    window.close();
}

function closeWindow() {
    release();
    window.close();
}

function onBroadcast({ data: message }) {
    if ( message?.what === MSG_MATRIX_ROWS ) { receive(message); }
    if ( message?.what === MSG_MATRIX_CLOSED ) { closeWindow(); }
}

/******************************************************************************/
// Start
/******************************************************************************/

// The popup starts the session before it opens this window; a window opened without one starts it itself.
async function fetchOrStartSession() {
    const running = await sendMessage({ what: MSG_GET_MATRIX_DATA });
    if ( running ) { return running; }
    const tabId = new URLSearchParams(location.search).get('tabId');
    await sendMessage({ what: MSG_START_MATRIX, tabId: tabId === null ? undefined : Number(tabId) });
    return sendMessage({ what: MSG_GET_MATRIX_DATA });
}

drawHead();
elBody.addEventListener('click', onBodyClick);
elReload.addEventListener('click', onReloadClick);
elExit.addEventListener('click', stopAndClose);

const channel = new BroadcastChannel(BROADCAST_CHANNEL_NAME);
channel.onmessage = onBroadcast;

const data = await fetchOrStartSession();
if ( data ) {
    receive(data);
    drawClock();
    clock = setInterval(drawClock, CLOCK_TICK_MS);
    poll = setInterval(async ( ) => {
        if ( !await sendMessage({ what: MSG_GET_MATRIX_DATA }) ) { closeWindow(); }
    }, POLL_MS);
} else {
    closeWindow();
}
