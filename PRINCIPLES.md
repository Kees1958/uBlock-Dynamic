# Programming principles — uBlock Dynamic

Since 2026-12-04 the programming principles of all Kees1958 extensions live in one place:
**[Shared_Extension_Utilities/principles](https://github.com/Kees1958/Shared_Extension_Utilities/tree/main/principles)**

- `FAMILY_RULES.md`: the owner's standing rules for every extension. Read first; it wins where the manual differs.
- `PROGRAMMING_PRINCIPLES.md`: the one full manual for every extension, merged on 2026-12-04 from this engineering
  manual (v15) and the 3P Matrix family's manual (v24).

References in code and docs to `Xplainer_Programming_principles_conscript.md` or `…_audit.md` now mean
`PROGRAMMING_PRINCIPLES.md`. Most rule numbers are the same. These uBD numbers changed (its Appendix A):
C48 → C49 · C49 → C50 · C50 → C52 · C51 → C54 · C52 → C55 · C53 → C56 · C54 → C57 · C55 → C45 · C56 → C58 ·
C57 → C59 · C58 → C51 · C59 → C60. A10 (UI consistency after every functional change) is unchanged.

## uBlock Dynamic's own rules
- UI look: `STYLE_GUIDE_LIGHT.md` and `STYLE_GUIDE_DARK.md`.
- uBlock Dynamic uses no shared data lists today. The built-in whitelist review JSON is
  `Shared_Extension_Utilities/exports/builtin-whitelist.json`.
