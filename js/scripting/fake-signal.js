/*******************************************************************************

    uBlock-Stripped-Dynamic - a Chrome MV3 content blocker
    Copyright (C) 2026-present Kees1958

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    Home: https://github.com/Kees1958/uBlock-Dynamic

*******************************************************************************/

// ── fake-signal.js — page world (MAIN), injected per frame ───────────────────
// (11.3.0, owner's decisions 2026-11-30) Applies ONE Fake technique (js/data/fake-signals.js) with its seed.
// js/core/custom-scriptlets.js first sets the frame's single-slot argument global (the same hand-off every custom
// scriptlet uses), then injects this file; it reads and deletes the slot at once: args = [ technique, seed ].
// Own code from the published farbling method (JShelter / Brave): small, stable changes from a seed, Balanced strength.
//
// GUARDS: an unknown technique or a missing / malformed seed -> nothing happens (never a throw, never an unseeded
// fake). A technique already applied in this frame is not applied twice. Canvas and audio work is bounded per call.
// Nothing is cached across pages (each page load starts fresh). Wrapped functions keep their native look (Proxy).
//
// MIRRORS js/data/fake-signals.js (FAKE_TECHNIQUES values, FAKE_SEED_PATTERN) — a page-world script cannot import;
// tools/test-fake-signals.mjs proves them equal.
(function fakeSignal() {
    'use strict';

    // ── Constants (one place, with their reason) ─────────────────────────────
    const ARGS_SLOT = '__uboCustomScriptletArgs';         // MIRRORED: custom-scriptlets.js setCustomScriptletArgsForFrame
    const APPLIED_MARKER = '__usd_fake_applied_7c41d3';   // per-frame set of applied techniques (not enumerable)
    const SEED_PATTERN = /^\d{1,10}$/;                    // MIRRORED: fake-signals.js FAKE_SEED_PATTERN
    const TECHNIQUES = {                                  // MIRRORED: fake-signals.js FAKE_TECHNIQUES
        CANVAS: 'canvas',
        AUDIO: 'audio',
        CPU_CORES: 'cpu-cores',
        DEVICE_MEMORY: 'device-memory',
        BATTERY: 'battery',
        MEDIA_DEVICES: 'media-devices',
        SPEECH_VOICES: 'speech-voices',
        KEYBOARD_LAYOUT: 'keyboard-layout',
        WEBGPU: 'webgpu',
        STORAGE_QUOTA: 'storage-quota',
        GAMEPADS: 'gamepads',
    };
    // Canvas: one pixel in CANVAS_PIXEL_SHARE gets one colour channel moved by CANVAS_PIXEL_STEP (±1 = invisible).
    const CANVAS_PIXEL_SHARE = 64;
    const CANVAS_PIXEL_STEP = 1;
    const RGBA_CHANNELS = 4;            // red, green, blue, alpha per pixel
    const COLOUR_CHANNELS = 3;          // alpha is never changed (transparency must stay exact)
    const CHANNEL_MAX = 255;
    // Bound: canvases bigger than this are returned untouched (fingerprint canvases are small; a photo editor's
    // large readback is not slowed down).
    const CANVAS_MAX_PIXELS = 1_000_000;
    // Audio: one value in AUDIO_SAMPLE_SHARE becomes a little larger, or for another seed a little smaller, in size. (11.5.2) One
    // direction per seed: with a plus or minus per sample the changes cancelled out in about 1 of 7 fingerprints (a sum over 500
    // samples), which then was the real value. Each change is half to all of the amount below. Silence (0) stays silence.
    const AUDIO_SAMPLE_SHARE = 16;
    const AUDIO_NOISE = 1e-6;              // samples run from -1 to 1; -120 dB, far below hearing (16-bit audio's step is 3e-5)
    const AUDIO_DECIBEL_NOISE = 1e-3;      // frequency data is in decibels, around -100: a smaller change is lost in rounding
    const AUDIO_NOISE_STEPS = 1024;        // different sizes of a change
    const AUDIO_DIRECTION_HASH_INPUT = 0xA0D10;   // any fixed number outside the sample positions' use; the seed decides
    const AUDIO_MAX_SAMPLES = 2_000_000;   // bound per call
    // CPU cores / memory: common answers; the fake is one of these, chosen by the seed, never above the real value.
    const CPU_CORE_BUCKETS = [ 4, 8 ];
    const DEVICE_MEMORY_BUCKETS = [ 4, 8 ];   // GB, Chrome's own values (it caps at 8)
    // Media devices before permission: one of each kind, no names or ids (what a desktop with a webcam reports).
    const FAKE_DEVICE_KINDS = [ 'audioinput', 'videoinput', 'audiooutput' ];
    // Storage quota: a round, common value — this many bytes, or the next multiple above what the site already uses.
    const STORAGE_QUOTA_STEP_BYTES = 10 * 1024 * 1024 * 1024;   // 10 GiB
    // WebGPU, Firefox approach (owner's decision, like the WebGL GPU name): WebGPU keeps working, the adapter's card
    // description is generic — a known vendor is kept, architecture / device / description are empty (what Chrome
    // itself answers for many cards). An unknown vendor is emptied too. No model list to maintain.
    const WEBGPU_KNOWN_VENDORS = [ 'intel', 'nvidia', 'amd', 'apple', 'qualcomm', 'arm', 'microsoft' ];
    // Gamepads: Chrome answers four empty slots when none is connected.
    const GAMEPAD_SLOTS = 4;
    // Battery: what a plugged-in desktop reports.
    const BATTERY_FAKE = { charging: true, level: 1, chargingTime: 0, dischargingTime: Infinity };
    // 32-bit integer hash ("lowbias32" mix) — small, fast, well spread; enough for noise positions.
    const MIX_A = 0x7FEB352D;
    const MIX_B = 0x846CA68B;
    const SHIFT_A = 15;
    const SHIFT_B = 16;
    // Bits of a hash used for the channel choice and the +/- sign (the low bits decide "is this pixel changed").
    const CHANNEL_BITS_SHIFT = 8;
    const SIGN_BIT_SHIFT = 16;
    // Hash input for the CPU / memory bucket choice (any fixed number; the seed makes it per site and session).
    const BUCKET_HASH_INPUT = 0;

    // ── Read and release the hand-off ────────────────────────────────────────
    let handOff;
    try {
        handOff = self[ARGS_SLOT];
        delete self[ARGS_SLOT];   // GUARD (release): the slot never outlives this injection
    } catch { return; }           // benign: no slot -> nothing to apply
    const args = Array.isArray(handOff) && Array.isArray(handOff[1]) ? handOff[1] : [];
    const technique = args[0];
    const seedText = args[1];
    if ( Object.values(TECHNIQUES).includes(technique) === false ) { return; }
    if ( typeof seedText !== 'string' || SEED_PATTERN.test(seedText) === false ) { return; }
    const seed = Number(seedText) >>> 0;

    // GUARD (init once): a technique is applied at most once per frame.
    let applied = self[APPLIED_MARKER];
    if ( applied instanceof Set === false ) {
        applied = new Set();
        try { Object.defineProperty(self, APPLIED_MARKER, { value: applied }); } catch { return; }   // benign: frozen global
    }
    if ( applied.has(technique) ) { return; }
    applied.add(technique);

    // ── Helpers ──────────────────────────────────────────────────────────────
    // Deterministic per position: the same seed and index always give the same answer, so a repeat readback matches.
    function mix(x) {
        let h = (x ^ seed) >>> 0;
        h = Math.imul(h ^ (h >>> SHIFT_B), MIX_A);
        h = Math.imul(h ^ (h >>> SHIFT_A), MIX_B);
        return (h ^ (h >>> SHIFT_B)) >>> 0;
    }
    // Wrap a method / getter so it keeps its native name, length, toString and property attributes.
    function wrapMethod(proto, name, makeApply) {
        const desc = proto ? Object.getOwnPropertyDescriptor(proto, name) : undefined;
        if ( typeof desc?.value !== 'function' ) { return; }
        const proxy = new Proxy(desc.value, { apply: makeApply(desc.value) });
        try { Object.defineProperty(proto, name, { ...desc, value: proxy }); } catch { /* benign: not configurable here */ }
    }
    function wrapGetter(proto, name, makeGet) {
        const desc = proto ? Object.getOwnPropertyDescriptor(proto, name) : undefined;
        if ( typeof desc?.get !== 'function' ) { return; }
        const proxy = new Proxy(desc.get, { apply: makeGet(desc.get) });
        try { Object.defineProperty(proto, name, { ...desc, get: proxy }); } catch { /* benign: not configurable here */ }
    }
    // Largest bucket not above the real value; the real value when every bucket is above it.
    function bucketAtMost(real, buckets) {
        if ( typeof real !== 'number' ) { return real; }
        const fitting = buckets.filter(b => b <= real);
        if ( fitting.length === 0 ) { return real; }
        return fitting[mix(BUCKET_HASH_INPUT) % fitting.length];
    }

    // ── Canvas ───────────────────────────────────────────────────────────────
    function noiseImageData(data) {
        for ( let i = 0; i < data.length; i += RGBA_CHANNELS ) {
            const h = mix(i / RGBA_CHANNELS);   // position-bound: the same pixel always gets the same change
            if ( h % CANVAS_PIXEL_SHARE !== 0 ) { continue; }
            const channel = i + (h >>> CHANNEL_BITS_SHIFT) % COLOUR_CHANNELS;
            const step = (h >>> SIGN_BIT_SHIFT) & 1 ? CANVAS_PIXEL_STEP : -CANVAS_PIXEL_STEP;
            const value = data[channel] + step;
            data[channel] = value < 0 || value > CHANNEL_MAX ? data[channel] - step : value;
        }
    }
    function applyCanvas() {
        const getImageData = self.CanvasRenderingContext2D.prototype.getImageData;
        const putImageData = self.CanvasRenderingContext2D.prototype.putImageData;
        const drawImage = self.CanvasRenderingContext2D.prototype.drawImage;
        const getContext = HTMLCanvasElement.prototype.getContext;
        // A noised copy of the canvas: what is read back changes, the visible canvas never does.
        function noisedCopy(canvas) {
            const { width, height } = canvas;
            if ( width === 0 || height === 0 || width * height > CANVAS_MAX_PIXELS ) { return null; }
            const copy = document.createElement('canvas');
            copy.width = width; copy.height = height;
            const ctx = getContext.call(copy, '2d');
            if ( ctx === null ) { return null; }
            drawImage.call(ctx, canvas, 0, 0);
            const image = getImageData.call(ctx, 0, 0, width, height);
            noiseImageData(image.data);
            putImageData.call(ctx, image, 0, 0);
            return copy;
        }
        for ( const name of [ 'toDataURL', 'toBlob' ] ) {
            wrapMethod(HTMLCanvasElement.prototype, name, original => (target, thisArg, argList) => {
                let copy = null;
                try { copy = noisedCopy(thisArg); } catch { copy = null; }   // benign: tainted / lost canvas -> real call
                return Reflect.apply(original, copy ?? thisArg, argList);
            });
        }
        wrapMethod(self.CanvasRenderingContext2D.prototype, 'getImageData', original => (target, thisArg, argList) => {
            const image = Reflect.apply(original, thisArg, argList);
            if ( image.width * image.height <= CANVAS_MAX_PIXELS ) { noiseImageData(image.data); }
            return image;
        });
    }

    // ── Audio ────────────────────────────────────────────────────────────────
    function noiseSamples(samples, offset, amount, length = samples.length) {
        const count = Math.min(length, samples.length, AUDIO_MAX_SAMPLES);
        const direction = mix(AUDIO_DIRECTION_HASH_INPUT) & 1 ? amount : -amount;
        for ( let i = 0; i < count; i++ ) {
            const h = mix(offset + i);
            if ( h % AUDIO_SAMPLE_SHARE !== 0 || Number.isFinite(samples[i]) === false ) { continue; }
            const size = (1 + (h >>> CHANNEL_BITS_SHIFT) % AUDIO_NOISE_STEPS / AUDIO_NOISE_STEPS) / 2;
            samples[i] += Math.sign(samples[i]) * direction * size;
        }
    }
    function applyAudio() {
        // getChannelData returns the buffer's own array: noise it once per channel, so repeated reads match.
        const noised = new WeakMap();   // AudioBuffer -> Set of channel numbers already noised (released with the buffer)
        wrapMethod(self.AudioBuffer?.prototype, 'getChannelData', original => (target, thisArg, argList) => {
            const samples = Reflect.apply(original, thisArg, argList);
            const channel = Number(argList[0]) || 0;
            let channels = noised.get(thisArg);
            if ( channels === undefined ) { channels = new Set(); noised.set(thisArg, channels); }
            if ( channels.has(channel) === false ) { channels.add(channel); noiseSamples(samples, 0, AUDIO_NOISE); }
            return samples;
        });
        wrapMethod(self.AudioBuffer?.prototype, 'copyFromChannel', original => (target, thisArg, argList) => {
            const result = Reflect.apply(original, thisArg, argList);
            const [ destination, , startInChannel ] = argList;
            const channels = noised.get(thisArg);
            // Already noised through getChannelData -> the copy carries that noise; else noise the copy the same way.
            if ( channels?.has(Number(argList[1]) || 0) !== true && destination instanceof Float32Array ) {
                const start = Number(startInChannel) || 0;
                noiseSamples(destination, start, AUDIO_NOISE, Math.max(0, thisArg.length - start));   // only what was copied
            }
            return result;
        });
        // [ method, size of the change, how many values the method writes ]
        for ( const [ name, amount, lengthOf ] of [
            [ 'getFloatFrequencyData',  AUDIO_DECIBEL_NOISE, node => node.frequencyBinCount ],
            [ 'getFloatTimeDomainData', AUDIO_NOISE,         node => node.fftSize ],
        ] ) {
            wrapMethod(self.AnalyserNode?.prototype, name, original => (target, thisArg, argList) => {
                const result = Reflect.apply(original, thisArg, argList);
                if ( argList[0] instanceof Float32Array ) { noiseSamples(argList[0], 0, amount, lengthOf(thisArg)); }
                return result;
            });
        }
    }

    // ── CPU cores, memory, battery ───────────────────────────────────────────
    function applyNavigatorNumber(name, buckets) {
        wrapGetter(self.Navigator?.prototype, name, original => (target, thisArg, argList) =>
            bucketAtMost(Reflect.apply(original, thisArg, argList), buckets));
    }
    function applyBattery() {
        wrapMethod(self.Navigator?.prototype, 'getBattery', original => (target, thisArg, argList) =>
            Reflect.apply(original, thisArg, argList).then(battery => {
                for ( const [ key, value ] of Object.entries(BATTERY_FAKE) ) {
                    try { Object.defineProperty(battery, key, { get: () => value, configurable: true }); } catch { /* benign */ }
                }
                return battery;
            }));
    }

    // ── (11.3.0) Media devices, speech voices, keyboard layout, WebGPU, storage quota, gamepads ──
    function fakeDevice(kind) {
        const proto = self.MediaDeviceInfo?.prototype ?? Object.prototype;
        const device = Object.create(proto);
        for ( const [ key, value ] of Object.entries({ deviceId: '', groupId: '', kind, label: '' }) ) {
            Object.defineProperty(device, key, { value, enumerable: true });
        }
        Object.defineProperty(device, 'toJSON', { value: () => ({ deviceId: '', groupId: '', kind, label: '' }) });
        return device;
    }
    function applyMediaDevices() {
        wrapMethod(self.MediaDevices?.prototype, 'enumerateDevices', original => (target, thisArg, argList) =>
            Reflect.apply(original, thisArg, argList).then(devices => {
                // Permission given (labels present): the real list, so calls keep working.
                if ( devices.some(d => d.label !== '') ) { return devices; }
                return FAKE_DEVICE_KINDS.map(kind => devices.find(d => d.kind === kind) ?? fakeDevice(kind));
            }));
    }
    function applyStorageQuota() {
        wrapMethod(self.StorageManager?.prototype, 'estimate', original => (target, thisArg, argList) =>
            Reflect.apply(original, thisArg, argList).then(estimate => {
                const usage = Number(estimate?.usage) || 0;
                const quota = Math.max(1, Math.ceil(usage / STORAGE_QUOTA_STEP_BYTES)) * STORAGE_QUOTA_STEP_BYTES;
                return { ...estimate, quota };
            }));
    }
    function genericAdapterInfo(info) {
        const vendor = String(info?.vendor ?? '').toLowerCase();
        const proto = self.GPUAdapterInfo?.prototype ?? Object.prototype;
        const generic = Object.create(proto);
        const values = { vendor: WEBGPU_KNOWN_VENDORS.includes(vendor) ? vendor : '', architecture: '', device: '', description: '' };
        for ( const [ key, value ] of Object.entries(values) ) {
            Object.defineProperty(generic, key, { value, enumerable: true });
        }
        return generic;
    }
    function applyWebgpu() {
        // Chrome 127+: GPUAdapter.prototype.info (getter); older: requestAdapterInfo() (method).
        wrapGetter(self.GPUAdapter?.prototype, 'info', original => (target, thisArg, argList) =>
            genericAdapterInfo(Reflect.apply(original, thisArg, argList)));
        wrapMethod(self.GPUAdapter?.prototype, 'requestAdapterInfo', original => (target, thisArg, argList) =>
            Reflect.apply(original, thisArg, argList).then(genericAdapterInfo));
    }
    function applyReturn(proto, name, makeValue) {
        wrapMethod(proto, name, ( ) => ( ) => makeValue());
    }

    // ── Apply the one technique ──────────────────────────────────────────────
    try {
        switch ( technique ) {
        case TECHNIQUES.CANVAS: applyCanvas(); break;
        case TECHNIQUES.AUDIO: applyAudio(); break;
        case TECHNIQUES.CPU_CORES: applyNavigatorNumber('hardwareConcurrency', CPU_CORE_BUCKETS); break;
        case TECHNIQUES.DEVICE_MEMORY: applyNavigatorNumber('deviceMemory', DEVICE_MEMORY_BUCKETS); break;
        case TECHNIQUES.BATTERY: applyBattery(); break;
        case TECHNIQUES.MEDIA_DEVICES: applyMediaDevices(); break;
        case TECHNIQUES.SPEECH_VOICES: applyReturn(self.SpeechSynthesis?.prototype, 'getVoices', () => []); break;
        case TECHNIQUES.KEYBOARD_LAYOUT: applyReturn(self.Keyboard?.prototype, 'getLayoutMap', () => Promise.resolve(new Map())); break;
        case TECHNIQUES.WEBGPU: applyWebgpu(); break;
        case TECHNIQUES.STORAGE_QUOTA: applyStorageQuota(); break;
        case TECHNIQUES.GAMEPADS: applyReturn(self.Navigator?.prototype, 'getGamepads', () => new Array(GAMEPAD_SLOTS).fill(null)); break;
        }
    } catch { /* benign: an API missing in this frame — the page keeps its real value, never an error */ }
})();
