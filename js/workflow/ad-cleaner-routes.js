/*******************************************************************************

    uBlock-Stripped-Dynamic - a Chrome MV3 content blocker
    Copyright (C) 2026-present Kees1958

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU General Public License for more details.

    You should have received a copy of the GNU General Public License
    along with this program.  If not, see {http://www.gnu.org/licenses/}.

    Home: https://github.com/Kees1958/uBol-stripped

*/

// ── ad-cleaner-routes.js ─────────────────────────────────────────────────────
// (11.0.0) Service-worker side of the "Ad leftover cleaner" (js/data/ad-cleaner.js): starts it in a tab and saves
// what the person keeps. (11.1.8, owner 2026-11-29) "Ad & cookie leftover cleaner": a launch first accepts the page's
// cookie banner where uBD knows how (the same immediate apply Seamless surfing uses, js/core/cookie-banner-apply.js,
// with the ACCEPT bundle; a Cookie consent clicker rule saved for the site still wins), then hides the ad leftovers —
// so leftovers of the banner are gone before the survey starts. The page script reports the accepted banners.
// (11.3.10, owner 2026-12-09) The cookie step is DENY RULES ONLY (js/core/cleaner-cookie-deny.js): the launch hands the
// site's decline hide rules to the page script (nothing is clicked, so the site's consent never changes — CNN reloaded
// on the accept and closed the panel); Apply also saves them and the site's known cookie-banner loaders as blocks, then
// reloads the tab so the saved rules apply at once (owner's request).
//
// Public interface:
//   handleAdCleanerLaunch({ tabId })             — MSG_AD_CLEANER_LAUNCH (popup) and the right-click item
//   handleAdCleanerKeep({ selectors, placeholders, checked, cookieSelectors, resourceUrls }, sender)
//                                                — MSG_AD_CLEANER_KEEP (the page script's Apply; 11.3.10: cookie fields)
//
// Guards:
//   launch — a numeric tab id; an http(s) page; a data file of the expected shape; failures are console warnings
//            only (same posture as the picker launch). User-started, so not site-mode-gated ('exempt' in
//            tools/check-scripting-site-mode-gating.mjs, like the picker): it hides nothing until asked.
//   both   — (11.0.0) a site on the lists' whole-site exception list: the cleaner does not run, nothing is kept
//            (the cookie deny hide rules still apply on the page: that exception is about generic hiding only).
//   cookie — (11.3.10) site-mode-gated and saved-clicker-rule-gated inside js/core/cleaner-cookie-deny.js; the cookie
//            selectors of an Apply are re-checked there against the site's own hide rules, never taken as sent.
//   keep   — this extension's own content script, top frame only; 1..AD_CLEANER_KEEP_MAX strings in all, each one of the
//            shipped list's selectors, not exempted for this site by EasyList, and passing the stylesheet guard; the
//            hostname comes from the sender (Chrome's record), never from the message. (11.2.0) `placeholders`: empty
//            ad placeholders the page script found — each must have one of the ad-word shapes of
//            js/data/ad-cleaner.js isAdPlaceholderSelector() and pass the same stylesheet guard. (11.2.1) `checked`:
//            { tag, cls, place } reports of boxes without an ad word — each must pass isCheckedPlaceholderRequest(); the
//            rule is BUILT HERE (buildCheckedPlaceholderRule()), never taken from the page.
//
// State owned: none. The data file is read per call and dropped when the call ends — nothing to clear or release.
// ─────────────────────────────────────────────────────────────────────────────

import { browser, reloadTab } from '../data/ext.js';
import {
    AD_CLEANER_DATA_FILE, AD_CLEANER_DATA_GLOBAL, AD_CLEANER_KEEP_MAX, AD_CLEANER_SCRIPT_FILES,
    adCleanerExceptionsFor, buildCheckedPlaceholderRule, isAdCleanerData, isAdCleanerSiteExempt, isAdPlaceholderSelector,
    isCheckedPlaceholderRequest,
} from '../data/ad-cleaner.js';
import { saveSiteCookieDeny, siteCookieHideSelectors } from '../core/cleaner-cookie-deny.js';
import { isSafePickedSelector } from '../util/css-selector-guard.js';
// (11.0.3, C15) Both helpers moved down out of filter-routes.js: a route file never imports another route file.
import { saveCustomCosmeticSelectors } from '../core/cosmetic-rule-save.js';
import { trustedHostnameFromSender } from '../util/trusted-sender.js';

const LOG_PREFIX = '[uBlock-Dynamic] ad leftover cleaner:';
// (11.3.10) After a successful Apply the tab is reloaded (bypassing the cache: new DNR blocks must see every request).
const RELOAD_AFTER_APPLY_BYPASS_CACHE = true;
const PAGE_PROTOCOLS = Object.freeze([ 'http:', 'https:' ]);

async function readAdCleanerData() {
    const response = await fetch(browser.runtime.getURL(AD_CLEANER_DATA_FILE));
    const data = await response.json();
    if ( isAdCleanerData(data) === false ) { throw new Error(`${AD_CLEANER_DATA_FILE} has an unexpected shape`); }
    return data;
}

function hostnameOfPage(url) {
    try {
        const parsed = new URL(url);
        return PAGE_PROTOCOLS.includes(parsed.protocol) ? parsed.hostname : '';
    } catch {
        return '';
    }
}

// Runs in the page (isolated world): hands the data to the page script that is injected next.
function setPageData(globalName, payload) {
    self[globalName] = payload;
}

