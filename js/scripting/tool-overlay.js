/*******************************************************************************

    uBlock-Stripped-Dynamic - a Chrome MV3 content blocker
    Copyright (C) 2026-present Kees1958
    Copyright (C) 2025-present Raymond Hill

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
    Based on uBlock Origin Lite (https://github.com/gorhill/uBlock), modified in
    2026 for uBlock-Stripped-Dynamic — see CHANGELOG.md for the changes.
*/

(function uBOLOverlay() {

/******************************************************************************/

// (11.3.0, owner's report: div[data-page-ads] picked on tech.ufdmedia.com blanked the page) How much of the page a
// selection covers, reported with its element count so the picker can warn before Create. Bounded: only the first
// PAGE_COVER_MAX_ELEMS matches are measured.
const PAGE_COVER_MAX_ELEMS = 200;
const PAGE_MAIN_SELECTOR = 'main, [role="main"]';   // the page's main content: hiding it is hiding the page

// The tool's frame fills its holder, which carries the position; it is see-through until the tool draws.
const FRAME_STYLE = Object.freeze({
    'background': 'transparent',
    'border': '0',
    'color-scheme': 'light dark',
    'display': 'block',
    'height': '100%',
    'width': '100%',
});

// Largest matched element's area as a share of the page (0..1), and whether a match holds the page's main content.
function pageCoverOf(elems) {
    const root = document.documentElement;
    const pageArea = Math.max(root.scrollWidth * root.scrollHeight, self.innerWidth * self.innerHeight, 1);
    let largest = 0;
    let holdsMain = false;
    const list = Array.from(elems).slice(0, PAGE_COVER_MAX_ELEMS);
    for ( const el of list ) {
        const r = el.getBoundingClientRect();
        largest = Math.max(largest, r.width * r.height);
        if ( holdsMain === false && (el.matches(PAGE_MAIN_SELECTOR) || el.querySelector(PAGE_MAIN_SELECTOR) !== null) ) {
            holdsMain = true;
        }
    }
    return { pageShare: Math.min(1, largest / pageArea), holdsMain };
}

/******************************************************************************/

if ( self.ubolOverlay ) {
    self.ubolOverlay.stop();
    self.ubolOverlay = undefined;
}

self.ubolOverlay = {
    file: '',
    webext: typeof browser === 'object' ? browser : chrome,
    url: new URL(document.baseURI),
    port: null,
    host: null,    // the holder in the page; its closed shadow root holds the frame
    frame: null,
    highlightedElements: [],
    secretAttr: (( ) => {
        let secret = String.fromCharCode((Math.random() * 26) + 97);
        do {
            secret += (Math.floor(Math.random() * 2147483647) + 2147483647)
                .toString(36)
                .slice(2);
        } while ( secret.length < 8 );
        return secret;
    })(),

    start() {
        const cssStyle = [
            'background: transparent',
            'border: 0',
            'border-radius: 0',
            'box-shadow: none',
            'color-scheme: light dark',
            'display: block',
            'filter: none',
            'height: 100vh',
            '  height: 100svh',
            'left: 0',
            'margin: 0',
            'max-height: none',
            'max-width: none',
            'min-height: unset',
            'min-width: unset',
            'opacity: 1',
            'outline: 0',
            'padding: 0',
            'pointer-events: auto',
            'position: fixed',
            'top: 0',
            'transform: none',
            'visibility: hidden',
            'width: 100%',
            'z-index: 2147483647',
            ''
        ].join(' !important;\n');
        this.pickerCSS = [
            `:root > [${this.secretAttr}] { ${cssStyle} }`,
            `:root > [${this.secretAttr}-loaded] { visibility: visible !important; }`,
            `:root > [${this.secretAttr}-click] { pointer-events: none !important; }`,   // the frame inherits both
        ].join('\n');
        this.sendMessage({ what: 'insertCSS', css: this.pickerCSS });
        self.addEventListener('scroll', this.onViewportChanged, { passive: true });
        self.addEventListener('resize', this.onViewportChanged, { passive: true });
        self.addEventListener('keydown', this.onKeyPressed, true);
    },

    stop() {
        if ( this.pickerCSS ) {
            this.sendMessage({ what: 'removeCSS', css: this.pickerCSS });
            this.pickerCSS = undefined;
        }
        self.removeEventListener('scroll', this.onViewportChanged, { passive: true });
        self.removeEventListener('resize', this.onViewportChanged, { passive: true });
        self.removeEventListener('keydown', this.onKeyPressed, true);
        if ( this.host ) {   // RELEASE: the holder, and with it the shadow root and the frame
            this.host.remove();
            this.host = null;
            this.frame = null;
        }
        if ( this.port ) {
            this.port.close();
            this.port.onmessage = null;
            this.port.onmessageerror = null;
            this.port = null;
        }
        this.onmessage = null;
        self.ubolOverlay = undefined;
    },

    onViewportChanged() {
        self.ubolOverlay.highlightUpdate();
    },

    onKeyPressed(ev) {
        if ( ev.isTrusted !== true ) { return; }   // C47 (10.7.15): a page cannot quit the picker for the user
        if ( ev.key !== 'Escape' && ev.which !== 27 ) { return; }
        ev.stopPropagation();
        ev.preventDefault();
        if ( self.ubolOverlay.onmessage ) {
            self.ubolOverlay.onmessage({ what: 'quitTool' });
        }
    },

    sendMessage(msg) {
        try {
            return this.webext.runtime.sendMessage(msg).catch(( ) => { });
        } catch {
        }
    },

    onMessage(wrapped) {
        // Response to script-initiated message?
        if ( typeof wrapped?.fromScriptId === 'number' ) {
            const resolve = this.pendingMessages.get(wrapped.fromScriptId);
            if ( resolve ) {
                this.pendingMessages.delete(wrapped.fromScriptId);
                resolve(wrapped.msg);
            }
            return;
        }
        const onmessage = this.onmessage;
        const msg = wrapped.msg || wrapped;
        let response;
        switch ( msg.what ) {
        case 'startTool':
            this.start();
            break;
        case 'quitTool':
            this.stop();
            break;
        case 'highlightElementAtPoint':
            this.highlightElementAtPoint(msg.mx, msg.my);
            break;
        case 'highlightFromSelector': {
            const { elems, error } = this.elementsFromSelector(msg.selector);
            this.highlightElements(elems);
            if ( msg.scrollTo && elems.length !== 0 ) {
                elems[0].scrollIntoView({ block: 'nearest', inline: 'nearest' });
            }
            response = { count: elems.length, error, ...pageCoverOf(elems) };   // (11.3.0) page cover for the warning
            break;
        }
        case 'unhighlight':
            this.unhighlight();
            break;
        }
        response = onmessage && onmessage(msg) || response;
        // Send response if this is frame-initiated message
        if ( wrapped?.fromFrameId && this.port ) {
            const { fromFrameId } = wrapped;
            if ( response instanceof Promise ) {
                response.then(response => {
                    if ( this.port === null ) { return; }
                    this.port.postMessage({ fromFrameId, msg: response });
                });
            } else {
                this.port.postMessage({ fromFrameId, msg: response });
            }
        }
    },
    postMessage(msg) {
        if ( this.port === null ) { return; }
        const wrapped = {
            fromScriptId: this.messageId++,
            msg,
        };
        return new Promise(resolve => {
            this.pendingMessages.set(wrapped.fromScriptId, resolve);
            this.port.postMessage(wrapped);
        });
    },
    messageId: 1,
    pendingMessages: new Map(),

    getElementBoundingClientRect(elem) {
        let rect = typeof elem.getBoundingClientRect === 'function'
            ? elem.getBoundingClientRect()
            : { height: 0, left: 0, top: 0, width: 0 };

        // https://github.com/gorhill/uBlock/issues/1024
        // Try not returning an empty bounding rect.
        if ( rect.width !== 0 && rect.height !== 0 ) {
            return rect;
        }
        if ( elem.shadowRoot instanceof DocumentFragment ) {
            return this.getElementBoundingClientRect(elem.shadowRoot);
        }
        let left = rect.left,
            right = left + rect.width,
            top = rect.top,
            bottom = top + rect.height;
        for ( const child of elem.children ) {
            rect = this.getElementBoundingClientRect(child);
            if ( rect.width === 0 || rect.height === 0 ) { continue; }
            if ( rect.left < left ) { left = rect.left; }
            if ( rect.right > right ) { right = rect.right; }
            if ( rect.top < top ) { top = rect.top; }
            if ( rect.bottom > bottom ) { bottom = rect.bottom; }
        }
        return {
            left, right,
            top, bottom,
            width: right - left,
            height: bottom - top,
        };
    },

    highlightUpdate() {
        const ow = self.innerWidth;
        const oh = self.innerHeight;
        const islands = [];
        for ( const elem of this.highlightedElements ) {
            const rect = this.getElementBoundingClientRect(elem);
            // Ignore offscreen areas
            if ( rect.left > ow ) { continue; }
            if ( rect.top > oh ) { continue; }
            if ( rect.left + rect.width < 0 ) { continue; }
            if ( rect.top + rect.height < 0 ) { continue; }
            islands.push(
                `M${rect.left} ${rect.top}h${rect.width}v${rect.height}h-${rect.width}z`
            );
        }
        this.port.postMessage({
            what: 'svgPaths',
            ocean: `M0 0h${ow}v${oh}h-${ow}z`,
            islands: islands.join(''),
        });
    },

    highlightElements(iter = []) {
        this.highlightedElements =
            Array.from(iter).filter(a =>
                a instanceof Element && a !== this.host
            );
        this.highlightUpdate();
    },

    qsa(node, selector) {
        if ( node === null ) { return []; }
        if ( selector.startsWith('{') ) {
            if ( this.proceduralFiltererAPI === undefined ) {
                if ( self.ProceduralFiltererAPI === undefined ) { return []; }
                this.proceduralFiltererAPI = new self.ProceduralFiltererAPI();
            }
            return this.proceduralFiltererAPI.qsa(selector);
        }
        selector = selector.replace(/::[^:]+$/, '');
        try {
            const elems = node.querySelectorAll(selector);
            this.qsa.error = undefined;
            return elems;
        } catch (reason) {
            this.qsa.error = `${reason}`;
        }
        return [];
    },

    elementFromPoint(x, y) {
        if ( x !== undefined ) {
            this.lastX = x; this.lastY = y;
        } else if ( this.lastX !== undefined ) {
            x = this.lastX; y = this.lastY;
        } else {
            return null;
        }
        const magicAttr = `${this.secretAttr}-click`;
        this.host.setAttribute(magicAttr, '');
        let elem = document.elementFromPoint(x, y);
        if ( elem === document.body || elem === document.documentElement ) {
            elem = null;
        }
        // https://github.com/uBlockOrigin/uBlock-issues/issues/380
        this.host.removeAttribute(magicAttr);
        return elem;
    },

    elementsFromSelector(selector) {
        const elems = this.qsa(document, selector);
        return { elems, error: this.qsa.error };
    },

    highlightElementAtPoint(x, y) {
        const elem = self.ubolOverlay.elementFromPoint(x, y);
        this.highlightElements([ elem ]);
    },

    unhighlight() {
        this.highlightElements([]);
    },

    // (next version, owner 2026-12-26) The tool's frame sits in a CLOSED shadow root, as the cookie clicker's and the ad
    // cleaner's dialogs do: the page cannot reach the frame, restyle it or post messages to it. The page still sees that
    // an empty <div> was added. INIT: called once per install(); released in stop().
    createHost() {
        const host = document.createElement('div');
        host.setAttribute(this.secretAttr, '');
        const frame = document.createElement('iframe');
        // Property by property: a page's CSP can forbid a style attribute, not this.
        for ( const [ name, value ] of Object.entries(FRAME_STYLE) ) {
            frame.style.setProperty(name, value, 'important');
        }
        host.attachShadow({ mode: 'closed' }).append(frame);
        this.host = host;
        this.frame = frame;
    },

    async install(file, onmessage) {
        this.file = file;
        const dynamicURL = new URL(this.webext.runtime.getURL(file));
        // The tool frame starts only with this session's secret (js/core/tool-overlay-secret.js; uBO ead588a), so a
        // page cannot start the frame itself. 'getToolOverlaySecret' = MSG_GET_TOOL_OVERLAY_SECRET (this classic
        // content script cannot import js/data/message-types.js).
        const toolOverlaySecret = await this.sendMessage({ what: 'getToolOverlaySecret' });
        // No secret (service worker unreachable): release what start() acquired (CSS, listeners) and do not open.
        if ( typeof toolOverlaySecret !== 'string' ) { this.stop(); return false; }
        return new Promise(resolve => {
            this.createHost();
            const { host, frame, secretAttr } = this;
            function onLoad() {
                frame.onload = null;
                host.setAttribute(`${secretAttr}-loaded`, '');
                const channel = new MessageChannel();
                const port = channel.port1;
                port.onmessage = ev => {
                    self.ubolOverlay &&
                        self.ubolOverlay.onMessage(ev.data || {})
                };
                port.onmessageerror = ( ) => {
                    self.ubolOverlay &&
                        self.ubolOverlay.onMessage({ what: 'quitTool' })
                };
                const realURL = new URL(dynamicURL);
                realURL.hostname =
                    self.ubolOverlay.webext.i18n.getMessage('@@extension_id');
                frame.contentWindow.postMessage(
                    {
                        what: 'startOverlay',
                        secret: toolOverlaySecret,
                        url: document.baseURI,
                        width: self.innerWidth,
                        height: self.innerHeight,
                    },
                    realURL.origin,
                    [ channel.port2 ]
                );
                frame.contentWindow.focus();
                self.ubolOverlay.onmessage = onmessage;
                self.ubolOverlay.port = port;
                resolve(true);
            }
            if ( dynamicURL.protocol !== 'safari-web-extension:' ) {
                frame.onload = ( ) => {
                    frame.onload = onLoad;
                    frame.contentWindow.location = dynamicURL.href;
                };
            } else {
                frame.onload = onLoad;
                frame.setAttribute('src', dynamicURL.href);
            }
            document.documentElement.append(host);
        });
    },
};

/******************************************************************************/

})();


void 0;
