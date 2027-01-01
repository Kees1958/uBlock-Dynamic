/*! Scriptlet functions from AdGuard Scriptlets (https://github.com/AdguardTeam/Scriptlets) by the AdGuard team (AdguardTeam), GPL-3.0; and scriptlets adapted from uBlock Origin (https://github.com/gorhill/uBlock), Copyright (C) Raymond Hill, GPL-3.0-or-later. Bundled by uBlock-Stripped-Dynamic; see THIRD_PARTY_LICENSES.md. */
(()=>{"use strict";const K="__usd_scriptlets_single_5b1e8d47",N=["trusted-replace-node-text"],F=[function removeNodeText(source, args) {
            // Fixed values — the only place they live.
            const REPLACE_NAME_RE = /replace-node-text|rpnt/;   // source.name of a replace rule (not remove)
            const replaceMode = REPLACE_NAME_RE.test(String(source && source.name));
            const list = Array.isArray(args) ? args : [];
            const [ nodeNameArg = '', textArg = '' ] = list;
            const parentSelector = replaceMode ? '' : (list[2] || '');
            const patternArg = replaceMode ? (list[2] || '') : '';
            const replacementArg = replaceMode ? (list[3] || '') : '';
            const REGEX_LITERAL = /^\/(.+)\/([a-z]*)$/;
            const STATEFUL_FLAGS = /[gy]/g;          // would make test() depend on the previous call
            const TEXT_NODE_NAME = '#text';
            const ANY_ELEMENT = '*';
            const EMPTY_TEXT = '';
            const OBSERVE_OPTIONS = { childList: true, subtree: true, characterData: true };
            const TT_POLICY_NAME = 'uBD-remove-node-text';   // Trusted Types policy used only to write a script's new text
            const DONE_MARK = 'done';
            const logPrefix = '[uBlock-Dynamic] remove-node-text:';
            if ( typeof nodeNameArg !== 'string' || typeof textArg !== 'string' || nodeNameArg === '' || textArg === '' ) { return; }
            if ( replaceMode && patternArg === '' ) { return; }
            // Guard (initialise once): the same rule injected twice into one page installs one observer.
            const onceKey = source && source.uniqueId ? `${source.uniqueId}${source.name}_${args.join('_')}` : null;
            if ( onceKey !== null && Window.prototype.toString[onceKey] === DONE_MARK ) { return; }
            const toMatcher = arg => {
                const literal = REGEX_LITERAL.exec(arg);
                if ( literal === null ) { return null; }
                return new RegExp(literal[1], literal[2].replace(STATEFUL_FLAGS, ''));
            };
            let nameRe, textRe, patternRe = null;
            try {
                nameRe = toMatcher(nodeNameArg);
                textRe = toMatcher(textArg);
                if ( replaceMode ) {   // the replace pattern keeps its g flag (replace all), as AdGuard's toRegExp does
                    const literal = REGEX_LITERAL.exec(patternArg);
                    patternRe = literal === null ? null : new RegExp(literal[1], literal[2]);
                }
            } catch { return; }   // invalid regex: nothing is installed
            const wantedName = nodeNameArg.toLowerCase();
            const textMode = nameRe === null && wantedName === TEXT_NODE_NAME;
            const selector = nameRe === null ? wantedName : ANY_ELEMENT;
            const nameMatches = node => {
                const name = node.nodeName.toLowerCase();
                return nameRe !== null ? nameRe.test(name) : name === wantedName;
            };
            const textMatches = text => textRe !== null ? textRe.test(text) : text.includes(textArg);
            const parentMatches = node => {
                if ( parentSelector === '' ) { return true; }
                const parent = node.parentElement;
                if ( parent === null ) { return false; }
                try { return textMode ? parent.matches(parentSelector) : parent.closest(parentSelector) !== null; } catch { return false; }
            };
            let ttPolicy = null;   // null = not created yet, false = not available on this page
            // The text a node gets: '' (remove), or its text with the pattern replaced (replace).
            const newTextFor = text => {
                if ( replaceMode === false ) { return EMPTY_TEXT; }
                return patternRe !== null ? text.replace(patternRe, replacementArg) : text.replace(patternArg, replacementArg);
            };
            const written = new WeakMap();   // node -> text this scriptlet wrote, so its own write is not handled again
            const scriptTextValue = text => {
                if ( ttPolicy === null ) {
                    ttPolicy = false;
                    try {
                        if ( self.trustedTypes && typeof self.trustedTypes.createPolicy === 'function' ) {
                            ttPolicy = self.trustedTypes.createPolicy(TT_POLICY_NAME, { createScript: text => text });
                        }
                    } catch { /* the page's CSP forbids new policies: a plain string is tried below */ }
                }
                return ttPolicy ? ttPolicy.createScript(text) : text;
            };
            const clearIfMatching = node => {
                if ( nameMatches(node) === false || parentMatches(node) === false ) { return; }
                const text = node.textContent;
                if ( typeof text !== 'string' || text === EMPTY_TEXT || written.get(node) === text || textMatches(text) === false ) { return; }
                const next = newTextFor(text);
                if ( next === text ) { return; }
                try {
                    node.textContent = node.nodeName === 'SCRIPT' ? scriptTextValue(next) : next;
                    written.set(node, next);
                    if ( source.verbose ) { console.log(logPrefix, nodeNameArg, textArg); }
                } catch { /* Trusted Types refused the write: nothing else can be done for this node */ }
            };
            // One node from a mutation. Script mode: a text node is judged by its parent element — that is how the
            // text of a parser-inserted script arrives, after its (still empty) element.
            const consider = node => {
                if ( node.nodeType === Node.TEXT_NODE ) {
                    if ( textMode ) { clearIfMatching(node); return; }
                    if ( node.parentElement !== null ) { clearIfMatching(node.parentElement); }
                    return;
                }
                if ( node.nodeType !== Node.ELEMENT_NODE ) { return; }
                if ( textMode ) {   // '#text': the text inside an added block (e.g. HTML added in one go)
                    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
                    for ( let n = walker.nextNode(); n !== null; n = walker.nextNode() ) { clearIfMatching(n); }
                    return;
                }
                clearIfMatching(node);
                if ( node.firstElementChild !== null ) {
                    for ( const inner of node.querySelectorAll(selector) ) { clearIfMatching(inner); }
                }
            };
            const scanExisting = ( ) => {
                const root = document.documentElement;
                if ( root === null ) { return; }
                if ( textMode ) {
                    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
                    for ( let n = walker.nextNode(); n !== null; n = walker.nextNode() ) { clearIfMatching(n); }
                    return;
                }
                for ( const node of root.querySelectorAll(selector) ) { clearIfMatching(node); }
            };
            const onMutations = records => {
                for ( const record of records ) {
                    if ( record.type === 'characterData' ) { consider(record.target); continue; }
                    for ( const node of record.addedNodes ) { consider(node); }
                }
            };
            const observer = new MutationObserver(onMutations);
            const start = ( ) => { observer.observe(document, OBSERVE_OPTIONS); };
            scanExisting();
            start();
            // Release: no observer while the page is being left or sits in the back/forward cache.
            self.addEventListener('pagehide', ( ) => { observer.disconnect(); });
            self.addEventListener('pageshow', event => {
                if ( event.persisted !== true ) { return; }
                scanExisting();
                start();
            });
            if ( onceKey !== null ) {
                Object.defineProperty(Window.prototype.toString, onceKey, { value: DONE_MARK, enumerable: false, writable: false, configurable: false });
            }
        }];if(Object.prototype.hasOwnProperty.call(globalThis,K))return;const L=Object.create(null);const V=function scriptletPolicyViolation(name, args) {
    // Scriptlets that create a page element: arg 1 is the tag. A 'script' tag means code as argument (rule B).
    const ELEMENT_CREATORS = [ 'trusted-create-element' ];
    const CODE_TAGS = [ 'script' ];
    // Rule C: per scriptlet, the argument positions (0-based, after the name) holding a value it INSERTS into the
    // page. -1 = every argument. Positions not listed are match patterns (what to look for), never inserted.
    const INSERTED_VALUE_ARGS = {
        'trusted-create-element':         [ -1 ],   // parent, tag, attributes, text
        'trusted-set-attr':               [ 2 ],    // selector, attribute, VALUE
        'set-attr':                       [ 2 ],
        'set-data-attr':                  [ 2 ],    // (11.1.3) project scriptlet: selector, data-attribute, VALUE
        'trusted-replace-argument':       [ 2 ],    // method, index, VALUE, pattern
        'trusted-replace-node-text':      [ 3 ],    // node, text match, pattern, REPLACEMENT
        'trusted-replace-fetch-response': [ 1 ],    // pattern, REPLACEMENT
        'trusted-replace-xhr-response':   [ 1 ],
        'trusted-replace-outbound-text':  [ 2 ],    // method, text, REPLACEMENT
        'trusted-set-constant':           [ 1 ],    // property, VALUE
        'set-constant':                   [ 1 ],
    };
    // An external URL: an explicit network scheme, or a quoted protocol-relative "//host.tld/…" (a bare "//word"
    // is a JavaScript comment, e.g. a replacement that comments a statement out, and must not match).
    const EXTERNAL_URL_RE = /\b(?:https?|wss?|ftp):\/\/|["'`]\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)+[/"'`]/i;
    const REASON_CODE_ARGUMENT = 'code as argument (creates a <script> element)';
    const REASON_EXTERNAL_RESOURCE = 'inserts an external URL into the page (remotely hosted resource)';

    const list = Array.isArray(args) ? args : [];
    if ( ELEMENT_CREATORS.includes(name) ) {
        const tag = String(list[1] ?? '').trim().toLowerCase().split(/[\s[.#>]/)[0];
        if ( CODE_TAGS.includes(tag) ) { return REASON_CODE_ARGUMENT; }
    }
    const positions = INSERTED_VALUE_ARGS[name];
    if ( positions === undefined ) { return null; }
    const values = positions[0] === -1 ? list : positions.map(i => list[i]);
    for ( const v of values ) {
        if ( typeof v === 'string' && EXTERNAL_URL_RE.test(v) ) { return REASON_EXTERNAL_RESOURCE; }
    }
    return null;
};const W=(n,f)=>function(s,a){if(V(n,a)!==null)return;return f.call(this,s,a)};for(let i=0;i<N.length;i++)L[N[i]]=W(N[i],F[i]);Object.defineProperty(globalThis,K,{value:Object.freeze(L),configurable:true,enumerable:false,writable:false})})();
/*--*/
(()=>{"use strict";const LIB=globalThis["__usd_scriptlets_single_5b1e8d47"];if(typeof LIB!=="object"||LIB===null)return;const N=["trusted-replace-node-text"],U="ruleset_adguard_base:";{const H=["1337x.*","embedme.*","filemoon.*","finfang.*","fmoonembed.*","hellnaw.*","katfile.*","moonembed.*","sosalkino.*","xnhau.*","xnxx.*","z12z0vla.*"],G=["script","","/AdblockCheck\\.on\\(!0,adBlockDetected\\)/","/\\badv_/g","/if\\s?\\(adEnable\\)/g","/if\\s?\\(download_click\\s?==\\s?false\\)/g","/window\\.location=addUrl;/g","AdblockCheck","AdblockCheck.on(!0,adBlockUndetected)","adEnable","download_click","html5player","if (false)","if (typeof html5player.setupVideo === 'function')","if(!0)","if(!1)","kt_player.swf","noadv_","window.open"],RS="5;1;1;1;1;1;2,3;1;0;0;4;1",LS="0,0,16,3,17;0,0,7,2,8;0,0,9,4,14;0,0,10,5,15;0,0,11,13,12;0,0,18,6,1";let P,Q;const h=location.hostname||(()=>{try{return new URL(self.origin).hostname}catch{return""}})();const t=new Set();const f=s=>{let l=0,r=H.length;while(l<r){const m=l+r>>>1;if(H[m]<s)l=m+1;else r=m}if(H[l]!==s)return;P??=RS.split(";");for(const x of P[l].split(","))t.add(+x)};let p=h;for(;;){f(p);const j=p.lastIndexOf(".");if(j>=0)f(p.slice(0,j)+".*");const i=p.indexOf(".");if(i<0||!p.slice(i+1).includes("."))break;p=p.slice(i+1)}if(t.size){Q??=LS.split(";");for(const r of t){const q=Q[r].split(",");try{const n=N[q[0]];LIB[n]({name:n,uniqueId:U+r},q.slice(1).map(k=>G[k]))}catch(e){}}}}})();
/*--*/
(()=>{"use strict";delete globalThis["__usd_scriptlets_single_5b1e8d47"]})();