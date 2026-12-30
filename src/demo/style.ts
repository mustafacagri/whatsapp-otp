import { BASE_STYLE } from '../panel/styles/base.ts'
import { FIELD } from './session.ts'

const DEMO_STYLE = `
body { display: grid; gap: 24px; min-height: 100vh; padding: 24px 16px 48px; align-content: start; justify-items: center; }
.top { display: flex; flex-wrap: wrap; gap: 12px 24px; align-items: center; justify-content: space-between; width: 100%; max-width: 940px; }
.top .notice { flex: 1 1 280px; }
.open-panel { padding: 9px 16px; color: var(--on-brand); font-weight: 600; text-decoration: none; background: var(--brand); border-radius: 9px; }

main { display: grid; grid-template-columns: minmax(0, 1fr) 300px; gap: 24px; width: 100%; max-width: 940px; }
.site { display: grid; gap: 20px; align-content: start; }
.browser { padding: 0; overflow: hidden; }
.bar { display: flex; gap: 8px; align-items: center; padding: 12px 18px; color: var(--muted); font-size: 13px; background: var(--sunken); border-bottom: 1px solid var(--line); }
.bar .logo { width: 20px; height: 20px; }
.screen { display: grid; gap: 16px; padding: 32px; }
.screen h1 { font-size: 26px; }
.screen form { display: grid; gap: 14px; margin: 0; }
.screen label { display: grid; gap: 6px; color: var(--muted); font-size: 13px; }
.screen input { width: 100%; padding: 12px 14px; color: var(--ink); font-size: 18px; }
.screen input[name="${FIELD.CODE}"] { font-size: 28px; font-weight: 600; letter-spacing: 0.4em; }
.screen button { padding: 12px; font-size: 16px; }
.others { display: flex; flex-wrap: wrap; gap: 8px; }
.others button { padding: 6px 14px; color: var(--ink); font-size: 14px; background: none; border-color: var(--line); }
.screen p { margin: 0; }
.alert { padding: 10px 14px; border-radius: 9px; }
.proven { font-size: 24px; font-weight: 650; }

.call h2 { margin-bottom: 10px; }
pre { margin: 0; overflow-x: auto; font: 13px/1.6 var(--mono); }
pre + pre { margin-top: 8px; padding-top: 8px; color: var(--muted); border-top: 1px solid var(--line); }

.muted { color: var(--muted); }
.device { --bezel: #10231d; justify-self: center; width: 280px; height: 540px; padding: 12px; background: var(--bezel); border: 1px solid var(--line); border-radius: 42px; }
.display { display: flex; flex-direction: column; height: 100%; padding: 0 0 14px; overflow: hidden; background: var(--page); border-radius: 32px; }
.sender { display: flex; gap: 10px; align-items: center; padding: 26px 18px 14px; font-size: 14px; font-weight: 600; background: var(--surface); border-bottom: 1px solid var(--line); }
.sender .logo { width: 26px; height: 26px; }
.display .empty { margin: auto; color: var(--muted); font-size: 14px; text-align: center; }
.message { margin: 14px; padding: 12px 14px; background: var(--surface); border: 1px solid var(--line); border-radius: 4px 14px 14px 14px; box-shadow: 0 1px 2px rgb(var(--shade) / 12%); }
.message p { margin: 0; font-size: 14px; }
.copy { margin-top: 10px; padding-top: 10px; color: var(--brand); font-size: 14px; font-weight: 600; text-align: center; border-top: 1px solid var(--line); }

@media (max-width: 760px) {
  main { grid-template-columns: minmax(0, 1fr); }
  .site { display: contents; }
  .device { order: 1; height: 260px; }
  .call { order: 2; }
  pre { white-space: pre-wrap; overflow-wrap: anywhere; }
}

@media (prefers-reduced-motion: no-preference) {
  .message { animation: arrive 0.45s ease-out; }
  @keyframes arrive { from { opacity: 0; transform: translateY(24px) scale(0.96); } }
}
`

export const DEMO_SITE_STYLE = `${BASE_STYLE}${DEMO_STYLE}`
