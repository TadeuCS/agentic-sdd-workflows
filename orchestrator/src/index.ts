import { HttpBusinessRulesAdapter } from './adapters.js';
import { buildApp } from './app.js';
import { loadConfig } from './config.js';

const config = loadConfig(process.env);
const app = buildApp({
  artifactsDir: config.artifactsDir,
  dataDir: config.dataDir,
  consoleOrigin: config.consoleOrigin,
  maxConcurrentRuns: config.maxConcurrentRuns,
  rules: config.projectBrainBaseUrl ? new HttpBusinessRulesAdapter({ baseUrl: config.projectBrainBaseUrl }) : undefined,
});

app.server.listen(config.port, config.host, () => {
  console.log(`orchestrator ouvindo em http://${config.host}:${config.port}`);
});
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => app.server.close(() => process.exit(0)));
