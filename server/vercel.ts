import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Express } from 'express';

let cachedApp: Express | null = null;

async function getApp(): Promise<Express> {
  if (cachedApp) return cachedApp;
  const mod = await import('./app.ts');
  cachedApp = mod.default;
  return cachedApp;
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  try {
    const rawUrl = req.url || '/';
    const [pathname, search] = rawUrl.split('?');

    if ((pathname === '/api/index' || pathname === '/api/index.js') && search) {
      const params = new URLSearchParams(search);
      const subPath = params.get('__path');
      if (subPath !== null) {
        params.delete('__path');
        const rest = params.toString();
        req.url = `/api/${subPath}${rest ? `?${rest}` : ''}`;
      }
    }

    const app = await getApp();

    await new Promise<void>((resolve, reject) => {
      const cleanup = () => {
        res.off('finish', onDone);
        res.off('close', onDone);
        res.off('error', onErr);
      };
      const onDone = () => {
        cleanup();
        resolve();
      };
      const onErr = (err: Error) => {
        cleanup();
        reject(err);
      };
      res.once('finish', onDone);
      res.once('close', onDone);
      res.once('error', onErr);
      app(req as Parameters<Express>[0], res as Parameters<Express>[1]);
    });
  } catch (err) {
    console.error('[Vercel API handler error]', err);
    if (!res.headersSent) {
      const message = err instanceof Error ? err.message : 'Unexpected server error';
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.end(JSON.stringify({ error: message }));
    }
  }
}
