import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { api, ApiError } from '../src/api/client.ts';
import { RunsPage } from '../src/pages/RunsPage.tsx';
import { RunDetailPage } from '../src/pages/RunDetailPage.tsx';
import { WorkersPage } from '../src/pages/WorkersPage.tsx';
import { awaitingRun, failedRun, makeEvent, runningRun, succeededRun, summaryOf, workersStatus } from './fixtures.ts';

afterEach(() => vi.restoreAllMocks());

describe('RunsPage', () => {
  it('mostra o estado de carregamento e depois a lista de runs com links para o detalhe', async () => {
    vi.spyOn(api, 'listRuns').mockResolvedValue([summaryOf(awaitingRun()), summaryOf(failedRun())]);
    render(<RunsPage />);
    expect(screen.getByRole('status')).toHaveTextContent('Carregando runs');
    const link = await screen.findByRole('link', { name: /Limite de crédito/ });
    expect(link).toHaveAttribute('href', `#/runs/${awaitingRun().id}`);
    expect(screen.getByText('Webhook de pagamento')).toBeInTheDocument();
  });

  it('filtra por status e refaz a consulta com o filtro escolhido', async () => {
    const spy = vi.spyOn(api, 'listRuns').mockResolvedValue([summaryOf(failedRun())]);
    const user = userEvent.setup();
    render(<RunsPage />);
    await screen.findByRole('link', { name: /Webhook/ });
    await user.selectOptions(screen.getByLabelText('Status'), 'FAILED');
    await waitFor(() => expect(spy).toHaveBeenLastCalledWith({ status: 'FAILED' }, expect.any(AbortSignal)));
  });

  it('mostra estado vazio com o filtro ativo', async () => {
    vi.spyOn(api, 'listRuns').mockResolvedValue([]);
    render(<RunsPage />);
    expect(await screen.findByText('Nenhum run encontrado.')).toBeInTheDocument();
  });

  it('mostra erro acessível e permite tentar novamente', async () => {
    const spy = vi.spyOn(api, 'listRuns').mockRejectedValueOnce(new Error('sem rede')).mockResolvedValue([summaryOf(failedRun())]);
    const user = userEvent.setup();
    render(<RunsPage />);
    expect(await screen.findByRole('alert')).toHaveTextContent('sem rede');
    await user.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(await screen.findByRole('link', { name: /Webhook/ })).toBeInTheDocument();
    expect(spy).toHaveBeenCalledTimes(2);
  });
});

