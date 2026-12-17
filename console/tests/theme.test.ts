import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(resolve(process.cwd(), 'src/styles.css'), 'utf8');

function vars(selector: string): Record<string, string> {
  const block = css.split(selector)[1]?.split('}')[0] ?? '';
  return Object.fromEntries([...block.matchAll(/--([\w-]+):\s*(#[0-9a-fA-F]{6})/g)].map((m) => [m[1], m[2]]));
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * (r as number) + 0.7152 * (g as number) + 0.0722 * (b as number);
}

const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return ((hi as number) + 0.05) / ((lo as number) + 0.05);
};

const PAIRS: [string, string][] = [
  ['text', 'bg'], ['text', 'surface'], ['muted', 'bg'], ['muted', 'surface'],
  ['accent', 'bg'], ['accent', 'surface'], ['ok', 'surface'], ['warn', 'surface'], ['danger', 'surface'],
  ['on-accent', 'accent'], ['on-ok', 'ok'], ['on-danger', 'danger'],
];

describe.each([['dark', ":root[data-theme='dark']"], ['light', ":root[data-theme='light']"]])('contraste do tema %s', (_name, selector) => {
  const theme = vars(selector);

  it('usa as cores base do mockup no tema escuro', () => {
    if (_name === 'dark') expect(theme).toMatchObject({ bg: '#0F172A', surface: '#1E293B', accent: '#38BDF8', ok: '#10B981' });
  });

  it.each(PAIRS)('o par %s sobre %s tem contraste >= 4,5:1', (fg, bg) => {
    expect(theme[fg], `${fg} definido`).toBeDefined();
    expect(contrast(theme[fg] as string, theme[bg] as string)).toBeGreaterThanOrEqual(4.5);
  });
});
