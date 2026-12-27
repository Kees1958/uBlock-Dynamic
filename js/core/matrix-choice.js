/*
 * matrix-choice.js — Which of the user's choices in the DNR tracking filter decides about a request
 * (next version, owner 2026-12-26). The ONE place for that order: the rule writer (matrix-block-rules.js) takes its
 * priorities from here, and the recorder (matrix-panel.js) asks here what Chrome will do with them.
 *
 * THE ORDER: the most precise name wins (a subdomain over its domain). Within one name an older "3P-code" choice
 * (scripts and frames only) wins over the choice for everything.
 *
 * Public interface:
 *   MATRIX_ACTIONS                     — { ALLOW, BLOCK }
 *   MATRIX_SCOPES                      — { ALL, CODE }
 *   CODE_RESOURCE_TYPES                — Chrome's type names a CODE choice covers
 *   matrixRulePriority(name, scope)    — DNR priority of the rule for that name
 *   effectiveChoice(host, type, find)  — 'allow' | 'block' | null for a request to host of that type;
 *                                        find(name) returns the stored { all, code } of a name, or undefined
 *   hostAndParents(host)               — the host and every domain above it, most precise first (no bare TLD)
 *
 * No state, no Chrome API: nothing to initialise, clear or release.
 */

import {
    MATRIX_RULES_ALL_PRIORITY,
    MATRIX_RULES_CODE_PRIORITY,
    MATRIX_RULES_DEPTH_STEP,
    MATRIX_RULES_DEPTH_MAX,
} from './dnr-budgets.js';

export const MATRIX_ACTIONS = Object.freeze({ ALLOW: 'allow', BLOCK: 'block' });
export const MATRIX_SCOPES = Object.freeze({ ALL: 'all', CODE: 'code' });

// "3P-code": the two types that can bring executable code (websocket was taken out in 8.1.3 — it carries data only).
export const CODE_RESOURCE_TYPES = Object.freeze([ 'script', 'sub_frame' ]);

export function hostAndParents(host) {
    const names = [];
    let name = host;
    while ( name.includes('.') ) {
        names.push(name);
        name = name.slice(name.indexOf('.') + 1);
    }
    return names;
}

// Deeper names get a higher number: a rule for ads.site.com beats one for site.com, whatever the two actions are.
// (With equal numbers Chrome lets an allow beat a block, so "allow the domain, block one subdomain" would fail.)
export function matrixRulePriority(name, scope) {
    const depth = Math.min(name.split('.').length, MATRIX_RULES_DEPTH_MAX);
    const base = scope === MATRIX_SCOPES.CODE ? MATRIX_RULES_CODE_PRIORITY : MATRIX_RULES_ALL_PRIORITY;
    return base + depth * MATRIX_RULES_DEPTH_STEP;
}

export function effectiveChoice(host, type, find) {
    const isCode = CODE_RESOURCE_TYPES.includes(type);
    for ( const name of hostAndParents(host) ) {
        const choice = find(name);
        if ( choice === undefined ) { continue; }
        if ( isCode && choice.code ) { return choice.code; }
        if ( choice.all ) { return choice.all; }
    }
    return null;
}
