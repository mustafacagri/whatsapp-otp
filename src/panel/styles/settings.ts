/** The settings and the sign-in page. */
export const SETTINGS_STYLE = `
.mast .primary, .mast .halt { min-height: 42px; border: 0; border-radius: 99px; }
.mast .primary { color: var(--mast); background: var(--accent); }
.mast .halt { display: flex; gap: 8px; align-items: center; color: var(--lost); background: var(--mast-high); }
.mast .halt:hover { background: var(--mast-hover); filter: none; }
.mast button.round { padding: 0; color: var(--mast-ink); border: 0; }

.settings-form { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 20px; align-items: start; }
.settings { display: grid; margin: -12px 0; }
.setting { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 200px); gap: 6px 20px; padding: 14px 0; border-bottom: 1px solid var(--line); }
.setting:last-child { border-bottom: 0; }
.setting label { display: block; font-weight: 600; }
.setting small { display: block; margin-top: 2px; overflow-wrap: anywhere; }
.setting input { width: 100%; font-variant-numeric: tabular-nums; }
.setting input[readonly] { background: var(--sunken); border-color: transparent; }
.setting .changed { color: var(--brand); }
input[aria-invalid=true] { border-color: var(--bad); box-shadow: 0 0 0 1px var(--bad); }
.wrong { margin: 0; color: var(--bad); font-size: 13px; font-weight: 600; }
.save { display: flex; flex-wrap: wrap; grid-column: 1 / -1; gap: 12px; align-items: center; }
.damaged { margin: 0; padding: 12px 18px; color: var(--bad); font-weight: 600; background: var(--bad-soft); border-radius: var(--bubble); }
.saved { display: flex; gap: 8px; align-items: center; margin: 0; padding: 12px 18px; color: var(--good); font-weight: 600; background: var(--good-soft); border-radius: var(--bubble); }
.apart { margin-top: 24px; }

.door { display: grid; grid-template-rows: auto 1fr; min-height: 100vh; padding: 18px 16px 12vh; }
.door main { place-self: center; gap: 18px; width: min(400px, 100%); margin: 0; padding: 32px; color: var(--ink); }
.door .brand { margin: 0; }
.door h1 { font-size: 34px; }
.door form { display: grid; gap: 14px; }
.door form input, .door form button { width: 100%; height: 46px; }

@media (max-width: 1020px) { .settings-form { grid-template-columns: minmax(0, 1fr); } }

@media (max-width: 640px) {
  .settings-form { gap: 14px; }
  .setting { grid-template-columns: minmax(0, 1fr); }
}
`
