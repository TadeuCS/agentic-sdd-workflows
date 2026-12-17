import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { api } from '../src/api/client.ts';
import { App } from '../src/App.tsx';
import { parseRoute } from '../src/route.ts';
import { awaitingRun, summaryOf, workersStatus } from './fixtures.ts';

beforeEach(() => {
  window.location.hash = '';
  localStorage.clear();
  document.documentElement.removeAttribute('data-theme');
  vi.spyOn(api, 'listRuns').mockResolvedValue([summaryOf(awaitingRun())]);
  vi.spyOn(api, 'getRun').mockResolvedValue(awaitingRun());
  vi.spyOn(api, 'listEvents').mockResolvedValue([]);
  vi.spyOn(api, 'getWorkers').mockResolvedValue(workersStatus(1));
});
afterEach(() => vi.restoreAllMocks());

describe('parseRoute', () => {
  it.each([
    ['', { name: 'runs' }],
    ['#/', { name: 'runs' }],
    ['#/workers', { name: 'workers' }],
    ['#/runs/abc-1', { name: 'run', id: 'abc-1' }],
    ['#/runs/a%2Fb', { name: 'run', id: 'a/b' }],
    ['#/qualquer-coisa', { name: 'runs' }],
  ])('interpreta "%s"', (hash, expected) => {
    expect(parseRoute(hash)).toEqual(expected);
  });
});

describe('App', () => {
  it('renderiza a lista de runs na rota inicial com navegação principal', async () => {
    render(<App />);
    expect(screen.getByRole('navigation', { name: 'Principal' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Runs' })).toHaveAttribute('aria-current', 'page');
    expect(await screen.findByRole('link', { name: /Limite de crédito/ })).toBeInTheDocument();
  });

  it('navega entre as telas pelo hash e atualiza aria-current', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('link', { name: 'Workers' }));
    expect(await screen.findByText('worker-1')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Workers' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Runs' })).not.toHaveAttribute('aria-current');
  });

  it('reage a mudança de hash para o detalhe do run', async () => {
    render(<App />);
    act(() => { window.location.hash = `#/runs/${awaitingRun().id}`; });
    expect(await screen.findByRole('heading', { name: 'Limite de crédito' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Runs' })).toHaveAttribute('aria-current', 'page');
  });

  it('alterna o tema, aplica no documento e persiste a escolha', async () => {
    const user = userEvent.setup();
    render(<App />);
    expect(document.documentElement).toHaveAttribute('data-theme', 'dark');
    await user.click(screen.getByRole('button', { name: /Tema escuro/ }));
    await waitFor(() => expect(document.documentElement).toHaveAttribute('data-theme', 'light'));
    expect(localStorage.getItem('sdd-theme')).toBe('light');
    expect(screen.getByRole('button', { name: /Tema claro/ })).toBeInTheDocument();
  });

  it('restaura o tema salvo e ignora valores inválidos', () => {
    localStorage.setItem('sdd-theme', 'light');
    const { unmount } = render(<App />);
    expect(document.documentElement).toHaveAttribute('data-theme', 'light');
    unmount();
    localStorage.setItem('sdd-theme', 'neon');
    render(<App />);
    expect(document.documentElement).toHaveAttribute('data-theme', 'dark');
  });

  it('oferece um link para pular ao conteúdo principal', () => {
    render(<App />);
    expect(screen.getByRole('link', { name: 'Pular para o conteúdo' })).toHaveAttribute('href', '#main');
    expect(screen.getByRole('main')).toHaveAttribute('id', 'main');
  });
});
