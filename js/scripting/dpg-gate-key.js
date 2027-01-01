/*******************************************************************************

    uBlock-Stripped-Dynamic — DPG Media consent gate: leave out the "real mouse only" listener
    Copyright (C) 2027-present Kees1958

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    Home: https://github.com/Kees1958/uBlock-Dynamic
*/
// (11.5.2) MAIN world, document_start, only on the sites in js/data/dpg-gate.js and only while Seamless surfing runs.
// DPG's gate adds one listener that cancels every click not made by a real mouse:
//   root.addEventListener('click', e => { e.isTrusted || (e.stopImmediatePropagation(), e.preventDefault()) }, true)
// This script recognises exactly that shape and does not add it, so dpg-gate-answer.js can press a button. Every other
// listener is added unchanged.
// State: none that needs releasing — the wrapper lives as long as the page.

(function uBOL_dpgGateKey() {

// ── Config (one place) ──
const GUARDED_EVENTS = new Set([ 'click', 'mousedown', 'mouseup', 'pointerdown', 'pointerup' ]);
// "isTrusted", and close behind it the call that cancels the event. Close: a large function that merely holds both words
// somewhere is not this listener.
const DROPS_UNTRUSTED_RE = /\bisTrusted\b[\s\S]{0,200}\bstopImmediatePropagation\b/;

const functionToString = Function.prototype.toString;   // taken before the page can replace it

function dropsUntrustedClicks(listener) {
    const fn = typeof listener === 'function' ? listener : listener?.handleEvent;
    return typeof fn === 'function' && DROPS_UNTRUSTED_RE.test(Reflect.apply(functionToString, fn, []));
}

// A Proxy, not a new function: the page sees the same name, length and "[native code]" text.
EventTarget.prototype.addEventListener = new Proxy(EventTarget.prototype.addEventListener, {
    apply(target, thisArg, args) {
        try {
            if ( GUARDED_EVENTS.has(args[0]) && dropsUntrustedClicks(args[1]) ) { return; }
        } catch {
            // benign: an unreadable listener is simply added, as without this script
        }
        return Reflect.apply(target, thisArg, args);
    },
});

})();

void 0;
