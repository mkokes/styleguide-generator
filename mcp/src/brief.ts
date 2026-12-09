import catalog from "../../src/data/google-fonts.json";
import { isHex } from "../../src/lib/color";
import { fallbackFor, type GoogleFont } from "../../src/lib/fonts";
import { MONO_FALLBACK } from "../../src/model/defaults";
import { PRESETS, createGuide } from "../../src/model/presets";
import { COLOR_KEYS, type ColorKey, type FontFamily, type Guide } from "../../src/model/types";
import { fixContrast, formatFixes } from "./contrastFix";
import type { Brief, BriefFont, BriefResult } from "./types";

const FONTS = catalog as GoogleFont[];

const RADIUS: Record<string, Guide["layout"]["radius"]> = {
  sharp: { none: 0, sm: 1, md: 2, lg: 4, xl: 6, full: 9999 },
  soft: { none: 0, sm: 4, md: 8, lg: 12, xl: 16, full: 9999 },
  round: { none: 0, sm: 8, md: 16, lg: 24, xl: 32, full: 9999 },
  pill: { none: 0, sm: 12, md: 24, lg: 32, xl: 40, full: 9999 },
};

const DENSITY: Record<string, number[]> = {
  compact: [0, 1, 2, 3, 4, 5, 6, 8, 10, 12],
  comfortable: [0, 1, 2, 3, 4, 6, 8, 12, 16, 24],
  spacious: [0, 2, 4, 6, 8, 12, 16, 20, 24, 32],
};

export const PRESET_KEYS = ["blank", ...PRESETS.map((p) => p.key)];

/** The bundled Google Fonts snapshot, for name validation and search. */
export function fontCatalog(): GoogleFont[] {
  return FONTS;
}

export function findFont(name: string): GoogleFont | undefined {
  const wanted = name.trim().toLowerCase();
  return FONTS.find((f) => f.family.toLowerCase() === wanted);
}

/** Cleans a label coming from a model: one line, squashed whitespace, bounded length. */
export function cleanText(value: unknown, max = 200): string {
  if (typeof value !== "string") return "";
  // Control characters and line/paragraph separators become spaces; runs collapse.
  return value
    .replace(/[\p{Cc}\u2028\u2029]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max)
    .trim();
}

export function cleanList(value: unknown, max = 8, maxLength = 120): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const item of value) {
    const text = cleanText(item, maxLength);
    if (text && !out.includes(text)) out.push(text);
    if (out.length === max) break;
  }
  return out;
}

function resolveFont(
  input: BriefFont | undefined,
  role: "heading" | "body" | "mono",
  current: FontFamily,
  warnings: string[],
): FontFamily {
  if (!input || !cleanText(input.name)) return current;
  const name = cleanText(input.name, 80);
  const match = findFont(name);
  if (!match) {
    warnings.push(
      `"${name}" is not in the bundled Google Fonts catalogue, so ${current.name} was kept for ${role}. Call search_fonts to find a family that exists.`,
    );
    return current;
  }
  const legal = new Set(match.weights);
  const requested = Array.isArray(input.weights)
    ? [...new Set(input.weights.filter((w) => Number.isInteger(w)))]
    : [];
  const rejected = requested.filter((w) => !legal.has(w));
  if (rejected.length > 0) {
    warnings.push(
      `${match.family} does not ship weight(s) ${rejected.join(", ")}; they were dropped.`,
    );
  }
  let weights = requested.filter((w) => legal.has(w));
  if (weights.length === 0) {
    const preferred = role === "heading" ? [600, 700] : [400];
    weights = preferred.filter((w) => legal.has(w));
    if (weights.length === 0) weights = [match.weights[0] ?? 400];
  }
  // Body text needs a regular weight whenever the family has one.
  if (role === "body" && legal.has(400) && !weights.includes(400)) weights = [400, ...weights];
  return {
    name: match.family,
    source: "google",
    weights: [...new Set(weights)].sort((a, b) => a - b),
    fallback: role === "mono" ? MONO_FALLBACK : fallbackFor(match.category),
  };
}

function resolveColors(
  input: Brief["colors"],
  current: Record<ColorKey, string>,
  warnings: string[],
) {
  const base = { ...current };
  for (const key of COLOR_KEYS) {
    const raw = input?.[key];
    if (raw === undefined) continue;
    const value = cleanText(raw, 20);
    if (!isHex(value)) {
      warnings.push(
        `color.${key} was ${value ? `"${value}"` : "empty"}, not a 3- or 6-digit hex value, so its default was kept.`,
      );
      continue;
    }
    base[key] = value.toLowerCase();
  }
  return base;
}

function pick<T>(table: Record<string, T>, key: string): T | undefined {
  return Object.hasOwn(table, key) ? table[key] : undefined;
}

/**
 * Applies a brief to a base guide (a fresh one by default) and repairs contrast. Any field the brief
 * leaves out keeps the base guide's value, so this doubles as a way to change one thing later.
 */
