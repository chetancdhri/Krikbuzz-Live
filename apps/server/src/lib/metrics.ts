/** Lightweight in-process metrics (per instance), exposed to admins. */
class Summary {
  private values: number[] = [];
  count = 0;
  constructor(private cap = 1000) {}
  observe(v: number) {
    this.count++;
    this.values.push(v);
    if (this.values.length > this.cap) this.values.shift();
  }
  snapshot() {
    const sorted = [...this.values].sort((a, b) => a - b);
    const q = (p: number) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] : 0);
    const avg = sorted.length ? sorted.reduce((s, v) => s + v, 0) / sorted.length : 0;
    return { count: this.count, avg: Math.round(avg * 10) / 10, p50: q(0.5), p95: q(0.95), p99: q(0.99), max: sorted[sorted.length - 1] ?? 0 };
  }
}

export const metrics = {
  startedAt: Date.now(),
  http: { requests: 0, errors4xx: 0, errors5xx: 0, latency: new Summary(), byRoute: new Map<string, number>() },
  ws: {
    connections: 0,
    socketio: 0,
    native: 0,
    messagesSent: 0,
    replayedBalls: 0,
    gapFills: 0,
    duplicatesDropped: 0,
    broadcastLatency: new Summary(),
  },
  reactions: 0,
  sim: { ballsGenerated: 0, lastBallAt: 0, tickErrors: 0, isLeader: false },
  ai: { commentaryOk: 0, commentaryFallback: 0, askCalls: 0, moderationBlocks: 0 },
  snapshot() {
    return {
      uptimeSec: Math.round((Date.now() - this.startedAt) / 1000),
      http: {
        requests: this.http.requests,
        errors4xx: this.http.errors4xx,
        errors5xx: this.http.errors5xx,
        latencyMs: this.http.latency.snapshot(),
        topRoutes: [...this.http.byRoute.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([route, count]) => ({ route, count })),
      },
      ws: { ...this.ws, broadcastLatency: undefined, broadcastLatencyMs: this.ws.broadcastLatency.snapshot() },
      sim: { ...this.sim },
      ai: { ...this.ai },
      memoryMb: Math.round(process.memoryUsage().rss / 1048576),
    };
  },
};
