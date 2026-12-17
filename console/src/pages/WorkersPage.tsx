import { api } from '../api/client.ts';
import { ErrorNotice, Loading } from '../components/Feedback.tsx';
import { useResource } from '../hooks.ts';

export function WorkersPage({ pollMs = 3000 }: { pollMs?: number }) {
  const workers = useResource((signal) => api.getWorkers(signal), 'workers', pollMs);
  if (workers.loading) return <Loading what="workers" />;
  if (!workers.data) return <ErrorNotice error={workers.error ?? new Error('Falha ao carregar workers')} onRetry={workers.reload} />;
  const { queue, replicas, workers: list } = workers.data;
  const percent = replicas.max > 0 ? Math.min(100, (replicas.current / replicas.max) * 100) : 0;

  return (
    <section aria-labelledby="workers-title">
      <div className="page-head">
        <h1 id="workers-title">Workers e scale-to-zero</h1>
        {replicas.current === 0 && <span className="badge badge--SUCCEEDED">Scale-to-zero ativo</span>}
      </div>
      {workers.error && <p role="alert" className="notice notice--error">Falha ao atualizar: {workers.error.message}</p>}
      <div className="grid">
        <div className="panel">
          <h2>Réplicas (KEDA)</h2>
          <p className="big" aria-hidden="true">{replicas.current} <span className="muted">/ {replicas.max}</span></p>
          <div className="meter" role="meter" aria-label="Réplicas atuais" aria-valuemin={replicas.min} aria-valuemax={replicas.max} aria-valuenow={replicas.current}>
            <div className="meter__bar" style={{ width: `${percent}%` }} />
          </div>
          <dl className="stats">
            <div><dt>Atuais</dt><dd>{replicas.current}</dd></div>
            <div><dt>Desejadas</dt><dd data-testid="desired">{replicas.desired}</dd></div>
            <div><dt>Mínimo</dt><dd>{replicas.min}</dd></div>
            <div><dt>Máximo</dt><dd>{replicas.max}</dd></div>
          </dl>
        </div>
        <div className="panel">
          <h2>Fila</h2>
          <p className="mono">{queue.name}</p>
          <dl className="stats">
            <div><dt>Visíveis</dt><dd data-testid="visible">{queue.visibleMessages}</dd></div>
            <div><dt>Em processamento</dt><dd data-testid="inflight">{queue.inFlightMessages}</dd></div>
          </dl>
        </div>
        <div className="panel panel--wide">
          <h2>Workers</h2>
          {list.length === 0 ? (
            <p className="muted">Nenhum worker em execução.</p>
          ) : (
            <div className="table-wrap" tabIndex={0} role="region" aria-label="Tabela de workers">
              <table>
                <thead><tr><th scope="col">Worker</th><th scope="col">Estado</th><th scope="col">Run atual</th></tr></thead>
                <tbody>
                  {list.map((w) => (
                    <tr key={w.id}>
                      <th scope="row">{w.id}</th>
                      <td><span className={`badge badge--${w.status === 'BUSY' ? 'RUNNING' : 'PENDING'}`}>{w.status === 'BUSY' ? 'Ocupado' : 'Ocioso'}</span></td>
                      <td>{w.currentRunId ? <a className="mono" href={`#/runs/${w.currentRunId}`}>{w.currentRunId}</a> : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
