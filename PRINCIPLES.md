# Programming principles — uBlock Dynamic

Since 2026-12-04 the programming principles of all Kees1958 extensions live in one place:
**[Shared_Extension_Utilities/principles](https://github.com/Kees1958/Shared_Extension_Utilities/tree/main/principles)**

- `FAMILY_RULES.md`: the owner's standing rules for every extension. Read first; it wins where the manual differs.
- `Xplainer_Programming_principles_conscript.md`: the full uBlock Dynamic engineering manual (it was in this
  repository until 2026-12-04), with the PDF `Engineering_Manual_v15.pdf`.

References in code and docs to "Xplainer_Programming_principles_conscript.md" (rule numbers such as C27 or C28) mean
that manual, now in Shared_Extension_Utilities.

## uBlock Dynamic's own rules
- UI look: `STYLE_GUIDE_LIGHT.md` and `STYLE_GUIDE_DARK.md`.
- uBlock Dynamic uses no shared data lists today. The built-in whitelist review JSON is
  `Shared_Extension_Utilities/exports/builtin-whitelist.json`.
