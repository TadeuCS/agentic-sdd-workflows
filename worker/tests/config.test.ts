import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';

const base = { SQS_QUEUE_URL: 'http://localhost:4566/000000000000/sdd-run-requests' };

describe('loadConfig', () => {
  it('aplica os padroes documentados', () => {
    expect(loadConfig(base)).toEqual({
      queueUrl: base.SQS_QUEUE_URL,
      orchestratorBaseUrl: 'http://127.0.0.1:8080',
      awsEndpointUrl: undefined,
      waitTimeSeconds: 20,
      httpTimeoutMs: 10000,
      backoffMaxMs: 30000,
      healthPort: 0,
    });
  });

  it('le valores do ambiente e remove a barra final da URL do orquestrador', () => {
    const c = loadConfig({
      ...base,
      ORCHESTRATOR_BASE_URL: 'http://orchestrator:8080/',
      AWS_ENDPOINT_URL: 'http://localstack:4566',
      WAIT_TIME_SECONDS: '5',
      HTTP_TIMEOUT_MS: '2000',
      BACKOFF_MAX_MS: '1000',
      HEALTH_PORT: '9090',
    });
    expect(c).toMatchObject({ orchestratorBaseUrl: 'http://orchestrator:8080', awsEndpointUrl: 'http://localstack:4566', waitTimeSeconds: 5, httpTimeoutMs: 2000, backoffMaxMs: 1000, healthPort: 9090 });
  });

  it('falha sem SQS_QUEUE_URL', () => {
    expect(() => loadConfig({})).toThrow(/SQS_QUEUE_URL/);
  });

  it('rejeita numeros fora da faixa ou nao numericos', () => {
    expect(() => loadConfig({ ...base, WAIT_TIME_SECONDS: '21' })).toThrow(/WAIT_TIME_SECONDS/);
    expect(() => loadConfig({ ...base, WAIT_TIME_SECONDS: '-1' })).toThrow(/WAIT_TIME_SECONDS/);
    expect(() => loadConfig({ ...base, HTTP_TIMEOUT_MS: 'abc' })).toThrow(/HTTP_TIMEOUT_MS/);
    expect(() => loadConfig({ ...base, HTTP_TIMEOUT_MS: '0' })).toThrow(/HTTP_TIMEOUT_MS/);
    expect(() => loadConfig({ ...base, HEALTH_PORT: '70000' })).toThrow(/HEALTH_PORT/);
  });

  it('rejeita URL do orquestrador que nao seja http(s)', () => {
    expect(() => loadConfig({ ...base, ORCHESTRATOR_BASE_URL: 'file:///etc/passwd' })).toThrow(/ORCHESTRATOR_BASE_URL/);
    expect(() => loadConfig({ ...base, ORCHESTRATOR_BASE_URL: 'nao-e-url' })).toThrow(/ORCHESTRATOR_BASE_URL/);
  });
});
