/*! Scriptlet functions from AdGuard Scriptlets (https://github.com/AdguardTeam/Scriptlets) by the AdGuard team (AdguardTeam), GPL-3.0; and scriptlets adapted from uBlock Origin (https://github.com/gorhill/uBlock), Copyright (C) Raymond Hill, GPL-3.0-or-later. Bundled by uBlock-Stripped-Dynamic; see THIRD_PARTY_LICENSES.md. */
(()=>{"use strict";const K="__usd_scriptlets_single_5b1e8d47",N=["inject-css-in-shadow-dom"],F=[function injectCssInShadowDom(source,args){const uniqueIdentifier=source.uniqueId+source.name+"_"+(Array.isArray(args)?args.join("_"):"");if(source.uniqueId&&"done"===Window.prototype.toString[uniqueIdentifier])return;function hit(e){if(e.verbose){try{var n=console.trace.bind(console),i="[AdGuard] ";"corelibs"===e.engine?i+=e.ruleText:(e.domainName&&(i+=`${e.domainName}`),e.args?i+=`#%#//scriptlet('${e.name}', '${e.args.join("', '")}')`:i+=`#%#//scriptlet('${e.name}')`),n&&n(i)}catch(e){}"function"==typeof window.__debug&&window.__debug(e)}}function logMessage(e,o){var r=arguments.length>2&&void 0!==arguments[2]&&arguments[2],a=!(arguments.length>3&&void 0!==arguments[3])||arguments[3],{name:n,verbose:g}=e;if(r||g){var i=console.log;a?i(`${n}: ${o}`):Array.isArray(o)?i(`${n}:`,...o):i(`${n}:`,o)}}const updatedArgs=args?[].concat(source).concat(args):[source];try{(function(source,cssRule){var hostSelector=arguments.length>2&&void 0!==arguments[2]?arguments[2]:"",cssInjectionMethod=arguments.length>3&&void 0!==arguments[3]?arguments[3]:"adoptedStyleSheets";if(Element.prototype.attachShadow&&"undefined"!=typeof Proxy&&"undefined"!=typeof Reflect)if("adoptedStyleSheets"===cssInjectionMethod||"styleTag"===cssInjectionMethod)if(cssRule.match(/(url|image-set)\(.*\)/i))logMessage(source,'"url()" function is not allowed for css rules');else{var t,a,e,o,injectStyleTag=function(shadowRoot){try{var styleTag=document.createElement("style");styleTag.innerText=cssRule,shadowRoot.appendChild(styleTag),hit(source)}catch(error){logMessage(source,`Unable to inject style tag due to: \n'${error.message}'`)}};t=window,a=hostSelector,e=function(shadowRoot){"adoptedStyleSheets"===cssInjectionMethod?function(shadowRoot){try{var stylesheet=new CSSStyleSheet;try{stylesheet.insertRule(cssRule)}catch(e){return void logMessage(source,`Unable to apply the rule '${cssRule}' due to: \n'${e.message}'`)}shadowRoot.adoptedStyleSheets=[...shadowRoot.adoptedStyleSheets,stylesheet],hit(source)}catch(error){logMessage(source,`Unable to inject adopted style sheet due to: \n'${error.message}'`),injectStyleTag(shadowRoot)}}(shadowRoot):"styleTag"===cssInjectionMethod&&injectStyleTag(shadowRoot)},o={apply:function(t,o,c){var h=Reflect.apply(t,o,c);return o&&o.matches(a||"*")&&e(h),h}},t.Element.prototype.attachShadow=new Proxy(t.Element.prototype.attachShadow,o)}else logMessage(source,`Unknown cssInjectionMethod: ${cssInjectionMethod}`)}).apply(this,updatedArgs),source.uniqueId&&Object.defineProperty(Window.prototype.toString,uniqueIdentifier,{value:"done",enumerable:!1,writable:!1,configurable:!1})}catch(e){console.log(e)}}];if(Object.prototype.hasOwnProperty.call(globalThis,K))return;const L=Object.create(null);const V=function scriptletPolicyViolation(name, args) {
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
(()=>{"use strict";const LIB=globalThis["__usd_scriptlets_single_5b1e8d47"];if(typeof LIB!=="object"||LIB===null)return;const N=["inject-css-in-shadow-dom"],U="ruleset_adguard_base:";{const H=["adblock.turtlecute.org","kio.ac","msn.com","usatoday.com"],G=["#entry-point-hp-wc-header[style^=\"top:\"] { top: 0 !important; }","#entry-point-hp-wc-root-wrapper[style^=\"margin-top:\"] { margin-top: 0 !important; }",".ad-container { display: none !important; }",".eocb-ads, .ad-container-skyscraper, .ad-container, .vd-ad, cs-native-ad-card-no-hover, display-ads, .display-ad-container, .display-ads-container, .views-right-rail-top-display, #entry-point-hp-wc-banner, .me-stripe-title-subtitle, #displayAdCard, a[href*=\".booking.com/\"], a[href^=\"https://amzn.to/\"], shopping-sd-card { display: none !important; }",".notice_stack","button[aria-label^=\"Learn more about \"] { display: none !important; }","cs-native-ad-card { visibility: hidden !important; }","style + [class][style=\"pointer-events: auto;\"] { display: none !important; }"],RS="4;5;0,1,2,3;6",LS="0,3;0,6;0,0;0,1;0,5,4;0,7;0,2";let P,Q;const h=location.hostname||(()=>{try{return new URL(self.origin).hostname}catch{return""}})();const t=new Set();const f=s=>{let l=0,r=H.length;while(l<r){const m=l+r>>>1;if(H[m]<s)l=m+1;else r=m}if(H[l]!==s)return;P??=RS.split(";");for(const x of P[l].split(","))t.add(+x)};let p=h;for(;;){f(p);const i=p.indexOf(".");if(i<0||!p.slice(i+1).includes("."))break;p=p.slice(i+1)}if(t.size){Q??=LS.split(";");for(const r of t){const q=Q[r].split(",");try{const n=N[q[0]];LIB[n]({name:n,uniqueId:U+r},q.slice(1).map(k=>G[k]))}catch(e){}}}}})();
/*--*/
(()=>{"use strict";delete globalThis["__usd_scriptlets_single_5b1e8d47"]})();