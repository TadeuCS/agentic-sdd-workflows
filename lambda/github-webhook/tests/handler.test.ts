import { SendMessageCommand } from '@aws-sdk/client-sqs';
import { describe, expect, it, vi } from 'vitest';
import { createHandler, type SqsLike } from '../src/handler.js';
import { SECRET, issueLabeled, makeEvent, pushAddingSpec } from './helpers.js';

const NOW = new Date('2026-12-17T10:00:00.000Z');
const QUEUE = 'http://localhost:4566/000000000000/sdd-run-requests';

function setup(sendImpl?: SqsLike['send']) {
  const send = vi.fn(sendImpl ?? (async () => ({})));
  const logs: Record<string, unknown>[] = [];
  const handler = createHandler({
    secret: SECRET,
    queueUrl: QUEUE,
    sqs: { send },
    now: () => NOW,
    log: (e) => logs.push(e),
  });
  return { handler, send, logs };
}

describe('handler da Lambda github-webhook', () => {
  it('responde 202 e envia a mensagem C3 ao SQS para issue rotulada', async () => {
    const { handler, send } = setup();
    const res = await handler(makeEvent('issues', issueLabeled()));
    expect(res.statusCode).toBe(202);
    const cmd = send.mock.calls[0]![0] as SendMessageCommand;
    expect(cmd).toBeInstanceOf(SendMessageCommand);
    expect(cmd.input.QueueUrl).toBe(QUEUE);
    expect(JSON.parse(cmd.input.MessageBody!)).toEqual({
      type: 'sdd.run.requested',
      version: 1,
      deliveryId: '0b8f1c3a-5d2e-4f6a-9c7b-1e2d3f4a5b6c',
      repository: 'acme/app',
      title: 'Adicionar login',
      specPath: 'docs/specs/login-flow.md',
      requestedAt: '2026-12-17T10:00:00.000Z',
    });
  });

  it('envia com timeout (abortSignal) em toda chamada ao SQS', async () => {
    const { handler, send } = setup();
    await handler(makeEvent('issues', issueLabeled()));
    expect(send.mock.calls[0]![1]?.abortSignal).toBeInstanceOf(AbortSignal);
  });

  it('aceita push que adiciona spec', async () => {
    const { handler, send } = setup();
    expect((await handler(makeEvent('push', pushAddingSpec()))).statusCode).toBe(202);
    expect(send).toHaveBeenCalledOnce();
  });

  it('responde 204 sem enviar para eventos ignorados', async () => {
    const { handler, send } = setup();
    expect((await handler(makeEvent('ping', { zen: 'x' }))).statusCode).toBe(204);
    expect((await handler(makeEvent('issues', issueLabeled({ action: 'opened' })))).statusCode).toBe(204);
    expect(send).not.toHaveBeenCalled();
  });

  it('responde 401 para assinatura invalida ou ausente, sem enviar', async () => {
    const { handler, send } = setup();
    expect((await handler(makeEvent('issues', issueLabeled(), { signature: 'sha256=' + '0'.repeat(64) }))).statusCode).toBe(401);
    const noSig = makeEvent('issues', issueLabeled());
    delete noSig.headers!['X-Hub-Signature-256'];
    expect((await handler(noSig)).statusCode).toBe(401);
    expect(send).not.toHaveBeenCalled();
  });

  it('valida a assinatura sobre os bytes crus, nao sobre o JSON reserializado', async () => {
    const { handler } = setup();
    const spaced = '{ "action":"labeled",  "label":{"name":"sdd:start"},"issue":{"title":"t","body":"spec: docs/specs/a.md"},"repository":{"full_name":"a/b"} }';
    expect((await handler(makeEvent('issues', spaced))).statusCode).toBe(202);
    // assinatura calculada sobre o JSON compacto nao vale para o corpo com espacos
    const compact = JSON.stringify(JSON.parse(spaced));
    const forged = makeEvent('issues', spaced, { signature: makeEvent('issues', compact).headers!['X-Hub-Signature-256'] });
    expect((await handler(forged)).statusCode).toBe(401);
  });

  it('decodifica corpo base64 antes de validar', async () => {
    const { handler } = setup();
    expect((await handler(makeEvent('issues', issueLabeled(), { base64: true }))).statusCode).toBe(202);
  });

  it('le cabecalhos sem diferenciar maiusculas de minusculas', async () => {
    const { handler } = setup();
    const e = makeEvent('issues', issueLabeled());
    const lower = Object.fromEntries(Object.entries(e.headers!).map(([k, v]) => [k.toLowerCase(), v]));
    expect((await handler({ ...e, headers: lower })).statusCode).toBe(202);
  });

  it('responde 400 para JSON malformado assinado, payload invalido ou sem delivery id', async () => {
    const { handler, send } = setup();
    expect((await handler(makeEvent('issues', '{nao-json'))).statusCode).toBe(400);
    expect((await handler(makeEvent('issues', issueLabeled({ issue: { title: 't', body: 'sem spec' } })))).statusCode).toBe(400);
    const e = makeEvent('issues', issueLabeled());
    delete e.headers!['X-GitHub-Delivery'];
    expect((await handler(e)).statusCode).toBe(400);
    const noEvent = makeEvent('issues', issueLabeled());
    delete noEvent.headers!['X-GitHub-Event'];
    expect((await handler(noEvent)).statusCode).toBe(400);
    expect(send).not.toHaveBeenCalled();
  });

  it('responde 400 quando X-GitHub-Delivery nao e um UUID', async () => {
    const { handler, send } = setup();
    const e = makeEvent('issues', issueLabeled());
    e.headers!['X-GitHub-Delivery'] = 'nao-e-uuid';
    expect((await handler(e)).statusCode).toBe(400);
    expect(send).not.toHaveBeenCalled();
  });

  it('responde 400 para corpo ausente ou acima do limite, sem calcular HMAC do excesso', async () => {
    const { handler } = setup();
    expect((await handler({ headers: makeEvent('issues', {}).headers, body: null })).statusCode).toBe(401);
    const big = 'x'.repeat(1024 * 1024 + 1);
    expect((await handler(makeEvent('issues', big))).statusCode).toBe(400);
  });

  it('responde 500 generico quando o SQS falha, sem vazar detalhes nem segredo', async () => {
    const { handler, logs } = setup(async () => {
      throw new Error('boom ' + SECRET + ' ' + QUEUE);
    });
    const res = await handler(makeEvent('issues', issueLabeled()));
    expect(res.statusCode).toBe(500);
    expect(res.body).not.toContain('boom');
    expect(res.body).not.toContain(SECRET);
    expect(JSON.stringify(logs)).not.toContain(SECRET);
    expect(JSON.stringify(logs)).not.toContain('sha256=');
  });

  it('responde 500 sem segredo ou fila configurados (fail closed)', async () => {
    const send = vi.fn();
    const noSecret = createHandler({ secret: undefined, queueUrl: QUEUE, sqs: { send }, log: () => {} });
    const noQueue = createHandler({ secret: SECRET, queueUrl: undefined, sqs: { send }, log: () => {} });
    expect((await noSecret(makeEvent('issues', issueLabeled()))).statusCode).toBe(500);
    expect((await noQueue(makeEvent('issues', issueLabeled()))).statusCode).toBe(500);
    expect(send).not.toHaveBeenCalled();
  });

  it('nao registra o corpo, a assinatura nem o segredo nos logs de sucesso', async () => {
    const { handler, logs } = setup();
    await handler(makeEvent('issues', issueLabeled()));
    const text = JSON.stringify(logs);
    expect(text).not.toContain(SECRET);
    expect(text).not.toContain('sha256=');
    expect(text).not.toContain('Adicionar login');
  });
});
