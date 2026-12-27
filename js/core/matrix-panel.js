/*
 * matrix-panel.js — DNR tracking filter window: the session and the recording of the page's requests
 *
 * (next version, owner 2026-12-26) Rewritten: the window shows what Chrome REPORTS per request (counts, blocked or
 * loaded) instead of a guess from the filter files. The parts, each in its own file:
 *   this file               — session, Chrome listeners, sending the rows to the window
 *   matrix-record.js        — the counts per host (pure)
 *   matrix-choice.js        — which choice of the user decides (pure)
 *   matrix-rows.js          — counts + choices → rows (pure)
 *   matrix-block-rules.js   — the user's choices: storage and DNR rules
 *   matrix/matrix-panel.js  — the drawing
 *
 * Public interface:
 *   startMatrix(tabId, host)   — start a session on a tab and reload that tab
 *   stopMatrix(reason?)        — end the session, release everything
 *   getMatrixData()            — { session, rows } or null when no session runs
 *   getCurrentSessionSite()    — the registered domain the window shows, or null. The ONLY site a choice may be
 *                                written for (matrix-routes.js), never one named in a message
 *   getCurrentSessionTabId()   — the tab the window watches, or null
 *   publishMatrix()            — send the rows to the window soon (call after a choice changed)
 *   reconcileMatrix()          — after a worker restart: reload what a running session needs (background.js start())
 *   handleMatrixDeadlineAlarm(name), reconcileMatrixDeadline() — the session's time limit (session-deadline.js)
 *
 * State: `session` and `record` (kept in chrome.storage.session, so a worker restart loses nothing), `nextPage` (for the
 * moment between a page's answer and its display), one publish timer, one timeout timer, and the Chrome listeners, which exist ONLY while a session runs.
 *
 * SCOPE: third-party requests of ONE tab. A new page in that tab empties the counts; if it is another website, the
 * window follows it, because choices are saved per website.
 */

import { browser, sessionRead, sessionWrite } from '../data/ext.js';
import { broadcastMessage } from '../data/broadcast.js';
import { MSG_MATRIX_ROWS, MSG_MATRIX_CLOSED } from '../data/message-types.js';
import {
    DEFAULT_SESSION_TIMEOUT_MS,
    MATRIX_PUBLISH_DELAY_MS,
    SESSION_DEADLINE_ALARMS,
} from '../data/timing-constants.js';
import { columnOfType } from '../data/matrix-columns.js';
import { catchExpected, EXPECTED_ERRORS } from '../data/expected-errors.js';
import { createSessionDeadline } from './session-deadline.js';
import { etldPlusOne, whitelistFlagsOf } from './matrix-classifier.js';
import { ensureMatrixChoicesLoaded, matrixChoiceOf } from './matrix-block-rules.js';
import { MATRIX_ACTIONS, effectiveChoice } from './matrix-choice.js';
import { KNOWN, buildRows } from './matrix-rows.js';
import {
    FAILURE,
    clearRecord,
    createRecord,
    failureKind,
    isReplacedByExtension,
    noteBlocked,
    noteFinished,
    noteRequest,
    recordFromPlain,
    recordToPlain,
} from './matrix-record.js';
import { isKnownTracker, lookupTracker } from './tracker-radar-lookup.js';
import {
    BREAKAGE_RISK_OWNERS,
    ensureBreakageRiskDataReady,
    isNeededByManyPages,
    releaseBreakageRiskData,
} from './breakage-risk.js';

/******************************************************************************/
// Config
/******************************************************************************/

const SESSION_TIMEOUT_MS = DEFAULT_SESSION_TIMEOUT_MS;
const STORAGE_KEY = 'matrixPanelState';
const TOP_FRAME_ID = 0;
const WEB_SCHEMES = Object.freeze([ 'http:', 'https:' ]);
const NO_WHITELIST = Object.freeze({ script: false, frame: false });

/******************************************************************************/
// State — see header
/******************************************************************************/

let session = null;             // { tabId, host, site, + session-deadline.js's phase, startTime, timeElapsed } while one runs
let record = createRecord();    // the counts of the page now in the tab
let nextPage = null;            // { host, site, record }: a page whose answer came in but that is not shown yet
let publishTimer = null;
let timeoutTimer = null;
let listeningTabId = null;      // the tab the attached listeners watch; null = none attached

let hydrated = false;
const hydration = (async ( ) => {
    const stored = await sessionRead(STORAGE_KEY);
    if ( stored?.session ) {
        session = stored.session;
        record = recordFromPlain(stored.hosts);
    }
    hydrated = true;
    syncListeners();   // a session found after a worker restart gets its listeners back
})();

async function ensureHydrated() {
    if ( hydrated === false ) { await hydration; }
}

function persist() {
    return sessionWrite(STORAGE_KEY, { session, hosts: recordToPlain(record) });
}

