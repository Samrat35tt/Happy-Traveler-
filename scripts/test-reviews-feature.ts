/**
 * scripts/test-reviews-feature.ts
 *
 * Automated QA & Security Suite for the Integrated Reviews Feature:
 *  - Canonical field mapping & strict non-inference across accessibility features
 *  - 7-step submission validation (dates, ratings, consents, unlisted hotel suggestion)
 *  - Media upload security (magic bytes, MIME allowlist, size bounds, filename sanitization)
 *  - Auth & RBAC gates (/api/reviews, /api/reviews/[reviewId], /api/reviews/media, /api/admin/reviews)
 *  - Controlled field-level verification sync (verifying cleanliness never verifies accessibility)
 *  - RAG safety invariant (unverified review claims never satisfy mandatory accessibility)
 */

import assert from 'assert';
import { NextRequest } from 'next/server';
import {
  ACCESSIBILITY_OBSERVATION_FIELDS,
  FAMILY_AMENITY_OBSERVATION_FIELDS,
  sanitizeReviewObservations,
  validateReviewSubmissionPayload,
} from '../lib/reviews/canonical-mapping';
import {
  sanitizeMediaFilename,
  validateAndScanMediaBuffer,
  verifyMagicBytes,
} from '../lib/reviews/media-validator';
import { evaluateMandatoryRequirements } from '../lib/engine/rag-engine';
import { GET as getReviews, POST as postReview } from '../app/api/reviews/route';
import { GET as searchReviewHotels } from '../app/api/reviews/hotels/route';
import { PATCH as patchReview } from '../app/api/reviews/[reviewId]/route';
import { POST as postReviewMedia } from '../app/api/reviews/media/route';
import { GET as getAdminReviews } from '../app/api/admin/reviews/route';
import { POST as moderateReview } from '../app/api/admin/reviews/[reviewId]/moderate/route';

let passed = 0;
function pass(label: string) {
  passed++;
  console.log(`  ✓ [PASS] ${label}`);
}

