import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseMessage } from '../src/validate.js';
import { validMessage } from './helpers.js';

const contract = new URL('../../contracts/sdd-run-requested.schema.json', import.meta.url);
const embedded = new URL('../src/sdd-run-requested.schema.json', import.meta.url);

describe('contrato C3 embutido', () => {
  it('copia local do schema e identica ao arquivo de contracts/', () => {
    expect(JSON.parse(readFileSync(embedded, 'utf8'))).toEqual(JSON.parse(readFileSync(contract, 'utf8')));
  });
});

describe('parseMessage', () => {
  it('aceita mensagem valida', () => {
    const m = validMessage();
    expect(parseMessage(JSON.stringify(m))).toEqual({ ok: true, message: m });
  });

  it('rejeita corpo ausente, vazio ou JSON malformado', () => {
    for (const b of [undefined, '', '{nao-json', 'null', '[]', '"x"']) {
      expect(parseMessage(b).ok, String(b)).toBe(false);
    }
  });

  it.each([
    ['campo extra', { extra: 1 }],
    ['type errado', { type: 'outro' }],
    ['version errada', { version: 2 }],
    ['deliveryId nao string', { deliveryId: 5 }],
    ['deliveryId fora do formato UUID', { deliveryId: 'delivery-1' }],
    ['title vazio', { title: '' }],
    ['title maior que 120', { title: 'x'.repeat(121) }],
    ['specPath fora do padrao', { specPath: '../docs/specs/a.md' }],
    ['specPath com maiuscula', { specPath: 'docs/specs/A.md' }],
    ['requestedAt invalido', { requestedAt: 'ontem' }],
  ])('rejeita %s', (_name, over) => {
    expect(parseMessage(JSON.stringify({ ...validMessage(), ...over })).ok).toBe(false);
  });

  it('rejeita campo obrigatorio ausente', () => {
    const rest: Record<string, unknown> = { ...validMessage() };
    delete rest.repository;
    expect(parseMessage(JSON.stringify(rest)).ok).toBe(false);
  });

  it('nao vaza o conteudo da mensagem no motivo', () => {
    const r = parseMessage(JSON.stringify({ ...validMessage(), title: 'SEGREDO-' + 'x'.repeat(200) }));
    expect(r.ok).toBe(false);
    expect(JSON.stringify(r)).not.toContain('SEGREDO');
  });
});
