import type { IncomingMessage, ServerResponse } from 'node:http';
import app from './app.ts';

export default function handler(req: IncomingMessage, res: ServerResponse) {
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

  return app(req as Parameters<typeof app>[0], res as Parameters<typeof app>[1]);
}
