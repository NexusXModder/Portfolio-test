import { randomUUID } from 'node:crypto';

const SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

export async function verifyTurnstile({ token, secret, hostname, action = 'login', fetchImpl = fetch }) {
  if (
    typeof token !== 'string' || token.length === 0 || token.length > 2048 ||
    typeof secret !== 'string' || secret.length === 0 ||
    typeof hostname !== 'string' || hostname.length === 0 ||
    !['login', 'contact'].includes(action)
  ) return false;

  try {
    const response = await fetchImpl(SITEVERIFY_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        secret,
        response: token,
        idempotency_key: randomUUID(),
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) return false;

    const result = await response.json();
    return result?.success === true &&
      typeof result.hostname === 'string' &&
      result.hostname.toLowerCase() === hostname.toLowerCase() &&
      result.action === action;
  } catch {
    return false;
  }
}
