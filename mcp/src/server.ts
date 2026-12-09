#!/usr/bin/env node
/**
 * Styleguide Generator MCP server.
 *
 * Exposes the app's pure token engine to an agent so it can build a styleguide for a site from a
 * short brief, check it, and write the finished files (STYLEGUIDE.md, tokens.css, Tailwind, DTCG)
 * straight into the project. Guides live in memory for the life of the process and are referred to
 * by a short id; write_files can also save a JSON project file the web app can open later.
 */
import { McpServer } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import * as z from "zod/v4";

import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { generateDtcg } from "../../src/generators/dtcg";
import { checkContrast, requiredRatio } from "../../src/lib/color";
import { slug } from "../../src/generators/bundle";
import type { Guide } from "../../src/model/types";
import { applyBrief, cleanText, fontCatalog, presetSummaries } from "./brief";
import { fixContrast, formatFixes } from "./contrastFix";
import { renderPreview } from "./preview";
import {
  filesFor,
  listGuides,
  parseGuideInput,
  projectFileFor,
  putGuide,
  removeGuide,
  replaceGuide,
  requireGuide,
} from "./store";
import type { Brief } from "./types";

const VERSION = "0.2.0";

const fontInput = z
  .object({
    name: z.string().describe("Google Fonts family name, e.g. Inter. Call search_fonts to check."),
    weights: z
      .array(z.number().int())
      .optional()
      .describe("Weights the page loads, e.g. [400, 700]."),
  })
  .describe("A font family to use.");

const briefSchema = z.object({
  name: z.string().describe("Brand name. Titles the guide and names the export folder."),
  base: z
    .string()
    .optional()
    .describe("Existing guide id to start from: only the fields given here change."),
  description: z.string().optional().describe("One or two sentences on what the site is."),
  audience: z.string().optional().describe("Who the site is for."),
  personality: z
    .array(z.string())
    .optional()
    .describe("Three to six adjectives, e.g. ['Calm', 'Precise']."),
  voice: z.string().optional().describe("How the brand writes, in one or two sentences."),
  writingDo: z.array(z.string()).optional().describe("Short writing rules to follow."),
  writingDont: z.array(z.string()).optional().describe("Short writing rules to avoid."),
  preset: z
    .string()
    .optional()
    .describe(
      "Starting point: blank (default), corporate, playful, minimal, editorial. Call list_presets.",
    ),
  colors: z
    .object({
      primary: z.string().optional(),
      secondary: z.string().optional(),
      accent: z.string().optional(),
      neutral: z.string().optional(),
      success: z.string().optional(),
      warning: z.string().optional(),
      danger: z.string().optional(),
      info: z.string().optional(),
    })
    .optional()
    .describe(
      "Base brand colours as hex, e.g. { primary: '#2563eb' }. 11-step scales are generated.",
    ),
  fonts: z
    .object({
      heading: fontInput.optional(),
      body: fontInput.optional(),
      mono: fontInput.optional(),
      baseSize: z.number().optional().describe("Body text size in px, 12–24. Default 16."),
      ratio: z.number().optional().describe("Modular scale ratio, 1.05–1.7. Default 1.25."),
    })
    .optional()
    .describe("Typography. Omitted fonts keep the preset's fonts."),
  radius: z.string().optional().describe("Corner treatment: sharp, soft (default), round or pill."),
  density: z
    .string()
    .optional()
    .describe("Spacing feel: compact, comfortable (default) or spacious."),
  target: z.enum(["AA", "AAA"]).optional().describe("WCAG target for contrast. Default AA."),
  tailwind: z.enum(["v4", "v3", "off"]).optional().describe("Tailwind output. Default v4."),
});

/** A filesystem path from a model: trimmed and bounded, but whitespace is preserved. */
function cleanPath(value: unknown): string {
  if (typeof value !== "string") return "";
  return value
    .replace(/[\p{Cc}\u2028\u2029]+/gu, "")
    .trim()
    .slice(0, 400);
}

function text(value: string) {
  return { content: [{ type: "text" as const, text: value }] };
}

