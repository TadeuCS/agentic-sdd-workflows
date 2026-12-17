import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';

describe('loadConfig', () => {
  it('usa os padrões do contrato', () => {
    expect(loadConfig({})).toEqual({
      host: '127.0.0.1', port: 8080, maxConcurrentRuns: 2, artifactsDir: 'artifacts', dataDir: undefined,
      consoleOrigin: undefined, projectBrainBaseUrl: undefined,
    });
  });

  it('lê as variáveis de ambiente', () => {
    const cfg = loadConfig({
      HOST: '0.0.0.0', PORT: '9000', MAX_CONCURRENT_RUNS: '4', ARTIFACTS_DIR: '/a', DATA_DIR: '/d',
      CONSOLE_ORIGIN: 'http://c', PROJECT_BRAIN_BASE_URL: 'http://b',
    });
    expect(cfg).toEqual({
      host: '0.0.0.0', port: 9000, maxConcurrentRuns: 4, artifactsDir: '/a', dataDir: '/d',
      consoleOrigin: 'http://c', projectBrainBaseUrl: 'http://b',
    });
  });

  it.each([{ PORT: 'abc' }, { PORT: '70000' }, { MAX_CONCURRENT_RUNS: '0' }])('rejeita valor inválido %j', (env) => {
    expect(() => loadConfig(env)).toThrow();
  });
});
