import { buildScales, checkContrast, resolveRoles } from "../../src/lib/color";
import { generateCss } from "../../src/generators/css";
import { buildTypeScale } from "../../src/lib/typeScale";
import { fontCssUrl } from "../../src/lib/fonts";
import { ELEMENT_STEPS } from "../../src/lib/typeScale";
import type { Guide } from "../../src/model/types";

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * A self-contained sample page styled only by the guide's own tokens: the fastest way for a human to
 * see what the agent was told to build, and for the agent to sanity-check the tokens before styling
 * a real site.
 */
export function renderPreview(guide: Guide): string {
  const scales = buildScales(guide.colors);
  const fonts = fontCssUrl([
    guide.typography.heading,
    guide.typography.body,
    guide.typography.mono,
  ]);
  const scale = buildTypeScale(guide.typography);
  const step = (key: "4xl" | "2xl" | "base" | "sm") => scale[key];
  const h1 = step("4xl");
  const h2 = step("2xl");
  const body = step("base");
  const small = step("sm");
  const light = resolveRoles(guide.colors.roles.light, scales);
  const dark = resolveRoles(guide.colors.roles.dark, scales);
  const swatches = (roles: Record<string, string>) =>
    Object.entries(roles)
      .map(
        ([role, hex]) =>
          `<div class="swatch"><span style="background:${hex}"></span>${esc(role)}</div>`,
      )
      .join("\n        ");
  const failures = checkContrast(guide).filter((c) => !c.pass);
  const notes = [
    guide.basics.description && `<p>${esc(guide.basics.description)}</p>`,
    guide.basics.personality.length > 0 && `<p>${esc(guide.basics.personality.join(" · "))}</p>`,
  ]
    .filter(Boolean)
    .join("\n      ");

  return `<!doctype html>
<html lang="en" data-theme="light">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(guide.basics.name)} — styleguide preview</title>
${fonts ? `<link rel="stylesheet" href="${esc(fonts)}">` : ""}
<style>
${generateCss(guide)}
* { box-sizing: border-box; }
body {
  margin: 0;
  background: var(--color-bg);
  color: var(--color-text);
  font-family: var(--font-body);
  font-size: var(--text-base);
  line-height: var(--text-base--line-height);
}
.wrap { max-width: 60rem; margin: 0 auto; padding: var(--space-8) var(--space-6); }
header.nav {
  display: flex; align-items: center; justify-content: space-between; gap: var(--space-4);
  padding: var(--space-3) var(--space-6);
  border-bottom: 1px solid var(--color-border);
  background: var(--color-bg);
}
header.nav strong { font-family: var(--font-heading); letter-spacing: -0.01em; }
header.nav a { color: var(--color-text-muted); text-decoration: none; margin-left: var(--space-4); }
header.nav a[aria-current="page"] { color: var(--color-link); }
h1 {
  font-family: var(--font-heading);
  font-size: ${h1.size}px;
  line-height: ${h1.lineHeight};
  letter-spacing: ${h1.letterSpacing}em;
  font-weight: ${h1.weight};
  margin: 0 0 var(--space-3);
}
h2 {
  font-family: var(--font-heading);
  font-size: ${h2.size}px;
  line-height: ${h2.lineHeight};
  font-weight: ${h2.weight};
  margin: 0 0 var(--space-3);
}
p.lead { font-size: var(--text-lg); color: var(--color-text-muted); max-width: 65ch; }
p { margin: 0 0 var(--space-4); color: var(--color-text); max-width: 70ch; }
.row { display: flex; flex-wrap: wrap; gap: var(--space-3); align-items: center; margin: var(--space-6) 0; }
.btn {
  font: inherit; font-size: ${small.size}px; font-weight: 600;
  border-radius: var(--radius-md); padding: var(--space-2) var(--space-4);
  border: 1px solid transparent; cursor: pointer;
  transition: background-color var(--duration-fast) var(--ease-standard);
}
.btn-primary { background: var(--color-primary); color: var(--color-on-primary); }
.btn-primary:hover { background: var(--color-${light.primary}); filter: brightness(0.94); }
.btn-secondary { background: transparent; border-color: var(--color-border); color: var(--color-text); }
a { color: var(--color-link); }
.card {
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  padding: var(--space-6);
  box-shadow: var(--shadow-sm);
}
.grid { display: grid; gap: var(--space-4); grid-template-columns: repeat(auto-fit, minmax(16rem, 1fr)); margin: var(--space-6) 0; }
label { display: block; font-size: ${small.size}px; font-weight: 500; margin-bottom: var(--space-1); }
input[type="email"] {
  width: 100%; max-width: 24rem; font: inherit; font-size: ${body.size}px;
  background: var(--color-bg); color: var(--color-text);
  border: 1px solid var(--color-border); border-radius: var(--radius-md);
  padding: var(--space-2) var(--space-3);
}
input[type="email"]:focus-visible { outline: 2px solid var(--color-link); outline-offset: 2px; }
.alert {
  display: flex; gap: var(--space-2); align-items: flex-start;
  background: var(--color-surface); color: var(--color-text);
  border: 1px solid var(--color-border); border-left: 4px solid var(--color-info);
  border-radius: var(--radius-md); padding: var(--space-3) var(--space-4);
  font-size: ${small.size}px; margin: var(--space-4) 0;
}
.swatches { display: flex; flex-wrap: wrap; gap: var(--space-2); margin: var(--space-2) 0; }
.swatch-groups { display: grid; gap: var(--space-4); grid-template-columns: repeat(auto-fit, minmax(20rem, 1fr)); }
.swatch-label { margin: 0; font-size: ${small.size}px; font-weight: 600; color: var(--color-text); }
.swatch { width: 3.5rem; text-align: center; font-size: 11px; color: var(--color-text-muted); }
.swatch span { display: block; height: 2.5rem; border-radius: var(--radius-sm); border: 1px solid var(--color-border); }
code { font-family: var(--font-mono); font-size: 0.9em; background: var(--color-surface); padding: 0 0.25em; border-radius: var(--radius-sm); }
footer { border-top: 1px solid var(--color-border); margin-top: var(--space-8); padding-top: var(--space-4); font-size: ${small.size}px; color: var(--color-text-muted); }
</style>
</head>
<body>
<header class="nav">
  <strong>${esc(guide.basics.name)}</strong>
  <nav>
    <a href="#" aria-current="page">Home</a>
    <a href="#">Work</a>
    <a href="#">About</a>
  </nav>
</header>
<main class="wrap">
  <h1>${esc(guide.basics.name)} sample page</h1>
  <p class="lead">Every colour, font, space and radius on this page comes from the guide's tokens.</p>
  ${notes}

  <div class="row">
    <button class="btn btn-primary">Primary action</button>
    <button class="btn btn-secondary">Secondary</button>
    <a href="#">A text link</a>
  </div>

  <div class="grid">
    <div class="card"><h2>Card heading</h2><p>Body copy in the body font at the base step.</p></div>
    <div class="card"><h2>Another card</h2><p>Surface, border, radius and shadow are all tokens.</p></div>
  </div>

  <div class="card">
    <label for="email">Email address</label>
    <input id="email" type="email" placeholder="you@example.com">
  </div>

  <div class="row"><div class="alert">Informational message using the info role.</div></div>

  <h2>Semantic roles</h2>
  <div class="swatch-groups">
    <div>
      <p class="swatch-label">Light</p>
      <div class="swatches">
        ${swatches(light)}
      </div>
    </div>
    <div>
      <p class="swatch-label">Dark</p>
      <div class="swatches">
        ${swatches(dark)}
      </div>
    </div>
  </div>

  <h2>Type scale</h2>
  <p>${ELEMENT_STEPS.map((e) => `${esc(e.element)} → ${e.step}`).join(" · ")}</p>

  <footer>
    Generated by Styleguide Generator MCP${failures.length > 0 ? ` · ${failures.length} contrast pair(s) need review` : ""}.
    Toggle dark mode with <code>document.documentElement.dataset.theme = "dark"</code>.
  </footer>
</main>
</body>
</html>
`;
}
