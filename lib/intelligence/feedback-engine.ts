/**
 * HappyTraveler — Phase 9: User Feedback Intelligence
 */

import { UserFeedbackRecord, FeedbackCategory, FeedbackLifecycleStatus } from './types';
import { createClient as createSupabaseClient } from '@supabase/supabase-js';

const VALID_FEEDBACK_CATEGORIES: Set<FeedbackCategory> = new Set([
  'INCORRECT_HOTEL_INFORMATION',
  'OUTDATED_HOTEL_INFORMATION',
  'MISSING_AMENITY',
  'INCORRECT_FAMILY_SUITABILITY',
  'OCCUPANCY_INFORMATION_ISSUE',
  'PRICE_INFORMATION_ISSUE',
  'DESTINATION_MISMATCH',
  'REQUIREMENT_MISUNDERSTOOD',
  'IRRELEVANT_RECOMMENDATION',
  'MISSING_HOTEL',
  'SEARCH_EXPERIENCE_ISSUE',
  'OTHER',
]);

const VALID_LIFECYCLE_STATUSES: Set<FeedbackLifecycleStatus> = new Set([
  'SUBMITTED',
  'UNDER_REVIEW',
  'NEEDS_MORE_INFORMATION',
  'VERIFIED',
  'REJECTED',
  'RESOLVED',
]);

const inMemoryFeedbackStore: UserFeedbackRecord[] = [];
const MAX_FEEDBACK_STORE = 1000;

function getSupabaseClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://placeholder-project.supabase.co';
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || 'placeholder-anon-key';
  return createSupabaseClient(supabaseUrl, supabaseKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

export interface SubmitFeedbackInput {
  userId?: string | null;
  hotelId?: string | null;
  hotelName?: string | null;
  recommendationRequestId?: string | null;
  category: FeedbackCategory;
  comment: string;
}

/**
 * Submits structured user feedback.
 * CRITICAL RULE: Feedback is useful evidence for investigation, NOT automatic truth.
 */
export async function submitUserFeedback(input: SubmitFeedbackInput): Promise<{
  success: boolean;
  feedback?: UserFeedbackRecord;
  error?: string;
}> {
  if (!input.category || !VALID_FEEDBACK_CATEGORIES.has(input.category)) {
    return { success: false, error: `Invalid feedback category: ${input.category}` };
  }

  const commentTrimmed = typeof input.comment === 'string' ? input.comment.trim() : '';
  if (!commentTrimmed || commentTrimmed.length < 3) {
    return { success: false, error: 'Feedback comment must be at least 3 characters long.' };
  }

  const feedbackRecord: UserFeedbackRecord = {
    feedbackId: `fb_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
    userId: input.userId || null,
    hotelId: input.hotelId || null,
    hotelName: input.hotelName || null,
    recommendationRequestId: input.recommendationRequestId || null,
    category: input.category,
    comment: commentTrimmed.slice(0, 1000), // bounded size
    status: 'SUBMITTED',
    submittedAt: new Date().toISOString(),
    isVerifiedEvidence: false, // Invariant: user report is NOT verified hotel truth
  };

  if (inMemoryFeedbackStore.length >= MAX_FEEDBACK_STORE) {
    inMemoryFeedbackStore.shift();
  }
  inMemoryFeedbackStore.push(feedbackRecord);

  // Async persist to Supabase
  try {
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    if (supabaseUrl && !supabaseUrl.includes('placeholder-project')) {
      const supabase = getSupabaseClient();
      await supabase.from('user_feedback').insert({
        feedback_id: feedbackRecord.feedbackId,
        user_id: feedbackRecord.userId,
        hotel_id: feedbackRecord.hotelId,
        hotel_name: feedbackRecord.hotelName,
        recommendation_request_id: feedbackRecord.recommendationRequestId,
        category: feedbackRecord.category,
        comment: feedbackRecord.comment,
        status: feedbackRecord.status,
        submitted_at: feedbackRecord.submittedAt,
        is_verified_evidence: false,
      });
    }
  } catch (err) {
    console.warn('[Feedback Persist Note]:', err);
  }

  return { success: true, feedback: feedbackRecord };
}

/**
 * Updates the review status of a feedback item by an authorized administrator.
 */
export async function updateFeedbackStatus(
  feedbackId: string,
  newStatus: FeedbackLifecycleStatus,
  reviewerId?: string | null,
  resolutionNotes?: string | null
): Promise<{ success: boolean; feedback?: UserFeedbackRecord; error?: string }> {
  if (!VALID_LIFECYCLE_STATUSES.has(newStatus)) {
    return { success: false, error: `Invalid feedback status: ${newStatus}` };
  }

  const item = inMemoryFeedbackStore.find((f) => f.feedbackId === feedbackId);
  if (!item) {
    return { success: false, error: 'Feedback record not found.' };
  }

  item.status = newStatus;
  item.reviewedAt = new Date().toISOString();
  item.reviewerId = reviewerId || null;
  if (resolutionNotes) item.resolutionNotes = resolutionNotes;

  // Persist to Supabase
  try {
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    if (supabaseUrl && !supabaseUrl.includes('placeholder-project')) {
      const supabase = getSupabaseClient();
      await supabase
        .from('user_feedback')
        .update({
          status: newStatus,
          reviewed_at: item.reviewedAt,
          reviewer_id: reviewerId,
          resolution_notes: resolutionNotes,
        })
        .eq('feedback_id', feedbackId);
    }
  } catch (e) {
    console.warn('[Update Feedback Note]:', e);
  }

  return { success: true, feedback: item };
}

export function getInMemoryFeedback(filter?: {
  status?: FeedbackLifecycleStatus;
  category?: FeedbackCategory;
  hotelId?: string;
}): UserFeedbackRecord[] {
  return inMemoryFeedbackStore.filter((f) => {
    if (filter?.status && f.status !== filter.status) return false;
    if (filter?.category && f.category !== filter.category) return false;
    if (filter?.hotelId && f.hotelId !== filter.hotelId) return false;
    return true;
  });
}

export function clearInMemoryFeedbackStore(): void {
  inMemoryFeedbackStore.length = 0;
}