function json(value: unknown) {
  return text(JSON.stringify(value, null, 2));
}

function briefReport(result: ReturnType<typeof applyBrief>, id: string) {
  const { guide, warnings } = result;
  return [
    `Guide "${guide.basics.name}" is ready.`,
    `id: ${id}`,
    `fonts: ${guide.typography.heading.name} (headings) / ${guide.typography.body.name} (body) / ${guide.typography.mono.name} (code)`,
    `format: ${guide.typography.baseSize}px base, ratio ${guide.typography.ratio}; radius ${guide.layout.radius.md}px md; spacing ${guide.layout.spacingBase}px base`,
    `outputs: ${Object.entries(guide.outputs)
      .filter(([, on]) => on !== false)
      .map(([k, v]) => `${k}=${v}`)
      .join(", ")}`,
    warnings.length > 0
      ? `\nAdjusted from the brief:\n${warnings.map((w) => `- ${w}`).join("\n")}`
      : "\nNo adjustments were needed.",
    [
      "",
      "Next: read_styleguide (markdown), check_contrast, preview (sample HTML), then write_files.",
      "To change something, call update_styleguide or create_styleguide with `base` set to this id.",
    ].join("\n"),
  ].join("\n");
}

const server = new McpServer({ name: "styleguide-generator", version: VERSION });

server.registerTool(
  "list_presets",
  {
    title: "List presets",
    description:
      "List the starting points available to create_styleguide: blank, corporate, playful, minimal, editorial. Call this before choosing a preset.",
    inputSchema: undefined,
  },
  async () => json({ presets: presetSummaries(), defaults: defaultSummary() }),
);

function defaultSummary() {
  return {
    fonts: "Inter headings + body, JetBrains Mono code",
    baseSize: 16,
    ratio: 1.25,
    radius: "soft (8px md)",
    density: "comfortable (4px base)",
    target: "AA",
    tailwind: "v4",
    note: "Every value is a token; the STYLEGUIDE.md tells a coding agent to reference tokens, never raw values.",
  };
}

server.registerTool(
  "create_styleguide",
  {
    title: "Create a styleguide from a brief",
    description:
      "Build a complete, contrast-checked styleguide (design tokens + an agent-oriented STYLEGUIDE.md in one step) from a short description of the site. Pass `base` to fork an existing guide and change only what the brief mentions. Returns a guide id for the other tools. This is the tool to call first: everything else reads or writes the guide it returns.",
    inputSchema: briefSchema,
  },
  async (brief) => {
    const { base, ...rest } = brief;
    const guide = base ? requireGuide(base) : undefined;
    const result = applyBrief(rest as Brief, guide);
    const id = putGuide(result.guide);
    return text(briefReport(result, id));
  },
);

server.registerTool(
  "search_fonts",
  {
    title: "Search Google Fonts",
    description:
      "Search the bundled Google Fonts catalogue (~1950 families) for a heading, body or code font. Returns family names, categories and available weights, so create_styleguide only gets names that exist.",
    inputSchema: z.object({
      query: z.string().describe("Substring of a family name, e.g. 'plex' or 'serif'."),
      category: z
        .enum(["Serif", "Sans Serif", "Monospace", "Display", "Handwriting"])
        .optional()
        .describe("Optional category filter."),
      limit: z.number().int().min(1).max(50).optional().describe("Max results (default 10)."),
    }),
  },
  async ({ query, category, limit = 10 }) => {
    const q = cleanText(query, 60).toLowerCase();
    const fonts = fontCatalog().filter(
      (f) => (!category || f.category === category) && (!q || f.family.toLowerCase().includes(q)),
    );
    const starts = fonts.filter((f) => f.family.toLowerCase().startsWith(q));
    const rest = fonts.filter((f) => !starts.includes(f));
    const hits = [...starts, ...rest].slice(0, limit);
    if (hits.length === 0) {
      return text(
        `No font matches "${q}"${category ? ` in ${category}` : ""}. Try a shorter query, or drop the category.`,
      );
    }
    return json(hits.map((f) => ({ family: f.family, category: f.category, weights: f.weights })));
  },
);

