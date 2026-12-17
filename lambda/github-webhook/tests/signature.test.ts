import { describe, expect, it } from 'vitest';
import { verifySignature } from '../src/signature.js';

// Vetor publicado na documentacao do GitHub (Validating webhook deliveries).
const SECRET = "It's a Secret to Everybody";
const BODY = Buffer.from('Hello, World!');
const VALID = 'sha256=757107ea0eb2509fc211221cce984b8a37570b6d7586c22c46f4379c8b043e17';

describe('verifySignature', () => {
  it('aceita o vetor conhecido do GitHub', () => {
    expect(verifySignature(BODY, VALID, SECRET)).toBe(true);
  });

  it('rejeita quando um byte do corpo muda', () => {
    expect(verifySignature(Buffer.from('Hello, World?'), VALID, SECRET)).toBe(false);
  });

  it('rejeita segredo diferente', () => {
    expect(verifySignature(BODY, VALID, 'outro')).toBe(false);
  });

  it('rejeita cabecalho ausente, sem prefixo, com tamanho errado ou nao hexadecimal', () => {
    expect(verifySignature(BODY, undefined, SECRET)).toBe(false);
    expect(verifySignature(BODY, VALID.slice('sha256='.length), SECRET)).toBe(false);
    expect(verifySignature(BODY, 'sha256=abcd', SECRET)).toBe(false);
    expect(verifySignature(BODY, 'sha256=' + 'zz'.repeat(32), SECRET)).toBe(false);
  });

  it('rejeita segredo vazio', () => {
    expect(verifySignature(BODY, VALID, '')).toBe(false);
  });
});
