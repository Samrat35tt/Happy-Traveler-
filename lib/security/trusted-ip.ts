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
 * 5. Isolation of CIDR Matching (No Socket Peer Access):
 *    - In containerized PaaS platforms (such as Render), the Node.js application runs behind an
 *      internal reverse proxy / load balancer and cannot inspect the raw TCP peer socket.
 *    - An IP address parsed from X-Forwarded-For cannot be verified as the genuine TCP connecting peer
 *      without platform-level cryptographic attestation.
 *    - Therefore, CIDR-based origin authentication is DISABLED and ISOLATED from the origin-trust path.
 *    - X-Origin-Verify is the SOLE AUTHORITATIVE origin authentication mechanism.
 * 6. Cloudflare Visitor IP Resolution:
 *    - For verified Cloudflare requests, only a valid CF-Connecting-IP (IPv4 or IPv6) is accepted.
 *    - If CF-Connecting-IP is missing or malformed, the request strictly fails closed ('untrusted_direct_connection').
 *    - The application never infers visitor IP from an assumed XFF index or position.
 * 7. Origin Rejection & Direct Render Ingress:
 *    - If Cloudflare origin verification fails:
 *      * Client-supplied CF-Connecting-IP and CF-Ray headers are strictly DISCARDED as untrusted.
 *      * If REQUIRE_CLOUDFLARE_ORIGIN=true, the request fails closed to 'untrusted_direct_connection' (HTTP 403).
 *      * Otherwise, if direct Render ingress is permitted, the client IP is extracted from Render's
 *        trusted reverse-proxy boundary in X-Forwarded-For (depth 1 from right: rawIps[rawIps.length - depth]),
 *        discarding attacker-prepended IP chains.
 * 8. Missing or malformed proxy identities fail closed to 'untrusted_direct_connection' in production.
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

  // 1. Establish Cloudflare Origin Trust
  // In a containerized cloud environment (such as Render), the Node.js application runs behind
  // an internal reverse proxy and cannot inspect the raw TCP peer socket. Therefore, extracting
  // an IP from X-Forwarded-For cannot be trusted as the genuine TCP peer without hosting guarantees.
  // Consequently, CIDR-based origin authentication is DISABLED and isolated.
  //
  // Cryptographic Pre-Shared Secret (X-Origin-Verify) is the SOLE AUTHORITATIVE origin-authentication mechanism.
  let isOriginCloudflareVerified = false;

  // Test-harness bypass is isolated strictly to non-production environments and ONLY when
  // strict Cloudflare origin verification is NOT required.
  // In production (NODE_ENV=production or RENDER=true) or when requireCloudflareOrigin is enabled,
  // successful cryptographic validation of X-Origin-Verify is ALWAYS mandatory.
  if (!isProduction && !requireCloudflareOrigin && options.isCloudflareTrusted === true) {
    isOriginCloudflareVerified = true;
  } else if (expectedOriginSecret) {
    // Authoritative cryptographic verification via X-Origin-Verify
    isOriginCloudflareVerified = verifyOriginSecret(originSecretHeader, expectedOriginSecret);
  }

  // 2. Strict Origin Enforcement (REQUIRE_CLOUDFLARE_ORIGIN=true)
  // When strict Cloudflare origin verification is required:
  // - A valid X-Origin-Verify secret is MANDATORY for every request.
  // - Missing, invalid, or malformed secrets fail closed immediately to 'untrusted_direct_connection' (HTTP 403).
  // - Test overrides or CIDR matching CANNOT bypass this mandatory check.
  if (requireCloudflareOrigin && !isOriginCloudflareVerified) {
    return 'untrusted_direct_connection';
  }

  // 3. Resolve Client IP for Verified Cloudflare Requests
  // When a request is verified to originate from Cloudflare:
  // - Cloudflare's edge proxy is authoritative for connecting client identity via CF-Connecting-IP.
  // - Only a valid IPv4 or IPv6 CF-Connecting-IP header is accepted.
  // - If CF-Connecting-IP is missing, empty, or malformed, the request strictly FAILS CLOSED.
  // - We DO NOT infer visitor IP from an assumed XFF index or position (no rawIps fallback).
  // - An invalid client IP CANNOT silently become a shared IP or localhost in production.
  if (isOriginCloudflareVerified) {
    if (cfIp && net.isIP(cfIp)) {
      return cfIp;
    }
    // Missing or malformed CF-Connecting-IP on verified Cloudflare request: fail closed
    return 'untrusted_direct_connection';
  }

  // 4. Direct Render Ingress (When Cloudflare origin is NOT required/verified)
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