export function applyBrief(brief: Brief, base?: Guide): BriefResult {
  const warnings: string[] = [];
  const presetKey = cleanText(brief.preset, 20).toLowerCase();
  if (presetKey && !PRESET_KEYS.includes(presetKey)) {
    warnings.push(
      `Unknown preset "${presetKey}"; the blank defaults were used. Known presets: ${PRESET_KEYS.join(", ")}.`,
    );
  }
  const guide = base
    ? structuredClone(base)
    : createGuide(PRESET_KEYS.includes(presetKey) ? presetKey : undefined);

  guide.basics = {
    ...guide.basics,
    name: cleanText(brief.name, 60) || guide.basics.name,
    description: cleanText(brief.description, 400) || guide.basics.description,
    audience: cleanText(brief.audience, 200) || guide.basics.audience,
    voice: cleanText(brief.voice, 400) || guide.basics.voice,
  };
  const personality = cleanList(brief.personality, 6, 40);
  const writingDo = cleanList(brief.writingDo, 8);
  const writingDont = cleanList(brief.writingDont, 8);
  if (personality.length > 0) guide.basics.personality = personality;
  if (writingDo.length > 0) guide.basics.writingDo = writingDo;
  if (writingDont.length > 0) guide.basics.writingDont = writingDont;

  if (brief.colors) {
    guide.colors = {
      ...guide.colors,
      base: resolveColors(brief.colors, guide.colors.base, warnings),
    };
  }

  if (brief.fonts) {
    const f = brief.fonts;
    guide.typography = {
      ...guide.typography,
      heading: resolveFont(f.heading, "heading", guide.typography.heading, warnings),
      body: resolveFont(f.body, "body", guide.typography.body, warnings),
      mono: resolveFont(f.mono, "mono", guide.typography.mono, warnings),
    };
    if (typeof f.baseSize === "number" && Number.isFinite(f.baseSize)) {
      const size = Math.min(Math.max(Math.round(f.baseSize), 12), 24);
      if (size !== f.baseSize)
        warnings.push(`fonts.baseSize was clamped to ${size}px (allowed 12–24).`);
      guide.typography.baseSize = size;
    }
    if (typeof f.ratio === "number" && Number.isFinite(f.ratio)) {
      const ratio = Math.min(Math.max(f.ratio, 1.05), 1.7);
      if (ratio !== f.ratio)
        warnings.push(`fonts.ratio was clamped to ${ratio} (allowed 1.05–1.7).`);
      guide.typography.ratio = ratio;
    }
  }

  const radiusKey = cleanText(brief.radius, 12).toLowerCase();
  if (radiusKey) {
    const radius = pick(RADIUS, radiusKey);
    if (radius) guide.layout = { ...guide.layout, radius: { ...radius } };
    else warnings.push(`Unknown radius "${radiusKey}"; expected sharp, soft, round or pill.`);
  }

  const densityKey = cleanText(brief.density, 12).toLowerCase();
  if (densityKey) {
    const scale = pick(DENSITY, densityKey);
    if (scale) guide.layout = { ...guide.layout, spacingScale: [...scale] };
    else
      warnings.push(`Unknown density "${densityKey}"; expected compact, comfortable or spacious.`);
  }

  if (brief.target === "AA" || brief.target === "AAA") {
    guide.accessibility = { ...guide.accessibility, target: brief.target };
  } else if (brief.target !== undefined) {
    warnings.push(`target must be AA or AAA; kept ${guide.accessibility.target}.`);
  }

  if (brief.tailwind === "v4" || brief.tailwind === "v3" || brief.tailwind === "off") {
    guide.outputs = { ...guide.outputs, tailwind: brief.tailwind };
  } else if (brief.tailwind !== undefined) {
    warnings.push(`tailwind must be v4, v3 or off; kept ${guide.outputs.tailwind}.`);
  }
  // STYLEGUIDE.md is always produced; the other outputs can be switched off.
  guide.outputs = { ...guide.outputs, markdown: true };

  const fixed = fixContrast(guide);
  const fixes = formatFixes(fixed.fixes);
  if (fixes.length > 0) {
    warnings.push(
      `Contrast repair moved ${fixes.length} role reference${fixes.length === 1 ? "" : "s"}: ${fixes.join("; ")}.${
        fixed.remaining.length > 0
          ? ` ${fixed.remaining.length} pair${fixed.remaining.length === 1 ? "" : "s"} still fail — reconsider the base colors.`
          : ""
      }`,
    );
  }

  return { guide: { ...fixed.guide, updatedAt: Date.now() }, warnings, fixes };
}

export function presetSummaries() {
  return [
    { key: "blank", label: "Blank", description: "Neutral defaults. You fill in the brand." },
    ...PRESETS.map((p) => ({ key: p.key, label: p.label, description: p.description })),
  ];
}
