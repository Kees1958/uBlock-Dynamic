#!/usr/bin/env node
// tools/test-fake-signals.mjs — (11.3.0, owner's decisions 2026-11-30) Fake values instead of blocking, phase 1.
//   1. data: every fake technique has a Low breakage rating in the shared risk table; fakeRuleFor / fakeTechniqueOf round-trip, bad input -> null
//   2. mirrors: the page file's technique names, seed pattern and argument slot equal the shared ones
//   3. seed: stable per site + technique, different per site, per technique and per session key; the key is created
//      once for concurrent callers, kept in session storage only; bad input / failing storage -> null, then a retry works
//   4. page file in a page (jsdom): a missing or malformed seed changes nothing; CPU cores / memory answer a bucket never
//      above the real value, the same one twice; battery answers "charging, 100 %"; a technique is applied once
//   5. wiring: injection runs the own file with the seed, the name is a known name, Fake replaces Block where it exists,
//      plugins are offered nothing, the three risk buttons apply the offered protection
//   6. (11.5.2) audio: for thousands of seeds no reading keeps the real fingerprint; silence, size and repeat readings are right
// Canvas and real audio rendering are checked in real Chrome by tools/e2e-fake-signals.mjs (jsdom has no canvas or audio).
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { pathToFileURL } from 'node:url';
import { JSDOM } from 'jsdom';

const ROOT = path.resolve(import.meta.dirname, '..');
function read(rel) { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); }
let failures = 0;
function check(name, ok, detail = '') {
    console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
    if ( !ok ) { failures += 1; }
}

// ── Session storage stub (before the modules load ext.js) ────────────────────
const sessionStore = new Map();
let sessionReads = 0;
let failStorage = false;
globalThis.self = globalThis;
globalThis.chrome = globalThis.browser = {
    runtime: { getManifest: () => ({ version: '0.0.0' }), getURL: p => p, lastError: null, onMessage: { addListener() {} } },
    storage: {
        session: {
            get: async key => {
                sessionReads += 1;
                if ( failStorage ) { throw new Error('storage down'); }
                return storage(key);
            },
            set: async obj => { if ( failStorage ) { throw new Error('storage down'); } for ( const [ k, v ] of Object.entries(obj) ) { sessionStore.set(k, v); } },
            setAccessLevel: async () => {},
        },
        local: { get: async () => ({}), set: async () => {}, remove: async () => {} },
    },
};
function storage(key) { return sessionStore.has(key) ? { [key]: sessionStore.get(key) } : {}; }

const F = await import(pathToFileURL(path.join(ROOT, 'js/data/fake-signals.js')).href);
const L = await import(pathToFileURL(path.join(ROOT, 'js/data/scriptlet-rule-labels.js')).href);
const S = await import(pathToFileURL(path.join(ROOT, 'js/core/fake-signal-seed.js')).href);

console.log('--- 1. data ---');
const inspector = read('privacy/privacy-inspector.js');
const catBlock = /const CATEGORIES = \[([\s\S]*?)\];/.exec(inspector)?.[1] ?? '';
const categories = [ ...catBlock.matchAll(/'([a-z-]+)'/g) ].map(m => m[1]);
check('inspector categories found', categories.length >= 15, String(categories.length));
for ( const technique of Object.values(F.FAKE_TECHNIQUES) ) {
    const rule = F.fakeRuleFor(technique);
    check(`${technique}: rule round-trips, rated Low in the shared risk table`, F.fakeTechniqueOf(rule) === technique
        && L.getScriptletRuleRisk(rule)?.level === L.RISK_LOW && typeof L.describeScriptletRule(rule) === 'string');
}
check('bad input -> null', F.fakeRuleFor('plugins') === null && F.fakeRuleFor(undefined) === null
    && F.fakeTechniqueOf({ name: F.FAKE_SCRIPTLET_NAME, args: [ 'x' ] }) === null && F.fakeTechniqueOf(null) === null
    && F.fakeTechniqueOf({ name: 'set-constant', args: [ 'canvas' ] }) === null);

console.log('--- 2. mirrors ---');
const page = read('js/scripting/fake-signal.js');
const pageTechniques = /const TECHNIQUES = \{([\s\S]*?)\};/.exec(page)?.[1] ?? '';
const pageValues = [ ...pageTechniques.matchAll(/'([a-z-]+)'/g) ].map(m => m[1]).sort();
check('page TECHNIQUES = FAKE_TECHNIQUES', JSON.stringify(pageValues) === JSON.stringify(Object.values(F.FAKE_TECHNIQUES).sort()), pageValues.join(','));
check('page SEED_PATTERN = FAKE_SEED_PATTERN', page.includes(`const SEED_PATTERN = ${F.FAKE_SEED_PATTERN.toString()};`));
const slot = /self\.(__\w+) = \[ source, args \]/.exec(read('js/core/custom-scriptlets.js'))?.[1];
check('page ARGS_SLOT = the custom-scriptlet slot', typeof slot === 'string' && page.includes(`const ARGS_SLOT = '${slot}';`), slot);

