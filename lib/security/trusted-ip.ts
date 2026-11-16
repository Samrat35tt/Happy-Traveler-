/**
 * HappyTraveler — Trusted Client IP & Origin Verification (APP-01)
 *
 * Network Trust Boundary Architecture:
 * 1. Render web services have public origins (e.g. https://<service>.onrender.com).
 * 2. An adversarial client can attempt direct-to-origin access, supplying forged
 *    CF-Connecting-IP, CF-Ray, or X-Forwarded-For headers.
 * 3. Therefore, CF-Ray is strictly a request-tracing header, and environment flags (RENDER=true)
 *    alone NEVER constitute proof of authentic Cloudflare edge ingress.
 * 4. Authoritative Cloudflare Origin Verification (X-Origin-Verify):
 *    - Cloudflare Request Header Transform Rules allow setting custom headers such as 'X-Origin-Verify'.
 *      (Note: Cloudflare blocks Request Header Transform Rules from modifying headers starting with 'cf-').
 *    - The Transform Rule is configured to "Set static" on 'X-Origin-Verify' with a pre-shared secret,
 *      which automatically overwrites any client-supplied header of the same name.
 *    - The application verifies this header using constant-time comparison (crypto.timingSafeEqual).
 *    - If CLOUDFLARE_ORIGIN_SECRET is configured, matching X-Origin-Verify cryptographically proves
 *      the request passed through Cloudflare's edge.
 * 5. Connecting Peer CIDR Fallback:
 *    - If CLOUDFLARE_ORIGIN_SECRET is unset, the connecting peer IP to Render's load balancer
 *      (rightmost hop in X-Forwarded-For) is validated against Cloudflare's published CIDRs.
 * 6. Origin Rejection & Direct Render Ingress:
 *    - If Cloudflare origin verification fails:
 *      * Client-supplied CF-Connecting-IP and CF-Ray headers are strictly DISCARDED as untrusted.
 *      * If REQUIRE_CLOUDFLARE_ORIGIN=true, the request fails closed to 'untrusted_direct_connection' (HTTP 403).
 *      * Otherwise, if direct Render ingress is permitted, the client IP is extracted from Render's
 *        trusted reverse-proxy boundary in X-Forwarded-For (depth 1 from right: rawIps[rawIps.length - depth]),
 *        discarding attacker-prepended IP chains.
 * 7. Missing or malformed proxy identities fail closed to 'untrusted_direct_connection' in production.
 */

import net from 'net';
import crypto from 'crypto';

export interface TrustedIpOptions {
  trustedProxyDepth?: number;
  cloudflareOriginSecret?: string;
  isCloudflareTrusted?: boolean;
  requireCloudflareOrigin?: boolean;
  xffStrategy?: 'render_leftmost' | 'proxy_depth';
  failMode?: 'FAIL_CLOSED' | 'LOCAL_FALLBACK_STRICT';
}

/**
 * Official Cloudflare IPv4 CIDR ranges.
 * https://www.cloudflare.com/ips-v4/
 */
export const CLOUDFLARE_IPV4_CIDRS = [
  '173.245.48.0/20',
  '103.21.244.0/22',
  '103.22.200.0/22',
  '103.31.4.0/22',
  '141.101.64.0/18',
  '108.162.192.0/18',
  '190.93.240.0/20',
  '188.114.96.0/20',
  '197.234.240.0/22',
  '198.41.128.0/17',
  '162.158.0.0/15',
  '104.16.0.0/13',
  '104.24.0.0/14',
  '172.64.0.0/13',
  '131.0.72.0/22',
];

/**
 * Convert IPv4 address string to 32-bit unsigned integer.
 */
function ipv4ToLong(ip: string): number {
  return ip.split('.').reduce((acc, octet) => ((acc << 8) + parseInt(octet, 10)) >>> 0, 0);
}

/**
 * Checks whether an IPv4 address falls within a CIDR subnet.
 */
export function isIpInCidr(ip: string, cidr: string): boolean {
  if (!ip || !net.isIPv4(ip)) return false;
  const [range, bitsStr] = cidr.split('/');
  const bits = parseInt(bitsStr, 10);
  if (isNaN(bits) || bits < 0 || bits > 32) return false;
  const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
  const ipLong = ipv4ToLong(ip);
  const rangeLong = ipv4ToLong(range);
  return (ipLong & mask) === (rangeLong & mask);
}

/**
 * Determines whether an IP belongs to Cloudflare's published edge network.
 */
