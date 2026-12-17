import { createHmac, timingSafeEqual } from 'node:crypto';

const PREFIX = 'sha256=';

/** Confere X-Hub-Signature-256 sobre os bytes crus, em tempo constante. */
export function verifySignature(rawBody: Buffer, header: string | undefined, secret: string): boolean {
  if (!secret || !header?.startsWith(PREFIX)) return false;
  const received = header.slice(PREFIX.length);
  if (!/^[0-9a-f]{64}$/i.test(received)) return false;
  const expected = createHmac('sha256', secret).update(rawBody).digest();
  return timingSafeEqual(expected, Buffer.from(received, 'hex'));
}
