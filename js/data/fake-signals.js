// ── fake-signals.js ──────────────────────────────────────────────────────────
// (11.3.0, owner's decisions 2026-11-30) Fake values instead of blocking — design doc "uBD — Fake values instead of
// blocking, with an identifiability indicator", phase 1 (the indicator itself was dropped by the owner: not
// actionable). A fingerprinting script gets a slightly wrong but stable
// answer instead of an error: the page keeps working and the value stops linking you across sites and sessions.
// Strength: Balanced only (small, stable changes per site and session, like JShelter's and Brave's default).
//
// A Fake rule is an ordinary custom scriptlet rule { hostname, name: FAKE_SCRIPTLET_NAME, args: [ technique ] },
// saved by the Fingerprint inspector for the site's domain (11.2.2) and listed in Manage custom rules. At injection
// js/core/custom-scriptlets.js adds the seed (js/core/fake-signal-seed.js) as the second argument and injects the
// page-world file FAKE_SCRIPTLET_FILE instead of a library scriptlet. The page file MIRRORS the technique names and
// FAKE_SEED_PATTERN (a page-world script cannot import); tools/test-fake-signals.mjs proves them equal.
//
// Public interface:
//   FAKE_SCRIPTLET_NAME, FAKE_SCRIPTLET_FILE — the rule name and the page-world file it runs
//   FAKE_TECHNIQUES                          — technique keys (the rule's only stored argument)
//   FAKE_TECHNIQUE_INFO                      — per technique: label, the API it answers, why it is low risk
//   FAKE_SEED_PATTERN                        — what a valid seed argument looks like
//   fakeRuleFor(technique)                   — pure: { name, args } or null
//   fakeTechniqueOf(rule)                    — pure: the technique of a Fake rule, or null
//
// Pure data + pure functions: nothing to initialise, clear or release.
// ─────────────────────────────────────────────────────────────────────────────

// The rule name. Prefixed so it can never collide with an AdGuard / uBO scriptlet name.
export const FAKE_SCRIPTLET_NAME = 'ubd-fake-signal';
// The page-world file that applies one technique (MAIN world, injected per frame).
export const FAKE_SCRIPTLET_FILE = '/js/scripting/fake-signal.js';

export const FAKE_TECHNIQUES = Object.freeze({
    CANVAS: 'canvas',                  // 2D canvas readback: a few pixels ±1
    AUDIO: 'audio',                    // audio sample readback: noise far below hearing
    CPU_CORES: 'cpu-cores',            // navigator.hardwareConcurrency: a common value, never above the real one
    DEVICE_MEMORY: 'device-memory',    // navigator.deviceMemory: a common value, never above the real one
    BATTERY: 'battery',                // navigator.getBattery(): "charging, fully charged"
    // (11.3.0, owner: the cheap ones from ryanbr/fingerprint-detector)
    MEDIA_DEVICES: 'media-devices',    // enumerateDevices(): one camera, one microphone, one speaker, no names or ids
    SPEECH_VOICES: 'speech-voices',    // speechSynthesis.getVoices(): no voices
    KEYBOARD_LAYOUT: 'keyboard-layout',// navigator.keyboard.getLayoutMap(): an empty map
    WEBGPU: 'webgpu',                  // WebGPU adapter info: vendor kept, card details empty (Firefox approach)
    STORAGE_QUOTA: 'storage-quota',    // navigator.storage.estimate(): a round, common quota
    GAMEPADS: 'gamepads',              // navigator.getGamepads(): no gamepads connected
});

// (11.3.0) Sensor constructors the Fingerprint inspector watches under 'sensors' — no fake (a sensor that never
// reports is no plausible answer); the Block rule stops reading them. MIRRORED in privacy/privacy-probe.js.
/** @public read by privacy/privacy-inspector.js; the probe's copy is proven equal by tools/test-fake-signals.mjs */
export const SENSOR_CONSTRUCTORS = Object.freeze([ 'Accelerometer', 'LinearAccelerationSensor', 'GravitySensor', 'Gyroscope',
    'Magnetometer', 'AbsoluteOrientationSensor', 'RelativeOrientationSensor', 'AmbientLightSensor' ]);

