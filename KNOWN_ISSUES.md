# Unresolved issues

Problems seen on live sites that are not fixed yet. Each entry says what happens, what is known so far, and what
to check next. When an issue is fixed, move it to the CHANGELOG entry of the release that fixes it and delete it
here.

## Reuters (reuters.com) reloads itself, then locks the page

- **Reported:** 2026-11-29, uBD 11.2.0.
- **What happens:** the page flashes because it keeps reloading (Chrome reports every load as a "reload"). After a
  few reloads, Reuters' bot protection (DataDome) shows "Toegang is tijdelijk beperkt" ("Access is temporarily
  restricted") instead of the site. The lock clears by itself after a while.
- **Similar to:** the Tom's Hardware reload loop fixed in 11.1.3 (Ad-Shield anti-adblock). reuters.com is on the
  same Admiral/Ad-Shield list and also has the AdGuard Base Ad-Shield rules.
- **Main suspect (not confirmed):** AdGuard Base block rule, id 1883 in `ruleset_adguard_base`. On reuters.com and
  euronews.com it blocks third-party scripts whose address looks random
  (`^https://[a-z]{3,}\.[a-z]{7,}\.[a-z]{2,4}/.{12,}`), apart from a fixed list of allowed domains. If it blocks a
  script that DataDome or the page needs, that could cause the reloads.
- **Against that suspect:** the usual DataDome addresses (`js.datadome.co`, `ct.captcha-delivery.com`) have a
  two-letter first part, so they do not match that rule. euronews.com has the same rule and does not reload.
- **Ruled out:** uBD's own cookie-clicker reload runs at most once per session (guard cookie), so it cannot loop.
- **Not checked:** the uBO rule `reuters.com$$script:contains(adshieldScript)` is dropped (HTML filtering is not
  possible in MV3). The scriptlets `remove-node-text` / `ubo-rmnt` (`script`, `adshieldScript`) and
  `abort-current-inline-script` (`document.createElement`, `/adshieldSc…/`) do run, but they may act too late.
- **Next step:** once the DataDome lock has cleared, open Reuters once and list the DNR matches (popup → DNR
  tracking filter) to see which request is blocked just before the reload. Do not reload the page repeatedly,
  because that brings the DataDome lock back.
- **Decision 2026-11-29:** no exception added for now.
