import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StatusBadge } from '../src/components/StatusBadge.tsx';
import { PipelineGraph } from '../src/components/PipelineGraph.tsx';
import { StageTable } from '../src/components/StageTable.tsx';
import { EventLog } from '../src/components/EventLog.tsx';
import { DecisionPanel } from '../src/components/DecisionPanel.tsx';
import { api, ApiError } from '../src/api/client.ts';
import { formatTime, isTerminal, statusLabel } from '../src/labels.ts';
import { awaitingRun, makeEvent, runningRun } from './fixtures.ts';

describe('rótulos', () => {
  it('traduz estados para pt-BR e identifica estados terminais', () => {
    expect(statusLabel('AWAITING_APPROVAL')).toBe('Aguardando aprovação');
    expect(isTerminal('SUCCEEDED')).toBe(true);
    expect(isTerminal('FAILED')).toBe(true);
    expect(isTerminal('CANCELLED')).toBe(true);
    expect(isTerminal('RUNNING')).toBe(false);
  });

  it('formata horários e tolera valores nulos ou inválidos', () => {
    expect(formatTime('2026-12-17T12:34:56Z')).toMatch(/\d{2}:\d{2}:\d{2}/);
    expect(formatTime(null)).toBe('—');
    expect(formatTime('lixo')).toBe('—');
  });
});

describe('StatusBadge', () => {
  it('mostra o texto do estado, não apenas a cor', () => {
    render(<StatusBadge status="FAILED" />);
    expect(screen.getByText('Falhou')).toHaveClass('badge', 'badge--FAILED');
  });
});

describe('PipelineGraph', () => {
  it('desenha as 6 etapas na ordem e descreve o pipeline para leitores de tela', () => {
    render(<PipelineGraph stages={awaitingRun().stages} />);
    const svg = screen.getByRole('img');
    expect(svg).toHaveAccessibleName(/SPEC aprovada.*PLAN aguardando aprovação.*PR pendente/);
    const names = Array.from(svg.querySelectorAll('[data-stage]')).map((n) => n.getAttribute('data-stage'));
    expect(names).toEqual(['SPEC', 'PLAN', 'TDD', 'SAST', 'REVIEW', 'PR']);
  });

  it('marca a tentativa quando maior que 1 e o estado de cada nó', () => {
    const run = awaitingRun();
    (run.stages[1] as { attempt: number }).attempt = 2;
    render(<PipelineGraph stages={run.stages} />);
    const plan = screen.getByRole('img').querySelector('[data-stage="PLAN"]') as SVGElement;
    expect(plan).toHaveAttribute('data-status', 'AWAITING_APPROVAL');
    expect(within(plan as unknown as HTMLElement).getByText('tentativa 2')).toBeInTheDocument();
  });
});

describe('StageTable', () => {
  it('lista a tabela equivalente com estado, agente, tentativa e aprovação humana', () => {
    render(<StageTable stages={awaitingRun().stages} />);
    const table = screen.getByRole('table', { name: 'Etapas do run' });
    const rows = within(table).getAllByRole('row');
    expect(rows).toHaveLength(7);
    expect(within(rows[2] as HTMLElement).getByText('Aguardando aprovação')).toBeInTheDocument();
    expect(within(rows[2] as HTMLElement).getByText('Sim')).toBeInTheDocument();
    expect(within(rows[3] as HTMLElement).getByText('Não')).toBeInTheDocument();
  });

  it('mostra artefatos quando existem e travessão quando não', () => {
    render(<StageTable stages={awaitingRun().stages} />);
    expect(screen.getByText(/spec\.md/)).toBeInTheDocument();
    expect(screen.getAllByText('—').length).toBeGreaterThan(0);
  });
});

