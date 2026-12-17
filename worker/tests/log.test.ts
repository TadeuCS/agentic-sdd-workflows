import { describe, expect, it, vi } from 'vitest';
import { jsonLogger } from '../src/log.js';

describe('jsonLogger', () => {
  it('escreve uma linha JSON com timestamp', () => {
    const spy = vi.spyOn(console, 'log').mockImplementation(() => {});
    jsonLogger({ level: 'info', msg: 'x' });
    const line = JSON.parse(spy.mock.calls[0]![0] as string);
    expect(line).toMatchObject({ level: 'info', msg: 'x' });
    expect(typeof line.at).toBe('string');
    spy.mockRestore();
  });
});
