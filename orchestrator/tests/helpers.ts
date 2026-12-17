import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { buildApp, type App, type AppOptions } from '../src/app.js';

export interface Started {
  app: App;
  base: string;
  artifactsDir: string;
}

export async function startApp(options: AppOptions = {}): Promise<Started> {
  const artifactsDir = options.artifactsDir ?? mkdtempSync(join(tmpdir(), 'sdd-artifacts-'));
  const app = buildApp({ ...options, artifactsDir });
  await new Promise<void>((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const { port } = app.server.address() as AddressInfo;
  return { app, base: `http://127.0.0.1:${port}`, artifactsDir };
}

export async function stopApp(started: Started): Promise<void> {
  await new Promise<void>((resolve) => started.app.server.close(() => resolve()));
}

export async function call(base: string, method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: { 'content-type': 'application/json', ...headers },
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, headers: res.headers, json: text ? (JSON.parse(text) as Record<string, any>) : null }; // eslint-disable-line @typescript-eslint/no-explicit-any
}

export async function waitFor<T>(fn: () => Promise<T>, done: (v: T) => boolean, timeoutMs = 3000): Promise<T> {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const v = await fn();
    if (done(v) || Date.now() > end) return v;
    await new Promise((r) => setTimeout(r, 10));
  }
}

export const VALID_RUN = { title: 'Contrato de assinatura', specPath: 'docs/specs/contract-signing.md' };
