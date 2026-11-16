/**
 * HappyTraveler — Trusted Client IP Resolution (APP-01)
 *
 * Secure client IP derivation conforming to Render's reverse-proxy architecture:
 * 1. Render load balancer terminates TLS and appends the incoming connecting IP
 *    to the END (rightmost) of the X-Forwarded-For header chain.
 * 2. Preceding entries in X-Forwarded-For can be arbitrarily injected by an adversarial client
 *    and are strictly discarded.
 * 3. Client-controlled headers (X-Real-IP, True-Client-IP) are rejected unless explicitly
 *    configured behind a verified ingress.
 * 4. CF-Connecting-IP is trusted ONLY when TRUST_CLOUDFLARE_EDGE === 'true'.
 * 5. Validates IP syntax via net.isIP (IPv4/IPv6) to prevent header injection attacks.
 * 6. Fails safe under production FAIL_CLOSED policy when trustworthy IP cannot be established.
 */

import net from 'net';

export interface TrustedIpOptions {
  trustedProxyDepth?: number; // Default 1 for Render reverse-proxy
  isCloudflareTrusted?: boolean;
  failMode?: 'FAIL_CLOSED' | 'LOCAL_FALLBACK_STRICT';
}

/**
 * Extracts and validates the trusted client IP address.
 * Accepts either a Headers object or a Request object containing headers.
 */
export function getTrustedClientIp(
  source: Headers | { get: (name: string) => string | null } | { headers: Headers | { get: (name: string) => string | null } },
  options: TrustedIpOptions = {}
): string {
  const headers = (source && 'headers' in source && source.headers) ? (source.headers as any) : (source as any);
  const isCloudflare = options.isCloudflareTrusted ?? (process.env.TRUST_CLOUDFLARE_EDGE === 'true');
  const proxyDepth = options.trustedProxyDepth ?? 1;

  // 1. Cloudflare Edge Verification (Only when explicitly configured)
  if (isCloudflare) {
    const cfIp = headers.get('cf-connecting-ip')?.trim();
    if (cfIp && net.isIP(cfIp)) {
      return cfIp;
    }
  }

  // 2. Reverse-Proxy Boundary (Render: rightmost IP appended by ingress)
  const forwarded = headers.get('x-forwarded-for');
  if (forwarded && forwarded.trim()) {
    const rawIps = forwarded
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s.length > 0 && s.toLowerCase() !== 'unknown');

    if (rawIps.length > 0) {
      // The trusted reverse proxy appends to the rightmost end.
      // Preceding IPs could be forged by the client.
      const targetIndex = Math.max(0, rawIps.length - proxyDepth);
      const candidateIp = rawIps[targetIndex];

      if (net.isIP(candidateIp)) {
        return candidateIp;
      }
    }
  }

  // 3. Fallback / Direct Requests
  const isProduction =
    process.env.NODE_ENV === 'production' ||
    process.env.RENDER === 'true';

  if (!isProduction) {
    return '127.0.0.1';
  }

  // In production without valid proxy header, fail safely
  const failMode = options.failMode || process.env.RATE_LIMIT_FAIL_MODE || 'FAIL_CLOSED';
  if (failMode === 'FAIL_CLOSED') {
    return 'untrusted_direct_connection';
  }

  return '127.0.0.1';
}
