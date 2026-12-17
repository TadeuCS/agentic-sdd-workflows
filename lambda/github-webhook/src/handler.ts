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
export function createHandler(_deps: HandlerDeps): (event: ApiEvent) => Promise<ApiResult> {
  throw new Error('not implemented');
}
