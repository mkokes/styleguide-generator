# Styleguide Generator

A web app that walks you through defining a brand's visual and verbal style, one section at a time, and produces a **STYLEGUIDE.md written for AI coding agents**, plus matching design tokens. Hand the files to an agent (or drop them in a repo) and it can style a site from tokens instead of guessing colors, fonts and spacing.

Live at **https://mkokes.github.io/styleguide-generator/**. It runs entirely in the browser: no account and no server, and your work is saved in local storage.

## What you get

| File                                  | What it is                                                                                                                                                                                                                                                  |
| ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `STYLEGUIDE.md`                       | The guide: voice, semantic color roles, palette, contrast results, type scale, spacing/radius/shadow/motion, logo and icon rules, component recipes, accessibility, per-section do/don't lists and a code-review checklist. Every value is tied to a token. |
| `tokens.css`                          | CSS custom properties with light/dark role overrides (`[data-theme="dark"]` or the OS preference).                                                                                                                                                          |
| `tailwind.css` / `tailwind.config.js` | Tailwind v4 `@theme` entry, or a v3 config.                                                                                                                                                                                                                 |
| `tokens.json`                         | W3C Design Tokens (DTCG) for Style Dictionary, Figma plugins and similar tools.                                                                                                                                                                             |

Download the files one at a time, or together as a `.zip` that also includes your logo upload.

## Let an agent build the guide

The same token engine ships as an **MCP server**, so a coding agent (Claude Code, Codex, Cursor, Hermes, …)
can build a styleguide for the site it is already in and write the files straight into the project:

```bash
npm run mcp:build                                   # bundle to mcp/dist/server.mjs
node mcp/dist/server.mjs                            # or register that command with your MCP host
```

An agent calls `create_styleguide` with a short brief (name, description, colours, fonts, density),
gets a contract-checked guide back with any adjustments spelled out, then uses `check_contrast`,
`preview`, `audit_site` and `write_files` to land `STYLEGUIDE.md` and the tokens in the repo. See
[mcp/README.md](mcp/README.md) for the tool list and the flow.

## The wizard

1. **Basics & voice**: name, description, audience, personality, voice, and writing do/don'ts.
2. **Color**: eight base colors become 11-step OKLCH scales (each step can be overridden). Semantic roles are mapped for light and dark mode, and WCAG contrast is checked, with one-click fixes.
3. **Typography**: Google Fonts search (or custom/licensed fonts), weights, and a modular type scale with per-step overrides.
4. **Spacing & motion**: spacing scale, radius, elevation, durations, easings, and breakpoints.
5. **Logo & imagery**: logo files and paths, minimum size, clear space, misuse rules, and photography style.
6. **Iconography**: library, style, sizes, and stroke.
7. **Components & a11y**: WCAG target, focus style, reduced motion, and notes per component.
8. **Review & export**: choose outputs, then preview, copy or download them.

A live sample page beside the form is styled only by the generated variables, with its own light/dark toggle. You can start from scratch or from one of four presets (Corporate, Playful, Minimal, Editorial). Guides can be duplicated, exported or imported as project files (`.styleguide.json`), and shared as a compressed link. The app itself is an installable PWA with a light, dark, or system theme.

## Tech stack

- React 19, TypeScript 7, Vite 8, Node 22
- UI & routing: Ant Design 6 (`antd`), `@ant-design/icons`, `react-router-dom` (hash routing)
- Color, packaging & sharing: `culori` (OKLCH scales & WCAG contrast), `fflate` (`.zip` export), `lz-string` (share URLs), `vite-plugin-pwa`
- Tooling: Vitest (100% coverage thresholds), `oxlint`, `oxfmt`, `husky`

## Project layout

- `src/model/` — guide types, defaults, presets, and normalization
- `src/lib/` — color scales/contrast, type scale, token mapping, storage, share links, project files, fonts catalog
- `src/generators/` — `STYLEGUIDE.md`, CSS, Tailwind v4/v3, DTCG JSON, and `.zip` generators
- `src/wizard/`, `src/steps/`, `src/components/`, `src/preview/`, `src/pages/` — React wizard, live sample page, and routes
- `mcp/` — MCP server (`src/server.ts` tools, `src/brief.ts` brief → guide, `src/preview.ts` sample page, `test.ts` end-to-end) that lets a coding agent build a guide in the repo it is styling
- `styleguide/` — vendored `mk-styleguide` tokens and guide for the app's own UI
- `scripts/fetch-google-fonts.mjs` — refreshes the committed Google Fonts snapshot (`src/data/google-fonts.json`)

See [AGENTS.md](AGENTS.md) for detailed file layout and conventions.

## Development

No backend or custom environment variables are needed.

```bash
npm ci                  # install dependencies (Node 22)
npm run dev             # Vite dev server at http://localhost:5173/styleguide-generator/
npm test                # run tests once
npm run test:coverage   # run tests with 100% coverage thresholds
npm run lint            # oxlint
npm run format          # oxfmt (write)
npm run format:check    # check formatting
npm run build           # typecheck (tsc -b) + production build to dist/
npm run preview         # preview the production build locally
npm run fonts           # refresh src/data/google-fonts.json from Google Fonts
npm run mcp             # MCP server over stdio, from source (tsx)
npm run mcp:typecheck   # typecheck the MCP server
npm run mcp:test        # end-to-end MCP test over stdio
npm run mcp:build       # bundle the MCP server to mcp/dist/server.mjs
```

## Deployment

Pushes and pull requests to `main` run `.github/workflows/pages.yml` (lint, format check, 100% test coverage, and production build). Merges to `main` automatically publish `dist/` to GitHub Pages at **https://mkokes.github.io/styleguide-generator/**.

## License

[GPL-3.0-or-later](LICENSE)