const probe = read('privacy/privacy-probe.js');
const probeSensors = /const SENSOR_CONSTRUCTORS = \[([\s\S]*?)\];/.exec(probe)?.[1] ?? '';
check('probe SENSOR_CONSTRUCTORS = fake-signals.js (11.3.0)', JSON.stringify([ ...probeSensors.matchAll(/'(\w+)'/g) ].map(m => m[1])) === JSON.stringify(F.SENSOR_CONSTRUCTORS));
check('a sensor Block is rated in the shared risk table', L.getScriptletRuleRisk({ name: 'abort-on-property-read', args: [ 'Gyroscope' ] })?.level === L.RISK_LOW);
// (11.3.0) Every inspector category has its labels and info text (A10: nothing new without its texts).
for ( const table of [ 'TECHNICAL_LABELS', 'SHORT_LABELS', 'CATEGORY_INFO' ] ) {
    const block = new RegExp(`const ${table} = \\{([\\s\\S]*?)\\n\\};`).exec(inspector)?.[1] ?? '';
    const missingIn = categories.filter(c => new RegExp(`(^|[\\s,{])'?${c}'?\\s*:`).test(block) === false);
    check(`every inspector category has a ${table} entry`, missingIn.length === 0, missingIn.join(', '));
}
check('every inspector category has a LOGICAL_LABELS entry', categories.every(c => typeof L.LOGICAL_LABELS[c] === 'string'));

console.log('--- 3. seed ---');
const a1 = await S.fakeSignalSeedFor('nu.nl', 'canvas');
const a2 = await S.fakeSignalSeedFor('nu.nl', 'canvas');
const b = await S.fakeSignalSeedFor('cnn.com', 'canvas');
const c = await S.fakeSignalSeedFor('nu.nl', 'audio');
check('a seed is a decimal 32-bit number', typeof a1 === 'string' && F.FAKE_SEED_PATTERN.test(a1) && Number(a1) < 2 ** 32, a1);
check('same site + technique -> same seed', a1 === a2);
check('another site -> another seed', a1 !== b);
check('another technique -> another seed', a1 !== c);
check('the key lives in session storage only', [ ...sessionStore.keys() ].length === 1 && /^[0-9a-f]{64}$/.test([ ...sessionStore.values() ][0]));
S.releaseFakeSignalSessionKey();
check('after a release the stored key is reused (same seed)', await S.fakeSignalSeedFor('nu.nl', 'canvas') === a1);
sessionStore.clear(); S.releaseFakeSignalSessionKey();
check('a new session key (browser restart) -> another seed', await S.fakeSignalSeedFor('nu.nl', 'canvas') !== a1);
sessionStore.clear(); S.releaseFakeSignalSessionKey(); sessionReads = 0;
const together = await Promise.all([ 1, 2, 3, 4 ].map(() => S.fakeSignalSeedFor('nu.nl', 'canvas')));
check('concurrent first callers share one key (one storage read, one seed)', sessionReads === 1 && new Set(together).size === 1, String(sessionReads));
check('bad input -> null', await S.fakeSignalSeedFor('', 'canvas') === null && await S.fakeSignalSeedFor('nu.nl', null) === null);
sessionStore.clear(); S.releaseFakeSignalSessionKey(); failStorage = true;
const warn = console.warn; console.warn = () => {};
const failed = await S.fakeSignalSeedFor('nu.nl', 'canvas');
console.warn = warn;
failStorage = false;
check('failing storage -> null (the fake is skipped), the next call retries', failed === null && typeof await S.fakeSignalSeedFor('nu.nl', 'canvas') === 'string');

