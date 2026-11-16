/**
 * HappyTraveler — Next.js Server Startup Security Instrumentation
 *
 * Executes before the Next.js server accepts incoming requests.
 * Validates critical environment configurations:
 * 1. GUEST_TOKEN_SECRET cryptographic entropy and configuration.
 * 2. REDIS_URL / KEYVALUE_URL distributed rate limiter configuration in production.
 */

export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs' || !process.env.NEXT_RUNTIME) {
    const { validateGuestTokenConfig } = await import('./lib/auth/guest-token');
    const { validateRateLimiterConfig } = await import('./lib/rate-limiter');

    const guestConfig = validateGuestTokenConfig();
    if (!guestConfig.valid) {
      console.error('[STARTUP SECURITY ERROR: GUEST AUTH]', guestConfig.error);
      if (process.env.NODE_ENV === 'production') {
        throw new Error(guestConfig.error);
      }
    }

    const rateConfig = validateRateLimiterConfig();
    if (!rateConfig.valid) {
      console.error('[STARTUP SECURITY ERROR: RATE LIMITING]', rateConfig.error);
      if (process.env.NODE_ENV === 'production') {
        throw new Error(rateConfig.error);
      }
    }
  }
}