server.registerTool(
  "list_styleguides",
  {
    title: "List styleguides in this session",
    description:
      "List the guides built so far in this server session, newest first, with their ids.",
    inputSchema: undefined,
  },
  async () => {
    const guides = listGuides();
    return guides.length === 0
      ? text("No guides yet in this session. Call create_styleguide to build one.")
      : json({ guides });
  },
);

server.registerTool(
  "get_guide",
  {
    title: "Get a guide as JSON",
    description:
      "Return the full guide JSON for an id, including every token and role. Use it to inspect or diff a guide, or to edit its JSON and save it back with replace_guide.",
    inputSchema: z.object({
      id: z.string().describe("Guide id from create_styleguide or list_styleguides."),
    }),
  },
  async ({ id }) => json(requireGuide(id)),
);

server.registerTool(
  "replace_guide",
  {
    title: "Save an edited guide JSON",
    description:
      "Save a whole guide JSON back to a guide id. Use this when you edited the object from get_guide directly (for example to change a role reference, a per-step palette override or a component note, which the brief fields don't cover). The input is normalized like an imported project file, contrast is repaired, and the id stays the same.",
    inputSchema: z.object({
      id: z.string().describe("Guide id to overwrite."),
      guide: z
        .record(z.string(), z.unknown())
        .describe("The full guide object, as returned by get_guide."),
    }),
  },
  async ({ id, guide: raw }) => {
    requireGuide(id);
    const parsed = parseGuideInput(raw);
    parsed.outputs = { ...parsed.outputs, markdown: true };
    const fixed = fixContrast(parsed);
    replaceGuide(id, { ...fixed.guide, updatedAt: Date.now() });
    const fixes = formatFixes(fixed.fixes);
    return text(
      [
        `Saved guide ${id}.`,
        fixes.length > 0
          ? `Contrast repair moved ${fixes.length} role reference${fixes.length === 1 ? "" : "s"}: ${fixes.join("; ")}`
          : "All contrast pairs pass.",
        fixed.remaining.length > 0
          ? `${fixed.remaining.length} pair(s) still fail; call check_contrast to review.`
          : "",
      ]
        .filter(Boolean)
        .join("\n"),
    );
  },
);

server.registerTool(
  "read_styleguide",
  {
    title: "Read the generated STYLEGUIDE.md",
    description:
      "Return the STYLEGUIDE.md for a guide: voice, semantic roles, palette, contrast results, type scale, spacing, components, accessibility and a code-review checklist. This is the file a coding agent follows when styling the site.",
    inputSchema: z.object({ id: z.string().describe("Guide id.") }),
  },
  async ({ id }) => text(filesFor(requireGuide(id)).find((f) => f.kind === "markdown")!.content),
);

server.registerTool(
  "get_file",
  {
    title: "Get one output file",
    description:
      "Return one generated file's contents. Use write_files to save files to disk instead of copying them by hand.",
    inputSchema: z.object({
      id: z.string().describe("Guide id."),
      file: z
        .enum(["STYLEGUIDE.md", "tokens.css", "tailwind", "tokens.json"])
        .describe(
          "STYLEGUIDE.md, tokens.css, tailwind (v3 config or v4 css per the guide), or tokens.json (DTCG).",
        ),
    }),
  },
  async ({ id, file }) => {
    const guide = requireGuide(id);
    if (file === "tokens.json") return text(generateDtcg(guide));
    const files = filesFor(guide);
    const match =
      file === "tailwind"
        ? files.find((f) => f.kind === "tailwind")
        : files.find((f) => f.name === file);
    if (!match) {
      const names = files.map((f) => f.name).join(", ");
      throw new Error(
        `"${file}" is not enabled in this guide's outputs. Enabled files: ${names || "none"}. Change outputs with update_styleguide.`,
      );
    }
    return text(match.content);
  },
);