console.log('--- 4. page file in a page ---');
const SLOT = slot ?? '__uboCustomScriptletArgs';
function runPage(steps, real = { cores: 16, memory: 8 }) {
    const dom = new JSDOM('<!doctype html><body></body>', { runScripts: 'outside-only' });
    const w = dom.window;
    Object.defineProperty(w.Navigator.prototype, 'hardwareConcurrency', { get() { return real.cores; }, configurable: true, enumerable: true });
    Object.defineProperty(w.Navigator.prototype, 'deviceMemory', { get() { return real.memory; }, configurable: true, enumerable: true });
    Object.defineProperty(w.Navigator.prototype, 'getBattery', { value() { return Promise.resolve({ charging: false, level: 0.42 }); }, configurable: true, writable: true });
    for ( const args of steps ) {
        w[SLOT] = [ {}, args ];
        w.eval(page);
    }
    const out = { cores: w.navigator.hardwareConcurrency, memory: w.navigator.deviceMemory, slotGone: !Object.hasOwn(w, SLOT), battery: w.navigator.getBattery() };
    return { out, w };
}
const none = runPage([ [ 'cpu-cores' ], [ 'cpu-cores', 'abc' ], [ 'nope', '123' ] ]);
check('missing / malformed seed or unknown technique -> real values, slot released', none.out.cores === 16 && none.out.slotGone);
const seed = '305419896';
const p1 = runPage([ [ 'cpu-cores', seed ], [ 'device-memory', seed ] ]);
const p2 = runPage([ [ 'cpu-cores', seed ], [ 'device-memory', seed ] ]);
check('cores: a bucket, not above the real value, the same for the same seed', [ 4, 8 ].includes(p1.out.cores) && p1.out.cores === p2.out.cores, String(p1.out.cores));
check('memory: a bucket, not above the real value', [ 4, 8 ].includes(p1.out.memory) && p1.out.memory <= 8, String(p1.out.memory));
const low = runPage([ [ 'cpu-cores', seed ] ], { cores: 2, memory: 2 });
check('fewer cores than every bucket -> the real value', low.out.cores === 2);
const getter = Object.getOwnPropertyDescriptor(p1.w.Navigator.prototype, 'hardwareConcurrency').get;
check('the wrapped getter keeps its native look (Proxy)', typeof getter === 'function' && getter.name === 'get');
const bat = runPage([ [ 'battery', seed ] ]);
const battery = await bat.out.battery;
check('battery: charging, 100 %', battery.charging === true && battery.level === 1);
const twice = runPage([ [ 'cpu-cores', seed ], [ 'cpu-cores', '1' ] ]);
const once = runPage([ [ 'cpu-cores', seed ] ]);
check('a technique is applied once per frame (the second injection is ignored)', twice.out.cores === once.out.cores);

// (11.3.0) The cheap ones from ryanbr/fingerprint-detector.
function runWith(stubs, steps) {
    const dom = new JSDOM('<!doctype html><body></body>', { runScripts: 'outside-only' });
    const w = dom.window;
    stubs(w);
    for ( const args of steps ) { w[SLOT] = [ {}, args ]; w.eval(page); }
    return w;
}
const extra = runWith(w => {
    w.SpeechSynthesis = function SpeechSynthesis() {};
    w.SpeechSynthesis.prototype.getVoices = function getVoices() { return [ { name: 'Real voice' } ]; };
    w.Keyboard = function Keyboard() {};
    w.Keyboard.prototype.getLayoutMap = function getLayoutMap() { return Promise.resolve(new w.Map([ [ 'KeyQ', 'a' ] ])); };
    w.GPUAdapter = function GPUAdapter() {};
    Object.defineProperty(w.GPUAdapter.prototype, 'info', { get() { return { vendor: 'nvidia', architecture: 'ampere', device: '2206', description: 'RTX 3080' }; }, configurable: true, enumerable: true });
    w.StorageManager = function StorageManager() {};
    w.StorageManager.prototype.estimate = function estimate() { return Promise.resolve({ quota: 123456789012, usage: 2048 }); };
    Object.defineProperty(w.Navigator.prototype, 'getGamepads', { value() { return [ { id: 'Real pad' }, null, null, null ]; }, configurable: true, writable: true });
}, [ 'speech-voices', 'keyboard-layout', 'webgpu', 'storage-quota', 'gamepads' ].map(t => [ t, seed ]));
check('speech voices: none installed', new extra.SpeechSynthesis().getVoices().length === 0);
check('keyboard layout: an empty map', (await new extra.Keyboard().getLayoutMap()).size === 0);
const gpuInfo = new extra.GPUAdapter().info;
check('WebGPU (Firefox approach): vendor kept, card details empty', gpuInfo.vendor === 'nvidia' && gpuInfo.architecture === '' && gpuInfo.device === '' && gpuInfo.description === '', JSON.stringify(gpuInfo));
const quota = await new extra.StorageManager().estimate();
check('storage quota: a round 10 GiB step, usage kept', quota.quota === 10 * 1024 ** 3 && quota.usage === 2048, JSON.stringify(quota));
const pads = extra.navigator.getGamepads();
check('gamepads: four empty slots', pads.length === 4 && pads.every(p => p === null));

console.log('--- 5. wiring ---');
const cs = read('js/core/custom-scriptlets.js');
check('injection: own file, seed for the frame\'s site added', cs.includes('file = FAKE_SCRIPTLET_FILE;')
    && cs.includes('await fakeSignalSeedFor(siteDomainOf(hostname), technique)') && cs.includes('if ( seed === null ) { continue; }'));
