import compression from 'compression';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import pinoHttp from 'pino-http';
import { config } from './config';
import { logger } from './lib/logger';
import { errorHandler, httpMetrics, notFoundHandler } from './middleware';
import adminRoutes from './routes/admin';
import authRoutes from './routes/auth';
import feedRoutes from './routes/feed';
import matchRoutes from './routes/matches';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  app.use(
    cors({
      origin: (origin, cb) => cb(null, !origin || config.corsOrigins.includes('*') || config.corsOrigins.includes(origin)),
      credentials: false,
    }),
  );
  app.use(compression());
  app.use(express.json({ limit: '10kb' }));
  if (config.NODE_ENV !== 'test') app.use(pinoHttp({ logger, autoLogging: { ignore: (req) => req.url === '/api/health' } }));
  app.use(httpMetrics);

  // Exact contract: {"status":"ok"}
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/matches', matchRoutes);
  app.use('/api/admin', adminRoutes);
  app.use('/api/feed', feedRoutes);

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
