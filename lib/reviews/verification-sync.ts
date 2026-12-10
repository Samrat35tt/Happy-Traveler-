/**
 * HappyTraveler — Controlled Review Verification Sync
 *
 * Promotes ONLY admin-verified traveler review observations into the existing
 * Phase 4 evidence & verification tables (`hotel_evidence` & `hotel_attribute_verifications`).
 * Never overwrites `public.hotels` master records automatically.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import { findCanonicalReviewField } from './canonical-mapping';

export interface SyncVerifiedObservationsInput {
  supabase: SupabaseClient;
  reviewId: string;
  hotelId: string;
  moderatorId: string | null;
  moderatorEmail: string;
  rationale: string;
}

export interface SyncVerifiedObservationsResult {
  syncedCount: number;
  syncStatus: 'not_synced' | 'synced' | 'failed' | 'partial';
  error?: string;
}

export async function syncVerifiedReviewObservationsToEvidence(
  input: SyncVerifiedObservationsInput
): Promise<SyncVerifiedObservationsResult> {
  const { supabase, reviewId, hotelId, moderatorId, moderatorEmail, rationale } = input;

  try {
    const { data: verifiedObs, error: fetchErr } = await supabase
      .from('hotel_review_observations')
      .select('id, domain, attribute_key, answer, comment, verification_status')
      .eq('review_id', reviewId)
      .eq('verification_status', 'verified');

    if (fetchErr) {
      throw new Error(fetchErr.message);
    }

    if (!verifiedObs || verifiedObs.length === 0) {
      return { syncedCount: 0, syncStatus: 'not_synced' };
    }

    let syncedCount = 0;
    const now = new Date().toISOString();

    for (const obs of verifiedObs) {
      const spec = findCanonicalReviewField(obs.domain as any, obs.attribute_key);
      const canonicalKey = spec?.canonicalHotelAttribute || obs.attribute_key;
      const evidenceStatus = obs.answer === 'yes' ? 'SUPPORTS' : obs.answer === 'no' ? 'CONTRADICTS' : 'INCONCLUSIVE';
      const excerpt = `[Verified Traveler Review ${reviewId}] ${spec?.label || obs.attribute_key}: ${obs.answer}${obs.comment ? ` — ${obs.comment}` : ''}`;

      const { error: evErr } = await supabase.from('hotel_evidence').insert({
        hotel_id: hotelId,
        attribute_key: canonicalKey,
        claim_value: {
          reviewId,
          observationKey: obs.attribute_key,
          answer: obs.answer,
          comment: obs.comment || null,
        },
        source_type: 'MANUAL',
        source_name: 'Verified Traveler Review',
        excerpt_or_observation: excerpt,
        evidence_status: evidenceStatus,
        confidence_score: 85,
        created_by: moderatorId,
        retrieved_at: now,
      });

      if (evErr) {
        throw new Error(`Evidence insert failed for ${obs.attribute_key}: ${evErr.message}`);
      }

      if (evidenceStatus === 'SUPPORTS' || evidenceStatus === 'CONTRADICTS') {
        const nextStatus = evidenceStatus === 'SUPPORTS' ? 'VERIFIED' : 'CONFLICT';
        const { error: verErr } = await supabase.from('hotel_attribute_verifications').upsert(
          {
            hotel_id: hotelId,
            attribute_key: canonicalKey,
            status: nextStatus,
            last_verified_at: now,
            verified_by: moderatorId,
            verified_by_email: moderatorEmail,
            verification_method: 'ADMIN_VERIFIED_TRAVELER_REVIEW',
            decision_rationale: rationale,
            updated_at: now,
          },
          { onConflict: 'hotel_id,attribute_key' }
        );
        if (verErr) {
          throw new Error(`Verification upsert failed for ${obs.attribute_key}: ${verErr.message}`);
        }
      }

      syncedCount++;
    }

    await supabase
      .from('hotel_reviews')
      .update({
        sync_status: 'synced',
        sync_error: null,
        last_synced_at: now,
      })
      .eq('id', reviewId);

    await supabase.from('hotel_review_moderation_history').insert({
      review_id: reviewId,
      action: 'SYNC_TO_EVIDENCE',
      prior_status: 'not_synced',
      new_status: 'synced',
      moderator_id: moderatorId,
      moderator_email: moderatorEmail,
      rationale: `Synchronized ${syncedCount} verified observation(s) to hotel_evidence & hotel_attribute_verifications. (${rationale})`,
    });

    return { syncedCount, syncStatus: 'synced' };
  } catch (err: any) {
    const msg = err?.message || 'Unknown synchronization error';
    await supabase
      .from('hotel_reviews')
      .update({
        sync_status: 'failed',
        sync_error: msg.slice(0, 500),
      })
      .eq('id', reviewId);

    return { syncedCount: 0, syncStatus: 'failed', error: msg };
  }
}
