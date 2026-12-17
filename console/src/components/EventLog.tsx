import type { RunEvent } from '../api/types.ts';
import { LEVEL_LABELS, formatTime } from '../labels.ts';

export function EventLog({ events, error }: { events: RunEvent[]; error: Error | null }) {
  return (
    <div>
      {error && <p role="alert" className="notice notice--error">Falha ao atualizar eventos: {error.message}. Tentando novamente.</p>}
      {events.length === 0 && <p className="muted">Nenhum evento ainda.</p>}
      <ol className="events" role="log" aria-live="polite" aria-label="Eventos do run" tabIndex={0}>
        {events.map((event) => (
          <li key={event.seq} className={`event event--${event.level}`}>
            <time dateTime={event.at}>{formatTime(event.at)}</time>
            <span className="event__level">{LEVEL_LABELS[event.level]}</span>
            <span className="event__stage">{event.stage ?? 'GERAL'}</span>
            <span className="event__message">{event.message}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}
