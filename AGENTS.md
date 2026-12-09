# AGENTS.md

Context for AI coding agents working in this repo. Human-facing overview: [README.md](README.md). The app's own visual style follows the shared mk-styleguide (vendored in [styleguide/](styleguide/)); [STYLEGUIDE.md](STYLEGUIDE.md) explains how it maps onto this app.

## What this is

A client-side React + Ant Design wizard that builds a brand styleguide and exports an agent-oriented `STYLEGUIDE.md`, `tokens.css`, a Tailwind v4/v3 theme, and DTCG `tokens.json`. There is no backend. Guides live in `localStorage`. The app deploys to GitHub Pages as a PWA.

`mcp/` is the same engine as an MCP server, so a coding agent can build a guide for the repo it is already in. It imports `src/lib`, `src/model` and `src/generators` directly — never copy token logic into it. See [mcp/README.md](mcp/README.md).

## Layout

```
index.html              Inline script sets data-theme before first paint
pwa-manifest.ts         Web app manifest (vite-plugin-pwa)
vite.config.ts          Vite + Vitest config (base path, coverage thresholds, test timeout)
styleguide/             Vendored mk-styleguide tokens.css + STYLEGUIDE.md (don't edit; copy from mk-styleguide)
scripts/fetch-google-fonts.mjs   Refreshes src/data/google-fonts.json (`npm run fonts`)
src/
  main.tsx              Entry: HashRouter, Inter font, global CSS
  App.tsx               Routes (list, wizard [lazy], import, 404) + app theme
  theme.ts, index.css   antd theme (hex mirror of the mk-styleguide tokens) and layout CSS using the token variables
  useThemeMode.ts       light / system / dark preference for the app itself
  model/                Guide types, defaults, presets, normalize (fills gaps in old/partial data), labels
  lib/                  Pure logic: color (OKLCH scales, roles, contrast), typeScale, tokens (CSS var names
                        and values), storage, share links, project files, fonts catalog, download
  generators/           Guide → file content: markdown, css, tailwind, dtcg; files.ts (enabled outputs), bundle.ts (zip)
  wizard/               GuideContext (reducer + debounced autosave), state.ts, steps.tsx (step list + status)
  steps/                One component per wizard step
  components/           Shared form controls (fields.tsx) and FontPicker
  preview/              SamplePage live preview (styled only via the guide's CSS variables)
  pages/                GuideList, Wizard, ImportShared, NotFound
  test/                 Test helpers (renderAt, seedGuide, renderStep, MockColorPicker)
  data/google-fonts.json  Committed Google Fonts snapshot, lazy-loaded
mcp/
  tsconfig.json         Typecheck config (includes only what the server imports from src/)
  src/server.ts          Tool registration and argument schemas (zod), tool results
  src/brief.ts           Brief → guide: presets, colours, font validation, radius/density, warnings
  src/contrastFix.ts     Role repair: nearest passing step, fill moves for onPrimary/primary
  src/store.ts           Session guide store, project-file import, file generation
  src/preview.ts         Token-only sample page HTML
  test.ts                End-to-end test over stdio (`npm run mcp:test`)
```

## Commands

```bash
npm ci                  # install (Node 22, as in CI)
npm run dev             # Vite dev server at /styleguide-generator/
npm test                # Vitest, single run
npm run test:coverage   # Vitest with 100% coverage thresholds
npm run lint            # oxlint
npm run format          # oxfmt (write)
npm run format:check    # oxfmt (check)
npm run build           # tsc -b && vite build
npm run fonts           # refresh the Google Fonts snapshot (network)
npm run mcp             # MCP server over stdio, from source
npm run mcp:typecheck   # typecheck mcp/ (includes the src/ modules it imports)
npm run mcp:test        # end-to-end MCP test: spawns the real server and runs the agent flow
npm run mcp:build       # bundle to mcp/dist/server.mjs for MCP hosts
```

The Husky pre-push hook runs `lint`, `format:check` and `test:coverage`. CI (`.github/workflows/pages.yml`) runs those plus `build` on every PR and deploys `main` to GitHub Pages.

## Conventions

- **One source of truth for tokens.** CSS variable names and values come from `src/lib/tokens.ts`. The CSS and Tailwind generators and the live preview all use it, so change naming there, not in a generator.
- **Generators are pure** (`Guide → string`). Their output is pinned by file snapshots in `src/generators/__snapshots__/`. When a change is intended, run `npx vitest run src/generators -u` and review the diff, since those snapshots are the product.
- **Guide shape changes:** add the field to `model/types.ts` and `model/defaults.ts`. `normalizeGuide` fills it in for data saved before the change. Only bump `FILE_VERSION` in `lib/projectFile.ts` for breaking changes.
- **Wizard edits** go through `useGuide().update(section, partial)`, which shallow-merges one section. Nested records (roles, overrides, rules) must be spread by the caller.
- **Inputs that edit non-text values** (hex, number lists, easings) keep local text through `useDraft` in `components/fields.tsx` and commit only when the value is valid.
- **Tests** sit next to the code and use Testing Library role/label queries. Coverage must stay at 100%, or CI and pre-push fail.
- **Treat guides as untrusted input.** Share links and imported files are attacker-controllable. Anything written into generated code goes through `commentSafe` / `cssValueSafe` / `safeVars` in `lib/tokens.ts` (Tailwind v3 and DTCG output are `JSON.stringify`'d). `normalizeGuide` only keeps a logo preview that is an inline base64 image, and share links never carry one.
- Wrap `localStorage` access in try/catch (see `lib/storage.ts`).
- Formatting is oxfmt; snapshots and the fonts JSON are excluded from it.
- **The MCP server owns no token logic.** `mcp/` composes `src/lib`, `src/model` and `src/generators`. A token, role or generator change lands in `src/` and gets picked up by both the wizard and the server; the server only adds brief parsing, contrast repair, the sample page and file writing.
- **MCP validation is two-layered.** Loose values an agent can get wrong (preset, font name, hex, radius/density words) are accepted and reported as warnings in the tool result; fixed domains (WCAG target, Tailwind mode) are zod enums the SDK rejects before the handler. Keep that split when adding a field.
- **MCP guides are untrusted too.** `import_project` goes through `normalizeGuide`. `write_files` resolves paths against the host's cwd and only writes file names it generates.
- The MCP server is outside the browser bundle and the 100% coverage thresholds (`mcp/` isn't in `src/`). `npm run mcp:test` is its suite — extend it whenever a tool changes.

## Gotchas

- Routing uses `HashRouter`. Share links are `#/import?d=<lz-string>` and leave out the logo upload.
- antd `Segmented` radios have `pointer-events: none`. In tests, click the option's `<label>` or its text.
- antd `ColorPicker` can't be driven in jsdom. Tests swap it for `MockColorPicker` with `vi.mock("antd", ...)`.
- rc-upload replaces its `<input type="file">` after each upload, so re-query it before uploading again.
- In big wizard steps (Color especially), `getByRole(..., { name })` over hundreds of buttons takes seconds in jsdom and has timed out CI. Prefer `getByText` / `getByTitle` / `getByLabelText` there.
- The preview has its own headings. When waiting for the wizard in tests, query the Back button or use `level: 2` together with a name.
- `src/setupTests.ts` stubs `matchMedia`, `scrollTo` and `ResizeObserver`, and raises Testing Library's async timeout. Wizard tests are slow under parallel coverage runs, so `testTimeout` is 30s.
