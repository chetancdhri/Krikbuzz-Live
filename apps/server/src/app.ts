import compression from 'compression';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import pinoHttp from 'pino-http';
import { config, isAllowedOrigin } from './config';
import { logger } from './lib/logger';
import { errorHandler, httpMetrics, notFoundHandler } from './middleware';
import adminRoutes from './routes/admin';
import authRoutes from './routes/auth';
import feedRoutes from './routes/feed';
import meRoutes from './routes/me';
import { openapi } from './openapi';
import { absolutePath as swaggerUiPath } from 'swagger-ui-dist';
import matchRoutes from './routes/matches';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  app.use(
    cors({
      origin: (origin, cb) => cb(null, isAllowedOrigin(origin)),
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
  app.use('/api/me', meRoutes);

  // API docs: OpenAPI 3.1 spec + Swagger UI served from this origin (no CDN)
  app.get('/api/openapi.json', (_req, res) => res.json(openapi));
  app.get('/api/docs/init.js', (_req, res) =>
    res.type('application/javascript').send("window.ui = SwaggerUIBundle({ url: '/api/openapi.json', dom_id: '#swagger', deepLinking: true, persistAuthorization: true });"),
  );
  app.get(['/api/docs', '/api/docs/'], (_req, res) =>
    res.type('html').send(
      '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>KRIKBUZZ LIVE API</title><link rel="stylesheet" href="/api/docs/swagger-ui.css"></head><body><div id="swagger"></div><script src="/api/docs/swagger-ui-bundle.js"></script><script src="/api/docs/init.js"></script></body></html>',
    ),
  );
  app.use('/api/docs', express.static(swaggerUiPath(), { index: false, maxAge: '1d' }));

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
