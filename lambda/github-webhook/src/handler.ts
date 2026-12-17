import { SendMessageCommand } from '@aws-sdk/client-sqs';
import { extractRunRequest } from './extract.js';
import { verifySignature } from './signature.js';

export interface ApiEvent {
  headers?: Record<string, string | undefined>;
  body?: string | null;
  isBase64Encoded?: boolean;
}
export interface ApiResult {
  statusCode: number;
  headers?: Record<string, string>;
  body: string;
}
export interface SqsLike {
  send(command: unknown, options?: { abortSignal?: AbortSignal }): Promise<unknown>;
}
export interface HandlerDeps {
  secret: string | undefined;
  queueUrl: string | undefined;
  sqs: SqsLike;
  now?: () => Date;
  log?: (entry: Record<string, unknown>) => void;
  sendTimeoutMs?: number;
}

const MAX_BODY_BYTES = 1024 * 1024;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const JSON_HEADERS = { 'content-type': 'application/json' };

const reply = (statusCode: number, error?: string): ApiResult =>
  statusCode === 204
    ? { statusCode, body: '' }
    : { statusCode, headers: JSON_HEADERS, body: JSON.stringify(error ? { error } : { status: 'accepted' }) };

export function createHandler(deps: HandlerDeps): (event: ApiEvent) => Promise<ApiResult> {
  const now = deps.now ?? (() => new Date());
  const log = deps.log ?? ((entry) => console.log(JSON.stringify(entry)));
  const timeoutMs = deps.sendTimeoutMs ?? 5000;

  return async (event) => {
    if (!deps.secret || !deps.queueUrl) {
      log({ level: 'error', msg: 'misconfigured' });
      return reply(500, 'internal');
    }
    const headers = new Map(Object.entries(event.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v]));
    const raw = Buffer.from(event.body ?? '', event.isBase64Encoded ? 'base64' : 'utf8');
    if (raw.length > MAX_BODY_BYTES) return reply(400, 'payload too large');
    if (!verifySignature(raw, headers.get('x-hub-signature-256'), deps.secret)) {
      log({ level: 'warn', msg: 'invalid signature' });
      return reply(401, 'invalid signature');
    }
    const eventName = headers.get('x-github-event');
    const deliveryId = headers.get('x-github-delivery');
    if (!eventName || !deliveryId) return reply(400, 'missing headers');
    if (!UUID_RE.test(deliveryId)) return reply(400, 'invalid delivery id');

    let payload: unknown;
    try {
      payload = JSON.parse(raw.toString('utf8'));
    } catch {
      return reply(400, 'invalid json');
    }
    const extraction = extractRunRequest(eventName, payload);
    if (extraction.kind === 'ignore') return reply(204);
    if (extraction.kind === 'invalid') return reply(400, 'invalid payload');

    const message = {
      type: 'sdd.run.requested',
      version: 1,
      deliveryId,
      repository: extraction.repository,
      title: extraction.title,
      specPath: extraction.specPath,
      requestedAt: now().toISOString(),
    };
    try {
      await deps.sqs.send(new SendMessageCommand({ QueueUrl: deps.queueUrl, MessageBody: JSON.stringify(message) }), {
        abortSignal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      log({ level: 'error', msg: 'sqs send failed', deliveryId, errorName: err instanceof Error ? err.name : 'unknown' });
      return reply(500, 'internal');
    }
    log({ level: 'info', msg: 'enqueued', deliveryId, specPath: message.specPath });
    return reply(202);
  };
}
