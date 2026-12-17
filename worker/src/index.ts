import { SQSClient } from '@aws-sdk/client-sqs';
import { loadConfig } from './config.js';
import { createHealth, startHealthServer } from './health.js';
import { jsonLogger } from './log.js';
import { createOrchestratorClient } from './orchestrator.js';
import { createWorker } from './worker.js';

const config = loadConfig(process.env);
const health = createHealth({ staleMs: (config.waitTimeSeconds + 10) * 3000 });
const worker = createWorker({
  sqs: new SQSClient({ endpoint: config.awsEndpointUrl }),
  queueUrl: config.queueUrl,
  waitTimeSeconds: config.waitTimeSeconds,
  client: createOrchestratorClient({ baseUrl: config.orchestratorBaseUrl, timeoutMs: config.httpTimeoutMs }),
  log: jsonLogger,
  health,
  backoffMaxMs: config.backoffMaxMs,
});

const healthServer = config.healthPort > 0 ? await startHealthServer(health, config.healthPort, process.env.HEALTH_HOST ?? '0.0.0.0') : undefined;
for (const sig of ['SIGTERM', 'SIGINT'] as const) process.once(sig, () => worker.stop());
await worker.run();
await healthServer?.close();