export async function handleAdCleanerLaunch(request) {
    const tabId = request?.tabId;
    if ( typeof tabId !== 'number' ) {
        console.warn(`${LOG_PREFIX} launch without a valid tabId — ignored`);
        return { ok: false };
    }
    try {
        const tab = await browser.tabs.get(tabId);
        const hostname = hostnameOfPage(tab?.url ?? '');
        if ( hostname === '' ) { return { ok: false }; }
        // (11.3.10) The site's cookie deny hide rules (no click; the page script hides them with its own CSS).
        const cookieSelectors = await siteCookieHideSelectors(hostname);
        const data = await readAdCleanerData();
        // (11.0.0) A site where generic hiding is known to break it: the page script only says it does not run here.
        const payload = isAdCleanerSiteExempt(hostname, data.exemptSites)
            ? { exempt: true, hashes: {}, unkeyed: [], exceptions: [], cookieSelectors }
            : { hashes: data.hashes, unkeyed: data.unkeyed, exceptions: adCleanerExceptionsFor(hostname, data.exceptions),
                cookieSelectors };
        const target = { tabId, frameIds: [ 0 ] };
        await browser.scripting.executeScript({ func: setPageData, args: [ AD_CLEANER_DATA_GLOBAL, payload ], target });
        await browser.scripting.executeScript({ files: [ ...AD_CLEANER_SCRIPT_FILES ], target });
        return { ok: true };
    } catch (reason) {
        console.warn(`${LOG_PREFIX} launch failed, tabId=`, tabId, reason);
        return { ok: false };
    }
}

export async function handleAdCleanerKeep(request, sender) {
    if ( sender?.id !== browser.runtime.id ) { return { ok: false }; }
    if ( sender?.frameId !== 0 ) { return { ok: false }; }
    const selectors = request?.selectors ?? [];
    const placeholders = request?.placeholders ?? [];   // (11.2.0) optional; older page scripts send none
    const checked = request?.checked ?? [];             // (11.2.1) optional
    const cookieSelectors = request?.cookieSelectors ?? [];   // (11.3.10) optional; re-checked in cleaner-cookie-deny.js
    const resourceUrls = request?.resourceUrls ?? [];         // (11.3.10) optional; only known loaders are used
    const total = (Array.isArray(selectors) ? selectors.length : 0) + (Array.isArray(placeholders) ? placeholders.length : 0)
        + (Array.isArray(checked) ? checked.length : 0) + (Array.isArray(cookieSelectors) ? cookieSelectors.length : 0);
    if ( Array.isArray(selectors) === false || Array.isArray(placeholders) === false || Array.isArray(checked) === false
        || Array.isArray(cookieSelectors) === false || Array.isArray(resourceUrls) === false
        || total === 0 || total > AD_CLEANER_KEEP_MAX ) {
        console.warn(`${LOG_PREFIX} keep refused: expected 1..${AD_CLEANER_KEEP_MAX} selectors`);
        return { ok: false };
    }
    const hostname = trustedHostnameFromSender(sender);
    if ( hostnameOfPage(sender?.url ?? '') === '' || hostname === '' ) { return { ok: false }; }
    let data;
    try {
        data = await readAdCleanerData();
    } catch (reason) {
        console.warn(`${LOG_PREFIX} keep failed: data file not readable`, reason);
        return { ok: false };
    }
    if ( isAdCleanerSiteExempt(hostname, data.exemptSites) ) {
        console.warn(`${LOG_PREFIX} keep refused: the lists say generic hiding breaks ${hostname}`);
        return { ok: false };
    }
    const shipped = new Set([ ...Object.values(data.hashes).flat(), ...data.unkeyed ]);
    const exempted = new Set(adCleanerExceptionsFor(hostname, data.exceptions));
    const valid = selectors.every(s => typeof s === 'string' && shipped.has(s) && exempted.has(s) === false && isSafePickedSelector(s));
    if ( valid === false ) {
        console.warn(`${LOG_PREFIX} keep refused: a selector is not one of the list's for this site`);
        return { ok: false };
    }
    if ( placeholders.every(s => isAdPlaceholderSelector(s) && isSafePickedSelector(s)) === false ) {
        console.warn(`${LOG_PREFIX} keep refused: a placeholder selector has no allowed shape`);
        return { ok: false };
    }
    if ( checked.every(isCheckedPlaceholderRequest) === false ) {
        console.warn(`${LOG_PREFIX} keep refused: a re-checked placeholder report has no allowed shape`);
        return { ok: false };
    }
    const checkedRules = checked.map(buildCheckedPlaceholderRule);
    if ( checkedRules.every(r => typeof r === 'string' && isSafePickedSelector(r)) === false ) {
        console.warn(`${LOG_PREFIX} keep refused: a re-checked placeholder rule did not pass the stylesheet guard`);
        return { ok: false };
    }
    try {
        const adRules = [ ...new Set([ ...selectors, ...placeholders, ...checkedRules ]) ];
        if ( adRules.length !== 0 ) { await saveCustomCosmeticSelectors(hostname, adRules); }
        const cookie = await saveSiteCookieDeny(hostname, cookieSelectors, resourceUrls);   // (11.3.10)
        // (11.3.10, owner's request) Reload so the saved rules — the blocks above all — apply at once. Not awaited:
        // the page gets its answer first (reloadTab() waits TAB_RELOAD_DELAY_MS before reloading).
        const tabId = sender?.tab?.id;
        if ( typeof tabId === 'number' ) {
            reloadTab(tabId, '', RELOAD_AFTER_APPLY_BYPASS_CACHE).catch(reason => {
                console.warn(`${LOG_PREFIX} reload after Apply failed, tabId=`, tabId, reason);
            });
        }
        return { ok: true, cookieHide: cookie.hide, cookieBlocks: cookie.blocks };
    } catch (reason) {
        console.warn(`${LOG_PREFIX} keep failed for`, hostname, reason);
        return { ok: false };
    }
}
