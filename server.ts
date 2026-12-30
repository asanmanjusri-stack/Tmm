import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { createServer as createViteServer } from 'vite';
import { getDb } from './server/db.ts';
import { ensureStorageDirectories } from './server/config.ts';
import { recordSystemError, syncEnvAdminAccountIfConfigured } from './server/security.ts';
import authRoutes from './server/routes/auth.ts';
import evidenceRoutes from './server/routes/evidence.ts';
import adminRoutes from './server/routes/admin.ts';

async function bootstrap() {
  ensureStorageDirectories();
  getDb();
  syncEnvAdminAccountIfConfigured();

  const app = express();
  app.set('trust proxy', 1);

  // Security headers (frameguard disabled so AI Studio preview iframe works seamlessly)
  app.use(
    helmet({
      contentSecurityPolicy: false,
      frameguard: false,
      crossOriginEmbedderPolicy: false,
      crossOriginResourcePolicy: { policy: 'same-origin' },
    }),
  );

  app.use(express.json({ limit: '2mb' }));

  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 60,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many authentication attempts. Please try again in a few minutes.' },
  });

  const apiLimiter = rateLimit({
    windowMs: 1 * 60 * 1000,
    max: 180,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Rate limit exceeded. Please slow down and try again shortly.' },
  });

  app.use('/api/auth', authLimiter, authRoutes);
  app.use('/api/admin', apiLimiter, adminRoutes);
  app.use('/api', apiLimiter, evidenceRoutes);

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'EVIDENCE GUARD' });
  });

  // Safe error handler (captures Multer errors and prevents stack trace leaks)
  app.use(
    (
      err: Error & { status?: number; code?: string },
      req: express.Request,
      res: express.Response,
      _next: express.NextFunction,
    ) => {
      if (err?.code === 'LIMIT_FILE_SIZE') {
        res.status(413).json({ error: 'Uploaded file exceeds the maximum allowed upload size.' });
        return;
      }
      const status = err.status && err.status >= 400 && err.status < 600 ? err.status : 500;
      recordSystemError({
        route: req.path,
        method: req.method,
        statusCode: status,
        message: err.message || 'Unhandled server error',
      });
      res.status(status).json({
        error: status === 500 ? 'An internal server error occurred.' : err.message,
      });
    },
  );

  const isProd = process.env.NODE_ENV === 'production';
  const PORT = Number(process.env.PORT) || 3000;

  if (!isProd) {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true',
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ error: 'API endpoint not found.' });
        return;
      }
      const indexFile = path.resolve(distPath, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(503).send('Application build missing. Run npm run build.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`EVIDENCE GUARD server running on http://0.0.0.0:${PORT}`);
  });
}

bootstrap().catch((err) => {
  console.error('Failed to bootstrap EVIDENCE GUARD server:', err);
  process.exit(1);
});
