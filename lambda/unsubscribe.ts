import { createHmac, timingSafeEqual } from 'crypto';

export interface UnsubscribePayload {
  exchangeId: string;
  userSub: string;
}

function getSecret(overrideSecret?: string): string {
  return (
    overrideSecret ||
    process.env.UNSUBSCRIBE_SECRET ||
    'dev-local-unsubscribe-secret-change-in-prod'
  );
}

/**
 * Creates a compact HMAC-SHA256 signed token authorizing one-click email
 * opt-out for a single (exchangeId, userSub) pair without requiring a JWT session.
 */
export function createUnsubscribeToken(
  exchangeId: string,
  userSub: string,
  overrideSecret?: string
): string {
  const payload = Buffer.from(
    JSON.stringify({ e: exchangeId, u: userSub }),
    'utf8'
  ).toString('base64url');
  const sig = createHmac('sha256', getSecret(overrideSecret))
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

/**
 * Verifies an unsubscribe token using constant-time comparison.
 */
export function verifyUnsubscribeToken(
  token: string,
  overrideSecret?: string
): UnsubscribePayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, providedSig] = parts;
  if (!payloadB64 || !providedSig) return null;

  const expectedSig = createHmac('sha256', getSecret(overrideSecret))
    .update(payloadB64)
    .digest('base64url');

  const a = Buffer.from(providedSig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return null;
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(payloadB64, 'base64url').toString('utf8')
    ) as { e?: unknown; u?: unknown };
    if (typeof parsed.e !== 'string' || typeof parsed.u !== 'string') {
      return null;
    }
    if (!parsed.e || !parsed.u) return null;
    return { exchangeId: parsed.e, userSub: parsed.u };
  } catch {
    return null;
  }
}
