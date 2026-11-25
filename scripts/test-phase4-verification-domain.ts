import assert from 'node:assert/strict';
import {
  isSafeEvidenceSourceUrl,
  isVerificationPastDue,
  validateHotelEvidenceDraft,
} from '../lib/hotels/verification-domain';

const validDraft = {
  hotelId: 'HT-001',
  attributeKey: 'parking',
  claimValue: { available: true },
  sourceType: 'OFFICIAL_PROPERTY',
  sourceUrl: 'https://hotel.example/amenities',
  sourceName: 'Hotel official website',
  sourcePublishedAt: '2026-01-10T00:00:00.000Z',
  excerptOrObservation: 'Official amenities page lists guest parking.',
  evidenceStatus: 'SUPPORTS',
  confidenceScore: 90,
};

const valid = validateHotelEvidenceDraft(validDraft);
assert.equal(valid.valid, true);
assert.deepEqual(valid.errors, []);
assert.equal(valid.value?.attributeKey, 'parking');

const missingFields = validateHotelEvidenceDraft({ hotelId: 'HT-001' });
assert.equal(missingFields.valid, false);
assert.ok(missingFields.errors.includes('attributeKey is required.'));
assert.ok(missingFields.errors.includes('evidenceStatus is invalid.'));

const invalidConfidence = validateHotelEvidenceDraft({
  ...validDraft,
  confidenceScore: 101,
});
assert.equal(invalidConfidence.valid, false);
assert.ok(invalidConfidence.errors.some((error) => error.includes('confidenceScore')));

assert.equal(isSafeEvidenceSourceUrl('https://example.com/source'), true);
assert.equal(isSafeEvidenceSourceUrl('javascript:alert(1)'), false);
assert.equal(isSafeEvidenceSourceUrl('/relative/path'), false);
assert.equal(isSafeEvidenceSourceUrl('https://user:pass@example.com'), false);

const fixedNow = new Date('2026-11-25T12:00:00.000Z');
assert.equal(isVerificationPastDue('2026-11-25T11:59:59.000Z', fixedNow), true);
assert.equal(isVerificationPastDue('2026-11-25T12:00:00.000Z', fixedNow), true);
assert.equal(isVerificationPastDue('2026-11-25T12:00:01.000Z', fixedNow), false);
assert.equal(isVerificationPastDue(null, fixedNow), false);
assert.equal(isVerificationPastDue('not-a-date', fixedNow), false);

console.log('Phase 4 verification domain tests passed.');