server.registerTool(
  "check_contrast",
  {
    title: "Check WCAG contrast",
    description:
      "Check every semantic role pairing (text on bg/surface, links, onPrimary on primary, status colours) in both light and dark mode. Reports the ratio, the requirement, the result, and the nearest passing palette step when a pair fails. Call this after changing colours, and before reporting a guide as done.",
    inputSchema: z.object({
      id: z.string().describe("Guide id."),
      fix: z
        .boolean()
        .optional()
        .describe(
          "When true, also repair failing pairs (nearest passing step) and save the result to the guide.",
        ),
    }),
  },
  async ({ id, fix }) => {
    const guide = requireGuide(id);
    let applied: string[] = [];
    let current = guide;
    if (fix) {
      const fixed = fixContrast(guide);
      current = { ...fixed.guide, updatedAt: Date.now() };
      replaceGuide(id, current);
      applied = formatFixes(fixed.fixes);
    }
    const checks = checkContrast(current);
    const failing = checks.filter((c) => !c.pass);
    const target = current.accessibility.target;
    const lines = checks.map((c) => {
      const verdict = c.pass ? "pass" : `FAIL${c.suggestion ? ` → use ${c.suggestion}` : ""}`;
      return `${c.mode.padEnd(5)} ${c.fg} on ${c.bg}: ${c.ratio.toFixed(2)}:1 (needs ${requiredRatio(c.kind, target)}:1) ${verdict}`;
    });
    return text(
      [
        `WCAG ${target}: ${checks.length - failing.length}/${checks.length} pairs pass.`,
        ...(applied.length > 0 ? [`Repaired: ${applied.join("; ")}`] : []),
        "",
        ...lines,
        ...(failing.length > 0 && !fix
          ? [
              "",
              "Call check_contrast with fix: true to repair these, or change the base colours with update_styleguide.",
            ]
          : []),
      ].join("\n"),
    );
  },
);

server.registerTool(
  "preview",
  {
    title: "Render a sample page",
    description:
      "Render a self-contained HTML sample page styled only by a guide's tokens (header, hero, buttons, cards, form, alert, role swatches). Use it to eyeball a guide or to show the user what the tokens look like before styling the real site.",
    inputSchema: z.object({
      id: z.string().describe("Guide id."),
      path: z
        .string()
        .optional()
        .describe(
          "Optional file path to write the HTML to, e.g. styleguide-preview.html. Omit to just return it.",
        ),
    }),
  },
  async ({ id, path: target }) => {
    const guide = requireGuide(id);
    const html = renderPreview(guide);
    if (!target) return text(html);
    const file = path.resolve(cleanPath(target));
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, html, "utf8");
    return text(
      `Wrote a ${html.length}-byte preview to ${file}. Open it in a browser to see the guide.`,
    );
  },
);

server.registerTool(
  "update_styleguide",
  {
    title: "Update a guide",
    description:
      "Change part of an existing guide. Pass only the fields to change, in the same shape as create_styleguide's brief (colours, fonts, preset, radius, density, target, tailwind, voice and so on). Contrast is re-checked and repaired automatically. Use this to iterate instead of rebuilding from scratch.",
    inputSchema: z.object({
      id: z.string().describe("Guide id to update."),
      brief: briefSchema
        .partial()
        .describe("The fields to change; anything omitted is left alone."),
      outputs: z
        .object({
          markdown: z.boolean().optional(),
          css: z.boolean().optional(),
          tailwind: z.enum(["v4", "v3", "off"]).optional(),
          dtcg: z.boolean().optional(),
        })
        .optional()
        .describe("Which files write_files produces. STYLEGUIDE.md is always on."),
    }),
  },
  async ({ id, brief, outputs }) => {
    const guide = requireGuide(id);
    const changes = brief as Partial<Brief>;
    const result = applyBrief({ name: guide.basics.name, ...changes }, guide);
    let next = result.guide;
    if (outputs) {
      next = {
        ...next,
        outputs: {
          markdown: true,
          css: outputs.css ?? next.outputs.css,
          tailwind: outputs.tailwind ?? next.outputs.tailwind,
          dtcg: outputs.dtcg ?? next.outputs.dtcg,
        },
      };
    }
    // The id is the session handle; keep it stable across updates.
    replaceGuide(id, next);
    const line = briefReport({ ...result, guide: next }, id).split("\n");
    return text(["Updated.", ...line.slice(1)].join("\n"));
  },
);

