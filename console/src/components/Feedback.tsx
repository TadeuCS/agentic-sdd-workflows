export function Loading({ what }: { what: string }) {
  return <p role="status" className="muted">Carregando {what}…</p>;
}

export function ErrorNotice({ error, onRetry }: { error: Error; onRetry?: () => void }) {
  return (
    <div role="alert" className="notice notice--error">
      <p>{error.message}</p>
      {onRetry && <button type="button" className="btn" onClick={onRetry}>Tentar novamente</button>}
    </div>
  );
}
