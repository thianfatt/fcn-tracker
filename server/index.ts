import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NotesStore, ValidationError } from './storage/notesStore.ts';
import { MarketDataService } from './services/marketData.ts';

export interface ServerOptions {
  store?: NotesStore;
  marketData?: MarketDataService;
  serveStatic?: boolean;
}

export function createApp(options: ServerOptions = {}): express.Express {
  const app = express();
  const store = options.store ?? new NotesStore();
  const marketData = options.marketData ?? new MarketDataService();

  app.use(express.json({ limit: '2mb' }));

  app.use((req, res, next) => {
    if (req.path.startsWith('/api/')) {
      res.on('finish', () => {
        console.log(`[api] ${req.method} ${req.originalUrl} -> ${res.statusCode}`);
      });
    }
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, timestamp: new Date().toISOString() });
  });

  app.get('/api/notes', async (_req, res, next) => {
    try {
      const notes = await store.list();
      res.json({ notes });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/notes', async (req, res, next) => {
    try {
      const note = await store.create(req.body);
      res.status(201).json({ note });
    } catch (err) {
      next(err);
    }
  });

  app.put('/api/notes/:id', async (req, res, next) => {
    try {
      const note = await store.update(req.params.id, req.body);
      if (!note) {
        res.status(404).json({ error: 'Note not found.' });
        return;
      }
      res.json({ note });
    } catch (err) {
      next(err);
    }
  });

  app.delete('/api/notes/:id', async (req, res, next) => {
    try {
      const deleted = await store.delete(req.params.id);
      if (!deleted) {
        res.status(404).json({ error: 'Note not found.' });
        return;
      }
      res.json({ deleted: true });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/notes/seed', async (req, res, next) => {
    try {
      const todayIso =
        typeof req.body?.todayIso === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.body.todayIso)
          ? req.body.todayIso
          : undefined;
      const notes = await store.seed(todayIso);
      res.status(201).json({ notes });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/notes/import', async (req, res, next) => {
    try {
      const rawNotes = Array.isArray(req.body) ? req.body : req.body?.notes;
      const replace = Boolean(req.body?.replace);
      const notes = await store.importNotes(rawNotes, replace);
      res.status(201).json({ notes });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/quotes', async (req, res, next) => {
    try {
      const rawTickers = typeof req.query.tickers === 'string' ? req.query.tickers : '';
      const tickers = rawTickers
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);
      const force = req.query.force === 'true' || req.query.force === '1';

      if (tickers.length === 0) {
        res.json({ quotes: {}, fetchedAt: new Date().toISOString() });
        return;
      }

      const quotes = await marketData.getQuotes(tickers, force);
      res.json({ quotes, fetchedAt: new Date().toISOString() });
    } catch (err) {
      next(err);
    }
  });

  // Serve built frontend assets when available (e.g. `npm start`)
  const shouldServeStatic = options.serveStatic ?? true;
  if (shouldServeStatic) {
    const distDir = path.join(process.cwd(), 'dist');
    const indexHtml = path.join(distDir, 'index.html');
    if (fs.existsSync(indexHtml)) {
      app.use(express.static(distDir));
      app.get('/{*splat}', (req, res, next) => {
        if (req.path.startsWith('/api/')) {
          next();
          return;
        }
        res.sendFile(indexHtml);
      });
    }
  }

  // Centralized error handler
  app.use(
    (
      err: unknown,
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction
    ) => {
      if (err instanceof ValidationError) {
        res.status(400).json({ error: err.message });
        return;
      }
      console.error('[server error]', err);
      res.status(500).json({ error: 'Internal server error.' });
    }
  );

  return app;
}

const isMainModule =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isMainModule) {
  const port = Number(process.env.PORT ?? 3001);
  const host = process.env.HOST ?? '127.0.0.1';
  const app = createApp();
  app.listen(port, host, () => {
    console.log(`FCN Tracker API server running on http://${host}:${port}`);
  });
}