server.registerTool(
  "write_files",
  {
    title: "Write the guide's files to disk",
    description:
      "Write the generated files (STYLEGUIDE.md, tokens.css, Tailwind theme, DTCG tokens.json, optionally the preview HTML and a .styleguide.json project file) into a directory in the project being styled. Relative paths resolve against the server's working directory; create_styleguide and write_files both run inside the repo the agent is working in. Returns the absolute paths written.",
    inputSchema: z.object({
      id: z.string().describe("Guide id."),
      dir: z.string().describe("Target directory, e.g. 'src/styles' or '.'. Created if missing."),
      preview: z.boolean().optional().describe("Also write styleguide-preview.html."),
      projectFile: z
        .boolean()
        .optional()
        .describe(
          "Also write <slug>.styleguide.json, which the web app at mkokes.github.io/styleguide-generator can import.",
        ),
      stdout: z
        .boolean()
        .optional()
        .describe(
          "Only when asked: return the file contents too, for a repo that can't take new files.",
        ),
    }),
  },
  async ({ id, dir, preview: withPreview, projectFile, stdout }) => {
    const guide = requireGuide(id);
    const target = path.resolve(cleanPath(dir) || ".");
    const files = filesFor(guide);
    const written: { path: string; bytes: number }[] = [];
    await mkdir(target, { recursive: true });
    const planned = files.map((f) => ({ name: f.name, content: f.content }));
    if (withPreview)
      planned.push({ name: "styleguide-preview.html", content: renderPreview(guide) });
    if (projectFile)
      planned.push({
        name: `${slug(guide.basics.name)}.styleguide.json`,
        content: projectFileFor(guide),
      });
    for (const f of planned) {
      const file = path.join(target, f.name);
      await writeFile(file, f.content, "utf8");
      written.push({ path: file, bytes: Buffer.byteLength(f.content) });
    }
    const summary = [
      `Wrote ${written.length} file${written.length === 1 ? "" : "s"} to ${target}:`,
      ...written.map((w) => `- ${w.path} (${w.bytes} bytes)`),
      "",
      "Next: import the CSS once globally (tokens.css or the Tailwind entry), then follow STYLEGUIDE.md.",
    ].join("\n");
    if (!stdout) return text(summary);
    return text(
      [summary, "", ...files.flatMap((f) => [`===== ${f.name} =====`, f.content])].join("\n"),
    );
  },
);

server.registerTool(
  "audit_site",
  {
    title: "Audit markup against a guide",
    description:
      "Check a snippet of HTML, CSS or JSX for violations of a guide: hardcoded hex colours, px font sizes, arbitrary spacing, font families outside the guide, and raw palette steps used where a role token exists. Static text analysis — no browser. Use it after styling a page, then fix what it flags.",
    inputSchema: z.object({
      id: z.string().describe("Guide id."),
      code: z.string().describe("The markup or styles to audit."),
    }),
  },
  async ({ id, code }) => {
    const guide = requireGuide(id);
    const findings = auditCode(guide, code);
    if (findings.length === 0) {
      return text(
        "No violations found: no hardcoded colours, sizes, spacing or foreign fonts in the snippet.",
      );
    }
    return text(
      [
        `${findings.length} violation${findings.length === 1 ? "" : "s"} found:`,
        ...findings.map((f) => `- line ${f.line}: ${f.message}`),
      ].join("\n"),
    );
  },
);

