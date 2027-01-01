# Scriptlet semantics audit

Standing record of the scriptlet audit required at every major version (programming-principles doc, "Scriptlet
semantics audit at every major version"). Newest audit on top. Each finding: what differs, which rules, what it does
to the user, and its status.

## To be monitored

Things deliberately left as they are, with the reason, and what would make us act. Every full filter build checks
them (since 11.3.11) and ends with a `To be monitored (M…)` WARNING when one needs action; also reviewed at every
scriptlet audit.

### M1 — `cxense` scriptlet (AdGuard 3.0.0) — decided 2026-12-11: no change, monitor

**What it is.** Cxense (now Piano) is a tracking and personalisation service on news sites; its `cx.js` both tracks and
runs the site's search box and "recommended articles" boxes. Our lists block `cxense.com` (AdGuard Tracking servers and
others), so those boxes break. The scriptlet replaces `cx.js`: the tracker never loads, and the scriptlet itself fetches
only the search results and widget data.

| Option | Result |
|---|---|
| Block `cxense.com` (current) | No tracking; site search and recommendation boxes break |
| Allow `cxense.com` | Everything works, including the full tracking script |
| `cxense` scriptlet | Search and boxes work without the tracker, but needs an allow rule for `cxense.com` |

**Concerns.** It still contacts a tracker domain (IP, time, widget id or search words; no cookies, no referrer). Search
requests are locked to `api.cxense.com/document/search` (checked in its code). Thumbnails come from whatever image host
Cxense's data names (no cookies, no referrer). AdGuard notes it needs an allow rule for `cxense.com` — a broad
`@@||cxense.com^` lets the real tracker through as well.

**Judgement.** Harmless as an opt-in: no shipped list rule uses it; it only runs when a user writes a rule with it in
the Import ABP box. It does go against uBD's "no contact with trackers" line, so it is watched.

**Check (owner 2026-12-11: hold it back, uBD does not process it).** Policy rule E (`js/data/scriptlet-policy.js`,
`HELD_FOR_REVIEW_NAMES`): a `cxense` rule in any filter list is refused by the build and the suite and listed in
`dropped-policy-scriptlets.txt` as "held for review"; the build ends with `To be monitored (M1): N filter-list rule(s)
held back`. Own rules (Custom Rules, ABP import) still accept it.

**Act when** that warning appears: review the rule (and any `cxense.com` allow rule next to it), then decide to ship it
(remove the name from `HELD_FOR_REVIEW_NAMES`) or keep it held.

### M2 — trusted setters a safe twin could run (AdGuard 3.0.0) — decided 2026-12-11: no change, monitor

**What it is.** A trusted setter from a non-AdGuard list (`trusted-set-cookie`, `trusted-set-local-storage-item`,
`trusted-set-session-storage-item`) is mapped to its non-trusted AdGuard twin only when its value is a plain word or a
small number (`js/data/scriptlet-policy.js`, `TWIN_VALUE_RE`); otherwise the rule is dropped. Since 3.0.0 the twins also
accept `[]`, `{}`, `""` (storage) and quoted values such as `"no"` or `"1"` — still from their own fixed list, so a
twin can never set anything unsafe.

