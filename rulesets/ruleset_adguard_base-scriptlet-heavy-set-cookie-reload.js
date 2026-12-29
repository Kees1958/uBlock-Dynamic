/*! Scriptlet functions from AdGuard Scriptlets (https://github.com/AdguardTeam/Scriptlets) by the AdGuard team (AdguardTeam), GPL-3.0; and scriptlets adapted from uBlock Origin (https://github.com/gorhill/uBlock), Copyright (C) Raymond Hill, GPL-3.0-or-later. Bundled by uBlock-Stripped-Dynamic; see THIRD_PARTY_LICENSES.md. */
(()=>{"use strict";const K="__usd_scriptlets_single_5b1e8d47",N=["set-cookie-reload"],F=[function setCookieReload(source,args){const uniqueIdentifier=source.uniqueId+source.name+"_"+(Array.isArray(args)?args.join("_"):"");if(source.uniqueId&&"done"===Window.prototype.toString[uniqueIdentifier])return;function logMessage(e,o){var r=arguments.length>2&&void 0!==arguments[2]&&arguments[2],a=!(arguments.length>3&&void 0!==arguments[3])||arguments[3],{name:n,verbose:g}=e;if(r||g){var i=console.log;a?i(`${n}: ${o}`):Array.isArray(o)?i(`${n}:`,...o):i(`${n}:`,o)}}function isCookieSetWithValue(e,r,t){var n=/\$(?:currentISODate|currentDate|now)\$/g,u="string"==typeof t?t.match(n):null,i=null;if(u){var a=t.split(n).map((function(e,r){var t=u[r];return e.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")+(t?function(e){switch(e){case"$now$":return`(\\d{${`${Date.now()}`.length}})`;case"$currentDate$":return"(\\w{3} \\w{3} \\d{2} \\d{4} \\d{2}:\\d{2}:\\d{2} GMT[+-]\\d{4}(?: \\([^)]*\\))?)";case"$currentISODate$":return"(\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z)";default:return""}}(t):"")})).join("");i=new RegExp(`^${a}$`)}return e.split(";").some((function(e){var n=e.indexOf("=");if(-1===n)return!1;var u=e.slice(0,n).trim(),a=e.slice(n+1).trim();if(r!==u)return!1;if(i){var c=i.exec(a);if(null===c)return!1;var d=Date.now();return c.slice(1).every((function(e){return(/^\d+$/.test(e)?parseInt(e,10):new Date(e).getTime())>d-864e5}))}return t===a}))}const updatedArgs=args?[].concat(source).concat(args):[source];try{(function(source,name,value){var n,path=arguments.length>3&&void 0!==arguments[3]?arguments[3]:"/",domain=arguments.length>4&&void 0!==arguments[4]?arguments[4]:"",validValue=function(e,n){var r=new Set(["accept","accepted","agree","all","allow","allowed","approved","checked","closed","decline","declined","denied","deny","disable","disabled","disagree","disallow","disapproved","dismiss","dismissed","done","enable","enabled","essential","f","false","forbidden","forever","functional","given","granted","hidden","hide","mandatory","n","necessary","next","no","none","nonessential","notaccepted","off","ok","on","reject","rejected","required","set","t","true","unchecked","unset","y","yes"]),t=new Set(["",'""',"[]","null","undefined","{}"]);if("string"!=typeof e)return null;if("emptyArr"===e)return"[]";if("emptyObj"===e)return"{}";if("$remove$"===e)return"storage"===n?e:null;var d=/^"(.+)"$/.exec(e),a=d?d[1]:e,i=a.toLowerCase();if(r.has(i))return e;if("storage"===n&&t.has(i))return e;if(/^-?\d+$/.test(a)){var s=parseInt(a,10);if(s>=-32767&&s<=32767)return e}return null}(value,"cookie");if(null!==validValue){if(!isCookieSetWithValue(document.cookie,name,validValue))if("/"===(n=path)||"none"===n)if(document.location.origin.includes(domain)){var cookieToSet=function(e,o,i){var n=arguments.length>3&&void 0!==arguments[3]?arguments[3]:"",t=!(arguments.length>4&&void 0!==arguments[4])||arguments[4];if(!t&&`${o}`.includes(";")||e.includes(";"))return null;var r=`${e}=${t?encodeURIComponent(o):o}`;if(e.startsWith("__Host-"))return r+="; path=/; secure",n&&console.debug(`Domain value: "${n}" has been ignored, because is not allowed for __Host- prefixed cookies`),r;var s=function(t){return"/"===t?"path=/":""}(i);return s&&(r+=`; ${s}`),e.startsWith("__Secure-")&&(r+="; secure"),n&&(r+=`; domain=${n}`),r}(name,validValue,path,domain,!1);cookieToSet?(document.cookie=cookieToSet,function(e){if(e.verbose){try{var n=console.trace.bind(console),i="[AdGuard] ";"corelibs"===e.engine?i+=e.ruleText:(e.domainName&&(i+=`${e.domainName}`),e.args?i+=`#%#//scriptlet('${e.name}', '${e.args.join("', '")}')`:i+=`#%#//scriptlet('${e.name}')`),n&&n(i)}catch(e){}"function"==typeof window.__debug&&window.__debug(e)}}(source),isCookieSetWithValue(document.cookie,name,validValue)&&window.location.reload()):logMessage(source,"Invalid cookie name or value")}else logMessage(source,`Cookie domain not matched by origin: '${domain}'`);else logMessage(source,`Invalid cookie path: '${path}'`)}else logMessage(source,`Invalid cookie value: '${value}'`)}).apply(this,updatedArgs),source.uniqueId&&Object.defineProperty(Window.prototype.toString,uniqueIdentifier,{value:"done",enumerable:!1,writable:!1,configurable:!1})}catch(e){console.log(e)}}];if(Object.prototype.hasOwnProperty.call(globalThis,K))return;const L=Object.create(null);const V=function scriptletPolicyViolation(name, args) {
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
(()=>{"use strict";const LIB=globalThis["__usd_scriptlets_single_5b1e8d47"];if(typeof LIB!=="object"||LIB===null)return;const N=["set-cookie-reload"],U="ruleset_adguard_base:";{const H=["xhamster13.*","xhamster16.*","xhamster17.*","xhamster18.*","xhamster3.*"],G=["pShow","true"],RS="0;0;0;0;0",LS="0,0,1";let P,Q;const h=location.hostname||(()=>{try{return new URL(self.origin).hostname}catch{return""}})();const t=new Set();const f=s=>{let l=0,r=H.length;while(l<r){const m=l+r>>>1;if(H[m]<s)l=m+1;else r=m}if(H[l]!==s)return;P??=RS.split(";");for(const x of P[l].split(","))t.add(+x)};let p=h;for(;;){f(p);const j=p.lastIndexOf(".");if(j>=0)f(p.slice(0,j)+".*");const i=p.indexOf(".");if(i<0||!p.slice(i+1).includes("."))break;p=p.slice(i+1)}if(t.size){Q??=LS.split(";");for(const r of t){const q=Q[r].split(",");try{const n=N[q[0]];LIB[n]({name:n,uniqueId:U+r},q.slice(1).map(k=>G[k]))}catch(e){}}}}})();
/*--*/
(()=>{"use strict";delete globalThis["__usd_scriptlets_single_5b1e8d47"]})();