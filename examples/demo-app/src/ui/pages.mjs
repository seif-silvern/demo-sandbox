// Server-rendered pages of the admin console, written as plain template strings: the HTML in this
// file is the HTML the browser receives. The layout (sidebar and top bar) is shared by all pages.
// Each page fills the content area, and app.js attaches the behaviour that matches the page's
// data-page attribute.

const ICONS = {
  dashboard: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="1.5" y="1.5" width="5.5" height="5.5" rx="1"/><rect x="9" y="1.5" width="5.5" height="5.5" rx="1"/><rect x="1.5" y="9" width="5.5" height="5.5" rx="1"/><rect x="9" y="9" width="5.5" height="5.5" rx="1"/></svg>',
  customers: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="6" cy="5.5" r="2.5"/><path d="M1.5 13.5c0-2.2 2-4 4.5-4s4.5 1.8 4.5 4"/><path d="M11 9.8c2 .3 3.5 1.9 3.5 3.7"/><circle cx="11" cy="5" r="2"/></svg>',
  ops: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M1.5 13.5h13"/><path d="M2.5 10.5l3-3 2.5 2 4.5-5"/><path d="M10 4.5h2.5V7"/></svg>',
};
const FAVICON = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='7' fill='%23CC785C'/%3E%3Ctext x='16' y='22' font-family='system-ui' font-size='16' font-weight='700' fill='white' text-anchor='middle'%3EA%3C/text%3E%3C/svg%3E";

function layout({ title, page, active, body, customerId = '', crumb = '' }) {
  const nav = (href, label, key) =>
    `<a href="${href}" class="${active === key ? 'active' : ''}">${ICONS[key] ?? ''}${label}</a>`;
  return `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} | Acme Bank Admin</title>
<link rel="icon" href="${FAVICON}">
<link rel="stylesheet" href="/assets/app.css">
</head>
<body data-page="${page}" data-customer-id="${customerId}">
<aside>
  <div class="brand"><div class="mark">A</div><div><span class="name">Acme Bank Admin</span><span class="sub">payment operations, EMEA</span></div></div>
  <nav>
    <div class="section">Overview</div>
    ${nav('/', 'Dashboard', 'dashboard')}
    ${nav('/customers', 'Customers', 'customers')}
    <div class="section">Operations</div>
    ${nav('/ops', 'Latency', 'ops')}
  </nav>
  <div class="side-foot">orders service: stub<br><span class="env-pill">demo environment</span></div>
</aside>
<div class="main">
  <div class="topbar">
    <h1>${title}${crumb ? ` <span class="crumb">| ${crumb}</span>` : ''}</h1>
    <div class="spacer"></div>
    <label>Role <select id="role"><option>support</option><option>admin</option><option>viewer</option></select></label>
    <div class="who"><div class="avatar">SA</div>S. Anders</div>
  </div>
  <div class="content">${body}</div>
</div>
<script src="/assets/app.js"></script>
</body></html>`;
}

export function dashboardPage() {
  return layout({
    title: 'Dashboard', page: 'dashboard', active: 'dashboard',
    body: `
<div class="kpis">
  <div class="kpi"><div class="label">Customers</div><div class="value" id="kpi-customers">-</div></div>
  <div class="kpi"><div class="label">Orders</div><div class="value" id="kpi-orders">-</div></div>
  <div class="kpi"><div class="label">Open (pending + paid)</div><div class="value" id="kpi-open">-</div></div>
  <div class="kpi"><div class="label">Refunded</div><div class="value" id="kpi-refunded">-</div><div class="delta">across all accounts</div></div>
</div>
<div class="card">
  <div class="card-head"><h2>Recent orders</h2><span class="hint">latest across every account</span></div>
  <div id="recent"><div class="empty">Loading...</div></div>
</div>`,
  });
}

export function customersPage() {
  return layout({
    title: 'Customers', page: 'customers', active: 'customers',
    body: `
<div class="toolbar"><input type="search" id="q" placeholder="Search customers..." autocomplete="off"></div>
<div class="card"><div id="list"><div class="empty">Loading...</div></div></div>
<p class="muted small">Open a customer to see their orders. Support agents answer access requests from here. The CSV export is added by <code>plan/order-export.md</code>.</p>`,
  });
}

export function customerPage(customer) {
  return layout({
    title: customer.name, page: 'customer', active: 'customers', customerId: customer.id, crumb: customer.id,
    body: `
<div class="toolbar">
  <button id="load" class="primary">Load orders</button>
  <button id="export">Export CSV</button>
  <span id="elapsed"></span>
  <span class="muted small">this time is the latency of the orders route; the ops alert is about its p95</span>
</div>
<div class="card"><div id="out"><div class="empty">Load the orders to begin.</div></div></div>`,
  });
}

export function opsPage() {
  return layout({
    title: 'Latency', page: 'ops', active: 'ops', crumb: 'orders route',
    body: `
<div class="kpis">
  <div class="kpi"><div class="label">p95 (recent)</div><div class="value" id="kpi-p95">-</div></div>
  <div class="kpi"><div class="label">requests</div><div class="value" id="kpi-count">-</div></div>
  <div class="kpi"><div class="label">last</div><div class="value" id="kpi-last">-</div></div>
</div>
<div class="card">
  <div class="card-head"><h2>Request latency: orders route</h2><span class="hint">auto-refreshes every 3 s</span></div>
  <div class="chart-wrap" id="chart"><div class="empty">No traffic yet. Browse the app or run <code>npm run traffic</code>.</div></div>
  <div class="legend" id="chart-legend" hidden>
    <span class="key"><span class="dot" style="background:#2a78d6"></span>request</span>
    <span class="key"><span class="dot" style="background:#d03b3b"></span>over 500 ms</span>
    <span class="key"><span style="border-top:2px dashed #54524c;width:16px;display:inline-block"></span>p95</span>
  </div>
  <details class="tbl" id="tbl-wrap" hidden><summary>View as table</summary><div id="tbl"></div></details>
</div>
<p class="muted small">Each point is one request this server answered. The detector reads the same series: <code>npm run app:metrics</code> writes it as a CSV for <code>bands.mjs</code>.</p>`,
  });
}
