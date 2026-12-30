export const OVERVIEW_STYLE = `
.flow { display: grid; grid-auto-columns: minmax(0, 1fr); grid-auto-flow: column; margin: 6px 0 0; padding: 0; list-style: none; }
.flow > li { display: grid; grid-template-rows: auto auto auto 240px auto; align-content: start; }
.flow > li > :not(svg) { padding-right: 18px; }
.flow > li > span { color: var(--mast-muted); font-size: 14px; }
.flow > li > strong { font-family: var(--display); font-size: 34px; font-weight: 720; letter-spacing: -0.03em; line-height: 1.15; }
.flow > li > small { min-height: 21px; color: var(--mast-muted); font-size: 14px; }
.flow > li > svg { width: 100%; height: 100%; margin-top: 12px; overflow: visible; }
.flow-bar { display: none; }
.started .band { fill: var(--band-1); }
.accepted .band { fill: var(--band-2); }
.delivered .band { fill: var(--band-3); }
.verified .band { fill: var(--accent); }
.fall { fill: var(--stop); }
.flow > li:hover .fall { fill: var(--fall-hover); }
.lost { margin-top: 18px; }
.flow > li > .lost { padding-left: 28%; }
.lost strong { color: var(--lost); font-size: 15px; font-weight: 650; }
.lost ul { display: grid; gap: 2px; margin: 6px 0 0; padding: 0; color: var(--mast-muted); font-size: 13px; list-style: none; }
.lost b { color: var(--mast-ink); font-weight: 650; font-variant-numeric: tabular-nums; }
.verified .speed { align-self: start; margin-top: -64px; }
.speed strong { color: var(--mast-ink); font-size: 15px; }
.speed svg { display: block; width: 78%; height: 8px; margin: 9px 0; }
.speed .most { fill: var(--band-1); }
.speed .half { fill: var(--accent); }
.speed p { margin: 4px 0 0; color: var(--mast-muted); font-size: 13px; }

.alerts { flex-flow: row wrap; gap: 10px 16px; align-items: center; padding: 16px 20px; }
.alerts .badge { padding: 6px 12px; white-space: normal; border-radius: 12px; }
.alerts > a { margin-left: auto; font-size: 14px; font-weight: 600; }

.figures { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); padding: 22px 0; }
.figures > div { padding: 2px 24px; }
.figures > div + div { border-left: 1px solid var(--line); }
.figures h2 { color: var(--muted); font-weight: 500; }
.figures strong { display: block; margin: 2px 0 6px; font-family: var(--display); font-size: 32px; font-weight: 720; letter-spacing: -0.03em; line-height: 1.2; }
.figures meter { margin: 4px 0 8px; }

.legend { display: flex; gap: 16px; color: var(--muted); font-size: 13px; }
.key::before { display: inline-block; width: 10px; height: 10px; margin-right: 6px; border-radius: 2px 5px 5px 5px; content: ""; }
.key.done::before { background: var(--brand); }
.key.open::before { background: var(--rest); }

.chart { display: grid; flex: 1; grid-template-rows: minmax(230px, 1fr) auto; grid-template-columns: auto minmax(0, 1fr); gap: 8px 12px; color: var(--muted); font-size: 12px; font-variant-numeric: tabular-nums; }
.scale { display: flex; flex-direction: column; justify-content: space-between; line-height: 0; text-align: right; }
.days, .dates { display: grid; grid-auto-columns: minmax(0, 1fr); grid-auto-flow: column; }
.days {
  background: linear-gradient(var(--line), var(--line)) 0 0 / 100% 1px no-repeat,
    linear-gradient(var(--line), var(--line)) 0 50% / 100% 1px no-repeat;
  border-bottom: 1px solid var(--field);
}
.dates { grid-column: 2; }
.dates span { display: flex; justify-content: center; white-space: nowrap; }
.day { position: relative; display: flex; justify-content: center; border-radius: 10px 10px 0 0; }
.day:hover { background: var(--brand-soft); }
.bar { width: 74%; max-width: 62px; height: 100%; overflow: visible; }
.bar .done, .share-bar .done { fill: var(--brand); }
.bar .open, .share-bar .open { fill: var(--rest); }
.unfinished rect { fill-opacity: 0.85; }
.unfinished .open { stroke: var(--field); stroke-dasharray: 4 3; }
.bar text { text-anchor: middle; }
.total { fill: var(--ink); font-size: 13px; font-weight: 650; }
.rate { fill: var(--on-brand); font-size: 12px; font-weight: 600; }
.tip { position: absolute; bottom: calc(100% - 32px); left: 50%; z-index: 1; display: grid; visibility: hidden; padding: 10px 14px; color: var(--page); line-height: 1.5; white-space: nowrap; background: var(--ink); border-radius: 14px 14px 14px 3px; transform: translateX(-50%); pointer-events: none; }
.day:hover .tip { visibility: visible; }
.day:nth-child(-n + 3) .tip { left: 0; transform: none; }
.day:nth-last-child(-n + 3) .tip { right: 0; left: auto; transform: none; }

.rhythm { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 8px 12px; width: 100%; max-width: 640px; margin: auto 0; padding-top: 16px; color: var(--muted); font-size: 12px; }
.rhythm svg { display: block; width: 100%; overflow: visible; }
.weekdays { display: flex; flex-direction: column; justify-content: space-around; line-height: 1; }
.hours { display: grid; grid-column: 2; grid-template-columns: repeat(4, 1fr); font-variant-numeric: tabular-nums; }
.some { fill: var(--brand); }
.some:hover { fill: var(--warn-mark); }
.some.most { fill: var(--stop); }
.none { fill: var(--rest); }

.halves { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 32px 56px; }
.halves h2 { margin-bottom: 18px; }
.shares { display: grid; gap: 18px; margin: 0; padding: 0; list-style: none; }
.shares + .small { margin-top: 18px; }
.shares li { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 5px 12px; align-items: baseline; }
.shares a { font-weight: 550; text-decoration: none; overflow-wrap: anywhere; }
.shares a::after { color: var(--muted); content: " ›"; }
.shares a:hover { text-decoration: underline; text-underline-offset: 3px; }
.shares strong { font-family: var(--display); font-size: 20px; font-weight: 700; }
.shares small, .share-bar { grid-column: 1 / -1; }
.share-bar { width: 100%; height: 12px; }
.shares em { margin-left: 8px; color: var(--bad); font-style: normal; font-weight: 600; }

@media (max-width: 860px) {
  .flow { grid-auto-flow: row; }
  .flow > li { grid-template-rows: none; grid-template-columns: minmax(0, 1fr) auto 52px; gap: 0 12px; align-items: baseline; padding: 14px 0; }
  .flow > li + li { border-top: 1px solid var(--mast-high); }
  .flow > li > strong { font-size: 24px; }
  .flow > li > small { text-align: right; }
  .flow > li > svg { display: none; }
  .flow-bar { display: block; width: 100%; height: 22px; }
  .kept { fill: var(--accent); }
  .flow > li > .lost, .flow > li > .speed { grid-column: 1 / -1; margin-top: 4px; padding-left: 0; }
  .figures { grid-template-columns: minmax(0, 1fr); padding: 6px 0; }
  .figures > div { padding: 16px 18px; }
  .figures > div + div { border-top: 1px solid var(--line); border-left: 0; }
}

@media (max-width: 640px) {
  .halves { grid-template-columns: minmax(0, 1fr); }
  .days a:nth-child(even) .total { display: none; }
  .rate { display: none; }
  .dense span:nth-last-child(even) { visibility: hidden; }
}

@media (max-width: 400px) {
  .dates span:nth-last-child(even of :not(:empty)), .dense span:not(:nth-last-child(4n + 1)) { visibility: hidden; }
}

@media (forced-colors: active) {
  .bar .done, .share-bar .done, .flow .band, .some, .some.most, .kept { fill: CanvasText; }
  .bar .open, .share-bar .open, .fall, .none { fill: GrayText; }
  .key.done::before { background: CanvasText; }
  .key.open::before { background: GrayText; }
}
`
