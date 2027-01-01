/*! Scriptlet functions from AdGuard Scriptlets (https://github.com/AdguardTeam/Scriptlets) by the AdGuard team (AdguardTeam), GPL-3.0; and scriptlets adapted from uBlock Origin (https://github.com/gorhill/uBlock), Copyright (C) Raymond Hill, GPL-3.0-or-later. Bundled by uBlock-Stripped-Dynamic; see THIRD_PARTY_LICENSES.md. */
(()=>{"use strict";const K="__usd_scriptlets_single_5b1e8d47",N=["trusted-set-local-storage-item"],F=[function trustedSetLocalStorageItem(source,args){const uniqueIdentifier=source.uniqueId+source.name+"_"+(Array.isArray(args)?args.join("_"):"");if(source.uniqueId&&"done"===Window.prototype.toString[uniqueIdentifier])return;function logMessage(e,o){var r=arguments.length>2&&void 0!==arguments[2]&&arguments[2],a=!(arguments.length>3&&void 0!==arguments[3])||arguments[3],{name:n,verbose:g}=e;if(r||g){var i=console.log;a?i(`${n}: ${o}`):Array.isArray(o)?i(`${n}:`,...o):i(`${n}:`,o)}}const updatedArgs=args?[].concat(source).concat(args):[source];try{(function(source,key,value){if(void 0!==key)if(void 0!==value){var parsedValue=function(r){var e=/\$(?:currentISODate|currentDate|now)\$/g;if("string"!=typeof r)return r;if(-1===r.search(e))return r;var t=new Date;return r.replace(e,(function(r){switch(r){case"$now$":return t.getTime().toString();case"$currentDate$":return t.toString();case"$currentISODate$":return t.toISOString();default:return r}}))}(value),{localStorage:localStorage}=window;!function(e,t,s,a){try{t.setItem(s,a)}catch(t){logMessage(e,`Unable to set storage item due to: ${t.message}`)}}(source,localStorage,key,parsedValue),function(e){if(e.verbose){try{var n=console.trace.bind(console),i="[AdGuard] ";"corelibs"===e.engine?i+=e.ruleText:(e.domainName&&(i+=`${e.domainName}`),e.args?i+=`#%#//scriptlet('${e.name}', '${e.args.join("', '")}')`:i+=`#%#//scriptlet('${e.name}')`),n&&n(i)}catch(e){}"function"==typeof window.__debug&&window.__debug(e)}}(source)}else logMessage(source,"Item value should be specified");else logMessage(source,"Item key should be specified")}).apply(this,updatedArgs),source.uniqueId&&Object.defineProperty(Window.prototype.toString,uniqueIdentifier,{value:"done",enumerable:!1,writable:!1,configurable:!1})}catch(e){console.log(e)}}];if(Object.prototype.hasOwnProperty.call(globalThis,K))return;const L=Object.create(null);const V=function scriptletPolicyViolation(name, args) {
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
(()=>{"use strict";const LIB=globalThis["__usd_scriptlets_single_5b1e8d47"];if(typeof LIB!=="object"||LIB===null)return;const N=["trusted-set-local-storage-item"],U="ruleset_adguard_base:";{const H=["aruble.net","bhadohimusic.in.net","bleachmyeyes.com","bzmh.org","cum.st","edukaroo.com","emojipedia.org","ernax.pro","fullpornxxx.net","g-mh.org","getav.net","igay69.com","mega.nz","movieapne.biz","picazor.com","reelsmunkey.com","salix.pages.dev","usanowday.com","watchapne.biz","watchporn.to","willow.arlen.icu"],G=["$now$","99999999999999","2000000000000","2747158774108","4102444800000","9000000000000","INTERSTITIAL_AD","[{\"id\":\"mirrors-1\",\"timestamp\":99999999999999},{\"id\":\"snowcore-sponsor-1\",\"timestamp\":99999999999999},{\"id\":\"spread-1\",\"timestamp\":99999999999999},{\"id\":\"community-1\",\"timestamp\":99999999999999},{\"id\":\"fun-fact-1\",\"timestamp\":99999999999999},{\"id\":\"fun-fact-2\",\"timestamp\":99999999999999},{\"id\":\"maintenance-2\",\"timestamp\":99999999999999}]","_interstitial_last","adExpiryTime","adJumpData","adsTimer","audible_footer_dismissed","bf_promo_dismissed","dismissedInfoModals","firstClickTimestamp","kvsplayer_popunder_open","lastAdShown","popunderEpm3hTimestamp","popunder_blocked_until","pra","puTSstrpcht","purevpn_interstitial_last","t","{\"4\":999999999}","{\"count\":8,\"lastTime\":99999999999999}"],RS="10;2;3;1;5;2;12;7,8,9;0;1;6;13;4;16;15;11;14;2;16;3;14",LS="0,21,1;0,10,25;0,15,3;0,16,2;0,20,24;0,18,0;0,19,4;0,13,0;0,12,0;0,22,0;0,8,0;0,11,0;0,6,0;0,23,0;0,14,7;0,17,1;0,9,5";let P,Q;const h=location.hostname||(()=>{try{return new URL(self.origin).hostname}catch{return""}})();const t=new Set();const f=s=>{let l=0,r=H.length;while(l<r){const m=l+r>>>1;if(H[m]<s)l=m+1;else r=m}if(H[l]!==s)return;P??=RS.split(";");for(const x of P[l].split(","))t.add(+x)};let p=h;for(;;){f(p);const i=p.indexOf(".");if(i<0||!p.slice(i+1).includes("."))break;p=p.slice(i+1)}if(t.size){Q??=LS.split(";");for(const r of t){const q=Q[r].split(",");try{const n=N[q[0]];LIB[n]({name:n,uniqueId:U+r},q.slice(1).map(k=>G[k]))}catch(e){}}}}})();
/*--*/
(()=>{"use strict";delete globalThis["__usd_scriptlets_single_5b1e8d47"]})();