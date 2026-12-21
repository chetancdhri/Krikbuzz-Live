import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { createApp } from './app';
import { config } from './config';
import { logger } from './lib/logger';
import { bus } from './realtime/bus';
import { attachNativeWs } from './realtime/nativeWs';
import { attachSocketIo } from './realtime/socketio';
import { processCommentary, processSummary } from './services/jobs';
import { startWorkers, stopQueues } from './services/queue';
import { simulator } from './services/simulator';

export interface RunningServer {
  server: http.Server;
  port: number;
  url: string;
  close(): Promise<void>;
}

export async function startServer(opts: { port?: number; simulator?: boolean; workers?: boolean } = {}): Promise<RunningServer> {
  const app = createApp();
  const server = http.createServer(app);
  server.keepAliveTimeout = 65_000;
  const wss = attachNativeWs(server);
  const sio = attachSocketIo(server);
  await bus.start();

  if (opts.workers ?? config.RUN_WORKERS) {
    startWorkers({
      commentary: (job) => processCommentary(job.data.ballId),
      summary: (job) => processSummary(job.data.inningsId),
    });
  }
  if (opts.simulator ?? config.SIM_AUTOSTART) {
    simulator.presenceListener = (t) => sio.broadcastPresence(t);
    simulator.start();
  }

  await new Promise<void>((resolve) => server.listen(opts.port ?? config.PORT, resolve));
  const port = (server.address() as AddressInfo).port;
  logger.info({ port }, 'KRIKBUZZ LIVE API listening');

  let closed = false;
  return {
    server,
    port,
    url: `http://127.0.0.1:${port}`,
    async close() {
      if (closed) return;
      closed = true;
      await simulator.stop();
      for (const c of wss.clients) c.terminate();
      wss.close();
      await sio.close(); // also closes the http server
      await stopQueues();
      await bus.stop();
    },
  };
}
