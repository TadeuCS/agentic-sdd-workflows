import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { SddRunRequested } from '../src/validate.js';

export const validMessage = (over: Partial<SddRunRequested> = {}): SddRunRequested => ({
  type: 'sdd.run.requested',
  version: 1,
  deliveryId: '0b8f1c3a-5d2e-4f6a-9c7b-1e2d3f4a5b6c',
  repository: 'acme/app',
  title: 'Adicionar login',
  specPath: 'docs/specs/login-flow.md',
  requestedAt: '2026-12-17T10:00:00.000Z',
  ...over,
});

export interface Recorded {
  method?: string;
  url?: string;
  headers: IncomingMessage['headers'];
  body: string;
}

/** Servidor node:http efemero (porta 0) que imita o orquestrador. */
export async function startFakeOrchestrator(handler: (req: Recorded) => { status: number; body?: string; delayMs?: number }) {
  const calls: Recorded[] = [];
  const sockets = new Set<import('node:net').Socket>();
  const server: Server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      const rec: Recorded = { method: req.method, url: req.url, headers: req.headers, body: Buffer.concat(chunks).toString('utf8') };
      calls.push(rec);
      const r = handler(rec);
      setTimeout(() => {
        res.writeHead(r.status, { 'content-type': 'application/json' });
        res.end(r.body ?? '{}');
      }, r.delayMs ?? 0);
    });
  });
  server.on('connection', (s) => { sockets.add(s); s.on('close', () => sockets.delete(s)); });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const port = (server.address() as AddressInfo).port;
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    calls,
    close: () => new Promise<void>((r) => { sockets.forEach((s) => s.destroy()); server.close(() => r()); }),
  };
}
