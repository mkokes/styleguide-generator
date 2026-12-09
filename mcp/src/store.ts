import { generateFiles, type GeneratedFile } from "../../src/generators/bundle";
import { normalizeGuide } from "../../src/model/normalize";
import { serializeProject } from "../../src/lib/projectFile";
import type { Guide } from "../../src/model/types";

/**
 * Guides the running MCP server has built. A stdio server is one session with one client, so an
 * in-memory store is enough: guides live as long as the process, and the agent refers to them by id.
 */
const guides = new Map<string, Guide>();

function shortId(): string {
  // Readable, collision-resistant enough for a session, and safe in a URI.
  return Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-3);
}

export function putGuide(guide: Guide): string {
  const id = shortId();
  const withId = { ...guide, id };
  guides.set(id, withId);
  return id;
}

export function replaceGuide(id: string, guide: Guide): void {
  guides.set(id, { ...guide, id });
}

export function getGuide(id: string): Guide | undefined {
  return guides.get(id);
}

export function listGuides(): { id: string; name: string; updatedAt: number }[] {
  return [...guides.entries()]
    .map(([id, g]) => ({ id, name: g.basics.name, updatedAt: g.updatedAt }))
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

export function removeGuide(id: string): boolean {
  return guides.delete(id);
}

export function filesFor(guide: Guide): GeneratedFile[] {
  return generateFiles(guide);
}

export function projectFileFor(guide: Guide): string {
  return serializeProject(guide);
}

/** Normalizes a guide handed back by a client (it may be old or hand-edited). */
export function parseGuideInput(raw: unknown): Guide {
  return normalizeGuide(structuredClone(raw));
}

/** Lookup helper that throws the message an agent can act on. */
export function requireGuide(id: string): Guide {
  const guide = guides.get(id);
  if (!guide) {
    const known = listGuides();
    throw new Error(
      known.length === 0
        ? `No guide with id "${id}" exists in this server session; there are none yet. Call create_styleguide first.`
        : `No guide with id "${id}" exists in this server session. Known guides: ${known
            .map((g) => `${g.id} (${g.name})`)
            .join(", ")}.`,
    );
  }
  return guide;
}