export function isCloudflareEdgeIp(ip: string): boolean {
  if (!ip || !net.isIPv4(ip)) return false;
  for (const cidr of CLOUDFLARE_IPV4_CIDRS) {
    if (isIpInCidr(ip, cidr)) {
      return true;
    }
  }
  return false;
}

/**
 * Constant-time comparison of pre-shared origin verification secrets.
 * Prevents timing attacks when validating the X-Origin-Verify header.
 */
function verifyOriginSecret(
  providedSecret: string | null | undefined,
  expectedSecret: string | null | undefined
): boolean {
  if (!providedSecret || !expectedSecret) return false;
  const provBuf = Buffer.from(providedSecret.trim());
  const expBuf = Buffer.from(expectedSecret.trim());
  if (provBuf.length !== expBuf.length || provBuf.length === 0) return false;
  return crypto.timingSafeEqual(provBuf, expBuf);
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
  const isProduction = process.env.NODE_ENV === 'production' || isRender;

  const cfIp = headers.get('cf-connecting-ip')?.trim();
  const originSecretHeader = headers.get('x-origin-verify')?.trim();

  const expectedOriginSecret =
    options.cloudflareOriginSecret || process.env.CLOUDFLARE_ORIGIN_SECRET;
  const requireCloudflareOrigin =
    options.requireCloudflareOrigin ?? (process.env.REQUIRE_CLOUDFLARE_ORIGIN === 'true');

  // Parse X-Forwarded-For chain
  const forwarded = headers.get('x-forwarded-for');
  let rawIps: string[] = [];
  if (forwarded && forwarded.trim()) {
    rawIps = forwarded
      .split(',')
      .map((s: string) => s.trim())
      .filter((s: string) => s.length > 0 && s.toLowerCase() !== 'unknown');
  }

  // Connecting peer IP to Render's load balancer (rightmost hop in X-Forwarded-For)
  const connectingPeerIp = rawIps.length > 0 ? rawIps[rawIps.length - 1] : null;

  // 1. Establish Cloudflare Origin Trust
  // A request is confirmed to genuinely originate from Cloudflare IF:
  // a) Pre-shared origin secret matches X-Origin-Verify (authoritative custom header), OR
  // b) The connecting peer IP to Render's load balancer is a verified Cloudflare CIDR IP, OR
  // c) Explicitly verified in test via isCloudflareTrusted option.
  let isOriginCloudflareVerified = false;

  if (expectedOriginSecret) {
    // Authoritative cryptographic verification via X-Origin-Verify
    isOriginCloudflareVerified = verifyOriginSecret(originSecretHeader, expectedOriginSecret);
  } else if (connectingPeerIp && isCloudflareEdgeIp(connectingPeerIp)) {
    // Network-level CIDR verification of connecting proxy
    isOriginCloudflareVerified = true;
  } else if (options.isCloudflareTrusted === true) {
    // Explicit test / mock bypass
    isOriginCloudflareVerified = true;
  }

  // If Cloudflare origin is verified, trust CF-Connecting-IP
  if (isOriginCloudflareVerified) {
    if (cfIp && net.isIP(cfIp)) {
      return cfIp;
    }
    // If cf-connecting-ip was missing, use client IP from before Cloudflare hop in XFF
    if (rawIps.length >= 2) {
      const clientBeforeCf = rawIps[rawIps.length - 2];
      if (clientBeforeCf && net.isIP(clientBeforeCf)) {
        return clientBeforeCf;
      }
    }
  }

  // If strict Cloudflare origin is required and verification failed, FAIL CLOSED
  if (requireCloudflareOrigin && !isOriginCloudflareVerified) {
    if (isProduction) {
      return 'untrusted_direct_connection';
    }
  }

  // 2. Direct Render Ingress (or Fallback when Cloudflare headers are forged)
  // When Cloudflare origin is NOT verified:
  // - Any incoming CF-Connecting-IP and CF-Ray headers are treated as FORGED and DISCARDED.
  // - Client IP is derived from Render's trusted reverse-proxy boundary in X-Forwarded-For.
  if (rawIps.length > 0) {
    const depth = options.trustedProxyDepth ?? 1;
    // Render reverse-proxy terminates TLS and appends connecting IP to the end.
    // Client candidate is at (length - depth). Preceding entries from client are discarded.
    const targetIndex = Math.max(0, rawIps.length - depth);
    const candidateIp = rawIps[targetIndex];

    if (candidateIp && net.isIP(candidateIp)) {
      return candidateIp;
    }
  }

  // 3. Fallback / Direct Requests Without Trusted Proxy Headers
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
