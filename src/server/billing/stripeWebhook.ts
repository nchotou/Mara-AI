import { createHmac, timingSafeEqual } from 'node:crypto';

const REPLAY_TOLERANCE_SECONDS = 300;

/** Computes a Stripe-compatible `t=<ts>,v1=<hmac>` signature header. */
export function computeStripeSignature(rawBody: string, secret: string, timestampSec: number): string {
  const signedPayload = `${timestampSec}.${rawBody}`;
  const sigHex = createHmac('sha256', secret).update(signedPayload, 'utf8').digest('hex');
  return `t=${timestampSec},v1=${sigHex}`;
}

/** Verifies a Stripe webhook signature header in constant time within a 5-minute window. */
export function verifyStripeSignature(
  rawBody: string,
  header: string | undefined,
  secret: string,
  nowSec: number = Math.floor(Date.now() / 1000),
): boolean {
  if (!header || !secret) return false;
  let timestamp: number | null = null;
  const signatures: string[] = [];

  for (const part of header.split(',')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = part.slice(0, eqIdx).trim();
    const val = part.slice(eqIdx + 1).trim();
    if (key === 't') {
      const parsed = Number(val);
      if (Number.isFinite(parsed)) timestamp = parsed;
    } else if (key === 'v1' && val) {
      signatures.push(val);
    }
  }

  if (timestamp === null || signatures.length === 0) return false;
  if (Math.abs(nowSec - timestamp) > REPLAY_TOLERANCE_SECONDS) return false;

  const expectedHex = createHmac('sha256', secret).update(`${timestamp}.${rawBody}`, 'utf8').digest('hex');
  const expectedBuf = Buffer.from(expectedHex, 'hex');

  return signatures.some((candidate) => {
    try {
      const actualBuf = Buffer.from(candidate, 'hex');
      return actualBuf.length === expectedBuf.length && timingSafeEqual(actualBuf, expectedBuf);
    } catch {
      return false;
    }
  });
}
