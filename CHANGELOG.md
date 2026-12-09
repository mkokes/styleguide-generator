# Changelog

## 0.2.0 — Unreleased

- **MCP server (`mcp/`)**: the token engine is now available to coding agents over stdio. `create_styleguide` turns a short site brief into a complete guide with every adjustment reported, `update_styleguide` iterates on it, `check_contrast` checks and repairs WCAG pairs, `preview` renders a token-only sample page, `audit_site` flags hardcoded values in hand-written markup, and `write_files` lands `STYLEGUIDE.md` and the tokens in the project being styled. `import_project` loads a `.styleguide.json` exported from the app.
- The MCP server reuses `src/lib`, `src/model` and `src/generators`, so agent-built guides are byte-identical to app exports.

## 0.1.0 — Unreleased

- Separate `link` role (links, focus rings, current nav item) from the `primary` fill, so very light brand colors can be used as button fills while links stay readable. Older guides inherit `link` from `primary`.
- First version of the styleguide wizard: basics and voice, color (OKLCH scales, light/dark semantic roles, WCAG contrast with suggested fixes), typography (Google Fonts picker and modular type scale), spacing/radius/elevation/motion/breakpoints, logo and imagery, iconography, and components and accessibility.
- Exports an agent-oriented `STYLEGUIDE.md`, `tokens.css`, a Tailwind v4 or v3 theme, and DTCG `tokens.json`. Files can be copied or downloaded one at a time or as a `.zip`.
- Live sample-page preview with a light/dark toggle.
- Multiple guides with autosave, four presets, duplicate, project-file import/export, and compressed share links.
- Installable PWA with a light/dark/system app theme, deployed to GitHub Pages.
