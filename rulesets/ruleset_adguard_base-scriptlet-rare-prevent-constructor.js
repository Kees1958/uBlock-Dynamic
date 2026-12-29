/*! Scriptlet functions from AdGuard Scriptlets (https://github.com/AdguardTeam/Scriptlets) by the AdGuard team (AdguardTeam), GPL-3.0; and scriptlets adapted from uBlock Origin (https://github.com/gorhill/uBlock), Copyright (C) Raymond Hill, GPL-3.0-or-later. Bundled by uBlock-Stripped-Dynamic; see THIRD_PARTY_LICENSES.md. */
(()=>{"use strict";const K="__usd_scriptlets_single_5b1e8d47",N=["prevent-constructor"],F=[function preventConstructor(source,args){const uniqueIdentifier=source.uniqueId+source.name+"_"+(Array.isArray(args)?args.join("_"):"");if(source.uniqueId&&"done"===Window.prototype.toString[uniqueIdentifier])return;function toRegExp(e){var r=e||"",t="/";if(""===r)return new RegExp(".?");var n,i,s=r.lastIndexOf(t),a=r.substring(s+1),g=r.substring(0,s+1),u=(i=a,(n=g).startsWith(t)&&n.endsWith(t)&&!n.endsWith("\\/")&&function(e){if(!e)return!1;try{return new RegExp("",e),!0}catch(e){return!1}}(i)?i:"");if(r.startsWith(t)&&r.endsWith(t)||u)return new RegExp((u?g:r).slice(1,-1),u);var c=r.replace(/\\'/g,"'").replace(/\\"/g,'"').replace(/[.*+?^${}()|[\]\\]/g,"\\$&");return new RegExp(c)}function logMessage(e,o){var r=arguments.length>2&&void 0!==arguments[2]&&arguments[2],a=!(arguments.length>3&&void 0!==arguments[3])||arguments[3],{name:n,verbose:g}=e;if(r||g){var i=console.log;a?i(`${n}: ${o}`):Array.isArray(o)?i(`${n}:`,...o):i(`${n}:`,o)}}function noopFunc(){}const updatedArgs=args?[].concat(source).concat(args):[source];try{(function(source,constructorName,argumentsMatch){if(constructorName){var nativeConstructor=window[constructorName];if("function"==typeof nativeConstructor){var arrayArgPatterns=function(input){if(!input)return null;if(input.trim().startsWith("[")&&input.trim().endsWith("]"))try{var parsed=JSON.parse(input);return Array.isArray(parsed)?parsed.map((function(p){return String(p)})):(logMessage(source,"Invalid argumentsMatch: not an array"),null)}catch(e){return logMessage(source,`Invalid JSON in argumentsMatch: ${input}`),null}return null}(argumentsMatch),isMatchingSuspended=!1,constructorHandler={construct:function(target,args,newTarget){if(isMatchingSuspended)return Reflect.construct(target,args,newTarget);isMatchingSuspended=!0;var shouldPrevent=!1;if(argumentsMatch)if(null!==arrayArgPatterns){shouldPrevent=!0;for(var i=0;i<arrayArgPatterns.length;i+=1){var pattern=arrayArgPatterns[i];if("*"!==pattern){if(i>=args.length){var msg=`Pattern expects argument at position ${i}, but constructor called with ${args.length} arguments`;logMessage(source,msg),shouldPrevent=!1;break}var arg=args[i],argStr=void 0;if("function"==typeof arg)argStr=arg.toString();else if("object"==typeof arg&&null!==arg)try{argStr=JSON.stringify(arg)}catch(e){argStr=String(arg)}else argStr=String(arg);if(!toRegExp(pattern).test(argStr)){shouldPrevent=!1;break}}}}else{var firstArgStr,firstArg=args[0];if("function"==typeof firstArg)firstArgStr=firstArg.toString();else if("object"==typeof firstArg&&null!==firstArg)try{firstArgStr=JSON.stringify(firstArg)}catch(e){firstArgStr=String(firstArg)}else firstArgStr=String(firstArg);shouldPrevent=toRegExp(argumentsMatch).test(firstArgStr)}else shouldPrevent=!0;if(!shouldPrevent)return isMatchingSuspended=!1,Reflect.construct(target,args,newTarget);!function(e){if(e.verbose){try{var n=console.trace.bind(console),i="[AdGuard] ";"corelibs"===e.engine?i+=e.ruleText:(e.domainName&&(i+=`${e.domainName}`),e.args?i+=`#%#//scriptlet('${e.name}', '${e.args.join("', '")}')`:i+=`#%#//scriptlet('${e.name}')`),n&&n(i)}catch(e){}"function"==typeof window.__debug&&window.__debug(e)}}(source);try{var result=Reflect.construct(target,[noopFunc],newTarget);return isMatchingSuspended=!1,result}catch(e){return isMatchingSuspended=!1,Object.create(target.prototype||null)}},get:(target,prop,receiver)=>"toString"===prop?Function.prototype.toString.bind(target):Reflect.get(target,prop,receiver)};window[constructorName]=new Proxy(nativeConstructor,constructorHandler)}else logMessage(source,`"${constructorName}" is not a function`)}}).apply(this,updatedArgs),source.uniqueId&&Object.defineProperty(Window.prototype.toString,uniqueIdentifier,{value:"done",enumerable:!1,writable:!1,configurable:!1})}catch(e){console.log(e)}}];if(Object.prototype.hasOwnProperty.call(globalThis,K))return;const L=Object.create(null);const V=function scriptletPolicyViolation(name, args) {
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
(()=>{"use strict";const LIB=globalThis["__usd_scriptlets_single_5b1e8d47"];if(typeof LIB!=="object"||LIB===null)return;const N=["prevent-constructor"],U="ruleset_adguard_base:";{const H=["4runner6g.com","broncosportforum.com","echo24.de","f150gen14.com","f150lightningforum.com","gumtree.com","jeepgladiatorforum.com","jlwranglerforums.com","macanevowners.com","mavericktruckclub.com","slateforums.com","taycanforum.com","thenation.com","theverge.com"],G=["Promise","error-report.com"],RS="0;0;0;0;0;0;0;0;0;0;0;0;0;0",LS="0,0,1";let P,Q;const h=location.hostname||(()=>{try{return new URL(self.origin).hostname}catch{return""}})();const t=new Set();const f=s=>{let l=0,r=H.length;while(l<r){const m=l+r>>>1;if(H[m]<s)l=m+1;else r=m}if(H[l]!==s)return;P??=RS.split(";");for(const x of P[l].split(","))t.add(+x)};let p=h;for(;;){f(p);const i=p.indexOf(".");if(i<0||!p.slice(i+1).includes("."))break;p=p.slice(i+1)}if(t.size){Q??=LS.split(";");for(const r of t){const q=Q[r].split(",");try{const n=N[q[0]];LIB[n]({name:n,uniqueId:U+r},q.slice(1).map(k=>G[k]))}catch(e){}}}}})();
/*--*/
(()=>{"use strict";delete globalThis["__usd_scriptlets_single_5b1e8d47"]})();