import { useState } from 'react';
import { api } from '../api/client.ts';
import type { RunStatus } from '../api/types.ts';
import { ErrorNotice, Loading } from '../components/Feedback.tsx';
import { StatusBadge } from '../components/StatusBadge.tsx';
import { formatDateTime, statusLabel } from '../labels.ts';
import { useResource } from '../hooks.ts';

const STATUSES: RunStatus[] = ['QUEUED', 'RUNNING', 'AWAITING_APPROVAL', 'SUCCEEDED', 'FAILED', 'CANCELLED'];

export function RunsPage({ pollMs = 5000 }: { pollMs?: number }) {
  const [status, setStatus] = useState<RunStatus | ''>('');
  const runs = useResource((signal) => api.listRuns(status ? { status } : {}, signal), status, pollMs);

  return (
    <section aria-labelledby="runs-title">
      <div className="page-head">
        <h1 id="runs-title">Runs SDD</h1>
        <div className="field">
          <label htmlFor="status-filter">Status</label>
          <select id="status-filter" value={status} onChange={(e) => setStatus(e.target.value as RunStatus | '')}>
            <option value="">Todos</option>
            {STATUSES.map((s) => <option key={s} value={s}>{statusLabel(s)}</option>)}
          </select>
        </div>
      </div>
      {runs.loading && <Loading what="runs" />}
      {runs.error && !runs.data && <ErrorNotice error={runs.error} onRetry={runs.reload} />}
      {runs.data?.length === 0 && <p className="muted">Nenhum run encontrado.</p>}
      <ul className="cards">
        {runs.data?.map((run) => (
          <li key={run.id} className="card">
            <a className="card__title" href={`#/runs/${run.id}`}>{run.title}</a>
            <StatusBadge status={run.status} />
            <p className="muted mono">{run.specPath}</p>
            <p className="muted">Etapa atual: {run.currentStage ?? '—'} · atualizado {formatDateTime(run.updatedAt)}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}
