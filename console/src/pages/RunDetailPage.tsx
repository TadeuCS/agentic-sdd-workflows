import { api } from '../api/client.ts';
import { DecisionPanel } from '../components/DecisionPanel.tsx';
import { ErrorNotice, Loading } from '../components/Feedback.tsx';
import { EventLog } from '../components/EventLog.tsx';
import { PipelineGraph } from '../components/PipelineGraph.tsx';
import { StageTable } from '../components/StageTable.tsx';
import { StatusBadge } from '../components/StatusBadge.tsx';
import { useResource, useRunEvents } from '../hooks.ts';
import { isTerminal } from '../labels.ts';

export function RunDetailPage({ id, pollMs = 3000 }: { id: string; pollMs?: number }) {
  const run = useResource((signal) => api.getRun(id, signal), id, pollMs);
  const active = run.data ? !isTerminal(run.data.status) : true;
  const events = useRunEvents(id, active, pollMs);
  const back = <a href="#/">← Voltar para os runs</a>;

  if (run.loading) return <Loading what="run" />;
  if (!run.data) {
    const notFound = (run.error as { status?: number } | null)?.status === 404;
    return (
      <>
        <ErrorNotice error={run.error ?? new Error('Falha ao carregar o run')} onRetry={notFound ? undefined : run.reload} />
        <p>{back}</p>
      </>
    );
  }
  const data = run.data;

  return (
    <article aria-labelledby="run-title">
      <p>{back}</p>
      <div className="page-head">
        <h1 id="run-title">{data.title}</h1>
        <StatusBadge status={data.status} />
      </div>
      <p className="muted mono">{data.specPath}</p>
      {run.error && <p role="alert" className="notice notice--error">Falha ao atualizar o run: {run.error.message}</p>}
      <div className="grid">
        <section className="panel" aria-labelledby="pipeline-title">
          <h2 id="pipeline-title">Pipeline</h2>
          <PipelineGraph stages={data.stages} />
        </section>
        <DecisionPanel run={data} onUpdated={run.setData} onConflict={run.reload} />
        <section className="panel" aria-labelledby="stages-title">
          <h2 id="stages-title">Etapas</h2>
          <StageTable stages={data.stages} />
        </section>
        <section className="panel" aria-labelledby="rules-title">
          <h2 id="rules-title">Regras de negócio citadas</h2>
          {data.businessRules.length === 0 ? (
            <p className="muted">Nenhuma regra de negócio citada.</p>
          ) : (
            <ul className="rules">
              {data.businessRules.map((rule) => (
                <li key={rule.docId}><strong className="mono">{rule.docId}</strong> — {rule.citation}</li>
              ))}
            </ul>
          )}
        </section>
        <section className="panel panel--wide" aria-labelledby="events-title">
          <h2 id="events-title">Eventos</h2>
          <EventLog events={events.events} error={events.error} />
        </section>
      </div>
    </article>
  );
}
