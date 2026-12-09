// ── tools/build/release-files.mjs ─────────────────────────────────────────────────────
// (11.3.7) NEVER_SHIP — the one list of files and folders that exist in the working tree but are never staged into
// ANY release zip. Moved here from tools/package-release.mjs so every tool that needs the fact reads the same list:
//   - tools/package-release.mjs   — leaves them out of every zip (listAllFiles) and refuses an extension zip that
//                                   contains one (guardNoLeakedFiles);
//   - tools/build-safe-filters.mjs — does not delete them from the working tree when a SAFE update removes build
//                                   files the published package lacks (a never-shipped file is never in that package).
// Matched by basename, at any depth.
//
// Public interface: NEVER_SHIP
// Pure data: nothing to initialise, clear or release.
import { REGEX_SUPPORT_CONFIG } from './regex-support.mjs';

// Build output, installed deps, git metadata, editor state and build-time reports.
export const NEVER_SHIP = Object.freeze([
    'node_modules', '.git', 'dist', 'test-fixtures',
    '.DS_Store',
    // package-release-state.json REMOVED from this list (10.5.0) — it now ships in docs.zip, see
    // DOCS_EXTRA_FILES above.
    // Standard coverage-tool output directory (e.g. c8's default). Not
    // wired into this project's own tooling as of this writing, but
    // excluded defensively — a real incident during dev-sandbox
    // exploration left a stray coverage/ dir on disk that would
    // otherwise have silently swept into the extension zip (nothing in
    // DOC_FILES/TOOLS_ROOT_FILES/TOOLS_DIR claimed it, so
    // resolveArtifactFiles()'s extension catch-all took it).
    'coverage',
    // Chrome's OWN compiled cache of the DNR rulesets this extension
    // declares — not source, not something the code loads. Chrome
    // creates and persists it under the browser-reserved `_metadata`
    // folder the moment it loads `rulesets/*.json` (unpacked or
    // packed), and regenerates it identically on the next load if
    // absent. Confirmed via Chromium's own source docs (declarative_net_
    // request/README) and a live Chromium-extensions report that
    // including it in a Web Store upload can itself trigger a warning/
    // error. Matched by basename only, at any depth — this does NOT
    // exclude the rest of `_metadata/`, since that folder name is
    // Chrome-reserved and could hold something else in a future Chrome
    // version; only this specific, confirmed-safe-to-drop subfolder is
    // excluded.
    'generated_indexed_rulesets',
    // tools/build-rulesets.mjs's own build-time diagnostic report (every
    // $badfilter line dropped from a regular filter list this run, for
    // manual review — see that script's own comment). Regenerated fresh
    // on every build run, meant to be read by whoever ran the build, not
    // shipped anywhere — same "not source, not something the code loads"
    // reasoning as generated_indexed_rulesets above. Real incident: this
    // leaked into the extension zip (Chrome Web Store upload) the first
    // time this report existed, caught by inspecting the zip contents
    // before finalizing the release rather than by any automated guard —
    // exactly the kind of stray-root-file gap the coverage/ incident
    // above already warns this project is prone to.
    'dropped-badfilters.txt',
    // Same category, same reasoning, added alongside this session's new
    // [$domain=...] generic-cosmetic-qualifier reporting (see CHANGELOG,
    // AdGuard Base blacklist-model rearchitecture) — a second build-time
    // diagnostic report that didn't exist when the incident above was
    // fixed, and would otherwise repeat it identically.
    'dropped-generic-domain-qualifiers.txt',
    // Same category, same reasoning, added alongside this session's
    // $domain=example.* wildcard-token handling (BUGREPORT-domain-
    // wildcard-invalid-dnr-rules.md) — two more build-time-only diagnostic
    // reports that would otherwise repeat the exact same leak incident.
    'dropped-wildcard-domains.txt',
    'expanded-wildcard-domains.txt',
    // Same category (10.1.7): build-time report of scriptlet rule lines
    // whose scope ([$path=..]/[$url=..] bracket scopes, ~negated hosts)
    // cannot be a dispatch key. Must never reach the Chrome Web Store zip.
    'dropped-unsupported-scriptlet-scopes.txt',
    'dropped-unsupported-list-lines.txt',
    // Same category (10.4.6): rules the scriptlet policy refused (js/data/scriptlet-policy.js). Never in the Store zip.
    'dropped-policy-scriptlets.txt',
    // Same category (11.1.4): rules a list marks as meant for another platform (tools/build/list-directives.mjs).
    'dropped-platform-rules.txt',
    // Same category (10.7.6): regexFilter rules Chrome refused or could not verify (tools/build/regex-support.mjs).
    REGEX_SUPPORT_CONFIG.REPORT_FILE,
    // (11.3.7) The build's own record of every filter-list scriptlet rule (tools/build/build-steps.mjs
    // stepScriptletAssets — "kept for backward compat / debugging", and read back by the next build for carried-over
    // lists). No extension code reads it, yet at ~1.9 MB it was the largest file in the extension zip.
    'ag-scriptlets-rules.json',
]);
