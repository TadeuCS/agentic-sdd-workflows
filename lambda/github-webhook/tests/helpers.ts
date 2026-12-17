import { createHmac } from 'node:crypto';
import type { ApiEvent } from '../src/handler.js';

export const SECRET = 'dev-secret-not-real';

export function sign(body: string | Buffer, secret = SECRET): string {
  return 'sha256=' + createHmac('sha256', secret).update(body).digest('hex');
}

export function makeEvent(
  eventName: string,
  payload: unknown,
  overrides: { headers?: Record<string, string>; signature?: string; base64?: boolean } = {},
): ApiEvent {
  const raw = typeof payload === 'string' ? payload : JSON.stringify(payload);
  const bytes = Buffer.from(raw, 'utf8');
  return {
    headers: {
      'X-GitHub-Event': eventName,
      'X-GitHub-Delivery': '0b8f1c3a-5d2e-4f6a-9c7b-1e2d3f4a5b6c',
      'X-Hub-Signature-256': overrides.signature ?? sign(bytes),
      ...overrides.headers,
    },
    body: overrides.base64 ? bytes.toString('base64') : raw,
    isBase64Encoded: overrides.base64 ?? false,
  };
}

export const issueLabeled = (over: Record<string, unknown> = {}) => ({
  action: 'labeled',
  label: { name: 'sdd:start' },
  issue: { title: 'Adicionar login', body: 'Descricao\nspec: docs/specs/login-flow.md\n' },
  repository: { full_name: 'acme/app', default_branch: 'main' },
  ...over,
});

export const pushAddingSpec = (over: Record<string, unknown> = {}) => ({
  ref: 'refs/heads/main',
  repository: { full_name: 'acme/app', default_branch: 'main' },
  head_commit: { message: 'docs: add billing spec\n\ndetails' },
  commits: [{ added: ['README.md', 'docs/specs/billing.md'], modified: [] }],
  ...over,
});