function auditCode(guide: Guide, code: string) {
  const families = new Set(
    [guide.typography.heading.name, guide.typography.body.name, guide.typography.mono.name].map(
      (n) => n.toLowerCase(),
    ),
  );
  const GENERIC =
    /^(system-ui|-apple-system|sans-serif|serif|monospace|ui-monospace|cursive|inherit|initial|unset|revert)$/;
  const findings: { line: number; message: string }[] = [];

  code.split("\n").forEach((raw, i) => {
    const line = i + 1;
    // A custom property declaration is where a raw value legitimately lives (tokens.css).
    const declaresToken = /^\s*--[\w-]+\s*:/.test(raw);

    if (!declaresToken) {
      for (const hex of raw.match(/#[0-9a-f]{3,8}\b/gi) ?? []) {
        findings.push({
          line,
          message: `hardcoded colour ${hex} — use var(--color-<role>) or a palette token`,
        });
      }
    }

    for (const px of raw.match(/(?:font-size:\s*|text-\[)\d+(?:\.\d+)?px/g) ?? []) {
      findings.push({ line, message: `hardcoded size "${px}" — use var(--text-<step>)` });
    }

    for (const decl of raw.match(/(?:padding|margin|gap|inset)\w*:\s*[^;{}]+/g) ?? []) {
      // Only a genuinely non-zero px value is a violation; "0px" and "0" are fine.
      const values = (decl.match(/-?\d+(?:\.\d+)?px/g) ?? []).filter(
        (v) => Number.parseFloat(v) !== 0,
      );
      if (values.length > 0) {
        findings.push({
          line,
          message: `spacing in px "${decl.trim()}" — use var(--space-<n>)`,
        });
      }
    }

    for (const decl of raw.match(/font-family:\s*([^;{}]+)/gi) ?? []) {
      const named = decl
        .split(":")[1]!
        .split(",")
        .map((s) => s.trim().replace(/^['"]|['"]$/g, ""))
        .filter((s) => s && !GENERIC.test(s) && !s.startsWith("var(--font-"));
      for (const name of named) {
        if (!families.has(name.toLowerCase())) {
          findings.push({
            line,
            message: `font "${name}" is not in this guide (${[...families].join(", ")})`,
          });
        }
      }
    }

    if (!declaresToken) {
      for (const role of raw.match(
        /var\(--color-(primary|success|warning|danger|info)-\d{2,3}\)/g,
      ) ?? []) {
        findings.push({
          line,
          message: `${role} is a raw palette step — use the matching role, e.g. var(--color-primary)`,
        });
      }
    }
  });
  return findings;
}

server.registerTool(
  "import_project",
  {
    title: "Import a .styleguide.json project",
    description:
      "Load a project file exported by the web app at mkokes.github.io/styleguide-generator (or any guide JSON) into this session, and return a guide id. Use it to take an existing styleguide and generate files from it, or to fix one up.",
    inputSchema: z.object({
      json: z.string().describe("The contents of a .styleguide.json file."),
    }),
  },
  async ({ json: body }) => {
    let data: unknown;
    try {
      data = JSON.parse(body);
    } catch {
      throw new Error("That is not valid JSON. Pass the file's full contents.");
    }
    const wrapper = data as { app?: unknown; guide?: unknown };
    const raw =
      wrapper?.app === "styleguide-generator" && wrapper.guide !== undefined ? wrapper.guide : data;
    const guide = parseGuideInput(raw);
    guide.outputs = { ...guide.outputs, markdown: true };
    const id = putGuide(guide);
    const failing = checkContrast(guide).filter((c) => !c.pass).length;
    return text(
      [
        `Imported "${guide.basics.name}" as guide ${id}.`,
        failing > 0
          ? `Warning: ${failing} contrast pair(s) fail. Call check_contrast with fix: true to repair them.`
          : "All contrast pairs pass.",
        "Next: read_styleguide, preview, write_files.",
      ].join("\n"),
    );
  },
);

server.registerTool(
  "delete_styleguide",
  {
    title: "Forget a guide",
    description: "Remove a guide from this server session. Files already written stay on disk.",
    inputSchema: z.object({ id: z.string().describe("Guide id.") }),
  },
  async ({ id }) => {
    requireGuide(id);
    removeGuide(id);
    return text(`Removed guide ${id} from this session.`);
  },
);

const handle = serveStdio(() => server);
console.error(`styleguide-generator MCP ${VERSION} running on stdio`);

process.on("SIGINT", () => {
  void handle.close();
});
