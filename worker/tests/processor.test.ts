import { describe, expect, it, vi } from 'vitest';
import type { Outcome } from '../src/orchestrator.js';
import { processBody } from '../src/processor.js';
import { validMessage } from './helpers.js';

function setup(outcome: Outcome) {
  const createRun = vi.fn(async () => outcome);
  const logs: Record<string, unknown>[] = [];
  return { createRun, logs, run: (body: string | undefined) => processBody(body, { createRun }, (e) => logs.push(e)) };
}

describe('processBody', () => {
  it('apaga apos criar o run', async () => {
    const s = setup('created');
    expect(await s.run(JSON.stringify(validMessage()))).toBe('delete');
    expect(s.createRun).toHaveBeenCalledWith(validMessage());
  });

  it('mantem a mensagem na fila quando o orquestrador falha (retry)', async () => {
    expect(await setup('retry').run(JSON.stringify(validMessage()))).toBe('keep');
  });

  it('apaga e registra mensagem venenosa rejeitada pelo orquestrador', async () => {
    const s = setup('poison');
    expect(await s.run(JSON.stringify(validMessage()))).toBe('delete');
    expect(s.logs.some((l) => l.level === 'error' && l.msg === 'poison message dropped')).toBe(true);
  });

  it('apaga sem chamar o orquestrador quando o corpo viola o schema', async () => {
    const s = setup('created');
    expect(await s.run('{"foo":1}')).toBe('delete');
    expect(await s.run(undefined)).toBe('delete');
    expect(s.createRun).not.toHaveBeenCalled();
    expect(s.logs.some((l) => l.msg === 'poison message dropped')).toBe(true);
  });

  it('nao registra titulo nem corpo da mensagem nos logs', async () => {
    const s = setup('poison');
    await s.run(JSON.stringify(validMessage({ title: 'TITULO-SENSIVEL' })));
    await s.run('corpo-invalido-SENSIVEL');
    expect(JSON.stringify(s.logs)).not.toContain('SENSIVEL');
  });
});
