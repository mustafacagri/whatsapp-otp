/** Only for those who listen to the page. */
export const VISUALLY_HIDDEN = 'position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%);'

/** For readers who chose dark, and for those whose device did. */
const DARK_COLOURS = `
  --to-light: grid;
  --to-dark: none;
  --page: #0b1210;
  --surface: #141d1a;
  --sunken: #1b2623;
  --ink: #e6f0ea;
  --muted: #9bb0a7;
  --line: #26332f;
  --field: #647870;
  --brand: #4cc9a4;
  --on-brand: #06130e;
  --rest: #3b4d46;
  --read: #64b7f5;
  --good: #74dc98;
  --good-soft: #15321f;
  --warn: #ffbd7a;
  --warn-soft: #3a2712;
  --bad: #ff9c8a;
  --bad-soft: #3d1c16;
  --brand-soft: #16352c;
  --mast: #0f2a23;
  --mast-high: #1b3f35;
  --mast-hover: #2a5f51;
  --mast-ink: #eaf5ee;
  --mast-muted: #a5c4b7;
  --band-1: #2a5f51;
  --band-2: #37796a;
  --band-3: #4f9985;
  --accent: #c4f26a;
  --lost: #ff8f6b;
  --fall-hover: #ffb199;
  --stop: #ff8f6b;
`

/** Colours and shapes that every page of the package shares. */
export const BASE_STYLE = `
:root {
  color-scheme: light dark;
  --to-light: none;
  --to-dark: grid;
  --shade: 4 20 15;
  --page: #e9efe9;
  --surface: #ffffff;
  --sunken: #f1f5f1;
  --ink: #10231d;
  --muted: #536660;
  --line: #dbe4dd;
  --field: #82938c;
  --brand: #0b7259;
  --on-brand: #ffffff;
  --rest: #c6d3ca;
  --read: #1277c4;
  --good: #0b6b37;
  --good-soft: #dcf3e2;
  --warn: #8a4b00;
  --warn-soft: #ffe9cc;
  --warn-mark: #f08a3c;
  --bad: #b02a1c;
  --bad-soft: #fde3dd;
  --brand-soft: #dbf0e6;
  --mast: #d5ecdd;
  --mast-high: #bddfca;
  --mast-hover: #a5d0b6;
  --mast-ink: #0c2a21;
  --mast-muted: #3a584c;
  --band-1: #9ccab5;
  --band-2: #6db096;
  --band-3: #3f9176;
  --accent: #0a5f4a;
  --lost: #9f2e16;
  --fall-hover: #c94a24;
  --stop: #e2603a;
  --sans: system-ui, -apple-system, "Segoe UI", sans-serif;
  --mono: ui-monospace, "SF Mono", Menlo, Consolas, monospace;
  --display: "Bricolage Grotesque", var(--sans);
  /* The shape of a message: one corner points to who sent it. */
  --bubble: 4px 22px 22px 22px;
}

:root[data-theme=light] { color-scheme: light; }
:root[data-theme=dark] { color-scheme: dark; ${DARK_COLOURS} }

@media (prefers-color-scheme: dark) {
  :root:not([data-theme=light]) { ${DARK_COLOURS} }
}

* { box-sizing: border-box; }

body {
  margin: 0;
  background: var(--page);
  color: var(--ink);
  font: 15px/1.5 var(--sans);
}

h1 { margin: 0; font-family: var(--display); font-size: 22px; letter-spacing: -0.02em; line-height: 1.15; }
h2 { margin: 0; font-size: 14px; font-weight: 600; }
a { color: inherit; }
:focus-visible { outline: 2px solid var(--brand); outline-offset: 2px; }
.hidden { ${VISUALLY_HIDDEN} }

.logo { display: block; flex: none; width: 32px; height: 32px; }
.logo-bubble { fill: var(--brand); }
.logo-check { fill: none; stroke: var(--on-brand); stroke-width: 3; stroke-linecap: round; stroke-linejoin: round; }

.card { min-width: 0; padding: 24px; background: var(--surface); border-radius: var(--bubble); }

.small { margin: 0; color: var(--muted); font-size: 13px; }

input:where(:not([type=checkbox])), select, button {
  min-height: 40px;
  padding: 7px 14px;
  color: inherit;
  font: inherit;
  background: var(--surface);
  border: 1px solid var(--field);
  border-radius: 12px;
}

input:hover, select:hover { border-color: var(--ink); }
button { color: var(--on-brand); font-weight: 600; background: var(--brand); border-color: var(--brand); cursor: pointer; }
button:hover { filter: brightness(1.08); }

.badge { display: inline-flex; gap: 6px; align-items: center; padding: 2px 10px; font: 600 13px/1.5 var(--sans); letter-spacing: 0; white-space: nowrap; border-radius: 99px; }
.good { color: var(--good); background: var(--good-soft); }
:is(.badge, .dot).warning { color: var(--warn); background: var(--warn-soft); }
.bad { color: var(--bad); background: var(--bad-soft); }
.plain { color: var(--muted); background: var(--sunken); }

.notice { margin: 0; padding: 10px 14px; color: var(--warn); font-weight: 600; background: var(--warn-soft); border-radius: 12px; }
`
