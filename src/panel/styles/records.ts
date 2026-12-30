import { VISUALLY_HIDDEN } from './base.ts'

/** The list, one verification, and the health page. */
export const RECORDS_STYLE = `
table { width: 100%; border-collapse: collapse; }
th, td { padding: 9px 16px 9px 0; text-align: left; vertical-align: middle; border-bottom: 1px solid var(--line); }
th { color: var(--muted); font-size: 13px; font-weight: 500; white-space: nowrap; }
td { font-variant-numeric: tabular-nums; }
tbody:last-child tr:last-child > * { border-bottom: 0; }
.records { table-layout: fixed; }
.records [data-column=person] { width: 17%; }
.records [data-column=journey] { width: 44%; }
.records [data-column=took] { width: 90px; }
.records [data-column=time] { width: 100px; }
.records [data-column=purpose] { overflow-wrap: anywhere; }
.records .date th { padding: 20px 12px 8px; color: var(--ink); font-size: 14px; font-weight: 650; }
.records .date:hover { background: none; }
.records tbody tr { position: relative; }
.records tbody tr:hover { background: var(--sunken); }
.records td:first-child, .records th:first-child { padding-left: 12px; }
.records small { display: block; margin-top: 2px; overflow-wrap: anywhere; }
.records small:empty { display: none; }
.records [data-column=person] a { font-weight: 650; text-decoration: none; }
/* The whole row leads to the verification. */
.records [data-column=person] a::after { position: absolute; inset: 0; content: ""; }
.records [data-column=person] a:focus-visible { outline: 0; }
.records tr:has(a:focus-visible) { outline: 2px solid var(--brand); outline-offset: -2px; }
.records [data-column=took], .records [data-column=time] { text-align: right; white-space: nowrap; }
.records td[data-column=time] { color: var(--muted); }

.list { gap: 18px; padding: 0 24px 22px; }
.tabs { display: flex; gap: 4px; margin: 0 -24px; padding: 0 14px; overflow-x: auto; border-bottom: 1px solid var(--line); }
.tabs a { display: flex; gap: 8px; align-items: center; padding: 15px 10px 13px; color: var(--muted); font-size: 14px; text-decoration: none; white-space: nowrap; border-bottom: 2px solid transparent; }
.tabs a:hover { color: var(--ink); }
.tabs a[aria-current] { color: var(--ink); font-weight: 600; border-color: var(--brand); }
.tabs span { padding: 1px 8px; font-size: 12px; font-weight: 600; font-variant-numeric: tabular-nums; background: var(--sunken); border-radius: 99px; }
.tabs a[aria-current] span { color: var(--brand); background: var(--brand-soft); }

form { display: flex; flex-wrap: wrap; gap: 12px; align-items: end; }
:is(.list, .settings-form) button:not(.primary) { color: var(--ink); background: var(--surface); border-color: var(--field); }
:is(.list, .settings-form) button:not(.primary):hover { background: var(--sunken); filter: none; }
form input:not([type=checkbox]), form select, form button { height: 38px; min-height: 0; }
.field { display: grid; gap: 4px; min-width: 0; color: var(--muted); font-size: 13px; }
.field > * { min-width: 130px; max-width: 100%; color: var(--ink); font-size: 15px; }
.field.main { flex: 0 1 280px; }
.field.main > * { width: 100%; }
.chosen { display: flex; gap: 12px; align-items: center; height: 38px; margin: 0; }
.chosen b { overflow: hidden; text-overflow: ellipsis; }
.chosen a { flex: none; font-size: 13px; }
.check { display: flex; gap: 8px; align-items: center; height: 38px; font-size: 14px; }
.check input { width: 18px; height: 18px; accent-color: var(--brand); }
.quiet { align-self: center; padding-top: 18px; color: var(--muted); font-size: 14px; }
.pagination { display: flex; flex-wrap: wrap; gap: 12px 24px; justify-content: space-between; align-items: center; padding-top: 18px; color: var(--muted); font-size: 14px; font-variant-numeric: tabular-nums; border-top: 1px solid var(--line); }
.pages, .sizes { display: flex; flex-wrap: wrap; gap: 4px; align-items: center; }
.sizes { justify-content: flex-end; }
.pages a, .step, .sizes a { display: grid; place-items: center; min-width: 36px; height: 36px; padding: 0 8px; color: var(--ink); text-decoration: none; border-radius: 9px; }
.pages a:hover, .sizes a:hover { background: var(--sunken); }
.pages a[aria-current] { color: var(--on-brand); font-weight: 650; background: var(--brand); }
.sizes a[aria-current] { font-weight: 650; background: var(--sunken); }
.sizes span { margin-right: 6px; }
span.step { color: var(--field); opacity: 0.6; }

.above { display: flex; flex-wrap: wrap; gap: 8px 20px; align-items: center; color: var(--muted); font-size: 14px; font-variant-numeric: tabular-nums; }
.short-pager { display: flex; gap: 4px; align-items: center; margin-left: auto; }
.held { margin: 0; }
.jump { gap: 8px; align-items: center; }
.jump label { display: flex; gap: 8px; align-items: center; }
.jump input { width: 74px; }

.chat { display: grid; gap: 14px; margin: 0 0 14px; padding: 22px; list-style: none; background: var(--sunken) radial-gradient(var(--line) 1.5px, transparent 1.6px) 0 0 / 18px 18px; border-radius: 16px; }
.chat li { display: grid; gap: 2px; width: fit-content; max-width: min(400px, 88%); padding: 12px 16px; background: var(--surface); box-shadow: 0 1px 2px rgb(var(--shade) / 12%); }
.chat p { margin: 0; }
.chat time { color: var(--muted); font-size: 12px; font-variant-numeric: tabular-nums; }
.chat .app { justify-self: end; background: var(--brand-soft); border-radius: 18px 4px 18px 18px; }
.app time { justify-self: end; }
.person { justify-self: start; font-weight: 600; border-radius: 4px 18px 18px 18px; }
.person time { font-weight: 400; }
.chat .event { justify-self: center; justify-items: center; padding: 6px 14px; color: var(--muted); font-size: 13px; text-align: center; border-radius: 99px; }
.code { font-family: var(--display); font-size: 30px; font-weight: 720; letter-spacing: 0.04em; line-height: 1.3; }
.receipt { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.ticks { display: inline-flex; }
.ticks.read { color: var(--read); }
.way { display: flex; gap: 20px; align-items: center; }
.track { flex: none; fill: none; stroke-width: 2.5; stroke-linecap: round; }
.track path.done { stroke: var(--brand); }
.track path.ahead { stroke: var(--line); }
.track circle.done { fill: var(--brand); }
.track circle.ahead { fill: var(--rest); }
.track circle.next { fill: var(--surface); stroke: var(--brand); }
.track circle.unsure { fill: var(--surface); stroke: var(--field); stroke-dasharray: 2.5 3; }
.track .stop { stroke: var(--stop); stroke-width: 3; }

.journey { display: grid; grid-auto-columns: minmax(0, 1fr); grid-auto-flow: column; margin: 4px 0 0; padding: 0; list-style: none; }
.journey li { position: relative; display: grid; gap: 2px; align-content: start; padding: 38px 16px 0 0; }
.journey li::before { position: absolute; top: 11px; left: 0; width: 100%; height: 4px; background: var(--mast-high); content: ""; }
.journey li:last-child::before { display: none; }
.journey li:has(+ .done)::before { background: var(--accent); }
.journey li::after { position: absolute; top: 0; left: 0; display: grid; place-items: center; width: 26px; height: 26px; color: var(--mast); font-size: 14px; font-weight: 800; line-height: 1; background: var(--mast-high); border-radius: 50%; content: ""; }
.journey .done::after { background: var(--accent); content: "✓"; }
.journey .stop::after { background: var(--lost); content: "✕"; }
.journey .next::after { background: var(--mast); box-shadow: inset 0 0 0 3px var(--accent); }
.journey .unsure::after { color: var(--mast-muted); content: "?"; }
.journey strong { font-size: 15px; font-weight: 650; }
.journey span { color: var(--mast-muted); font-size: 13px; font-variant-numeric: tabular-nums; }
.journey .stop span { color: var(--lost); }
.journey .ahead strong { color: var(--mast-muted); }

.record { display: grid; grid-template-columns: minmax(0, 5fr) minmax(0, 7fr); gap: 20px; align-items: start; }
.record > div { display: grid; gap: 20px; min-width: 0; }

.checks { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 20px; }
.check-card { flex-direction: row; gap: 16px; }
.dot { display: grid; flex: none; place-items: center; font-weight: 700; border-radius: 50%; width: 40px; height: 40px; font-size: 17px; }
.check-card h2 { color: var(--muted); font-weight: 500; }
.check-card strong { font-family: var(--display); font-size: 22px; font-weight: 700; letter-spacing: -0.02em; }
.check-card p { margin: 4px 0 0; color: var(--muted); font-size: 13px; }
.problems { margin: 0; padding: 0; list-style: none; }
.problems li { display: flex; flex-wrap: wrap; gap: 6px 20px; justify-content: space-between; padding: 16px 0; border-bottom: 1px solid var(--line); }
.problems li:first-child { padding-top: 0; }
.problems li:last-child { padding-bottom: 0; border: 0; }
.problems li > div { flex: 1 1 320px; }
.problems .badge { white-space: normal; border-radius: 9px; }
.problems p { margin: 8px 0 0; }
.problems small { padding-top: 3px; overflow-wrap: anywhere; }

@media (max-width: 860px) {
  .checks { grid-template-columns: minmax(0, 1fr); gap: 14px; }
  .record { grid-template-columns: minmax(0, 1fr); }
}

/* By the room the table has, which a page of two columns halves. */
.card:has(> .records) { container-type: inline-size; }
@container (max-width: 720px) {
  .records thead { ${VISUALLY_HIDDEN} }
  .records, .records tbody { display: block; }
  .records tr { display: grid; grid-template-columns: 1fr 1fr; gap: 8px 12px; align-items: start; padding: 14px 0; border-bottom: 1px solid var(--line); }
  .records td, .records td:first-child { padding: 0; border: 0; }
  .records td[data-column=journey] { grid-column: 1 / -1; order: 1; }
  .records [data-column=purpose] { text-align: right; }
  .records .date { display: block; padding: 18px 0 4px; border: 0; }
  .records .date th { padding: 0; border: 0; }
  .records [data-column] { width: auto; }
  .records [data-column=took], .records [data-column=time] { order: 2; }
  .records [data-column=took] { text-align: left; }
  .records td small { font-size: 12px; }
}

@media (max-width: 640px) {
  .field.main { flex: 1 1 100%; }
  .field:not(.main) { flex: 1 1 130px; }
  .quiet { padding-top: 0; }
  .tabs { padding-right: 36px; mask-image: linear-gradient(to left, transparent, #000 36px); }
  .journey { grid-auto-flow: row; gap: 18px; }
  .journey li { padding: 2px 0 0 40px; }
  .journey li::before { top: 13px; left: 11px; width: 4px; height: calc(100% + 18px); }
}

@media (forced-colors: active) {
  .track circle.done { fill: CanvasText; }
}
`