/******************************************************************************/
// Session
/******************************************************************************/

function clearTimers() {
    clearTimeout(timeoutTimer);
    clearTimeout(publishTimer);
    timeoutTimer = null;
    publishTimer = null;
}

export async function startMatrix(tabId, host) {
    await ensureHydrated();
    await stopMatrix('clash');   // a window on another tab is told to close
    session = { tabId, host, site: siteOf(host), phase: 'running', startTime: Date.now(), timeElapsed: 0 };
    await persist();
    syncListeners();             // before the reload below, so the first requests are seen
    timeoutTimer = setTimeout(( ) => { stopMatrix('timeout'); }, SESSION_TIMEOUT_MS);
    await deadline.arm(SESSION_TIMEOUT_MS);
    await loadSessionData();
    await browser.tabs.reload(tabId).catch(catchExpected('reload Matrix tab', [ EXPECTED_ERRORS.TAB_GONE ]));
}

export async function stopMatrix(reason = 'user') {
    await ensureHydrated();
    const hadSession = session !== null;
    session = null;
    // GUARD (release): no timer, alarm, listener, count or looked-up data outlives the session.
    clearTimers();
    clearRecord(record);
    nextPage = null;
    syncListeners();
    releaseBreakageRiskData(BREAKAGE_RISK_OWNERS.MATRIX);
    await deadline.disarm();
    await persist();
    if ( hadSession ) { broadcastMessage({ what: MSG_MATRIX_CLOSED, reason }); }
}

function loadSessionData() {
    return Promise.all([
        ensureMatrixChoicesLoaded(),
        ensureBreakageRiskDataReady(BREAKAGE_RISK_OWNERS.MATRIX),
    ]);
}

export async function reconcileMatrix() {
    await ensureHydrated();
    if ( session === null ) { return; }
    await loadSessionData();
    publishMatrix();
}

export async function getMatrixData() {
    await ensureHydrated();
    if ( session === null ) { return null; }
    if ( Date.now() - session.startTime >= SESSION_TIMEOUT_MS ) {
        await stopMatrix('timeout');
        return null;
    }
    return { session: { ...session }, rows: currentRows() };
}

export function getCurrentSessionSite() {
    return session?.site ?? null;
}

export function getCurrentSessionTabId() {
    return session?.tabId ?? null;
}

/******************************************************************************/
// Rows
/******************************************************************************/

function siteOf(host) {
    return etldPlusOne(`https://${host}`);
}

function factsOf(name) {
    const known = isNeededByManyPages(name) ? KNOWN.NEEDED
        : isKnownTracker(name) ? KNOWN.TRACKER
            : KNOWN.NONE;
    return {
        owner: lookupTracker(name)?.owner ?? '',
        known,
        whitelist: whitelistFlagsOf(name) ?? NO_WHITELIST,
    };
}

function currentRows() {
    return buildRows({
        hosts: record.hosts,
        domainOf: siteOf,
        findChoice: name => matrixChoiceOf(session.site, name),
        facts: factsOf,
    });
}

// A page can start hundreds of requests in a second: the rows are saved and sent once per MATRIX_PUBLISH_DELAY_MS.
export function publishMatrix() {
    if ( session === null || publishTimer !== null ) { return; }
    publishTimer = setTimeout(( ) => {
        publishTimer = null;
        if ( session === null ) { return; }
        persist();
        broadcastMessage({ what: MSG_MATRIX_ROWS, session: { ...session }, rows: currentRows() });
    }, MATRIX_PUBLISH_DELAY_MS);
}

/******************************************************************************/
// What Chrome reports
/******************************************************************************/

// A page can start its first requests a moment BEFORE Chrome tells us that it is shown (measured: 2 of 15 reloads). From
// its answer until it is shown they are therefore counted for the page on its way too. A download never gets shown: it
// keeps the counts of the page that stays.
function pagesInTab() {
    return nextPage === null ? [ { site: session.site, record } ] : [ { site: session.site, record }, nextPage ];
}

function isWatched(details) {
    return session !== null && details.tabId === session.tabId && details.type !== 'main_frame';
}

// { requestId, host, column }, or null for a request to the site's own domain.
function thirdPartyRequest(details, site) {
    const host = URL.parse(details.url)?.hostname ?? '';
    if ( host === '' || siteOf(host) === site ) { return null; }
    return { requestId: details.requestId, host, column: columnOfType(details.type) };
}

function onRequestStarted(details) {
    if ( isWatched(details) === false ) { return; }
    for ( const page of pagesInTab() ) {
        const request = thirdPartyRequest(details, page.site);
        if ( request !== null ) { noteRequest(page.record, request); }
    }
    publishMatrix();
}