check('the Fake name is a known scriptlet name', cs.includes('new Set([ ...KNOWN_SCRIPTLET_NAMES, FAKE_SCRIPTLET_NAME ])'));
check('where a fake exists Block is not offered (owner\'s decision)', inspector.includes('const blockMapping = fakeMapping === null ? scriptletMapping : null;')
    && /actionButton\('Block', entry, blockMapping/.test(inspector));
check('plugins: no protection offered', /\n\s+'navigator-plugins':\s*entry/.test(inspector) === false);
const html = read('privacy/privacy-inspector.html');
check('(owner) Block low risk / Block medium / Block all are there, applying the offered protection; no "Fake all"',
    [ 'monitorBlockLow', 'monitorBlockMedium', 'monitorBlockAll' ].every(id => html.includes(`id="${id}"`))
    && inspector.includes('const mapping = target.fake ?? target.block;') && /monitorFakeAll|fakeAll/.test(html + inspector) === false);
check('(owner) no Identifies column, no sort switch', /col-ident|Identifies|monitorSortIdent|sortRows/.test(html + inspector) === false);

console.log('--- 6. audio ---');
const AUDIO = Object.freeze({ SEEDS: 4000, LENGTH: 5000, FROM: 4500, MAX_SAMPLE_CHANGE: 2e-6, MAX_DECIBEL_CHANGE: 2e-3, MIN_DIFFERENT: 0.9 });
const realSamples = Float32Array.from({ length: AUDIO.LENGTH }, (_, i) => (i < 100 ? 0 : 0.4 * Math.sin(i * 1.42) * Math.sin(i * 0.013)));
const realDecibels = Float32Array.from({ length: 1024 }, (_, i) => (i < 4 ? -Infinity : -60 - 50 * Math.abs(Math.sin(i * 0.37))));
const pageScript = new vm.Script(page);
function audioWith(audioSeed) {   // one page with fake audio and only the audio classes it needs
    class AudioBuffer {
        constructor() { this.length = AUDIO.LENGTH; this.data = realSamples.slice(); }
        getChannelData() { return this.data; }
        copyFromChannel(to, _channel, start = 0) { to.set(this.data.subarray(start, start + to.length)); }
    }
    class AnalyserNode {
        frequencyBinCount = realDecibels.length; fftSize = AUDIO.LENGTH;
        getFloatFrequencyData(to) { to.set(realDecibels.subarray(0, to.length)); }
        getFloatTimeDomainData(to) { to.set(realSamples.subarray(0, to.length)); }
    }
    const w = { AudioBuffer, AnalyserNode, [SLOT]: [ {}, [ 'audio', String(audioSeed) ] ] };
    w.self = w;
    vm.createContext(w);
    pageScript.runInContext(w);
    return { AudioBuffer, AnalyserNode };
}
// The page script runs in another realm: give it this realm's Float32Array, which its instanceof checks.
function readings(audioSeed) {
    const w = audioWith(audioSeed);
    const samples = new w.AudioBuffer().getChannelData(0), copy = new Float32Array(AUDIO.LENGTH);
    new w.AudioBuffer().copyFromChannel(copy, 0);
    return { samples, copy };
}
function usualSum(samples) { let sum = 0; for ( let i = AUDIO.FROM; i < AUDIO.LENGTH; i++ ) { sum += Math.abs(samples[i]); } return sum; }
const realSum = usualSum(realSamples), sums = new Set();
let same = 0, tooLarge = 0, noisySilence = 0;
for ( let n = 1; n <= AUDIO.SEEDS; n++ ) {
    const { samples } = readings(n * 1_000_003);
    const sum = usualSum(samples);
    sums.add(sum);
    if ( sum === realSum ) { same += 1; }
    if ( samples.some((v, i) => Math.abs(v - realSamples[i]) > AUDIO.MAX_SAMPLE_CHANGE) ) { tooLarge += 1; }
    if ( samples.subarray(0, 100).some(v => v !== 0) ) { noisySilence += 1; }
}
check(`${AUDIO.SEEDS} seeds: the fingerprint sum is never the real one`, same === 0, `${same} the same`);
check('different seeds give different sums', sums.size > AUDIO.SEEDS * AUDIO.MIN_DIFFERENT, `${sums.size} of ${AUDIO.SEEDS}`);
check('every change is far below hearing, silence stays silent', tooLarge === 0 && noisySilence === 0);

console.log(failures === 0 ? 'PASS: fake values — data, mirrors, seeds, page file and wiring.' : `FINDINGS: ${failures} failing check(s)`);
process.exitCode = failures === 0 ? 0 : 1;
