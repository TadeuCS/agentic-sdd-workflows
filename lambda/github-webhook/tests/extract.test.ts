import { describe, expect, it } from 'vitest';
import { extractRunRequest } from '../src/extract.js';
import { issueLabeled, pushAddingSpec } from './helpers.js';

describe('extractRunRequest - issues', () => {
  it('monta o pedido a partir de issue rotulada com sdd:start', () => {
    expect(extractRunRequest('issues', issueLabeled())).toEqual({
      kind: 'run',
      repository: 'acme/app',
      title: 'Adicionar login',
      specPath: 'docs/specs/login-flow.md',
    });
  });

  it('ignora outros rotulos e outras acoes', () => {
    expect(extractRunRequest('issues', issueLabeled({ label: { name: 'bug' } })).kind).toBe('ignore');
    expect(extractRunRequest('issues', issueLabeled({ action: 'opened' })).kind).toBe('ignore');
  });

  it('marca invalido quando falta a linha spec: ou o caminho foge do padrao', () => {
    const noSpec = issueLabeled({ issue: { title: 't', body: 'sem spec' } });
    const nullBody = issueLabeled({ issue: { title: 't', body: null } });
    const traversal = issueLabeled({ issue: { title: 't', body: 'spec: docs/specs/../../etc/passwd' } });
    const upper = issueLabeled({ issue: { title: 't', body: 'spec: docs/specs/Login.md' } });
    for (const p of [noSpec, nullBody, traversal, upper]) {
      expect(extractRunRequest('issues', p).kind).toBe('invalid');
    }
  });

  it('marca invalido com titulo vazio, repositorio malformado ou estrutura inesperada', () => {
    expect(extractRunRequest('issues', issueLabeled({ issue: { title: '  ', body: 'spec: docs/specs/a.md' } })).kind).toBe('invalid');
    expect(extractRunRequest('issues', issueLabeled({ repository: { full_name: 'sem-barra' } })).kind).toBe('invalid');
    expect(extractRunRequest('issues', issueLabeled({ repository: null })).kind).toBe('invalid');
    expect(extractRunRequest('issues', null).kind).toBe('invalid');
    expect(extractRunRequest('issues', []).kind).toBe('invalid');
  });

  it('trunca titulo maior que 120 caracteres', () => {
    const r = extractRunRequest('issues', issueLabeled({ issue: { title: 'x'.repeat(300), body: 'spec: docs/specs/a.md' } }));
    expect(r.kind === 'run' && r.title.length).toBe(120);
  });
});

describe('extractRunRequest - push', () => {
  it('monta o pedido quando o push na branch default adiciona spec', () => {
    expect(extractRunRequest('push', pushAddingSpec())).toEqual({
      kind: 'run',
      repository: 'acme/app',
      title: 'docs: add billing spec',
      specPath: 'docs/specs/billing.md',
    });
  });

  it('usa o nome do arquivo quando nao ha mensagem de commit', () => {
    const r = extractRunRequest('push', pushAddingSpec({ head_commit: null }));
    expect(r).toMatchObject({ kind: 'run', title: 'billing' });
  });

  it('ignora push em outra branch, sem spec adicionada, ou so modificada', () => {
    expect(extractRunRequest('push', pushAddingSpec({ ref: 'refs/heads/feature' })).kind).toBe('ignore');
    expect(extractRunRequest('push', pushAddingSpec({ commits: [{ added: ['src/a.ts'] }] })).kind).toBe('ignore');
    expect(extractRunRequest('push', pushAddingSpec({ commits: [{ added: [], modified: ['docs/specs/billing.md'] }] })).kind).toBe('ignore');
    expect(extractRunRequest('push', pushAddingSpec({ commits: [{ added: ['docs/specs/Bad Name.md'] }] })).kind).toBe('ignore');
    expect(extractRunRequest('push', pushAddingSpec({ commits: 'x' })).kind).toBe('ignore');
  });

  it('marca invalido quando o repositorio ou a estrutura e invalida', () => {
    expect(extractRunRequest('push', pushAddingSpec({ repository: { full_name: 'x' } })).kind).toBe('invalid');
    expect(extractRunRequest('push', 'str').kind).toBe('invalid');
  });
});

describe('extractRunRequest - outros eventos', () => {
  it('ignora eventos nao suportados', () => {
    expect(extractRunRequest('ping', { zen: 'x' }).kind).toBe('ignore');
  });
});