function noteStopped(details, isElsewhere) {
    for ( const page of pagesInTab() ) {
        // A request the page on its way did not start belongs to the old page only.
        if ( page === nextPage && page.record.requests.has(details.requestId) === false ) { continue; }
        const request = thirdPartyRequest(details, page.site);
        if ( request !== null ) { noteBlocked(page.record, { ...request, elsewhere: isElsewhere(request.host, page.site) }); }
    }
    publishMatrix();
}

function onRequestEnded(details) {
    if ( session === null ) { return; }
    for ( const page of pagesInTab() ) { noteFinished(page.record, details.requestId); }
}

function onRequestRedirected(details) {
    if ( isWatched(details) === false || isReplacedByExtension(details.redirectUrl) === false ) { return; }
    const isOurs = details.redirectUrl.startsWith('data:') || URL.parse(details.redirectUrl)?.hostname === browser.runtime.id;
    noteStopped(details, ( ) => isOurs === false);
    onRequestEnded(details);
}

// The user's Allow is above every block of ours, so a request that is allowed and still blocked was not blocked by us.
// It only counts for requests the website itself sends: a choice does not reach requests of an embedded frame.
function isAllowedByUser(details, host, site) {
    if ( etldPlusOne(details.initiator ?? '') !== site ) { return false; }
    return effectiveChoice(host, details.type, name => matrixChoiceOf(site, name)) === MATRIX_ACTIONS.ALLOW;
}

function onRequestFailed(details) {
    const kind = failureKind(details.error);
    if ( isWatched(details) && kind !== null ) {
        noteStopped(details, (host, site) => kind === FAILURE.UNREACHABLE || isAllowedByUser(details, host, site));
    }
    onRequestEnded(details);
}

// The address of a web page as { host, site }, or null for any other page.
function webPageOf(url) {
    const { protocol, hostname } = URL.parse(url) ?? {};
    return WEB_SCHEMES.includes(protocol) ? { host: hostname, site: siteOf(hostname) } : null;
}

function onPageAnswered(details) {
    if ( session === null || details.tabId !== session.tabId || details.type !== 'main_frame' ) { return; }
    const page = webPageOf(details.url);
    nextPage = page === null ? null : { ...page, record: createRecord() };
}

function onPageShown(details) {
    if ( session === null || details.tabId !== session.tabId || details.frameId !== TOP_FRAME_ID ) { return; }
    const page = webPageOf(details.url);
    const isExpected = nextPage !== null && nextPage.host === page?.host;
    record = isExpected ? nextPage.record : createRecord();   // not expected: e.g. a page out of Chrome's back/forward cache
    nextPage = null;
    if ( page !== null ) { Object.assign(session, page); }
    publishMatrix();
}

// ONE table, attached and released together. The request events are filtered on the watched tab, so Chrome does not
// call (or wake) the worker for any other tab. `types` is left out on purpose: a type name this Chrome does not know
// would make addListener throw.
const LISTENERS = Object.freeze([
    { event: ( ) => browser.webRequest.onBeforeRequest,   handler: onRequestStarted,    perTab: true },
    { event: ( ) => browser.webRequest.onBeforeRedirect,  handler: onRequestRedirected, perTab: true },
    { event: ( ) => browser.webRequest.onErrorOccurred,   handler: onRequestFailed,     perTab: true },
    { event: ( ) => browser.webRequest.onCompleted,       handler: onRequestEnded,      perTab: true },
    { event: ( ) => browser.webRequest.onResponseStarted, handler: onPageAnswered,      perTab: true },
    { event: ( ) => browser.webNavigation.onCommitted,    handler: onPageShown,         perTab: false },
]);

// Guard (initialise / release): attached while a session runs, detached otherwise. Safe to call at any time.
function syncListeners() {
    const wantedTabId = session?.tabId ?? null;
    if ( wantedTabId === listeningTabId ) { return; }
    for ( const { event, handler } of LISTENERS ) { event().removeListener(handler); }
    listeningTabId = wantedTabId;
    if ( wantedTabId === null ) { return; }
    for ( const { event, handler, perTab } of LISTENERS ) {
        if ( perTab ) {
            event().addListener(handler, { urls: [ '<all_urls>' ], tabId: wantedTabId });
        } else {
            event().addListener(handler);
        }
    }
}

/******************************************************************************/
// Time limit — js/core/session-deadline.js, the same mechanism as the Fingerprint inspector
/******************************************************************************/

const deadline = createSessionDeadline({
    alarms: browser.alarms,
    alarmName: SESSION_DEADLINE_ALARMS.MATRIX,
    timeoutMs: SESSION_TIMEOUT_MS,
    ensureHydrated,
    getSession: ( ) => session,
    onTimeout: ( ) => stopMatrix('timeout'),
});

// background.js onAlarm: true when it was this session's deadline.
export function handleMatrixDeadlineAlarm(alarmName) {
    return deadline.handleAlarm(alarmName);
}

// Called once at worker start by background.js: a running session gets its alarm.
export function reconcileMatrixDeadline() {
    return deadline.reconcile();
}