describe('RunDetailPage', () => {
  const stub = (run = awaitingRun()) => {
    vi.spyOn(api, 'getRun').mockResolvedValue(run);
    vi.spyOn(api, 'listEvents').mockResolvedValue([makeEvent(1, 'Etapa PLAN iniciada')]);
  };

  it('mostra pipeline, tabela, regras de negócio, eventos e o painel de aprovação', async () => {
    stub();
    render(<RunDetailPage id={awaitingRun().id} pollMs={10_000} />);
    expect(screen.getByRole('status')).toHaveTextContent('Carregando run');
    expect(await screen.findByRole('heading', { name: 'Limite de crédito' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /Pipeline SDD/ })).toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'Etapas do run' })).toBeInTheDocument();
    expect(screen.getByText(/regra-credito-001/)).toBeInTheDocument();
    expect(screen.getByText('Regra de limite de crédito, seção 2.1', { exact: false })).toBeInTheDocument();
    expect(await screen.findByText('Etapa PLAN iniciada')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Aprovar' })).toBeInTheDocument();
  });

  it('não mostra botões de aprovação quando nenhuma etapa aguarda decisão', async () => {
    stub(runningRun());
    render(<RunDetailPage id={runningRun().id} pollMs={10_000} />);
    await screen.findByRole('heading', { name: 'Exportação de relatórios' });
    expect(screen.queryByRole('button', { name: 'Aprovar' })).not.toBeInTheDocument();
  });

  it('indica quando não há regras de negócio citadas', async () => {
    stub({ ...succeededRun(), businessRules: [] });
    render(<RunDetailPage id={succeededRun().id} pollMs={10_000} />);
    expect(await screen.findByText('Nenhuma regra de negócio citada.')).toBeInTheDocument();
  });

  it('atualiza o run após aprovar, sem nova consulta ao servidor', async () => {
    stub();
    const approved = { ...awaitingRun(), status: 'RUNNING' as const, currentStage: 'TDD' as const };
    approved.stages = approved.stages.map((s) => (s.name === 'PLAN' ? { ...s, status: 'APPROVED' as const } : s));
    vi.spyOn(api, 'decide').mockResolvedValue(approved);
    const user = userEvent.setup();
    render(<RunDetailPage id={awaitingRun().id} pollMs={10_000} />);
    await screen.findByRole('button', { name: 'Aprovar' });
    await user.type(screen.getByLabelText('Revisor'), 'ana');
    await user.click(screen.getByRole('button', { name: 'Aprovar' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Aprovar' })).not.toBeInTheDocument());
    expect(screen.getAllByText('Em execução').length).toBeGreaterThan(0);
  });

  it('recarrega o run quando a decisão resulta em 409', async () => {
    stub();
    const spy = vi.mocked(api.getRun);
    vi.spyOn(api, 'decide').mockRejectedValue(new ApiError('x', 409, 'STAGE_NOT_AWAITING_APPROVAL', null));
    const user = userEvent.setup();
    render(<RunDetailPage id={awaitingRun().id} pollMs={10_000} />);
    await screen.findByRole('button', { name: 'Aprovar' });
    await user.type(screen.getByLabelText('Revisor'), 'ana');
    await user.click(screen.getByRole('button', { name: 'Aprovar' }));
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(2));
    expect(await screen.findByRole('alert')).toHaveTextContent('não está mais aguardando');
  });

  it('mostra 404 de run inexistente com link de volta', async () => {
    vi.spyOn(api, 'getRun').mockRejectedValue(new ApiError('Run não encontrado', 404, 'RUN_NOT_FOUND', 't'));
    vi.spyOn(api, 'listEvents').mockResolvedValue([]);
    render(<RunDetailPage id="x" pollMs={10_000} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Run não encontrado');
    expect(screen.getByRole('link', { name: /Voltar/ })).toHaveAttribute('href', '#/');
  });

  it('mostra erro genérico com botão de nova tentativa', async () => {
    const spy = vi.spyOn(api, 'getRun').mockRejectedValueOnce(new Error('falha')).mockResolvedValue(failedRun());
    vi.spyOn(api, 'listEvents').mockResolvedValue([]);
    const user = userEvent.setup();
    render(<RunDetailPage id={failedRun().id} pollMs={10_000} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('falha');
    await user.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(await screen.findByRole('heading', { name: 'Webhook de pagamento' })).toBeInTheDocument();
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it('mantém o log de eventos como região viva dentro do detalhe', async () => {
    stub();
    render(<RunDetailPage id={awaitingRun().id} pollMs={10_000} />);
    const log = await screen.findByRole('log', { name: 'Eventos do run' });
    await within(log).findByText('Etapa PLAN iniciada');
    expect(log).toHaveAttribute('aria-live', 'polite');
  });
});

describe('WorkersPage', () => {
  it('mostra réplicas 0 como scale-to-zero ativo, fila e lista vazia de workers', async () => {
    vi.spyOn(api, 'getWorkers').mockResolvedValue({ ...workersStatus(0), replicas: { current: 0, desired: 0, min: 0, max: 10 } });
    render(<WorkersPage pollMs={10_000} />);
    expect(screen.getByRole('status')).toHaveTextContent('Carregando workers');
    expect(await screen.findByText('Scale-to-zero ativo')).toBeInTheDocument();
    expect(screen.getByText('Nenhum worker em execução.')).toBeInTheDocument();
    expect(screen.getByText('sdd-run-requests')).toBeInTheDocument();
  });

  it('mostra réplicas atuais e desejadas, mensagens e a lista de workers', async () => {
    vi.spyOn(api, 'getWorkers').mockResolvedValue(workersStatus(3));
    render(<WorkersPage pollMs={10_000} />);
    expect(await screen.findByText('worker-1')).toBeInTheDocument();
    const meter = screen.getByRole('meter', { name: 'Réplicas atuais' });
    expect(meter).toHaveAttribute('aria-valuenow', '3');
    expect(meter).toHaveAttribute('aria-valuemax', '10');
    expect(screen.getByTestId('desired')).toHaveTextContent('3');
    expect(screen.getByTestId('visible')).toHaveTextContent('8');
    expect(screen.getByTestId('inflight')).toHaveTextContent('2');
    expect(screen.queryByText('Scale-to-zero ativo')).not.toBeInTheDocument();
    expect(screen.getByText('Ocupado')).toBeInTheDocument();
    expect(screen.getAllByText('Ocioso')).toHaveLength(2);
  });

  it('mostra erro com nova tentativa', async () => {
    const spy = vi.spyOn(api, 'getWorkers').mockRejectedValueOnce(new Error('fora do ar')).mockResolvedValue(workersStatus(1));
    const user = userEvent.setup();
    render(<WorkersPage pollMs={10_000} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('fora do ar');
    await user.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(await screen.findByText('worker-1')).toBeInTheDocument();
    expect(spy).toHaveBeenCalledTimes(2);
  });
});
