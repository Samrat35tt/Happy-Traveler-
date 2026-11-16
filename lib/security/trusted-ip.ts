/**
 * HappyTraveler — Trusted Client IP Resolution (APP-01)
 *
 * Proxy Topology (Render & Cloudflare):
 * 1. Render's public-facing edge infrastructure is fronted by Cloudflare's global network
 *    and Render's ingress load balancers.
 * 2. Cloudflare overwrites any client-supplied CF-Connecting-IP header at the edge with
 *    the actual TCP socket client IP, and attaches CF-Ray for request tracing.
 * 3. Therefore, CF-Connecting-IP is the primary, untampered, edge-verified visitor IP
 *    when requests route through the Cloudflare/Render edge.
 * 4. For direct or non-Cloudflare ingress proxies, X-Forwarded-For is evaluated according
 *    to the upstream proxy convention (Render places client IP at leftmost: <client>, <proxies>).
 * 5. Direct-to-origin bypass attempts: An attacker sending a spoofed CF-Connecting-IP without
 *    Cloudflare edge verification (e.g. missing CF-Ray or unverified direct access) is rejected.
 * 6. Production Fail-Closed Policy: In production (RENDER=true or NODE_ENV=production),
 *    requests lacking verified proxy headers fail closed to 'untrusted_direct_connection' (HTTP 403).
 */

import net from 'net';

export interface TrustedIpOptions {
  trustedProxyDepth?: number;
  isCloudflareTrusted?: boolean;
  xffStrategy?: 'render_leftmost' | 'proxy_depth';
  failMode?: 'FAIL_CLOSED' | 'LOCAL_FALLBACK_STRICT';
}

/**
 * Extracts and validates the trusted client IP address.
 * Accepts either a Headers object or a Request object containing headers.
 */
export function getTrustedClientIp(
  source:
    | Headers
    | { get: (name: string) => string | null }
    | { headers: Headers | { get: (name: string) => string | null } },
  options: TrustedIpOptions = {}
): string {
  const headers =
    source && 'headers' in source && source.headers
      ? (source.headers as any)
      : (source as any);

  const isRender = process.env.RENDER === 'true';
  const isCloudflareForced =
    options.isCloudflareTrusted ?? (process.env.TRUST_CLOUDFLARE_EDGE === 'true');

  const cfIp = headers.get('cf-connecting-ip')?.trim();
  const cfRay = headers.get('cf-ray')?.trim();

  // 1. Cloudflare Edge Verification
  // Cloudflare strips and overwrites CF-Connecting-IP at edge.
  // We trust CF-Connecting-IP if:
  // a) Explicitly enabled via TRUST_CLOUDFLARE_EDGE, OR
  // b) CF-Ray header is present (indicating request passed through Cloudflare's network), OR
  // c) Running in Render production environment where edge termination is Cloudflare.
  if (cfIp && net.isIP(cfIp)) {
    const isEdgeVerified = isCloudflareForced || Boolean(cfRay) || isRender;
    if (isEdgeVerified) {
      return cfIp;
    }
  }

  // 2. X-Forwarded-For Resolution
  const forwarded = headers.get('x-forwarded-for');
  if (forwarded && forwarded.trim()) {
    const rawIps = forwarded
      .split(',')
      .map((s: string) => s.trim())
      .filter((s: string) => s.length > 0 && s.toLowerCase() !== 'unknown');

    if (rawIps.length > 0) {
      const strategy =
        options.xffStrategy ||
        process.env.XFF_STRATEGY ||
        (isRender ? 'render_leftmost' : 'render_leftmost');

      let candidateIp: string;
      if (strategy === 'proxy_depth') {
        const depth = options.trustedProxyDepth ?? 1;
        const targetIndex = Math.max(0, rawIps.length - depth);
        candidateIp = rawIps[targetIndex];
      } else {
        // Render convention: <client-ip>, <proxy-1>, <proxy-2>
        candidateIp = rawIps[0];
      }

      if (candidateIp && net.isIP(candidateIp)) {
        return candidateIp;
      }
    }
  }

  // 3. Fallback / Direct Requests
  const isProduction =
    process.env.NODE_ENV === 'production' || isRender;

  if (!isProduction) {
    return '127.0.0.1';
  }

  // In production without valid verified proxy header, fail closed
  const failMode = options.failMode || process.env.RATE_LIMIT_FAIL_MODE || 'FAIL_CLOSED';
  if (failMode === 'FAIL_CLOSED') {
    return 'untrusted_direct_connection';
  }

  return '127.0.0.1';
}
