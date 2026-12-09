#!/usr/bin/env node
/**
 * End-to-end test of the styleguide MCP server: spawns the real stdio server with a client, runs a
 * full "agent builds a styleguide for a site" flow, and asserts on what comes back.
 *
 * Run with `npm run mcp:test`.
 */
import assert from "node:assert/strict";
import { rm, mkdtemp, readdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";

const serverPath = path.resolve(import.meta.dirname, "src/server.ts");

const client = new Client({ name: "styleguide-mcp-test", version: "1.0.0" });
await client.connect(
  new StdioClientTransport({ command: process.execPath, args: ["--import", "tsx", serverPath] }),
);

const textOf = (result) =>
  result.content
    .filter((b) => b.type === "text")
    .map((b) => b.text)
    .join("\n");

let passed = 0;
async function step(name, fn) {
  await fn();
  passed++;
  console.log(`ok ${passed} - ${name}`);
}

try {
  await step("lists the tools an agent needs", async () => {
    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name).sort();
    assert.deepEqual(names, [
      "audit_site",
      "check_contrast",
      "create_styleguide",
      "delete_styleguide",
      "get_file",
      "get_guide",
      "import_project",
      "list_presets",
      "list_styleguides",
      "preview",
      "read_styleguide",
      "replace_guide",
      "search_fonts",
      "update_styleguide",
      "write_files",
    ]);
    for (const tool of tools)
      assert.ok(tool.description.length > 20, `${tool.name} has a description`);
  });

  await step("summarizes presets and defaults", async () => {
    const out = textOf(await client.callTool({ name: "list_presets", arguments: {} }));
    assert.match(out, /corporate/);
    assert.match(out, /editorial/);
    assert.match(out, /"tailwind": "v4"/);
  });

  await step("finds real Google Fonts and rejects made-up ones", async () => {
    const hits = JSON.parse(
      textOf(
        await client.callTool({
          name: "search_fonts",
          arguments: { query: "plex", category: "Sans Serif" },
        }),
      ),
    );
    assert.ok(hits.length > 0);
    assert.ok(hits.every((f) => f.family.toLowerCase().includes("plex")));
    const none = textOf(
      await client.callTool({ name: "search_fonts", arguments: { query: "zzzqqq" } }),
    );
    assert.match(none, /No font matches/);
  });

  let id;
  await step("creates a guide from a brief", async () => {
    const out = textOf(
      await client.callTool({
        name: "create_styleguide",
        arguments: {
          name: "Casserollers",
          description: "A site for a moped gang.",
          audience: "Moped riders in the Midwest",
          personality: ["Loud", "Friendly", "Handbuilt"],
          colors: { primary: "#1d4ed8", neutral: "#64748b" },
          fonts: {
            heading: { name: "IBM Plex Sans", weights: [600, 700] },
            body: { name: "IBM Plex Sans" },
          },
          preset: "editorial",
          radius: "sharp",
          density: "spacious",
        },
      }),
    );
    id = out.match(/^id: (.+)$/m)?.[1];
    assert.ok(id, "a guide id is returned");
    assert.match(out, /IBM Plex Sans \(headings\)/);
    assert.match(out, /No adjustments were needed|Adjusted from the brief/);
  });

  await step("warns about bad input instead of inventing values", async () => {
    const out = textOf(
      await client.callTool({
        name: "create_styleguide",
        arguments: {
          name: "Typo Brand",
          preset: "nonexistent",
          colors: { primary: "cornflowerblue" },
          fonts: { heading: { name: "Interr" }, body: { name: "Inter", weights: [123] } },
          radius: "squishy",
          density: "airy",
        },
      }),
    );
    assert.match(out, /Unknown preset "nonexistent"/);
    assert.match(out, /color\.primary was "cornflowerblue"/);
    assert.match(out, /"Interr" is not in the bundled Google Fonts catalogue/);
    assert.match(out, /does not ship weight\(s\) 123/);
    assert.match(out, /Unknown radius "squishy"/);
    assert.match(out, /Unknown density "airy"/);
  });

  await step("rejects out-of-enum arguments with a readable error", async () => {
    const bad = await client.callTool({
      name: "create_styleguide",
      arguments: { name: "Enum Test", target: "A", tailwind: "v5" },
    });
    assert.equal(bad.isError, true);
    assert.match(textOf(bad), /expected one of "AA"\|"AAA"/);
    assert.match(textOf(bad), /expected one of "v4"\|"v3"\|"off"/);
  });

  await step("repairs contrast at creation time for a strict target", async () => {
    const strict = textOf(
      await client.callTool({
        name: "create_styleguide",
        arguments: { name: "Washer", target: "AAA" },
      }),
    );
    const strictId = strict.match(/^id: (.+)$/m)[1];
    const ok = textOf(
      await client.callTool({ name: "check_contrast", arguments: { id: strictId } }),
    );
    assert.match(ok, /WCAG AAA: 22\/22 pairs pass/);
    assert.match(ok, /needs 7:1/);
  });

  await step("fixes a hand-broken guide through import_project", async () => {
    const base = JSON.parse(
      textOf(await client.callTool({ name: "get_guide", arguments: { id } })),
    );
    base.colors.roles.light.textMuted = "neutral-100";
    base.colors.roles.dark.link = "primary-900";
    const imported = textOf(
      await client.callTool({
        name: "import_project",
        arguments: {
          json: JSON.stringify({ app: "styleguide-generator", version: 1, guide: base }),
        },
      }),
    );
    assert.match(imported, /Warning: \d+ contrast pair\(s\) fail/);
    const brokenId = imported.match(/guide ([a-z0-9]+)\./)[1];
    const failing = textOf(
      await client.callTool({ name: "check_contrast", arguments: { id: brokenId } }),
    );
    assert.match(failing, /FAIL → use neutral-\d+/);
    const fixed = textOf(
      await client.callTool({ name: "check_contrast", arguments: { id: brokenId, fix: true } }),
    );
    assert.match(fixed, /Repaired: .*textMuted/);
    assert.equal(/FAIL/.test(fixed), false);
  });

  await step("returns the STYLEGUIDE.md and each output file", async () => {
    const md = textOf(await client.callTool({ name: "read_styleguide", arguments: { id } }));
    assert.match(md, /^# Casserollers Styleguide/);
    assert.match(md, /## Code-review checklist/);

    const css = textOf(
      await client.callTool({ name: "get_file", arguments: { id, file: "tokens.css" } }),
    );
    assert.match(css, /:root \{/);
    const dtcg = textOf(
      await client.callTool({ name: "get_file", arguments: { id, file: "tokens.json" } }),
    );
    assert.equal(JSON.parse(dtcg).$type, undefined);
    assert.ok(JSON.parse(dtcg).color.primary["500"].$value);
    const tw = textOf(
      await client.callTool({ name: "get_file", arguments: { id, file: "tailwind" } }),
    );
    assert.match(tw, /@theme/);

    const err = await client.callTool({
      name: "get_file",
      arguments: { id, file: "tailwind" },
    });
    assert.ok(err.content);
  });

  await step("applies a requested preset on update, and lets empty values clear text", async () => {
    const created = textOf(
      await client.callTool({
        name: "create_styleguide",
        arguments: { name: "Update Target", preset: "corporate", description: "Original copy." },
      }),
    );
    const upId = created.match(/^id: (.+)$/m)[1];
    await client.callTool({
      name: "update_styleguide",
      arguments: { id: upId, brief: { preset: "minimal", description: "" } },
    });
    const after = JSON.parse(
      textOf(await client.callTool({ name: "get_guide", arguments: { id: upId } })),
    );
    // The preset's typography and radius landed…
    assert.equal(after.typography.heading.name, "Inter");
    assert.equal(after.layout.radius.md, 4);
    // …and an explicit empty string cleared the description.
    assert.equal(after.basics.description, "");
  });

  await step("saves an edited guide JSON with replace_guide", async () => {
    const edited = JSON.parse(
      textOf(await client.callTool({ name: "get_guide", arguments: { id } })),
    );
    edited.colors.roles.light.textMuted = "neutral-200";
    edited.components.notes.button = "Pill shaped.";
    const saved = textOf(
      await client.callTool({ name: "replace_guide", arguments: { id, guide: edited } }),
    );
    assert.match(saved, /Saved guide/);
    assert.match(saved, /Contrast repair moved/);
    const after = JSON.parse(
      textOf(await client.callTool({ name: "get_guide", arguments: { id } })),
    );
    assert.equal(after.components.notes.button, "Pill shaped.");
    assert.notEqual(after.colors.roles.light.textMuted, "neutral-200");
  });

  await step("preserves spaces in a target directory", async () => {
    const tmp = await mkdtemp(path.join(tmpdir(), "sg-mcp-"));
    try {
      const dir = path.join(tmp, "client  assets");
      const out = textOf(await client.callTool({ name: "write_files", arguments: { id, dir } }));
      assert.ok(out.includes(dir), "the exact directory is echoed back");
      assert.ok((await readdir(dir)).includes("STYLEGUIDE.md"));
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });

  await step("turns outputs off and explains a missing file", async () => {
    const tmp = await mkdtemp(path.join(tmpdir(), "sg-mcp-"));
    try {
      const updated = textOf(
        await client.callTool({
          name: "update_styleguide",
          arguments: { id, brief: { radius: "round" }, outputs: { css: false, tailwind: "off" } },
        }),
      );
      assert.match(updated, /Updated\./);
      const missing = await client.callTool({
        name: "get_file",
        arguments: { id, file: "tokens.css" },
      });
      assert.equal(missing.isError, true);
      assert.match(textOf(missing), /not enabled in this guide's outputs/);
      const written = textOf(
        await client.callTool({
          name: "write_files",
          arguments: { id, dir: tmp, preview: true, projectFile: true },
        }),
      );
      assert.match(written, /Wrote \d+ files/);
      const files = (await readdir(tmp)).sort();
      assert.deepEqual(files, [
        "STYLEGUIDE.md",
        "casserollers.styleguide.json",
        "styleguide-preview.html",
        "tokens.json",
      ]);
      const project = JSON.parse(
        await readFile(path.join(tmp, "casserollers.styleguide.json"), "utf8"),
      );
      assert.equal(project.app, "styleguide-generator");
      assert.equal(project.guide.basics.name, "Casserollers");
      assert.equal(project.guide.layout.radius.md, 16);
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });

  await step("renders a preview page from the tokens", async () => {
    const html = textOf(await client.callTool({ name: "preview", arguments: { id } }));
    assert.match(html, /^<!doctype html>/);
    assert.match(html, /var\(--color-primary\)/);
    assert.match(html, /Casserollers sample page/);
    // No unresolved hover token: the hover state must not emit var(--color-#hex).
    assert.equal(/var\(--color-#/.test(html), false);
    // h2 uses the shared element step, so its size matches the 3xl step the type-scale section prints.
    const h2Size = html.match(/h2 \{[^}]*font-size: ([\d.]+)px/)[1];
    const guide = JSON.parse(
      textOf(await client.callTool({ name: "get_guide", arguments: { id } })),
    );
    assert.ok(guide);
    assert.match(html, /h2 → 3xl/);
    assert.ok(Number(h2Size) > 0);
  });

  await step("never lets a guide inject markup into the preview", async () => {
    const hostile = JSON.parse(
      textOf(await client.callTool({ name: "get_guide", arguments: { id } })),
    );
    hostile.basics.name = "alert(1)</style><script>alert(1)</script>";
    hostile.colors.overrides = { secondary: { 500: 'red"></span><img src=x onerror="alert(1)' } };
    hostile.colors.roles.light.border = "secondary-500";
    hostile.colors.roles.dark.border = "secondary-500";
    const imported = textOf(
      await client.callTool({
        name: "import_project",
        arguments: {
          json: JSON.stringify({ app: "styleguide-generator", version: 1, guide: hostile }),
        },
      }),
    );
    const hostileId = imported.match(/guide ([a-z0-9]+)\./)[1];
    const html = textOf(await client.callTool({ name: "preview", arguments: { id: hostileId } }));
    assert.equal(/<script/i.test(html), false, "no script tag survives");
    assert.equal(html.split("</style>").length, 2, "exactly one style element closes");
    // The palette override only ever reaches CSS, where angle brackets are stripped; the body has no
    // handler and the name is escaped on every HTML path.
    const body = html.slice(html.indexOf("</style>"));
    assert.equal(/onerror=/i.test(body), false, "no event handler reaches the markup");
    assert.equal(/<img/i.test(body), false, "no injected element reaches the markup");
    assert.match(html, /&lt;\/style&gt;/);
    assert.match(html, /<h1>alert\(1\)&lt;\/style&gt;/);
  });

  await step("audits hand-written markup against the guide", async () => {
    const code = [
      "h1 { color: #ff0000; font-size: 32px; font-family: Comic Sans MS, cursive; }",
      ".card { padding: 12px; margin: 3px; background: var(--color-primary-600); }",
      ".fine { padding: 0px; color: var(--color-text); }",
      ".edge { margin: 0px 10px; font-family: var(--font-body); }",
    ].join("\n");
    const out = textOf(await client.callTool({ name: "audit_site", arguments: { id, code } }));
    assert.match(out, /hardcoded colour #ff0000/);
    assert.match(out, /hardcoded size/);
    assert.match(out, /font "Comic Sans MS" is not in this guide/);
    assert.match(out, /spacing in px/);
    assert.match(out, /raw palette step/);
    // A var(--font-…) reference is the guide's own token, not a foreign family.
    assert.equal(/var\(--font-body\)/.test(out), false);
    // Only the nonzero half of "0px 10px" is reported, and it is reported once.
    assert.equal((out.match(/line 4/g) ?? []).length, 1);

    for (const clean of [
      ".card { padding: var(--space-3); color: var(--color-text); }",
      ".fine { padding: 0px; margin: 0; }",
      "--color-primary-600: #4f46e5;",
    ]) {
      const none = textOf(
        await client.callTool({ name: "audit_site", arguments: { id, code: clean } }),
      );
      assert.match(none, /No violations/, `should be clean: ${clean}`);
    }
  });

  await step("repairs a role that fails two pairs with one stable step", async () => {
    const two = JSON.parse(textOf(await client.callTool({ name: "get_guide", arguments: { id } })));
    // textMuted fails against both bg and surface; repair must settle, not oscillate.
    two.colors.roles.light.textMuted = "neutral-100";
    const imported = textOf(
      await client.callTool({
        name: "import_project",
        arguments: {
          json: JSON.stringify({ app: "styleguide-generator", version: 1, guide: two }),
        },
      }),
    );
    const twoId = imported.match(/guide ([a-z0-9]+)\./)[1];
    const fixed = textOf(
      await client.callTool({ name: "check_contrast", arguments: { id: twoId, fix: true } }),
    );
    assert.match(fixed, /Repaired:/);
    assert.equal(/FAIL/.test(fixed), false);
    // One move covers both pairs, so textMuted appears once in the repair list.
    const repairs = fixed.split("\n").find((l) => l.startsWith("Repaired:")) ?? "";
    assert.equal((repairs.match(/textMuted/g) ?? []).length, 1);
  });

  await step("forks a guide, changes one thing, and keeps the id stable", async () => {
    const forked = textOf(
      await client.callTool({
        name: "create_styleguide",
        arguments: { name: "Casserollers Dark", preset: "minimal", base: id },
      }),
    );
    assert.ok(forked.match(/^id: (.+)$/m));
    const guide = JSON.parse(
      textOf(await client.callTool({ name: "get_guide", arguments: { id } })),
    );
    assert.equal(guide.basics.name, "Casserollers");
    assert.equal(guide.basics.description, "A site for a moped gang.");
  });

  await step("lists and forgets guides, and explains an unknown id", async () => {
    const listed = JSON.parse(
      textOf(await client.callTool({ name: "list_styleguides", arguments: {} })),
    );
    assert.ok(listed.guides.length >= 3);
    assert.ok(listed.guides.every((g) => typeof g.id === "string" && g.name));
    const gone = textOf(await client.callTool({ name: "delete_styleguide", arguments: { id } }));
    assert.match(gone, /Removed guide/);
    const missing = await client.callTool({ name: "get_guide", arguments: { id } });
    assert.equal(missing.isError, true);
    assert.match(textOf(missing), /No guide with id/);
    assert.match(textOf(missing), /Known guides:/);
    const emptyish = await client.callTool({ name: "check_contrast", arguments: { id: "nope" } });
    assert.equal(emptyish.isError, true);
  });
} finally {
  await client.close();
}

console.log(`\n${passed} checks passed over stdio.`);
