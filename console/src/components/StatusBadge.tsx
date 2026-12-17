import type { RunStatus, StageStatus } from '../api/types.ts';
import { statusLabel } from '../labels.ts';

export function StatusBadge({ status }: { status: RunStatus | StageStatus }) {
  return <span className={`badge badge--${status}`}>{statusLabel(status)}</span>;
}
