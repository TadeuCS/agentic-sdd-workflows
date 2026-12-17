import { useState, type FormEvent } from 'react';
import { api, ApiError } from '../api/client.ts';
import type { Run } from '../api/types.ts';

interface Props {
  run: Run;
  onUpdated: (run: Run) => void;
  onConflict: () => void;
}

export function DecisionPanel({ run, onUpdated, onConflict }: Props) {
  const [reviewer, setReviewer] = useState('');
  const [comment, setComment] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const stage = run.stages.find((s) => s.status === 'AWAITING_APPROVAL');
  if (!stage) return null;

  async function decide(decision: 'APPROVE' | 'REJECT') {
    if (!stage) return;
    const text = comment.trim();
    if (!reviewer.trim()) return setMessage('Informe o revisor.');
    if (decision === 'REJECT' && !text) return setMessage('Informe um comentário para rejeitar.');
    setBusy(true);
    setMessage(null);
    try {
      const body = { decision, reviewer: reviewer.trim(), ...(text ? { comment: text } : {}) };
      onUpdated(await api.decide(run.id, stage.name, body));
      setComment('');
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        setMessage('A etapa não está mais aguardando aprovação. Atualizando o run.');
        onConflict();
      } else {
        setMessage((error as Error).message);
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="panel decision" onSubmit={(e: FormEvent) => e.preventDefault()} aria-labelledby="decision-title">
      <h2 id="decision-title">Aprovação da etapa {stage.name}</h2>
      <p className="muted">Checkpoint humano: a etapa só avança após a decisão.</p>
      <label htmlFor="reviewer">Revisor</label>
      <input id="reviewer" value={reviewer} maxLength={60} autoComplete="name" onChange={(e) => setReviewer(e.target.value)} />
      <label htmlFor="comment">Comentário (obrigatório para rejeitar)</label>
      <textarea id="comment" value={comment} maxLength={500} rows={3} onChange={(e) => setComment(e.target.value)} />
      {message && <p role="alert" className="notice notice--error">{message}</p>}
      <div className="actions">
        <button type="button" className="btn btn--approve" disabled={busy} onClick={() => void decide('APPROVE')}>Aprovar</button>
        <button type="button" className="btn btn--reject" disabled={busy} onClick={() => void decide('REJECT')}>Rejeitar</button>
      </div>
    </form>
  );
}
