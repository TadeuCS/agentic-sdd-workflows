import { SQSClient } from '@aws-sdk/client-sqs';
import { createHandler, type ApiEvent, type ApiResult } from './handler.js';

let cached: ((event: ApiEvent) => Promise<ApiResult>) | undefined;

// Cliente criado sob demanda; AWS_ENDPOINT_URL aponta para o LocalStack.
export const handler = (event: ApiEvent): Promise<ApiResult> => {
  cached ??= createHandler({
    secret: process.env.GITHUB_WEBHOOK_SECRET,
    queueUrl: process.env.SQS_QUEUE_URL,
    sqs: new SQSClient({ endpoint: process.env.AWS_ENDPOINT_URL, maxAttempts: 2 }),
  });
  return cached(event);
};
