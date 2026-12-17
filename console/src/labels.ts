import type { EventLevel, RunStatus, StageStatus } from './api/types.ts';

const LABELS: Record<RunStatus | StageStatus, string> = {
  QUEUED: 'Na fila',
  RUNNING: 'Em execução',
  AWAITING_APPROVAL: 'Aguardando aprovação',
  SUCCEEDED: 'Sucesso',
  FAILED: 'Falhou',
  CANCELLED: 'Cancelado',
  PENDING: 'Pendente',
  APPROVED: 'Aprovada',
  REJECTED: 'Rejeitada',
  SKIPPED: 'Ignorada',
};

export const LEVEL_LABELS: Record<EventLevel, string> = { INFO: 'Info', WARN: 'Alerta', ERROR: 'Erro' };

export const statusLabel = (status: RunStatus | StageStatus): string => LABELS[status];

export const isTerminal = (status: RunStatus): boolean => status === 'SUCCEEDED' || status === 'FAILED' || status === 'CANCELLED';

export function formatTime(iso: string | null): string {
  const date = iso ? new Date(iso) : null;
  return date && !Number.isNaN(date.getTime()) ? date.toLocaleTimeString('pt-BR', { hour12: false }) : '—';
}

export function formatDateTime(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString('pt-BR', { hour12: false });
}