**Judgement.** Not a safety gain — it would only let more rules run. On 2026-12-11 none of the dropped trusted setters
has such a value (JSON blob, `'180,,4,,a'`, `[$now$]`, `[15]`, `9999999999999`: no twin accepts them), so a code change
would rescue nothing (Occam's razor).

**Check.** `isTwinValueCandidate()` (`js/data/scriptlet-policy.js`, `TWIN_VALUE_WATCH_RE`) marks such a dropped rule
"safe-twin candidate (M2)" in `dropped-policy-scriptlets.txt`; the build ends with `To be monitored (M2): N dropped
trusted setter rule(s) could run as a safe twin`. Report only — the rule stays dropped.

**Act when** that warning appears: widen the twin mapping (`TWIN_VALUE_RE`) for those values.

## Next version — @adguard/scriptlets 3.0.0 → 3.0.2 (filter update 2027-01-01)

Compared function by function (`dist/scriptlets.corelibs.json` of both npm tarballs): 114 scriptlets in both, no new or removed
names, one changed: `googletagservices-gpt`. No other scriptlet differs, so nothing to decide. M1 and M2 stay as they are.

## 11.3.11 — @adguard/scriptlets 2.6.0 → 3.0.0 (owner's request 2026-12-11, filter update)

**Scope.** The 2026-12-11 build; @adguard/scriptlets 3.0.0 (released 2026-12-10) against 2.6.0, function by function
(`dist/scriptlets.corelibs.json` of both npm tarballs) and against AdGuard's own CHANGELOG for 3.0.0. Major only because
of a Node.js engine requirement (≥ 22.23.5, CVE-2026-111497) and `@adguard/agtree` 5.0.0 — neither reaches the extension.

**Changed functions:** `googlesyndication-adsbygoogle`, `prebid`, `set-cookie`, `set-cookie-reload`,
`set-local-storage-item`, `set-session-storage-item`. None removed. 13 new: adobe-analytics, adobe-tags, adobe-target,
adobe-visitor, chartbeat, cxense, jad, kameleoon, optimizely, piano-analytics, sensors-analytics, vwo, wurfl.

| # | Finding | Rules | Effect for the user | Status |
|---|---|---|---|---|
| 1 | Setters accept more values (uBO's words such as `agree`/`dismiss`, quoted values, negatives to −32767, `[]` `{}` `""` for storage), still a fixed list | set-cookie 261, set-local-storage-item 50, set-session-storage-item 26, set-cookie-reload 22 | None: every value the shipped rules use was already accepted by 2.6.0 (true/false/yes/no/ok/1/2/0/… /emptyObj/$remove$/disabled/hide). No fetch, eval or element creation in any setter | Checked, no change |
| 2 | `googlesyndication-adsbygoogle` now also fills placeholders added later and sets `data-ad-status="filled"` | 1 (tempgmailer.com, English outside top 1M) | Anti-adblock checks on that site see a filled ad box. No network, eval or script element | Checked, no change |
| 3 | `prebid` mock extended | 0 | None (no shipped rule) | Checked |
| 4 | 13 new scriptlets: no shipped list rule uses them; they reach users only through the Import ABP box (one file per scriptlet, `js/generated/custom-scriptlets/`) | 0 | A user can now write rules with them. `cxense` fetches `api.cxense.com` and the page's own search/widget data itself (credentials omitted, no referrer, no redirects; content inserted as text/links/blob images, never as script) | No change, monitored — see M1 (owner 2026-12-11) |
| 5 | Trusted-setter → safe-twin mapping (`js/data/scriptlet-policy.js` `TWIN_VALUE_RE`) still only maps plain words and numbers; 3.0.0's twins now also take `[]` `{}` `""` and quoted values | 0 changed (37 replacements, same as 2026-12-09) | Some trusted uAssets lines that a twin could now run safely stay dropped | No change, monitored — see M2 (owner 2026-12-11) |

**Checked and equal.** No other shipped function changed; uBD's own redirect resources (`web_accessible_resources/`) are
not AdGuard's files and are untouched; uBO-name mapping and argument tests pass (test-scriptlet-args,
test-ubo-scriptlet-args, test-ubo-patch-scriptlets, test-remove-node-text, test-scriptlet-site-scope,
check-project-scriptlets-shipping, check-scriptlet-dispatch-layout). Real-Chrome scriptlet suite not run.

## 11.1.6 — first full audit (owner's request 2026-11-28, after the Fox News / Admiral report)

**Scope.** 6,803 scriptlet rules, 93 scriptlet names, in the shipped lists of the 2026-11-28 build; @adguard/scriptlets
2.6.0; compared with uBlock Origin (gorhill/uBlock master, 2026-11-28) and uBO Lite's scriptlet registration.
246 rules carry a uBO name (`ubo-…`): Anti-Admiral 189, Bulgarian 24, Nordic 17, Latvian 16.

**Method.** (1) every rule's argument count against its function's real parameter count (espree parse; transpiled
defaults counted as `arguments[N]`); (2) uBO named arguments and uBO-only values against what the AdGuard function does
with them, read in its source; (3) uBO-origin behaviour against uBO's own source; (4) observers with a time limit in every
AdGuard function used; (5) injection settings against uBO Lite's `scripting-manager.js`; (6) names without a function.
Timing and frame findings reproduced in real Chrome (`tools/e2e-scriptlets.mjs`).

| # | Finding | Rules | Effect for the user | Status |
|---|---|---|---|---|
| 1 | AdGuard `remove-node-text` judges a node only when it is added (an inline script's text arrives later) and stops watching after 10 s | 306 (also uBO `rmnt`) | Anti-adblock starters (Fox News Admiral) run although a rule matches | **Fixed 11.1.6** — uBD's own function |
| 2 | AdGuard `trusted-replace-node-text` is built the same way (10 s observer) | 104 | Same class: a rule that should rewrite a script can miss it | **Fixed 11.1.6** — the same uBD function, replace mode by the rule's name (tests 100, 101) |
| 3 | Build reads AdGuard-syntax arguments without escapes: `\'` ends the value, the rest becomes extra arguments | 7 seen (remove-attr 1, trusted-replace-node-text 4, abort-current-inline-script 1, remove-node-text 1) | Those rules run with a cut-off argument (most do nothing, some match more) | **Fixed 11.1.6** — one shared reader/writer, `js/util/scriptlet-args.js`, for the build and the user's rules; the uBO→AdGuard conversion no longer drops arguments holding both quote kinds (test 102) |
| 4 | uBO named arguments other than `rmnt`'s are passed on unchanged: `ra … asap, quitAfter, 10` → AdGuard makes one pass only; `set … runAt, interactive` → AdGuard reads `runAt` as a value wrapper (ignored, runs at start); `json-prune-fetch-response … propsToMatch, X` → AdGuard takes the word `propsToMatch` as the pattern | 9 + 5 + 1 (Anti-Admiral / Ad-Shield) | Ad-Shield's `onerror` recovery can survive; the `propsToMatch` rule never matches | **Fixed 11.1.6** — `js/data/ubo-scriptlet-args.js`: `ra`/`rc` behaviour words + `quitAfter`→`stay`, `set` `runAt` (timing, dropped) and `as`→wrapper, `json-prune-*-response` named→positional (test 97) |
| 5 | uBO-only values for `set`: `{}`, `function() {}` — AdGuard's `set-constant` returns on an unknown value | 3 | Those rules do nothing | **Fixed 11.1.6** — `{}` `[]` `''` translated; `function() {}` refused: uBO itself ignores it (its value table, set-constant.js), so the rule never worked anywhere (test 97) |
| 6 | uBO `acs` third argument (`context`: the script's `src` must match) has no AdGuard equivalent; AdGuard's function only acts on inline scripts | 1 | Rule does nothing | **Fixed 11.1.6** — refused with a reason in the build report (test 97) |
| 7 | Names: `ubo-prevent-setTimeout` (uBO alias of `no-setTimeout-if`) not resolved although AdGuard has it; `ubo-rpnt` is uBO's TRUSTED `replace-node-text` but is reported as "missing" instead of going through the trust policy; `ubo-golem.de.js` has no equivalent | 1 + 5 + 1 | One working rule lost; five rules mis-reported | **Fixed 11.1.6** — `prevent-setTimeout/-setInterval/-requestAnimationFrame` uBO spellings mapped; `rpnt`/`replace-node-text` added to the trust policy (rule A) — its 40 uAssets lines now show as trusted drops (none ever ran); `golem.de.js` stays reported (site-specific, no equivalent) |
| 8 | Scriptlet registrations lack `matchOriginAsFallback: true` (uBO Lite sets it) | all | No scriptlets in `about:blank` / `srcdoc` / `blob:` frames a page creates — where anti-adblock code can fetch clean, un-hooked browser functions | **Fixed 11.1.6** — `matchOriginAsFallback` on the list and cookie-notice scriptlet registrations, AND the generated lookup reads the site from the frame's inherited origin when it has no hostname (without that, the frames got the scriptlets but no rules); compared field in `directiveUpdate`, so existing installs re-register (test 101, fault-verified) |
| 10 | Found in the 11.1.6 build log: the top-25 adult-site rule path skips uBO-syntax scriptlet lines (`skipped 2351 "##+js(...)" … not yet supported`) instead of converting them like every other list (tools/build/ubo-scriptlet-syntax.mjs) | up to 2,786 lines | uBO scriptlet fixes for those sites never reach uBD | Open — next release (outside the 11.1.6 approval) |
| 9 | Minor: `abort-on-property-write` (Hungarian) passes a second argument the function ignores | 1 | None found | Accepted |

**Checked and equal.** World (MAIN), `allFrames`, `document_start` match uBO Lite. AdGuard-native rules run AdGuard's own
functions, so apart from findings 3 and 8 they behave as in AdGuard. uBO `nowoif … obj` and `no-fetch-if … length:N` are
understood by AdGuard's functions.

**Decision recorded (finding 8, owner 2026-11-28).** The cookie clicker, cookie-notice hide CSS and the Never-consent
bundle keep their registration (no `matchOriginAsFallback`): CMP banners live in frames with a real address —
@duckduckgo/autoconsent 18.14.0: 16 of 1,606 CMP rules run in a frame, every one an https page; Sourcepoint's frames are
`*.sp-prod.net` pages. CMPs use about:blank only for the empty TCF locator frames (`__tcfapiLocator`), where there is
nothing to click or hide. Revisit with a concrete site where a banner escapes.

**Reporting change from finding 7.** The trust gate runs on every downloaded uBO line before the Admiral selection, so
the "trusted scriptlet from a non-AdGuard source" count rose 83 → 123 (40 `rpnt` lines). No shipped rule changed: those
lines never ran (5 were skipped as "missing", the rest were never selected).

**Implementation impact of findings 1-8 (11.1.6).** Rules that silently did nothing now act: remove/replace-node-text
on scripts arriving in pieces or added later, Ad-Shield's `onerror` removal keeps watching, 3 uBO `set` values work,
1 `json-prune-fetch-response` rule matches, 7 AdGuard rules read their full argument, and every list and cookie-notice
scriptlet also runs in about:blank / srcdoc frames of its site.

**Implementation impact of finding 1 (already shipped in 11.1.6).** AdGuard-native `remove-node-text` rules now act on
scripts that arrive in pieces and on nodes added after 10 s — more than AdGuard itself does, the same as uBO.
