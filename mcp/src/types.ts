import type { ColorKey, Guide } from "../../src/model/types";

/** A Google Fonts family the brief asks for, with the weights the site will actually use. */
export interface BriefFont {
  /** Google Fonts family name, e.g. "Inter". Call search_fonts to check it exists. */
  name: string;
  /** Weights the page loads. Defaults to 600+700 for headings and 400 for body text. */
  weights?: number[];
}

/**
 * A compact description of the site an agent is about to style. Everything is optional except
 * `name`; anything left out keeps a sensible default, so a one-line brief still produces a guide.
 */
export interface Brief {
  /** Brand name; titles the guide and names the export folder. */
  name: string;
  description?: string;
  audience?: string;
  /** Short adjectives, e.g. ["Calm", "Precise"]. */
  personality?: string[];
  voice?: string;
  /** Writing rules, e.g. ["Use sentence case for headings"]. */
  writingDo?: string[];
  writingDont?: string[];
  /** Starting point: blank, corporate, playful, minimal or editorial. Defaults to blank. */
  preset?: string;
  /** Brand colour per role as hex, e.g. { primary: "#2563eb" }. Scales are generated from these. */
  colors?: Partial<Record<ColorKey, string>>;
  fonts?: {
    heading?: BriefFont;
    body?: BriefFont;
    mono?: BriefFont;
    /** Body text size in px, 12–24. Default 16. */
    baseSize?: number;
    /** Modular scale ratio, 1.05–1.7, e.g. 1.25. Default 1.25. */
    ratio?: number;
  };
  /** Corner treatment: sharp, soft, round or pill. Default soft. */
  radius?: string;
  /** Spacing feel: compact, comfortable or spacious. Default comfortable. */
  density?: string;
  /** WCAG target for the contrast table. Default AA. */
  target?: "AA" | "AAA";
  /** Tailwind output: v4 (default), v3, or off. */
  tailwind?: "v4" | "v3" | "off";
}

export interface BriefResult {
  guide: Guide;
  /** Requests that had to be adjusted, in plain language, so the agent can correct them. */
  warnings: string[];
  /** Role references moved to reach the contrast target. */
  fixes: string[];
}