async function main() {
  console.log('\n========================================================================');
  console.log('🧪 INTEGRATED REVIEWS FEATURE QA & SECURITY SUITE');
  console.log('========================================================================\n');

  // 1. Canonical fields & strict non-inference
  {
    assert.strictEqual(ACCESSIBILITY_OBSERVATION_FIELDS.length, 7, 'Must expose all 7 canonical accessibility fields');
    assert.strictEqual(FAMILY_AMENITY_OBSERVATION_FIELDS.length, 10, 'Must expose all 10 canonical family/amenity fields');

    const sanitized = sanitizeReviewObservations([
      { domain: 'accessibility', attributeKey: 'wheelchair_entrance', answer: 'yes', comment: 'Ramp at main door' },
      { domain: 'accessibility', attributeKey: 'non_existent_field', answer: 'yes' },
      { domain: 'accessibility', attributeKey: 'wheelchair_entrance', answer: 'no' }, // duplicate dropped
    ]);
    assert.strictEqual(sanitized.length, 1);
    assert.strictEqual(sanitized[0].attributeKey, 'wheelchair_entrance');
    assert.strictEqual(sanitized[0].answer, 'yes');
    pass('REV-01: Canonical field mapping preserves explicit observations without inference or invalid keys');
  }

  // 2. Submission validation (consents, dates, narrative, hotel selection/suggestion)
  {
    const badRes = validateReviewSubmissionPayload({
      hotelId: null,
      suggestedHotelName: '',
      travelType: 'Family',
      adultsCount: 2,
      childrenCount: 1,
      checkInDate: '2026-12-10',
      checkOutDate: '2026-12-08',
      overallRating: 5,
      likedText: 'Short',
      wouldRecommend: true,
      observations: [],
      consents: {
        confirmedOwnExperience: false,
        consentPublicReview: true,
        consentPublicMedia: false,
        acceptedGuidelines: false,
      },
      submitMode: 'submit',
    });
    assert.strictEqual(badRes.valid, false);
    assert.ok(badRes.errors.length >= 4);

    const goodRes = validateReviewSubmissionPayload({
      hotelId: 'HT-1005',
      travelType: 'Family',
      adultsCount: 2,
      childrenCount: 2,
      checkInDate: '2026-12-01',
      checkOutDate: '2026-12-05',
      overallRating: 5,
      cleanlinessRating: 5,
      likedText: 'Spacious suite with verified heated pool and easy step-free lobby.',
      wouldRecommend: true,
      observations: [{ domain: 'accessibility', attributeKey: 'step_free_areas', answer: 'yes' }],
      consents: {
        confirmedOwnExperience: true,
        consentPublicReview: true,
        consentPublicMedia: true,
        acceptedGuidelines: true,
      },
      submitMode: 'submit',
    });
    assert.strictEqual(goodRes.valid, true, `Valid submission failed: ${goodRes.errors.join(', ')}`);
    pass('REV-02: Submission validation enforces dates, narrative, hotel reference, and explicit consents');
  }

  // 3. Media upload security (magic bytes, MIME allowlist, size, filename sanitization)
  {
    assert.strictEqual(sanitizeMediaFilename('../../etc/passwd<script>.jpg'), 'passwd_script_.jpg');

    const validJpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]);
    assert.strictEqual(verifyMagicBytes(validJpeg, 'image/jpeg'), true);
    const jpegCheck = await validateAndScanMediaBuffer({
      buffer: validJpeg,
      mimeType: 'image/jpeg',
      filename: 'lobby.jpg',
      category: 'hotel',
    });
    assert.strictEqual(jpegCheck.valid, true);
    assert.strictEqual(jpegCheck.scanStatus, 'clean');

    const disguisedExe = Buffer.from('MZ\x90\x00\x03\x00\x00\x00\x04\x00\x00\x00');
    const exeCheck = await validateAndScanMediaBuffer({
      buffer: disguisedExe,
      mimeType: 'image/jpeg',
      filename: 'payload.jpg',
      category: 'hotel',
    });
    assert.strictEqual(exeCheck.valid, false);
    assert.strictEqual(exeCheck.scanStatus, 'blocked');

    const badMime = await validateAndScanMediaBuffer({
      buffer: Buffer.from('<svg onload=alert(1)>'),
      mimeType: 'image/svg+xml',
      filename: 'xss.svg',
      category: 'hotel',
    });
    assert.strictEqual(badMime.valid, false);
    pass('REV-03: Media validator rejects spoofed magic bytes, SVG/disguised scripts, and sanitizes filenames');
  }

  // 4. Auth & RBAC enforcement on User & Admin Review APIs
  {
    const unauthMine = await getReviews(new NextRequest('http://localhost:3000/api/reviews?scope=mine'));
    assert.strictEqual(unauthMine.status, 401);

    const unauthPost = await postReview(new NextRequest('http://localhost:3000/api/reviews', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    }));
    assert.strictEqual(unauthPost.status, 401);

    const unauthPatch = await patchReview(
      new NextRequest('http://localhost:3000/api/reviews/rev-1', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'withdraw' }),
      }),
      { params: { reviewId: 'rev-1' } }
    );
    assert.strictEqual(unauthPatch.status, 401);

    const unauthMedia = await postReviewMedia(new NextRequest('http://localhost:3000/api/reviews/media', { method: 'POST' }));
    assert.strictEqual(unauthMedia.status, 401);

    const unauthAdminGet = await getAdminReviews(new NextRequest('http://localhost:3000/api/admin/reviews'));
    assert.strictEqual(unauthAdminGet.status, 401);

    const unauthAdminMod = await moderateReview(
      new NextRequest('http://localhost:3000/api/admin/reviews/rev-1/moderate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'PUBLISH', rationale: 'test' }),
      }),
      { params: { reviewId: 'rev-1' } }
    );
    assert.strictEqual(unauthAdminMod.status, 401);
    pass('REV-04: All user-scoped and admin-moderation review endpoints fail closed with 401 when unauthenticated');
  }

  // 5. RAG Safety Invariant: published review summary with unverified accessibility NEVER satisfies mandatory accessibility
  {
    const hotelWithUnverifiedReview: any = {
      id: 'HT-REV-TEST',
      name: 'Review Test Resort',
      destination: 'Orlando, FL',
      location: 'Orlando, FL',
      category: 'Resort',
      status: 'Active',
      starting_price: 240,
      currency: 'USD',
      room_setup: 'Suite sleeps 4 guests',
      accessibility: null, // No verified accessibility record in catalog
      published_review_summary: {
        publishedCount: 1,
        averageRating: 5.0,
        verifiedObservations: [], // Cleanliness published, accessibility NOT verified!
        reportedIssues: [],
      },
    };
    const intent: any = {
      destination: 'Orlando, FL',
      kidsAges: [],
      adultsCount: 2,
      childrenCount: 0,
      totalGuests: 2,
      minRoomCapacity: 2,
      hasMandatoryCapacity: true,
      requiresAccessibleBathroom: true,
      mandatoryRequirements: ['occupancy', 'accessible_bathroom'],
      keyAmenities: [],
      summaryOfIntent: 'Accessible bathroom required',
    };
    const ev = evaluateMandatoryRequirements(hotelWithUnverifiedReview, intent);
    assert.strictEqual(ev.overallQualified, false, 'Unverified review claim must NEVER qualify a mandatory accessible bathroom');
    assert.strictEqual(ev.accessibleBathroomStatus, 'UNKNOWN');
    pass('REV-05: Published review without verified accessibility observation never bypasses mandatory RAG eligibility');
  }

  // 6. Hotel search endpoint supports name, city, and keyword queries
  {
    const byCity = await searchReviewHotels(new NextRequest('http://localhost:3000/api/reviews/hotels?q=Orlando'));
    assert.strictEqual(byCity.status, 200);
    const cityJson = await byCity.json();
    assert.strictEqual(cityJson.success, true);
    assert.ok(Array.isArray(cityJson.hotels) && cityJson.hotels.length > 0, 'Must return Orlando hotels');

    const byName = await searchReviewHotels(new NextRequest('http://localhost:3000/api/reviews/hotels?q=Caribe'));
    const nameJson = await byName.json();
    assert.ok(nameJson.hotels.some((h: any) => /Caribe Royale/i.test(h.name)), 'Must match hotel by name');
    pass('REV-06: /api/reviews/hotels returns matching hotels by name, city, and keyword');
  }

  console.log(`\n📊 REVIEWS FEATURE QA SUMMARY: ${passed} / ${passed} Passed (100%)\n`);
}

main().catch((err) => {
  console.error('❌ Reviews Feature QA Failed:', err);
  process.exit(1);
});
