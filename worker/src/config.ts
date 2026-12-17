export interface Config {
  queueUrl: string;
  orchestratorBaseUrl: string;
  awsEndpointUrl: string | undefined;
  waitTimeSeconds: number;
  httpTimeoutMs: number;
  backoffMaxMs: number;
  healthPort: number;
}

type Env = Record<string, string | undefined>;

function int(env: Env, name: string, fallback: number, min: number, max: number): number {
  const raw = env[name];
  if (raw === undefined || raw === '') return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < min || n > max) throw new Error(`${name} invalido: esperado inteiro entre ${min} e ${max}`);
  return n;
}

function httpUrl(raw: string): string {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error('ORCHESTRATOR_BASE_URL invalido: URL malformada');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('ORCHESTRATOR_BASE_URL invalido: use http ou https');
  return raw.replace(/\/+$/, '');
}

export function loadConfig(env: Env): Config {
  const queueUrl = env.SQS_QUEUE_URL;
  if (!queueUrl) throw new Error('SQS_QUEUE_URL e obrigatoria');
  return {
    queueUrl,
    orchestratorBaseUrl: httpUrl(env.ORCHESTRATOR_BASE_URL || 'http://127.0.0.1:8080'),
    awsEndpointUrl: env.AWS_ENDPOINT_URL || undefined,
    waitTimeSeconds: int(env, 'WAIT_TIME_SECONDS', 20, 0, 20),
    httpTimeoutMs: int(env, 'HTTP_TIMEOUT_MS', 10000, 1, 120000),
    backoffMaxMs: int(env, 'BACKOFF_MAX_MS', 30000, 1, 300000),
    healthPort: int(env, 'HEALTH_PORT', 0, 0, 65535),
  };
}
