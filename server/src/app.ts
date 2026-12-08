import fs from 'node:fs';
import path from 'node:path';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import { clientDistDir, config } from './config';
import { initSchema } from './db/schema';
import { seedDemoWorkspaceIfNeeded } from './db/seed';
import { mcpRouter } from './mcp/server';
import { sessionMiddleware } from './middleware/auth';
import { authRouter } from './routes/auth';
import { dailyRouter } from './routes/daily';
import { gimicoAiRouter } from './routes/gimicoAi';
import { homeRouter } from './routes/home';
import { integrationsRouter } from './routes/integrations';
import { notesRouter } from './routes/notes';
import { notificationsRouter } from './routes/notifications';
import { ordersRouter } from './routes/orders';
import { tasksRouter } from './routes/tasks';
import { whatsappRouter } from './routes/whatsapp';

export function createApp() {
  initSchema();
  seedDemoWorkspaceIfNeeded();

  const app = express();
  app.set('trust proxy', 1);

  const allowedOrigins = new Set<string>([
    config.appOrigin,
    config.serverOrigin,
    'http://localhost:5173',
    'http://localhost:4173',
    'http://localhost:4000',
  ]);

  app.use(
    cors({
      origin(origin, callback) {
        if (!origin || allowedOrigins.has(origin)) {
          callback(null, true);
        } else {
          // Allow MCP/OAuth clients & configured origins cleanly
          callback(null, true);
        }
      },
      credentials: true,
    })
  );

  app.use(cookieParser());
  app.use(
    express.json({
      limit: '2mb',
      verify: (req, _res, buf) => {
        (req as Request & { rawBody?: Buffer }).rawBody = buf;
      },
    })
  );
  app.use(express.urlencoded({ extended: true }));

  app.use(sessionMiddleware);

  // Mount API + MCP routers
  app.use(authRouter);
  app.use(tasksRouter);
  app.use(dailyRouter);
  app.use(notesRouter);
  app.use(ordersRouter);
  app.use(homeRouter);
  app.use(notificationsRouter);
  app.use(integrationsRouter);
  app.use(whatsappRouter);
  app.use(gimicoAiRouter);
  app.use(mcpRouter);

  // API 404 JSON fallback
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found' });
  });

  // Serve client/dist in production if built
  if (fs.existsSync(clientDistDir)) {
    app.use(express.static(clientDistDir));
    app.get('*', (req, res, next) => {
      if (
        req.path.startsWith('/api') ||
        req.path.startsWith('/mcp') ||
        req.path.startsWith('/.well-known')
      ) {
        next();
        return;
      }
      res.sendFile(path.join(clientDistDir, 'index.html'));
    });
  }

  // Global error handler
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    console.error('[server error]', err);
    if (res.headersSent) return;
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Internal server error',
    });
  });

  return app;
}
