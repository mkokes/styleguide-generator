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
  reason: string;
}

/** Moves `bg` along its own scale until `fgHex` passes `required` against it. */
export function suggestBgRef(
  bg: ColorRef,
  fgHex: string,
  required: number,
  scales: Scales,
): ColorRef | null {
  const parsed = parseRef(bg);
  if (!parsed) return null;
  const from = SCALE_STEPS.indexOf(parsed.step);
  const byDistance = [...SCALE_STEPS].sort(
    (a, b) => Math.abs(SCALE_STEPS.indexOf(a) - from) - Math.abs(SCALE_STEPS.indexOf(b) - from),
  );
  const step = byDistance.find((s) => contrast(fgHex, scales[parsed.color][s]) >= required);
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
 * Repairs semantic roles until every contrast pair passes: a failing foreground moves to the nearest
 * passing step, and for `onPrimary` on `primary` the fill moves instead, so a light brand colour keeps
 * its identity and the text on top of it changes.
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
    let changed = false;

    for (const check of failing) {
      const required = requiredRatio(check.kind, next.accessibility.target);
      const onPrimary = check.fg === "onPrimary" && check.bg === "primary";
      const role = onPrimary ? check.bg : check.fg;
      const from = next.colors.roles[check.mode][role];
      const to = onPrimary
        ? suggestBgRef(from, roleHex(next, check.mode, check.fg, scales), required, scales)
        : check.suggestion;
      if (!to || to === from) continue;
      next.colors.roles[check.mode] = { ...next.colors.roles[check.mode], [role]: to };
      fixes.push({
        mode: check.mode,
        role,
        from,
        to,
        reason: `${check.fg} on ${check.bg} needed ${required}:1 for WCAG ${next.accessibility.target}`,
      });
      changed = true;
    }

    if (!changed) break;
  }

  return { guide: next, fixes, remaining: checkContrast(next).filter((c) => !c.pass) };
}

/** One line per applied fix, e.g. `dark primary: neutral-500 → neutral-950 (…)`. */
export function formatFixes(fixes: RoleFix[]): string[] {
  return fixes.map((f) => `${f.mode} ${f.role}: ${f.from} → ${f.to} (${f.reason})`);
}
