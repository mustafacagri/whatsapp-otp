import { ROUTE } from '../../shared/constants.ts'
import { VISUALLY_HIDDEN } from './base.ts'

/** The frame around every page, and the pieces several pages use. */
export const SHELL_STYLE = `
@font-face { font-family: "Bricolage Grotesque"; font-weight: 500 800; font-display: swap; src: url("${ROUTE.FONT.slice(1)}") format("woff2"); }

/* Everything is on one centred column; only the dark top runs to the edges. */
.mast, main, footer { --gutter: max(28px, calc((100vw - 1240px) / 2)); padding-inline: var(--gutter); }

.mast, .door { color: var(--mast-ink); background: var(--mast) radial-gradient(var(--mast-high) 1.5px, transparent 1.6px) 0 0 / 22px 22px; }
.mast { display: grid; gap: 28px; padding-block: 18px 40px; }
.mast .notice { margin: -18px calc(-1 * var(--gutter)) -8px; padding: 7px; color: var(--accent); font-size: 13px; text-align: center; background: var(--mast-high); border-radius: 0; }
.mast :focus-visible, .door .tools :focus-visible { outline-color: var(--accent); }
.mast .sheet :focus-visible, .door .sheet :focus-visible { outline-color: var(--brand); }
.mast a { text-decoration: none; }
.mast > * { min-width: 0; }

.skip { position: absolute; top: 12px; left: 12px; z-index: 5; padding: 10px 18px; color: var(--page); font-weight: 600; background: var(--ink); border-radius: 99px; }
.skip:not(:focus) { ${VISUALLY_HIDDEN} }
header:focus { outline: none; }

.top { display: flex; flex-wrap: wrap; gap: 12px 28px; align-items: center; }
.brand { display: flex; gap: 10px; align-items: center; font-family: var(--display); font-size: 18px; font-weight: 700; letter-spacing: -0.02em; }
.mast .logo-bubble { fill: var(--accent); }
.mast .logo-check { stroke: var(--mast); }
.sections { display: flex; gap: 4px; }
.sections a { display: flex; gap: 8px; align-items: center; padding: 8px 14px; color: var(--mast-muted); font-size: 14px; font-weight: 550; border-radius: 99px; }
.sections a:hover { color: var(--mast-ink); }
.sections a[aria-current] { color: var(--mast-ink); background: var(--mast-high); }
.tools, .controls { display: flex; gap: 10px; align-items: center; margin-left: auto; }
.status .badge { padding: 6px 12px; }
.status .good { color: var(--accent); background: var(--mast-high); }
.icon { flex: none; width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }

header { display: flex; flex-wrap: wrap; gap: 20px; align-items: end; justify-content: space-between; }
h1 { font-size: clamp(30px, 4.4vw, 46px); font-weight: 720; letter-spacing: -0.035em; }
h1 .badge { vertical-align: middle; }
.share { color: var(--accent); font-size: clamp(72px, 10vw, 124px); font-weight: 780; letter-spacing: -0.06em; line-height: 0.86; margin-right: 0.08em; }
header p { margin: 12px 0 0; color: var(--mast-muted); font-size: 16px; }
.better, .worse { font-weight: 600; }
.better { color: var(--accent); }
.worse { color: var(--lost); }
.better::after { content: " ▲"; }
.worse::after { content: " ▼"; }
header p > span::before { margin-right: 5px; color: var(--mast-muted); content: "·"; }
.back { display: flex; gap: 4px; align-items: center; width: fit-content; margin: 0 0 10px -4px; color: var(--mast-muted); font-size: 14px; }
.back:hover { color: var(--mast-ink); }
.round { display: grid; place-items: center; width: 42px; height: 42px; background: var(--mast-high); border-radius: 50%; }
.to-light { display: var(--to-light); }
.to-dark { display: var(--to-dark); }
.round:hover { background: var(--mast-hover); filter: none; }

.menu { position: relative; }
.menu > summary { display: flex; gap: 8px; align-items: center; min-height: 42px; margin: 0; padding: 0 14px; color: var(--mast-ink); font-size: 14px; font-weight: 600; white-space: nowrap; list-style: none; background: var(--mast-high); border-radius: 99px; cursor: pointer; }
.menu > summary::-webkit-details-marker { display: none; }
.menu > summary:hover, .menu[open] > summary { background: var(--mast-hover); }
/* A click anywhere else is a click on the summary, which closes the menu without a script. */
.menu[open] > summary::before { position: fixed; inset: 0; z-index: 2; content: ""; cursor: default; }
.sheet { position: absolute; top: calc(100% + 8px); right: 0; z-index: 3; display: grid; gap: 14px; min-width: 190px; padding: 14px; color: var(--ink); background: var(--surface); border-radius: 22px 4px 22px 22px; box-shadow: 0 18px 50px rgb(var(--shade) / 35%); }
.controls .sheet { width: 330px; }
.sheet nav { display: grid; gap: 2px; }
.sheet nav a { padding: 8px 12px; font-size: 14px; text-decoration: none; border-radius: 10px; }
.sheet nav a:hover { background: var(--sunken); }
.sheet nav a[aria-current] { color: var(--on-brand); font-weight: 650; background: var(--brand); }
.sheet .years { display: flex; flex-wrap: wrap; gap: 6px; padding-top: 14px; border-top: 1px solid var(--line); }
.sheet .years a { box-shadow: inset 0 0 0 1px var(--line); font-variant-numeric: tabular-nums; }
.sheet form { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; padding-top: 14px; border-top: 1px solid var(--line); }
.sheet form .field > * { min-width: 0; width: 100%; padding: 6px 8px; font-size: 13px; }
.sheet form button { grid-column: 1 / -1; }

main { display: grid; gap: 20px; margin-top: 20px; }
main > * { min-width: 0; }
footer { padding-block: 22px 40px; color: var(--muted); font-size: 13px; }

.grid { display: grid; grid-template-columns: minmax(0, 3fr) minmax(0, 2fr); gap: 20px; }
.card { display: flex; flex-direction: column; }
.head { display: flex; flex-wrap: wrap; gap: 6px 16px; align-items: baseline; justify-content: space-between; margin-bottom: 18px; }
.head h2, .halves h2 { font-family: var(--display); font-size: 20px; font-weight: 680; letter-spacing: -0.02em; }
.head > a { color: var(--brand); font-size: 14px; font-weight: 600; }
small { color: var(--muted); font-size: 13px; }

meter { display: block; width: 100%; height: 10px; background: var(--sunken); border: 0; border-radius: 5px; appearance: none; }
meter::-webkit-meter-bar { height: 10px; background: var(--sunken); border: 0; border-radius: 5px; }
meter::-webkit-meter-optimum-value { background: var(--brand); border-radius: 5px; }
meter::-moz-meter-bar { background: var(--brand); border-radius: 5px; }
.warning::-webkit-meter-optimum-value { background: var(--warn-mark); }
.warning::-moz-meter-bar { background: var(--warn-mark); }

code { padding: 1px 6px; font: 0.92em var(--mono); overflow-wrap: anywhere; background: var(--sunken); border-radius: 6px; }

.facts { display: grid; grid-template-columns: auto minmax(0, 1fr); margin: -10px 0; }
.facts dt, .facts dd { margin: 0; padding: 10px 0; border-bottom: 1px solid var(--line); }
.facts dt { padding-right: 20px; color: var(--muted); font-size: 14px; }
.facts dd { font-variant-numeric: tabular-nums; text-align: right; overflow-wrap: anywhere; }
.facts > :nth-last-child(-n + 2) { border-bottom: 0; }

.empty { display: grid; gap: 4px; margin: auto; padding: 40px 0; color: var(--muted); font-size: 14px; text-align: center; }
.empty strong { color: var(--ink); font-size: 16px; font-weight: 600; }

details:not(.menu) { margin-top: 14px; }
summary { width: fit-content; padding: 6px 0; color: var(--muted); font-size: 13px; cursor: pointer; }
.scroll { overflow-x: auto; }

@media (min-width: 1021px) {
  main > .card > .facts { grid-template-columns: auto minmax(0, 1fr) auto minmax(0, 1fr); }
  main > .card > .facts dt:nth-of-type(even) { padding-left: 56px; }
  main > .card > .facts > dt:nth-of-type(odd):nth-last-child(4), main > .card > .facts > dt:nth-of-type(odd):nth-last-child(4) + dd { border-bottom: 0; }
}

@media (max-width: 1240px) { .sections { order: 1; width: 100%; } }

@media (max-width: 1020px) {
  .grid { grid-template-columns: minmax(0, 1fr); }
}

@media (max-width: 640px) {
  .mast, main, footer { --gutter: 16px; }
  .mast { gap: 22px; padding-bottom: 26px; }
  .top { gap: 12px; }
  .top .brand { gap: 0; }
  .top .brand span { ${VISUALLY_HIDDEN} }
  .sections { display: grid; grid-template-columns: 1fr 1fr; }
  .sections a { justify-content: center; padding: 9px 12px; white-space: nowrap; }
  .tools { flex-wrap: wrap; justify-content: flex-end; gap: 6px; }
  .status .badge { white-space: normal; }
  .tools .menu > summary > .icon:last-child { display: none; }
  .sections .icon { display: none; }
  .menu > summary { padding: 0 12px; }
  .controls { width: 100%; }
  .controls .sheet { right: auto; left: 0; width: min(330px, calc(100vw - 32px)); }
  main, .grid { gap: 14px; }
  .card { padding: 18px; }
}

@media (max-width: 359px) {
  .mast .tools { flex: 1; }
  .tools .status { order: 1; flex-basis: 100%; text-align: right; }
}

@media (forced-colors: active) {
  .badge, .sections a[aria-current], .sheet nav a[aria-current], .pages a[aria-current], .sizes a[aria-current], .menu > summary, .sheet { border: 1px solid; }
}
`
