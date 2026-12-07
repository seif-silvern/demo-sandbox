// Client script of the admin console. It is plain JavaScript on purpose: there is nothing to
// install and no build step, so the code you read is the code the browser runs.
const $ = (id) => document.getElementById(id);
const eur = (n) => n.toLocaleString('en-IE', { style: 'currency', currency: 'EUR' });
const badge = (s) => `<span class="badge ${s}">${s}</span>`;
const role = () => ($('role') ? $('role').value : 'support');

const skeleton = (cols, rows = 5) =>
  `<table><tbody>${Array.from({ length: rows }, () =>
    `<tr class="skel">${Array.from({ length: cols }, () => '<td><span></span></td>').join('')}</tr>`).join('')}</tbody></table>`;

// ---- dashboard ------------------------------------------------------------------------
async function loadDashboard() {
  $('recent').innerHTML = skeleton(5);
  const res = await fetch('/api/overview');
  if (!res.ok) { $('recent').innerHTML = `<div class="err-box">HTTP ${res.status}</div>`; return; }
  const o = await res.json();
  $('kpi-customers').textContent = o.customers;
  $('kpi-orders').textContent = o.orders;
  $('kpi-open').textContent = o.open;
  $('kpi-refunded').textContent = eur(o.refundedTotal);
  $('recent').innerHTML = `<table>
<tr><th>order</th><th>customer</th><th>date</th><th>status</th><th class="num">total</th></tr>
${o.recent.map((r) => `<tr class="row-link" onclick="location.href='/customers/${r.customerId}'">
  <td>${r.id}</td><td>${r.customerName}</td><td>${r.date}</td><td>${badge(r.status)}</td><td class="num">${eur(r.total)}</td></tr>`).join('')}
</table>`;
}

// ---- customers list -------------------------------------------------------------------
let ALL_CUSTOMERS = [];
function renderCustomers(q = '') {
  const rows = ALL_CUSTOMERS.filter((c) => c.name.toLowerCase().includes(q.toLowerCase()));
  $('list').innerHTML = rows.length
    ? `<table><tr><th>customer</th><th>id</th><th class="num">orders</th></tr>
${rows.map((c) => `<tr class="row-link" onclick="location.href='/customers/${c.id}'">
  <td>${c.name}</td><td class="muted">${c.id}</td><td class="num">${c.orderCount}</td></tr>`).join('')}</table>`
    : `<div class="empty">No customer matches "${q}".</div>`;
}
async function loadCustomers() {
  $('list').innerHTML = skeleton(3);
  ALL_CUSTOMERS = await (await fetch('/api/customers')).json();
  ALL_CUSTOMERS.sort((a, b) => b.orderCount - a.orderCount);
  renderCustomers();
  $('q').addEventListener('input', (e) => renderCustomers(e.target.value));
}

// ---- customer detail ------------------------------------------------------------------
async function loadOrders() {
  const customerId = document.body.dataset.customerId;
  $('out').innerHTML = skeleton(4);
  $('elapsed').textContent = '';
  $('elapsed').className = '';
  const t0 = performance.now();
  const res = await fetch(`/api/customers/${customerId}/orders?role=${role()}`);
  const ms = Math.round(performance.now() - t0);
  $('elapsed').textContent = `${ms} ms`;
  $('elapsed').className = `pill ${ms > 500 ? 'slow' : 'fast'}`;
  if (!res.ok) { $('out').innerHTML = `<div class="err-box">HTTP ${res.status}: ${await res.text()}</div>`; return; }
  const body = await res.json();
  if (!body.orders.length) { $('out').innerHTML = '<div class="empty">No orders for this customer.</div>'; return; }
  $('out').innerHTML = `<table>
<tr><th>order</th><th>date</th><th>status</th><th class="num">total</th></tr>
${body.orders.map((o) => `<tr><td>${o.id}</td><td>${o.date}</td><td>${badge(o.status)}</td><td class="num">${eur(o.total)}</td></tr>`).join('')}
</table>`;
}
async function exportCsv() {
  const customerId = document.body.dataset.customerId;
  const res = await fetch(`/api/customers/${customerId}/export?role=${role()}&agent=agent-7`, { method: 'POST' });
  const text = await res.text();
  $('elapsed').textContent = `HTTP ${res.status}`;
  $('elapsed').className = `pill ${res.ok ? 'fast' : 'slow'}`;
  $('out').innerHTML = res.ok
    ? `<pre>${text.split('\n').slice(0, 8).join('\n')}\n...</pre>`
    : `<div class="err-box">${text}</div>`;
}

