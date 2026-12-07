#!/usr/bin/env node
// Starts the workshop: builds demo-sandbox/ if it is missing, then serves the Acme Bank console and the guide.
//
//   npm start [port]
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const kit = path.resolve(here, '..');
const box = path.join(kit, 'demo-sandbox');

function signature(dir = path.join(box, 'src')) {
  try {
    return fs.readdirSync(dir, { withFileTypes: true }).map((e) => {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) return signature(p);
      const s = fs.statSync(p);
      return `${p}:${s.mtimeMs}:${s.size}`;
    }).join('|');
  } catch { return ''; }
}

const freePort = () => new Promise((ok) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); }); });

async function serve(port) {
  // The console runs as a child process. It restarts when a source file changes, also after a change of branch.
  const appPort = await freePort();
  let child; let sig; let stopping = false;
  const start = () => { sig = signature(); child = spawn(process.execPath, ['src/server.mjs', String(appPort)], { cwd: box, stdio: 'ignore', env: { ...process.env, HOST: '127.0.0.1' } }); };
  start();
  setInterval(() => {
    if (stopping || signature() === sig) return;
    if (child.exitCode !== null || child.signalCode) return start();
    stopping = true;
    child.once('exit', () => { stopping = false; start(); });
    child.kill();
  }, 700);
  for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => { child.kill(); process.exit(0); });

  http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const send = (code, type, body) => { res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' }); res.end(body); };
    if (url.pathname === '/workshop') return send(200, 'text/html; charset=utf-8', fs.readFileSync(path.join(here, 'workshop.html')));
    const up = http.request({ host: '127.0.0.1', port: appPort, path: req.url, method: req.method, headers: req.headers }, (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
    up.on('error', () => { if (!res.headersSent) send(503, 'text/plain; charset=utf-8', 'The console is restarting, or its code does not start. Reload in a few seconds.'); else res.end(); });
    req.pipe(up);
  }).listen(port, process.env.HOST || '127.0.0.1', () => {
    console.log(`\nWorkshop guide:     http://localhost:${port}/workshop\nAcme Bank console:  http://localhost:${port}/\n\nLeave this terminal open. In a second terminal:\n  cd demo-sandbox\n  then start Claude Code\n`);
  }).on('error', (e) => { console.error(e.code === 'EADDRINUSE' ? `Port ${port} is busy. Try: npm start ${port + 3}` : e.message); child.kill(); process.exit(1); });
}

const port = Number(process.argv[2] || process.env.PORT || 8787);
if (!Number.isInteger(port) || port < 1 || port > 65000) { console.error('usage: npm start [port]'); process.exit(1); }
if (!fs.existsSync(path.join(box, '.git'))) {
  console.log('Building the practice folder demo-sandbox ...');
  const r = spawnSync(process.execPath, ['scripts/demo.mjs'], { cwd: kit, encoding: 'utf8' });
  if (r.status !== 0 || spawnSync('git', ['log', '-1'], { cwd: box }).status !== 0) { console.error(r.stderr || 'The practice folder could not be built. Check that git works.'); process.exit(1); }
}
serve(port);
