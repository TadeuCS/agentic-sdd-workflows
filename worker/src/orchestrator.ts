/** Subconjunto da mensagem C3 usado no POST /runs (sem acoplar este modulo ao validador/ajv). */
export interface RunRequest {
  deliveryId: string;
  title: string;
  specPath: string;
}

export type Outcome = 'created' | 'poison' | 'retry';
export interface OrchestratorClient {
  createRun(message: RunRequest): Promise<Outcome>;
}

/**
 * 200/201 -> created. Apenas 400/422 (validacao) sao veneno e podem ser apagados;
 * qualquer outra falha (401/404/429/5xx/rede/timeout) volta para a fila, para nao perder
 * mensagens por erro de configuracao. Sem redirects.
 */
export function createOrchestratorClient(opts: { baseUrl: string; timeoutMs: number; fetchImpl?: typeof fetch }): OrchestratorClient {
  const doFetch = opts.fetchImpl ?? fetch;
  const url = `${opts.baseUrl.replace(/\/+$/, '')}/api/v1/runs`;
  return {
    async createRun(message) {
      try {
        const res = await doFetch(url, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'idempotency-key': message.deliveryId },
          body: JSON.stringify({ title: message.title, specPath: message.specPath }),
          redirect: 'manual',
          signal: AbortSignal.timeout(opts.timeoutMs),
        });
        await res.body?.cancel();
        if (res.status === 200 || res.status === 201) return 'created';
        return res.status === 400 || res.status === 422 ? 'poison' : 'retry';
      } catch {
        return 'retry';
      }
    },
  };
}
