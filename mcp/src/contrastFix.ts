import {
  buildScales,
  checkContrast,
  contrast,
  parseRef,
  requiredRatio,
  type ContrastCheck,
  type Scales,
} from "../../src/lib/color";
import {
  SCALE_STEPS,
  type ColorRef,
  type Guide,
  type Mode,
  type RoleKey,
} from "../../src/model/types";

export interface RoleFix {
  mode: Mode;
  role: RoleKey;
  from: ColorRef;
  to: ColorRef;
  /** The pairs this move was chosen to satisfy. */
  reason: string;
}

/** One requirement a role's colour must meet: at least `ratio` against `against`. */
export interface Requirement {
  against: string;
  ratio: number;
  label: string;
}

/**
 * The nearest step of `ref`'s own scale that satisfies every requirement at once, so a role with two
 * failing pairs lands on one step that fixes both instead of alternating between them.
 */
export function nearestPassingRef(
  ref: ColorRef,
  requirements: Requirement[],
  scales: Scales,
): ColorRef | null {
  const parsed = parseRef(ref);
  if (!parsed) return null;
  const from = SCALE_STEPS.indexOf(parsed.step);
  const byDistance = [...SCALE_STEPS].sort(
    (a, b) => Math.abs(SCALE_STEPS.indexOf(a) - from) - Math.abs(SCALE_STEPS.indexOf(b) - from),
  );
  const step = byDistance.find((s) =>
    requirements.every((r) => contrast(scales[parsed.color][s], r.against) >= r.ratio),
  );
  return step === undefined ? null : (`${parsed.color}-${step}` as ColorRef);
}

function roleHex(guide: Guide, mode: Mode, role: RoleKey, scales: Scales): string {
  const ref = guide.colors.roles[mode][role];
  if (ref === "white") return "#ffffff";
  if (ref === "black") return "#000000";
  const parsed = parseRef(ref)!;
  return scales[parsed.color][parsed.step];
}

/**
 * Repairs semantic roles until every contrast pair passes. Requirements are grouped per role, so one
 * move satisfies all of that role's failing pairs. A foreground moves to a passing step of its own
 * palette colour; for `onPrimary` on `primary` the fill moves instead, so a light brand colour keeps
 * its identity and the text on top of it changes. Stops when nothing can move (a role is literally
 * white or black) and returns what is still failing.
 */
export function fixContrast(
  guide: Guide,
  maxPasses = 4,
): { guide: Guide; fixes: RoleFix[]; remaining: ContrastCheck[] } {
  let next = structuredClone(guide);
  const fixes: RoleFix[] = [];

  for (let pass = 0; pass < maxPasses; pass++) {
    const failing = checkContrast(next).filter((c) => !c.pass);
    if (failing.length === 0) break;

    const scales = buildScales(next.colors);
    const groups = new Map<
      string,
      { mode: Mode; role: RoleKey; requirements: Requirement[]; labels: string[] }
    >();

    for (const check of failing) {
      const ratio = requiredRatio(check.kind, next.accessibility.target);
      const onPrimary = check.fg === "onPrimary" && check.bg === "primary";
      const role = onPrimary ? check.bg : check.fg;
      const key = `${check.mode}|${role}`;
      const group = groups.get(key) ?? { mode: check.mode, role, requirements: [], labels: [] };
      group.requirements.push({
        against: roleHex(next, check.mode, onPrimary ? check.fg : check.bg, scales),
        ratio,
        label: `${check.fg} on ${check.bg} needs ${ratio}:1`,
      });
      groups.set(key, group);
    }

    let changed = false;
    for (const group of groups.values()) {
      const from = next.colors.roles[group.mode][group.role];
      const to = nearestPassingRef(from, group.requirements, scales);
      if (!to || to === from) continue;
      next.colors.roles[group.mode] = { ...next.colors.roles[group.mode], [group.role]: to };
      fixes.push({
        mode: group.mode,
        role: group.role,
        from,
        to,
        reason: `WCAG ${next.accessibility.target}: ${group.labels.join("; ")}`,
      });
      changed = true;
    }

    // Nothing could move, so another pass would repeat the same work.
    if (!changed) break;
  }

  return { guide: next, fixes, remaining: checkContrast(next).filter((c) => !c.pass) };
}

/** One line per applied fix, e.g. `dark primary: neutral-500 → neutral-950 (…)`. */
export function formatFixes(fixes: RoleFix[]): string[] {
  return fixes.map((f) => `${f.mode} ${f.role}: ${f.from} → ${f.to} (${f.reason})`);
}
