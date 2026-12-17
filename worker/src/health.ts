import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

export interface Health {
  markPoll(ok: boolean): void;
  markStopped(): void;
  isReady(): boolean;
}

/** Pronto = ultimo ReceiveMessage ok e recente; falso apos falha, loop travado ou parada. */
export function createHealth(opts: { staleMs: number; now?: () => number }): Health {
  const now = opts.now ?? Date.now;
  let lastOkAt: number | undefined;
  let stopped = false;
  return {
    markPoll(ok) {
      if (stopped) return;
      lastOkAt = ok ? now() : undefined;
    },
    markStopped() {
      stopped = true;
    },
    isReady: () => !stopped && lastOkAt !== undefined && now() - lastOkAt <= opts.staleMs,
  };
}

export async function startHealthServer(health: Health, port: number, host = '127.0.0.1'): Promise<{ port: number; close(): Promise<void> }> {
  const server = createServer((req, res) => {
    const status = req.url === '/healthz' ? 200 : req.url === '/readyz' ? (health.isReady() ? 200 : 503) : 404;
    res.writeHead(status).end();
  });
  await new Promise<void>((resolve) => server.listen(port, host, resolve));
  return {
    port: (server.address() as AddressInfo).port,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}
