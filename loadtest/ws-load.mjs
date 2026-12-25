#!/usr/bin/env node
/**
 * WebSocket load test: N concurrent native clients on /ws.
 * Verifies that every client receives every ball exactly once and in order,
 * measures broadcast latency (receive time − server ball timestamp) and
 * exercises reconnect-with-replay on a subset of clients.
 *
 *   node loadtest/ws-load.mjs --url ws://localhost:4000 --clients 50 --seconds 30 --reconnect 10
 */
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const WebSocket = require('ws');

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > -1 ? process.argv[i + 1] : d; };
const URL_BASE = arg('url', 'ws://localhost:4000');
const N = Number(arg('clients', 50));
const SECONDS = Number(arg('seconds', 30));
const RECONNECT = Number(arg('reconnect', Math.floor(N / 5)));
const MATCH = arg('match', 'demo');

const latencies = [];
let lastBallAt = 0;
const clients = [];
let connected = 0;

function open(c, since) {
  const q = since == null ? '' : `&since=${since}`;
  const ws = new WebSocket(`${URL_BASE}/ws?matchId=${MATCH}${q}`);
  c.ws = ws;
  ws.on('open', () => { connected++; c.openedAt = Date.now(); });
  ws.on('message', (raw) => {
    const m = JSON.parse(raw);
    if (m.type !== 'ball') return;
    const now = Date.now();
    lastBallAt = now;
    if (c.last != null && m.seq <= c.last) c.dups++;
    else if (c.last != null && m.seq !== c.last + 1) c.gaps.push([c.last, m.seq]);
    if (c.first == null) c.first = m.seq;
    if (c.last == null || m.seq > c.last) c.last = m.seq;
    c.count++;
    // balls bowled before this connection opened are replay, not live delivery
    if (Date.parse(m.timestamp) >= c.openedAt) latencies.push(now - Date.parse(m.timestamp));
  });
  ws.on('close', () => { connected--; });
  ws.on('error', (e) => { c.errors++; });
}

for (let i = 0; i < N; i++) {
  const c = { id: i, count: 0, dups: 0, gaps: [], errors: 0, first: null, last: null, reconnects: 0, openedAt: 0 };
  clients.push(c);
  open(c, null);
}

// reconnect churn: drop a client, wait, reconnect with since=last
const churn = setInterval(() => {
  for (let k = 0; k < Math.max(1, Math.floor(RECONNECT / 5)); k++) {
    const c = clients[Math.floor(Math.random() * Math.min(RECONNECT, N))];
    if (!c || c.ws.readyState !== WebSocket.OPEN || c.last == null) continue;
    c.ws.close();
    c.reconnects++;
    setTimeout(() => open(c, c.last), 3000 + Math.random() * 2000);
  }
}, 4000);

setTimeout(() => {
  clearInterval(churn);
  const finish = () => {
    // hang up between balls, not while one is still on its way to some clients
    if (Date.now() - lastBallAt < 1000) return setTimeout(finish, 50);
    for (const c of clients) c.ws.close();
    const sorted = [...latencies].sort((a, b) => a - b);
    const q = (p) => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] ?? 0;
    const maxLast = Math.max(...clients.map((c) => c.last ?? 0));
    const complete = clients.filter((c) => c.last === maxLast && c.gaps.length === 0 && c.dups === 0).length;
    const report = {
      clients: N,
      seconds: SECONDS,
      ballsSeenMaxSeq: maxLast,
      liveMessages: latencies.length,
      latencyMs: { p50: q(0.5), p95: q(0.95), p99: q(0.99), max: sorted.at(-1) ?? 0 },
      under1s: sorted.length ? `${((sorted.filter((x) => x < 1000).length / sorted.length) * 100).toFixed(2)}%` : 'n/a',
      reconnects: clients.reduce((s, c) => s + c.reconnects, 0),
      duplicates: clients.reduce((s, c) => s + c.dups, 0),
      gaps: clients.reduce((s, c) => s + c.gaps.length, 0),
      errors: clients.reduce((s, c) => s + c.errors, 0),
      clientsWithCompleteOrderedStream: `${complete}/${N}`,
    };
    console.log(JSON.stringify(report, null, 2));
    const ok = report.duplicates === 0 && report.gaps === 0 && complete === N && q(0.95) < 1000;
    console.log(ok ? 'PASS' : 'FAIL');
    process.exit(ok ? 0 : 1);
  };
  setTimeout(finish, 7000);
}, SECONDS * 1000);
