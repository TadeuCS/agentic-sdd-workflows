export type Extraction =
  | { kind: 'ignore' }
  | { kind: 'invalid' }
  | { kind: 'run'; repository: string; title: string; specPath: string };

const SPEC_PATH = /^docs\/specs\/[a-z0-9-]+\.md$/;
const REPOSITORY = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const SPEC_LINE = /^spec:[ \t]*(\S+)[ \t]*$/m;
const TRIGGER_LABEL = 'sdd:start';
const MAX_TITLE = 120;

type Json = Record<string, unknown>;
const INVALID: Extraction = { kind: 'invalid' };
const IGNORE: Extraction = { kind: 'ignore' };

const asObject = (v: unknown): Json | undefined =>
  typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Json) : undefined;

function repositoryOf(payload: Json): string | undefined {
  const name = asObject(payload.repository)?.full_name;
  return typeof name === 'string' && REPOSITORY.test(name) ? name : undefined;
}

const clampTitle = (t: string): string => t.trim().slice(0, MAX_TITLE);

function fromIssue(payload: Json): Extraction {
  if (payload.action !== 'labeled' || asObject(payload.label)?.name !== TRIGGER_LABEL) return IGNORE;
  const repository = repositoryOf(payload);
  const issue = asObject(payload.issue);
  const title = typeof issue?.title === 'string' ? clampTitle(issue.title) : '';
  const specPath = typeof issue?.body === 'string' ? SPEC_LINE.exec(issue.body)?.[1] : undefined;
  if (!repository || !title || !specPath || !SPEC_PATH.test(specPath)) return INVALID;
  return { kind: 'run', repository, title, specPath };
}

function fromPush(payload: Json): Extraction {
  const repository = repositoryOf(payload);
  if (!repository) return INVALID;
  const defaultBranch = asObject(payload.repository)?.default_branch;
  if (typeof defaultBranch !== 'string' || payload.ref !== `refs/heads/${defaultBranch}`) return IGNORE;
  const commits = Array.isArray(payload.commits) ? payload.commits : [];
  // shortcut: um run por entrega (primeira spec adicionada em ordem alfabetica); varias specs no mesmo push exigem uma mensagem por spec
  const added = commits
    .flatMap((c) => (Array.isArray(asObject(c)?.added) ? (asObject(c)!.added as unknown[]) : []))
    .filter((f): f is string => typeof f === 'string' && SPEC_PATH.test(f))
    .sort();
  const specPath = added[0];
  if (!specPath) return IGNORE;
  const message = asObject(payload.head_commit)?.message;
  const subject = typeof message === 'string' ? clampTitle(message.split('\n')[0] ?? '') : '';
  const title = subject || specPath.slice('docs/specs/'.length, -'.md'.length);
  return { kind: 'run', repository, title, specPath };
}

export function extractRunRequest(event: string, payload: unknown): Extraction {
  if (event !== 'issues' && event !== 'push') return IGNORE;
  const obj = asObject(payload);
  if (!obj) return INVALID;
  return event === 'issues' ? fromIssue(obj) : fromPush(obj);
}
