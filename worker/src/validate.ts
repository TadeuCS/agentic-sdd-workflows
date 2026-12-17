export interface SddRunRequested {
  type: 'sdd.run.requested';
  version: 1;
  deliveryId: string;
  repository: string;
  title: string;
  specPath: string;
  requestedAt: string;
}
export type ParseResult = { ok: true; message: SddRunRequested } | { ok: false; reason: string };
export function parseMessage(_body: string | undefined): ParseResult {
  throw new Error('not implemented');
}
