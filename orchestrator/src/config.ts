import { z } from 'zod';

const schema = z.object({
  HOST: z.string().default('127.0.0.1'),
  PORT: z.coerce.number().int().min(1).max(65535).default(8080),
  MAX_CONCURRENT_RUNS: z.coerce.number().int().min(1).max(64).default(2),
  ARTIFACTS_DIR: z.string().default('artifacts'),
  DATA_DIR: z.string().optional(),
  CONSOLE_ORIGIN: z.string().optional(),
  PROJECT_BRAIN_BASE_URL: z.string().optional(),
});

export function loadConfig(env: Record<string, string | undefined>) {
  const e = schema.parse(env);
  return {
    host: e.HOST,
    port: e.PORT,
    maxConcurrentRuns: e.MAX_CONCURRENT_RUNS,
    artifactsDir: e.ARTIFACTS_DIR,
    dataDir: e.DATA_DIR,
    consoleOrigin: e.CONSOLE_ORIGIN,
    projectBrainBaseUrl: e.PROJECT_BRAIN_BASE_URL,
  };
}