// ---- ops dashboard --------------------------------------------------------------------
async function refreshOps() {
  const res = await fetch('/api/metrics/requests');
  if (!res.ok) return;
  const { entries, p95: p } = await res.json();
  $('kpi-p95').textContent = `${p} ms`;
  $('kpi-p95').className = `value ${p > 500 ? 'bad' : 'ok'}`;
  $('kpi-count').textContent = entries.length;
  const last = entries[entries.length - 1];
  $('kpi-last').textContent = last ? `${last.ms} ms` : '-';
  if (!entries.length) return;
  $('chart-legend').hidden = false;
  $('tbl-wrap').hidden = false;

  // Dot plot with one dot per request, in the order the requests arrived. The y-axis uses a
  // square-root scale so that values of 100 ms and of 4 000 ms are both readable.
  const W = 860, H = 230, L = 44, R = 12, T = 12, B = 26;
  const max = Math.max(600, ...entries.map((e) => e.ms));
  const y = (ms) => T + (1 - Math.sqrt(ms) / Math.sqrt(max)) * (H - T - B);
  const x = (i) => L + (i / Math.max(1, entries.length - 1)) * (W - L - R);
  const ticks = [0, 100, 500, 1000, 4000].filter((t) => t <= max * 1.05);
  const grid = ticks.map((t) =>
    `<line x1="${L}" y1="${y(t).toFixed(1)}" x2="${W - R}" y2="${y(t).toFixed(1)}" stroke="#e8e4da"/>
     <text x="${L - 6}" y="${(y(t) + 3.5).toFixed(1)}" text-anchor="end">${t >= 1000 ? t / 1000 + ' s' : t}</text>`).join('');
  const dots = entries.map((e, i) =>
    `<g><circle cx="${x(i).toFixed(1)}" cy="${y(e.ms).toFixed(1)}" r="9" fill="transparent"><title>${e.route}, ${e.ms} ms, HTTP ${e.status}</title></circle>
     <circle cx="${x(i).toFixed(1)}" cy="${y(e.ms).toFixed(1)}" r="3.4" fill="${e.ms > 500 ? '#d03b3b' : '#2a78d6'}" stroke="#ffffff" stroke-width="1" pointer-events="none"/></g>`).join('');
  const py = y(p).toFixed(1);
  $('chart').innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="request latency, one dot per request">
${grid}
<line x1="${L}" y1="${py}" x2="${W - R}" y2="${py}" stroke="#54524c" stroke-dasharray="5 4"/>
<text x="${W - R}" y="${py - 5}" text-anchor="end" style="fill:#54524c;font-weight:600">p95 = ${p} ms</text>
${dots}
</svg>`;
  $('tbl').innerHTML = `<table><tr><th>#</th><th>route</th><th class="num">ms</th><th class="num">status</th></tr>
${entries.slice(-20).map((e, i) => `<tr><td class="muted">${entries.length - 20 + i + 1}</td><td>${e.route}</td><td class="num">${e.ms}</td><td class="num">${e.status}</td></tr>`).join('')}</table>`;
}

// ---- run the code for the current page -----------------------------------------------
const page = document.body.dataset.page;
if (page === 'dashboard') loadDashboard();
if (page === 'customers') loadCustomers();
if (page === 'customer') {
  $('load').onclick = loadOrders;
  $('export').onclick = exportCsv;
  loadOrders();
}
if (page === 'ops') {
  refreshOps();
  setInterval(refreshOps, 3000);
}
