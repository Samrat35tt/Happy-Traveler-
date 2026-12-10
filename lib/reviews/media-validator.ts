/**
 * HappyTraveler — Review Media Upload Security Validator
 *
 * Validates MIME allowlist, file size limits, magic-byte file headers,
 * filename sanitization, and optional external malware scanner webhook.
 */

import type { ReviewMediaCategory } from './types';

export const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
]);

export const ALLOWED_VIDEO_MIME_TYPES = new Set([
  'video/mp4',
  'video/quicktime',
]);

export const MAX_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MB
export const MAX_VIDEO_BYTES = 50 * 1024 * 1024; // 50 MB

export const VALID_MEDIA_CATEGORIES = new Set<ReviewMediaCategory>([
  'hotel',
  'room',
  'bathroom',
  'accessibility',
  'facility',
  'video',
]);

export function sanitizeMediaFilename(filename: string): string {
  const base = (filename || 'upload').split(/[/\\]/).pop() || 'upload';
  return base.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120);
}

/**
 * Inspects leading magic bytes to ensure uploaded file content matches
 * its declared MIME type and is not a disguised executable or script.
 */
export function verifyMagicBytes(buffer: Buffer, mimeType: string): boolean {
  if (!buffer || buffer.length < 12) return false;

  if (mimeType === 'image/jpeg') {
    return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (mimeType === 'image/png') {
    return (
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47
    );
  }
  if (mimeType === 'image/webp') {
    return (
      buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  if (mimeType === 'video/mp4' || mimeType === 'video/quicktime') {
    // ISO Base Media File Format ('ftyp' at offset 4)
    return buffer.subarray(4, 8).toString('ascii') === 'ftyp';
  }
  return false;
}

export async function validateAndScanMediaBuffer(input: {
  buffer: Buffer;
  mimeType: string;
  filename: string;
  category: ReviewMediaCategory;
}): Promise<{
  valid: boolean;
  scanStatus: 'clean' | 'blocked';
  error?: string;
  sanitizedFilename: string;
}> {
  const { buffer, mimeType, filename, category } = input;
  const sanitizedFilename = sanitizeMediaFilename(filename);

  if (!VALID_MEDIA_CATEGORIES.has(category)) {
    return { valid: false, scanStatus: 'blocked', error: 'Invalid media category.', sanitizedFilename };
  }

  const isImage = ALLOWED_IMAGE_MIME_TYPES.has(mimeType);
  const isVideo = ALLOWED_VIDEO_MIME_TYPES.has(mimeType);
  if (!isImage && !isVideo) {
    return {
      valid: false,
      scanStatus: 'blocked',
      error: 'Unsupported file type. Allowed: JPEG, PNG, WebP, MP4, MOV.',
      sanitizedFilename,
    };
  }

  const maxBytes = isVideo ? MAX_VIDEO_BYTES : MAX_IMAGE_BYTES;
  if (buffer.length === 0 || buffer.length > maxBytes) {
    return {
      valid: false,
      scanStatus: 'blocked',
      error: isVideo ? 'Video must be under 50 MB.' : 'Image must be under 10 MB.',
      sanitizedFilename,
    };
  }

  if (!verifyMagicBytes(buffer, mimeType)) {
    return {
      valid: false,
      scanStatus: 'blocked',
      error: 'File content does not match the declared media format.',
      sanitizedFilename,
    };
  }

  // Optional external malware scanner webhook if configured in environment
  const scannerUrl = process.env.REVIEW_MEDIA_SCAN_WEBHOOK_URL;
  if (scannerUrl) {
    try {
      const scanRes = await fetch(scannerUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/octet-stream', 'X-Filename': sanitizedFilename },
        body: new Uint8Array(buffer),
      });
      if (!scanRes.ok) {
        return {
          valid: false,
          scanStatus: 'blocked',
          error: 'Uploaded file failed security malware scan.',
          sanitizedFilename,
        };
      }
    } catch {
      return {
        valid: false,
        scanStatus: 'blocked',
        error: 'Security scanner unavailable; upload blocked for safety.',
        sanitizedFilename,
      };
    }
  }

  return { valid: true, scanStatus: 'clean', sanitizedFilename };
}
