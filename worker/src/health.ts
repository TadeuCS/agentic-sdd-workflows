export interface Health {
  markPoll(ok: boolean): void;
  markStopped(): void;
  isReady(): boolean;
}
export function createHealth(_opts: { staleMs: number; now?: () => number }): Health {
  throw new Error('not implemented');
}
export function startHealthServer(_health: Health, _port: number, _host?: string): Promise<{ port: number; close(): Promise<void> }> {
  throw new Error('not implemented');
}