// Seed argument: a decimal unsigned 32-bit number (js/core/fake-signal-seed.js). Anything else -> the page file
// does nothing (GUARD: never a throw, never an unseeded fake).
/** @public the rule js/scripting/fake-signal.js SEED_PATTERN mirrors (a page-world script cannot import); proven equal by tools/test-fake-signals.mjs */
export const FAKE_SEED_PATTERN = /^\d{1,10}$/;

export const FAKE_TECHNIQUE_INFO = Object.freeze({
    [FAKE_TECHNIQUES.CANVAS]: Object.freeze({
        label: 'Canvas drawing test — fake',
        api: 'toDataURL, toBlob, getImageData',
        reason: 'Only what a script reads back changes, by one step in a few pixels; what you see is untouched. A site that reads its own drawing back (a photo editor) may see a hardly visible change.',
    }),
    [FAKE_TECHNIQUES.AUDIO]: Object.freeze({
        label: 'Audio sound card fingerprint — fake',
        api: 'getChannelData, copyFromChannel, getFloatFrequencyData',
        reason: 'Adds noise far below hearing to what a script reads back; sound still plays normally.',
    }),
    [FAKE_TECHNIQUES.CPU_CORES]: Object.freeze({
        label: 'CPU core count — fake',
        api: 'hardwareConcurrency',
        reason: 'Answers a common core count, never more than you have, so work is never spread over cores that are not there.',
    }),
    [FAKE_TECHNIQUES.DEVICE_MEMORY]: Object.freeze({
        label: 'Device memory — fake',
        api: 'deviceMemory',
        reason: 'Answers a common memory size, never more than you have, so a site never picks a heavier version than your device handles.',
    }),
    [FAKE_TECHNIQUES.MEDIA_DEVICES]: Object.freeze({
        label: 'Media devices list — fake',
        api: 'enumerateDevices',
        reason: 'Before you allow camera or microphone, the site sees one of each, without names. Once you allow them, the real list is answered, so calls keep working.',
    }),
    [FAKE_TECHNIQUES.SPEECH_VOICES]: Object.freeze({
        label: 'Speech voices list — fake',
        api: 'getVoices',
        reason: 'Answers that no voices are installed: only a read-aloud feature on the site stops.',
    }),
    [FAKE_TECHNIQUES.KEYBOARD_LAYOUT]: Object.freeze({
        label: 'Keyboard layout — fake',
        api: 'getLayoutMap',
        reason: 'Answers an empty layout: almost only games that show your key names use this.',
    }),
    [FAKE_TECHNIQUES.WEBGPU]: Object.freeze({
        label: 'WebGPU graphics card — fake',
        api: 'requestAdapter, adapter info',
        reason: 'WebGPU keeps working; only the card description is generic — the maker (NVIDIA, Intel, AMD, Apple …) stays, the model details are left empty, as Firefox does. A site that picks quality by card model may choose a safer setting.',
    }),
    [FAKE_TECHNIQUES.STORAGE_QUOTA]: Object.freeze({
        label: 'Storage quota — fake',
        api: 'estimate',
        reason: 'Answers a round, common storage quota (never less than what the site already uses) instead of one that follows your free disk space.',
    }),
    [FAKE_TECHNIQUES.GAMEPADS]: Object.freeze({
        label: 'Gamepad presence — fake',
        api: 'getGamepads',
        reason: 'Answers that no gamepad is connected: only browser games played with a gamepad notice.',
    }),
    [FAKE_TECHNIQUES.BATTERY]: Object.freeze({
        label: 'Battery status — fake',
        api: 'getBattery',
        reason: 'Answers "charging, fully charged", what most desktops report; a site does not switch to a power-saving mode.',
    }),
});

const TECHNIQUE_SET = new Set(Object.values(FAKE_TECHNIQUES));

export function fakeRuleFor(technique) {
    return TECHNIQUE_SET.has(technique) ? { name: FAKE_SCRIPTLET_NAME, args: [ technique ] } : null;
}

export function fakeTechniqueOf(rule) {
    if ( rule === null || typeof rule !== 'object' || rule.name !== FAKE_SCRIPTLET_NAME ) { return null; }
    const technique = Array.isArray(rule.args) ? rule.args[0] : undefined;
    return TECHNIQUE_SET.has(technique) ? technique : null;
}
