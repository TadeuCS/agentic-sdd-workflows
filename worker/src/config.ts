export interface Config {
  queueUrl: string;
  orchestratorBaseUrl: string;
  awsEndpointUrl: string | undefined;
  waitTimeSeconds: number;
  httpTimeoutMs: number;
  backoffMaxMs: number;
  healthPort: number;
}
export function loadConfig(_env: Record<string, string | undefined>): Config {
  throw new Error('not implemented');
}
