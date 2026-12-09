# Styleguide Generator MCP

A [Model Context Protocol](https://modelcontextprotocol.io) server that wraps the app's token engine so
a coding agent can build a styleguide for the site it is working on, check it, and write the files
into that project — without a human driving the wizard.

The wizard and the MCP server share the same pure code: `src/lib` (OKLCH scales, contrast, type scale,
token names), `src/model` (guide shape, presets, normalization) and `src/generators` (`STYLEGUIDE.md`,
`tokens.css`, Tailwind v4/v3, DTCG). Nothing is duplicated, so an agent-built guide is byte-identical
to one exported from the web app.

## Run it

```bash
npm run mcp        # stdio server from source (tsx), for local development
npm run mcp:build  # bundle to mcp/dist/server.mjs (single file, no install needed by the client)
npm run mcp:test   # end-to-end: spawns the real server and runs the full agent flow
npm run mcp:typecheck
```

Register it with an MCP host (Claude Code, Codex, Cursor, Hermes, …). stdio, no ports, no auth:

```json
{
  "mcpServers": {
    "styleguide": {
      "command": "node",
      "args": ["/absolute/path/to/styleguide-generator/mcp/dist/server.mjs"]
    }
  }
}
```

`cwd` for the host process is the project being styled, because `write_files` resolves relative
directories against it.

## The tools

| Tool                                                   | What it does                                                                                                                |
| ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------- |
| `list_presets`                                         | Presets (blank, corporate, playful, minimal, editorial) and the defaults behind them.                                       |
| `search_fonts`                                         | Search the bundled Google Fonts snapshot (1,950 families) for a family name and its weights.                                |
| `create_styleguide`                                    | Brief → complete guide, contrast repaired, returns a guide id. Pass `base` to fork an existing guide.                       |
| `update_styleguide`                                    | Change part of a guide; contrast is re-repaired.                                                                            |
| `import_project`                                       | Load a `.styleguide.json` exported from the web app.                                                                        |
| `replace_guide`                                        | Save a whole edited guide JSON back (roles, per-step overrides, component notes).                                           |
| `list_styleguides` / `get_guide` / `delete_styleguide` | Session inventory, raw JSON, forget.                                                                                        |
| `read_styleguide`                                      | The generated `STYLEGUIDE.md` — the file a coding agent follows.                                                            |
| `get_file`                                             | One output: `tokens.css`, `tailwind`, `tokens.json` (DTCG).                                                                 |
| `check_contrast`                                       | All 22 role pairings in light and dark, with the ratio, the requirement and a suggested fix. `fix: true` repairs and saves. |
| `preview`                                              | Self-contained HTML sample page styled only by the guide's tokens.                                                          |
| `write_files`                                          | Write the enabled files (plus optional preview and project file) into the project.                                          |
| `audit_site`                                           | Static audit of hand-written HTML/CSS/JSX for hardcoded colours, px sizes/spacing, foreign fonts, raw palette steps.        |

## The flow an agent runs

1. `list_presets` (optional) and `search_fonts` when the brief names a font.
2. `create_styleguide` with a brief: name, description, audience, personality, colours, fonts, radius,
   density, target, tailwind.
3. Read the returned report — every request that had to be adjusted is listed there, so the agent can
   correct the brief instead of silently shipping a wrong value.
4. Iterate with `update_styleguide`; re-check with `check_contrast`.
5. `write_files` into the project, then style the site following `STYLEGUIDE.md`.
6. `audit_site` on the result and fix what it flags.

Guide ids are per-process: a stdio server is one session with one client. To keep a guide beyond the
session, `write_files` with `projectFile: true` saves a `.styleguide.json` the web app can import.

## Design notes

- **Validation is two-layered.** Inputs an agent can get wrong (preset names, font names, hex colours,
  radius/density words) are accepted as loose strings and reported back as warnings, so the agent gets
  a usable guide plus a correction. Values with a fixed domain (WCAG target, Tailwind mode) are enums
  and are rejected by the SDK before the handler runs.
- **Contrast is repaired, not just reported.** Failing roles are grouped by role, so one move satisfies
  every failing pair for that role. A foreground moves to the nearest passing step of its palette colour;
  for `onPrimary`/`primary` the fill moves instead, so a very light brand colour keeps its identity and
  the text on it changes. When nothing can move (a role is literally `white` or `black`), the remaining
  failures are reported instead of claiming a clean guide.
- **Guides are untrusted input.** `import_project` and `replace_guide` run everything through
  `normalizeGuide`, the same path used for share links, and generated code is sanitized by
  `commentSafe` / `cssValueSafe`. The preview escapes guide text for HTML, restricts palette overrides
  to a CSS-safe character set before they enter a style attribute, and strips angle brackets from the
  embedded stylesheet, so a hostile guide cannot inject markup.
- **No backend, no network.** Fonts come from the committed snapshot; nothing is fetched at runtime.

## Layout

```
mcp/
  src/server.ts       Tool registration, argument schemas, tool results.
  src/brief.ts        Brief → guide: presets, colours, font validation, radius/density, warnings.
  src/contrastFix.ts  Role repair (foreground first, fill when the pair is onPrimary/primary).
  src/store.ts        Session guide store, project-file import, file generation.
  src/preview.ts      Token-only sample page.
  tsconfig.json       Typecheck config for the server (includes only what it imports from src/).
  test.ts             End-to-end stdio test used by `npm run mcp:test`.
```

The server is not part of the browser bundle and is excluded from the app's 100% coverage thresholds;
`npm run mcp:test` is its test suite.
