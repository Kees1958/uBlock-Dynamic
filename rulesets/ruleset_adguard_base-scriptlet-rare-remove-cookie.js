/*! Scriptlet functions from AdGuard Scriptlets (https://github.com/AdguardTeam/Scriptlets) by the AdGuard team (AdguardTeam), GPL-3.0; and scriptlets adapted from uBlock Origin (https://github.com/gorhill/uBlock), Copyright (C) Raymond Hill, GPL-3.0-or-later. Bundled by uBlock-Stripped-Dynamic; see THIRD_PARTY_LICENSES.md. */
(()=>{"use strict";const K="__usd_scriptlets_single_5b1e8d47",N=["remove-cookie"],F=[function removeCookie(source,args){const uniqueIdentifier=source.uniqueId+source.name+"_"+(Array.isArray(args)?args.join("_"):"");if(source.uniqueId&&"done"===Window.prototype.toString[uniqueIdentifier])return;const updatedArgs=args?[].concat(source).concat(args):[source];try{(function(source,match){var matchRegexp=function(e){var r=e||"",t="/";if(""===r)return new RegExp(".?");var n,i,s=r.lastIndexOf(t),a=r.substring(s+1),g=r.substring(0,s+1),u=(i=a,(n=g).startsWith(t)&&n.endsWith(t)&&!n.endsWith("\\/")&&function(e){if(!e)return!1;try{return new RegExp("",e),!0}catch(e){return!1}}(i)?i:"");if(r.startsWith(t)&&r.endsWith(t)||u)return new RegExp((u?g:r).slice(1,-1),u);var c=r.replace(/\\'/g,"'").replace(/\\"/g,'"').replace(/[.*+?^${}()|[\]\\]/g,"\\$&");return new RegExp(c)}(match),removeCookieFromHost=function(cookieName,hostName){var cookieSpec=`${cookieName}=`,domain1=`; domain=${hostName}`,domain2=`; domain=.${hostName}`,path="; path=/",expiration="; expires=Thu, 01 Jan 1970 00:00:00 GMT";document.cookie=cookieSpec+expiration,document.cookie=cookieSpec+domain1+expiration,document.cookie=cookieSpec+domain2+expiration,document.cookie=cookieSpec+path+expiration,document.cookie=cookieSpec+domain1+path+expiration,document.cookie=cookieSpec+domain2+path+expiration,function(e){if(e.verbose){try{var n=console.trace.bind(console),i="[AdGuard] ";"corelibs"===e.engine?i+=e.ruleText:(e.domainName&&(i+=`${e.domainName}`),e.args?i+=`#%#//scriptlet('${e.name}', '${e.args.join("', '")}')`:i+=`#%#//scriptlet('${e.name}')`),n&&n(i)}catch(e){}"function"==typeof window.__debug&&window.__debug(e)}}(source)},rmCookie=function(){document.cookie.split(";").forEach((function(cookieStr){var pos=cookieStr.indexOf("=");if(-1!==pos){var cookieName=cookieStr.slice(0,pos).trim();if(matchRegexp.test(cookieName))for(var hostParts=document.location.hostname.split("."),i=0;i<=hostParts.length-1;i+=1){var hostName=hostParts.slice(i).join(".");hostName&&removeCookieFromHost(cookieName,hostName)}}}))};rmCookie(),window.addEventListener("beforeunload",rmCookie)}).apply(this,updatedArgs),source.uniqueId&&Object.defineProperty(Window.prototype.toString,uniqueIdentifier,{value:"done",enumerable:!1,writable:!1,configurable:!1})}catch(e){console.log(e)}}];if(Object.prototype.hasOwnProperty.call(globalThis,K))return;const L=Object.create(null);const V=function scriptletPolicyViolation(name, args) {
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
(()=>{"use strict";const LIB=globalThis["__usd_scriptlets_single_5b1e8d47"];if(typeof LIB!=="object"||LIB===null)return;const N=["remove-cookie"],U="ruleset_adguard_base:";{const H=["aawweb.beauty","colourxh.site","fullxh.com","galleryxh.site","interxh.site","megaxh.com","openxh.com","openxh1.com","seexh.com","stripchat.com","tr.myxh.today","tr.usbxh.life","valuexh.life","xhaccess.com","xhadult2.com","xhadult3.com","xhamster.com","xhamster.desi","xhamster.one","xhamster1.desi","xhamster10.com","xhamster12.com","xhamster14.com","xhamster15.com","xhamster19.com","xhamster19.desi","xhamster2.com","xhamster2.desi","xhamster20.desi","xhamster22.com","xhamster27.com","xhamster4.desi","xhamster40.com","xhamster42.desi","xhamster43.desi","xhamster44.desi","xhamster46.desi","xhamster5.desi","xhamster7.com","xhamster8.com","xhamster9.com","xhamsterporno.mx","xhbig.com","xhbranch5.com","xhchannel.com","xhdate.world","xhlease.world","xhmoon5.com","xhofficial.com","xhopen.com","xhplanet2.com","xhplus.live","xhspot.com","xhtotal.com","xhtree.com","xhvid.com","xhwebsite.com","xhwebsite2.com","xhwide1.com","xhwide2.com","xhwide5.com"],G=["video_view_count"],RS="0;0;0;0;0;0;0;0;0;0;0;0;0;0;0;0;0;0;0;0;0;0;0;0;0;0;0;0;0;0;0;0;0;0;0;0;0;0;0;0;0;0;0;0;0;0;0;0;0;0;0;0;0;0;0;0;0;0;0;0;0",LS="0,0";let P,Q;const h=location.hostname||(()=>{try{return new URL(self.origin).hostname}catch{return""}})();const t=new Set();const f=s=>{let l=0,r=H.length;while(l<r){const m=l+r>>>1;if(H[m]<s)l=m+1;else r=m}if(H[l]!==s)return;P??=RS.split(";");for(const x of P[l].split(","))t.add(+x)};let p=h;for(;;){f(p);const i=p.indexOf(".");if(i<0||!p.slice(i+1).includes("."))break;p=p.slice(i+1)}if(t.size){Q??=LS.split(";");for(const r of t){const q=Q[r].split(",");try{const n=N[q[0]];LIB[n]({name:n,uniqueId:U+r},q.slice(1).map(k=>G[k]))}catch(e){}}}}})();
/*--*/
(()=>{"use strict";delete globalThis["__usd_scriptlets_single_5b1e8d47"]})();