describe('EventLog', () => {
  it('é uma região de log com aria-live polite', () => {
    render(<EventLog events={[makeEvent(1), makeEvent(2)]} error={null} />);
    const log = screen.getByRole('log', { name: 'Eventos do run' });
    expect(log).toHaveAttribute('aria-live', 'polite');
    expect(within(log).getAllByRole('listitem')).toHaveLength(2);
  });

  it('mostra estado vazio e o erro de polling sem esconder os eventos', () => {
    const { rerender } = render(<EventLog events={[]} error={null} />);
    expect(screen.getByText('Nenhum evento ainda.')).toBeInTheDocument();
    rerender(<EventLog events={[makeEvent(1)]} error={new Error('rede')} />);
    expect(screen.getByRole('alert')).toHaveTextContent('Falha ao atualizar eventos');
    expect(screen.getByText('evento 1')).toBeInTheDocument();
  });

  it('mostra o rótulo da etapa ou o marcador geral do evento', () => {
    render(<EventLog events={[makeEvent(1), { ...makeEvent(2), stage: null, level: 'ERROR' }]} error={null} />);
    expect(screen.getByText('PLAN')).toBeInTheDocument();
    expect(screen.getByText('GERAL')).toBeInTheDocument();
    expect(screen.getByText('Erro')).toBeInTheDocument();
  });
});

describe('DecisionPanel', () => {
  const setup = (run = awaitingRun()) => {
    const onUpdated = vi.fn();
    const onConflict = vi.fn();
    render(<DecisionPanel run={run} onUpdated={onUpdated} onConflict={onConflict} />);
    return { onUpdated, onConflict, user: userEvent.setup(), run };
  };

  it('não renderiza nada quando nenhuma etapa aguarda aprovação', () => {
    const { container } = render(<DecisionPanel run={runningRun()} onUpdated={vi.fn()} onConflict={vi.fn()} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('aprova a etapa aguardando com o revisor informado', async () => {
    const { user, onUpdated, run } = setup();
    const spy = vi.spyOn(api, 'decide').mockResolvedValue(run);
    await user.type(screen.getByLabelText('Revisor'), 'ana');
    await user.click(screen.getByRole('button', { name: 'Aprovar' }));
    expect(spy).toHaveBeenCalledWith(run.id, 'PLAN', { decision: 'APPROVE', reviewer: 'ana' });
    expect(onUpdated).toHaveBeenCalledWith(run);
    spy.mockRestore();
  });

  it('exige comentário para rejeitar e não chama a API sem ele', async () => {
    const { user } = setup();
    const spy = vi.spyOn(api, 'decide');
    await user.type(screen.getByLabelText('Revisor'), 'ana');
    await user.click(screen.getByRole('button', { name: 'Rejeitar' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Informe um comentário para rejeitar');
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it('rejeita com comentário e envia o texto', async () => {
    const { user, run } = setup();
    const spy = vi.spyOn(api, 'decide').mockResolvedValue(run);
    await user.type(screen.getByLabelText('Revisor'), 'ana');
    await user.type(screen.getByLabelText(/Comentário/), 'faltam critérios');
    await user.click(screen.getByRole('button', { name: 'Rejeitar' }));
    expect(spy).toHaveBeenCalledWith(run.id, 'PLAN', { decision: 'REJECT', reviewer: 'ana', comment: 'faltam critérios' });
    spy.mockRestore();
  });

  it('exige o revisor antes de qualquer decisão', async () => {
    const { user } = setup();
    await user.click(screen.getByRole('button', { name: 'Aprovar' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Informe o revisor');
  });

  it('trata 409 avisando que a etapa mudou e pedindo atualização', async () => {
    const { user, onConflict } = setup();
    const spy = vi.spyOn(api, 'decide').mockRejectedValue(new ApiError('x', 409, 'STAGE_NOT_AWAITING_APPROVAL', null));
    await user.type(screen.getByLabelText('Revisor'), 'ana');
    await user.click(screen.getByRole('button', { name: 'Aprovar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('não está mais aguardando aprovação');
    expect(onConflict).toHaveBeenCalled();
    spy.mockRestore();
  });

  it('mostra a mensagem de outros erros da API e desabilita os botões durante o envio', async () => {
    const { user } = setup();
    let fail: (e: Error) => void = () => {};
    const spy = vi.spyOn(api, 'decide').mockReturnValue(new Promise((_r, reject) => { fail = reject; }));
    await user.type(screen.getByLabelText('Revisor'), 'ana');
    await user.click(screen.getByRole('button', { name: 'Aprovar' }));
    expect(screen.getByRole('button', { name: 'Aprovar' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Rejeitar' })).toBeDisabled();
    fail(new Error('Servidor indisponível'));
    expect(await screen.findByRole('alert')).toHaveTextContent('Servidor indisponível');
    expect(screen.getByRole('button', { name: 'Aprovar' })).toBeEnabled();
    spy.mockRestore();
  });
});
