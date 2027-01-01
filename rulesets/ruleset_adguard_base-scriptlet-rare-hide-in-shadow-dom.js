/*! Scriptlet functions from AdGuard Scriptlets (https://github.com/AdguardTeam/Scriptlets) by the AdGuard team (AdguardTeam), GPL-3.0; and scriptlets adapted from uBlock Origin (https://github.com/gorhill/uBlock), Copyright (C) Raymond Hill, GPL-3.0-or-later. Bundled by uBlock-Stripped-Dynamic; see THIRD_PARTY_LICENSES.md. */
(()=>{"use strict";const K="__usd_scriptlets_single_5b1e8d47",N=["hide-in-shadow-dom"],F=[function hideInShadowDom(source,args){const uniqueIdentifier=source.uniqueId+source.name+"_"+(Array.isArray(args)?args.join("_"):"");if(source.uniqueId&&"done"===Window.prototype.toString[uniqueIdentifier])return;function logMessage(e,o){var r=arguments.length>2&&void 0!==arguments[2]&&arguments[2],a=!(arguments.length>3&&void 0!==arguments[3])||arguments[3],{name:n,verbose:g}=e;if(r||g){var i=console.log;a?i(`${n}: ${o}`):Array.isArray(o)?i(`${n}:`,...o):i(`${n}:`,o)}}function isValidSelector(e){try{return document.createDocumentFragment().querySelector(e),!0}catch(e){return!1}}function findHostElements(o){var n=[];return o&&o.querySelectorAll("*").forEach((function(o){o.shadowRoot&&n.push(o)})),n}const updatedArgs=args?[].concat(source).concat(args):[source];try{(function(source,selector,baseSelector){if(Element.prototype.attachShadow)if(isValidSelector(selector))if(!baseSelector||isValidSelector(baseSelector)){var loggedFailedElems=new WeakSet,hideHandler=function(){for(var hostElements=function(n){if(!n)return findHostElements(document.documentElement);var e=new Set,t=null;return document.querySelectorAll(n).forEach((function(n){n.shadowRoot?e.add(n):t&&t.contains(n)||(t=n,findHostElements(n).forEach((function(n){return e.add(n)})))})),Array.from(e)}(baseSelector),_loop=function(){var isHidden=!1,{targets:targets,innerHosts:innerHosts}=function(e,t){var c=[],l=[];t.forEach((function(t){var o=t.querySelectorAll(e);c=c.concat([].slice.call(o));var r=t.shadowRoot,a=r.querySelectorAll(e);c=c.concat([].slice.call(a)),l.push(findHostElements(r))}));var o=function(r){var n=[];r.forEach((function(r){return n.push(r)}));for(var t=[];n.length;){var u=n.pop();Array.isArray(u)?u.forEach((function(r){return n.push(r)})):t.push(u)}return t.reverse()}(l);return{targets:c,innerHosts:o}}(selector,hostElements);targets.forEach((function(targetEl){try{if(function(targetElement){var{style:style}=targetElement;return"none"===style.getPropertyValue("display")&&"important"===style.getPropertyPriority("display")&&""===style.getPropertyValue("all")}(targetEl))return;targetEl.style.cssText="display:none!important;",isHidden=!0}catch(_unused){loggedFailedElems.has(targetEl)||(loggedFailedElems.add(targetEl),logMessage(source,["Failed to hide element:",targetEl],!1,!1))}})),isHidden&&function(e){if(e.verbose){try{var n=console.trace.bind(console),i="[AdGuard] ";"corelibs"===e.engine?i+=e.ruleText:(e.domainName&&(i+=`${e.domainName}`),e.args?i+=`#%#//scriptlet('${e.name}', '${e.args.join("', '")}')`:i+=`#%#//scriptlet('${e.name}')`),n&&n(i)}catch(e){}"function"==typeof window.__debug&&window.__debug(e)}}(source),hostElements=innerHosts};0!==hostElements.length;)_loop()};hideHandler(),function(t){var e=arguments.length>1&&void 0!==arguments[1]&&arguments[1],n=arguments.length>2&&void 0!==arguments[2]?arguments[2]:[],i=new MutationObserver(function(n,t){var r,e=!1,_wrapper=function(){for(var o=arguments.length,u=new Array(o),f=0;f<o;f++)u[f]=arguments[f];e?r=u:(n(...u),e=!0,setTimeout((function(){e=!1,r&&(_wrapper(...r),r=null)}),t))};return _wrapper}((function(){disconnect();try{t()}finally{connect()}}),20)),connect=function(){n.length>0?i.observe(document.documentElement,{childList:!0,subtree:!0,attributes:e,attributeFilter:n}):i.observe(document.documentElement,{childList:!0,subtree:!0,attributes:e})},disconnect=function(){i.disconnect()};connect()}(hideHandler,!0)}else logMessage(source,`Invalid baseSelector arg: '${baseSelector}'`);else logMessage(source,`Invalid selector arg: '${selector}'`)}).apply(this,updatedArgs),source.uniqueId&&Object.defineProperty(Window.prototype.toString,uniqueIdentifier,{value:"done",enumerable:!1,writable:!1,configurable:!1})}catch(e){console.log(e)}}];if(Object.prototype.hasOwnProperty.call(globalThis,K))return;const L=Object.create(null);const V=function scriptletPolicyViolation(name, args) {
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
(()=>{"use strict";const LIB=globalThis["__usd_scriptlets_single_5b1e8d47"];if(typeof LIB!=="object"||LIB===null)return;const N=["hide-in-shadow-dom"],U="ruleset_adguard_base:";{const H=["bing.com","cgmagonline.com","faroutmagazine.co.uk","filecrypt.click","gizchina.com","microsoftstart.msn.com","msn.com","ntp.msn.com"],G=[".GRVMpuWrapper",".ad-banner-wrapper",".display-ads-container",".layer.is-open",".me-stripe-tile-content:has(a[href*=\"?\"] .me-stripe-title-subtitle)","cs-native-ad-card, [id^=\"native_ad_\"]","cs-responsive-card[ad]","div[class^=\"index__adWrapper\"]","div[data-mini-ad-unit]","div[data-spot-im-shadow-host]"],RS="7;0;1;5;4;2;3,6,8;2",LS="0,8;0,0;0,5;0,2;0,7,9;0,3;0,4;0,6;0,1";let P,Q;const h=location.hostname||(()=>{try{return new URL(self.origin).hostname}catch{return""}})();const t=new Set();const f=s=>{let l=0,r=H.length;while(l<r){const m=l+r>>>1;if(H[m]<s)l=m+1;else r=m}if(H[l]!==s)return;P??=RS.split(";");for(const x of P[l].split(","))t.add(+x)};let p=h;for(;;){f(p);const i=p.indexOf(".");if(i<0||!p.slice(i+1).includes("."))break;p=p.slice(i+1)}if(t.size){Q??=LS.split(";");for(const r of t){const q=Q[r].split(",");try{const n=N[q[0]];LIB[n]({name:n,uniqueId:U+r},q.slice(1).map(k=>G[k]))}catch(e){}}}}})();
/*--*/
(()=>{"use strict";delete globalThis["__usd_scriptlets_single_5b1e8d47"]})();