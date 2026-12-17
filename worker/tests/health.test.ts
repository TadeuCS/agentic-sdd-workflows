import { afterEach, describe, expect, it } from 'vitest';
import { createHealth, startHealthServer } from '../src/health.js';

describe('createHealth', () => {
  it('nao esta pronto antes da primeira consulta bem sucedida', () => {
    expect(createHealth({ staleMs: 1000 }).isReady()).toBe(false);
  });

  it('fica pronto apos poll ok e deixa de estar apos poll com falha', () => {
    const h = createHealth({ staleMs: 1000 });
    h.markPoll(true);
    expect(h.isReady()).toBe(true);
    h.markPoll(false);
    expect(h.isReady()).toBe(false);
  });

  it('deixa de estar pronto quando o ultimo poll ok esta velho (loop travado)', () => {
    let now = 0;
    const h = createHealth({ staleMs: 1000, now: () => now });
    h.markPoll(true);
    now = 999;
    expect(h.isReady()).toBe(true);
    now = 1001;
    expect(h.isReady()).toBe(false);
  });

  it('nao volta a ficar pronto depois de parado (SIGTERM)', () => {
    const h = createHealth({ staleMs: 1000 });
    h.markPoll(true);
    h.markStopped();
    expect(h.isReady()).toBe(false);
    h.markPoll(true);
    expect(h.isReady()).toBe(false);
  });
});

describe('startHealthServer', () => {
  let close: (() => Promise<void>) | undefined;
  afterEach(async () => { await close?.(); close = undefined; });

  it('serve /healthz sempre 200 e /readyz conforme a prontidao real', async () => {
    const h = createHealth({ staleMs: 1000 });
    const srv = await startHealthServer(h, 0);
    close = srv.close;
    const get = (p: string) => fetch(`http://127.0.0.1:${srv.port}${p}`);
    expect((await get('/healthz')).status).toBe(200);
    expect((await get('/readyz')).status).toBe(503);
    h.markPoll(true);
    expect((await get('/readyz')).status).toBe(200);
    expect((await get('/outra')).status).toBe(404);
  });
});
