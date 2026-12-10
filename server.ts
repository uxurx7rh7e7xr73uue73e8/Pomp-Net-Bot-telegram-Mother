import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { createServer as createViteServer } from 'vite';
import { initDatabase, syncPermanentBotsRegistry, syncPermanentUsersRegistry } from './server/db.ts';
import { createApiRouter } from './server/routes.ts';
import { childBotManager } from './server/telegramEngine.ts';

async function bootstrap() {
  initDatabase();

  const app = express();
  app.set('trust proxy', 1);
  app.use((req, res, next) => {
    const reqOrigin = String(req.headers.origin || '').trim();
    if (reqOrigin) {
      let allowed = false;
      try {
        const parsed = new URL(reqOrigin);
        const h = parsed.hostname.toLowerCase();
        allowed =
          h === 'mohammadpompnetpanel.paroond.ir' ||
          h.endsWith('.paroond.ir') ||
          h.endsWith('.workers.dev') ||
          h.endsWith('.run.app') ||
          h === 'uxurx7rh7e7xr73uue73e8.github.io' ||
          h.endsWith('.github.io') ||
          h === 'web.telegram.org' ||
          h.endsWith('.telegram.org') ||
          h === 'localhost' ||
          h === '127.0.0.1';
      } catch {
        allowed = false;
      }
      if (allowed) {
        res.setHeader('Access-Control-Allow-Origin', reqOrigin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Telegram-Init-Data');
      }
    }
    res.removeHeader('X-Frame-Options');
    res.setHeader(
      'Content-Security-Policy',
      "frame-ancestors 'self' https://mohammadpompnetpanel.paroond.ir https://*.paroond.ir https://*.workers.dev https://uxurx7rh7e7xr73uue73e8.github.io https://*.github.io https://web.telegram.org https://*.telegram.org https://t.me *"
    );
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });
  app.use(express.json({ limit: '1mb' }));

  app.use('/api', createApiRouter());

  const isProd = process.env.NODE_ENV === 'production';
  const distPath = path.resolve(process.cwd(), 'dist');

  if (!isProd || !fs.existsSync(distPath)) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const port = Number.parseInt(process.env.PORT || '3000', 10);
  const server = app.listen(port, '0.0.0.0', () => {
    console.log(`[MOHAMMAD POMPNET] Server listening on http://0.0.0.0:${port}`);
    // Boot Master Bot and all active independent child bots
    void childBotManager.startAllActiveBots();

    // 24/7 Self-ping keep-alive: prevents idle sleep even with zero panel activity
    setInterval(() => {
      fetch(`http://127.0.0.1:${port}/api/health`).catch(() => {});
      fetch('http://127.0.0.1:8080/api/health').catch(() => {});
    }, 20000).unref();

    setInterval(() => {
      try {
        syncPermanentUsersRegistry();
        syncPermanentBotsRegistry();
      } catch {
        // ignore periodic registry sync errors
      }
      const urls = [
        String(process.env.APP_URL || '').trim().replace(/\/+$/, ''),
      ].filter((u) => /^https?:\/\//i.test(u) && !u.includes('ais-pre-'));
      for (const u of urls) {
        fetch(`${u}/api/health`, { signal: AbortSignal.timeout(4000) }).catch(() => {});
      }
    }, 45000).unref();
  });

  // Keep HTTP sockets warm and prevent connection drops
  server.keepAliveTimeout = 65000;
  server.headersTimeout = 66000;
  server.requestTimeout = 0;

  process.on('uncaughtException', (err) => {
    console.error('[CRASH_GUARD] Uncaught Exception intercepted (process protected):', err);
  });
  process.on('unhandledRejection', (reason, promise) => {
    console.error('[CRASH_GUARD] Unhandled Rejection intercepted (process protected):', promise, 'reason:', reason);
  });

  const shutdown = () => {
    childBotManager.shutdownLocalOnly();
    server.close(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

bootstrap().catch((err) => {
  console.error('[MOHAMMAD POMPNET] Fatal boot error:', err);
  process.exit(1);
});
