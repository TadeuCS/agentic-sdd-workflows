export type Extraction =
  | { kind: 'ignore' }
  | { kind: 'invalid' }
  | { kind: 'run'; repository: string; title: string; specPath: string };

export function extractRunRequest(_event: string, _payload: unknown): Extraction {
  throw new Error('not implemented');
}
