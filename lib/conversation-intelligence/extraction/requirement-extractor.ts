/**
 * HappyTraveler — Phase 2: Understanding & Context Layer
 * Module 05B: Requirement & Amenity Extractor
 *
 * Extracts specific facility requirements and classifies their priority
 * based on customer language modality.
 */

import { ExtractedRequirementItem, RequirementClassification } from '../types';

export function extractRequirementsFromMessage(
  userMessage: string,
  sourceMessageId: string | null = null
): ExtractedRequirementItem[] {
  const raw = (userMessage || '').trim();
  const lower = raw.toLowerCase();
  const now = new Date().toISOString();
  const requirements: ExtractedRequirementItem[] = [];

  function determinePriority(clause: string): RequirementClassification {
    if (/\b(?:might\s*(?:be|need|want)|thinking\s+about|maybe|could\s+use|not\s+sure|undecided|still\s+deciding|tentative)\b/i.test(clause)) {
      return 'UNDECIDED';
    }
    if (/\b(?:would\s+be\s+nice|would\s+be\s+useful|useful|preferred|prefer|if\s+possible|bonus|ideally|optional|like\s+to\s+have)\b/i.test(clause)) {
      return 'PREFERRED';
    }
    if (/\b(?:does\s+it\s+have|is\s+there|do\s+they\s+offer)\b/i.test(clause)) {
      return 'INFORMATIONAL';
    }
    if (/\b(?:must\s+have|absolutely|need|required|mandatory|essential|only|have\s+to|definitely|strictly)\b/i.test(clause)) {
      return 'MUST_HAVE';
    }
    // Default to MUST_HAVE if stated declaratively ("We need ...")
    return 'MUST_HAVE';
  }

  // 1. Kitchen Facilities
  const removesKitchen = /\b(?:no\s+longer\s+need|don'?t\s+need|do\s+not\s+need|remove|forget|drop)\s+(?:(?:a|an|the)\s+)?(?:full\s+|small\s+)?kitchen\b/i.test(lower);
  if (!removesKitchen && (/\b(?:full\s*kitchen|cooking\s*facilities|kitchenette|kitchen|stove|oven)\b|কিচেন|রান্নাঘর/i.test(lower))) {
    const isFull = /\bfull\s*kitchen\b/i.test(lower);
    const isKitchenette = /\bkitchenette\b/i.test(lower);
    const kitchenClauseMatch = lower.match(/([^.,;!?]*(?:kitchen|cooking)[^.,;!?]*)/i);
    const priority = determinePriority(kitchenClauseMatch ? kitchenClauseMatch[1] : lower);

    requirements.push({
      name: isFull ? 'full_kitchen' : isKitchenette ? 'kitchenette' : 'cooking_facilities',
      field: 'kitchen',
      value: isFull ? 'FULL_KITCHEN' : isKitchenette ? 'KITCHENETTE' : 'COOKING_FACILITIES',
      classification: priority,
      source_type: 'explicit',
      status: priority === 'UNDECIDED' ? 'NEEDS_CLARIFICATION' : 'CONFIRMED',
      confidence: 0.95,
      source_message_id: sourceMessageId,
      created_at: now,
      updated_at: now,
    });
  }

  // 2. Free Parking
  if (!/\b(?:no\s+longer\s+need|don'?t\s+need|do\s+not\s+need|remove|forget|drop)\s+(?:(?:a|an|the)\s+)?(?:free\s+)?parking\b/i.test(lower) &&
      /\b(?:free\s*parking|parking|garage|valet)\b/i.test(lower)) {
    const isFree = /\bfree\s*parking\b/i.test(lower);
    const parkingClauseMatch = lower.match(/([^.,;!?]*(?:parking|garage|valet)[^.,;!?]*)/i);
    const priority = determinePriority(parkingClauseMatch ? parkingClauseMatch[1] : lower);

    requirements.push({
      name: isFree ? 'free_parking' : 'parking',
      field: 'parking',
      value: isFree ? 'FREE_PARKING' : 'PARKING',
      classification: priority,
      source_type: 'explicit',
      status: 'CONFIRMED',
      confidence: 0.95,
      source_message_id: sourceMessageId,
      created_at: now,
      updated_at: now,
    });
  }

  // 3. Laundry Facilities
  if (!/\b(?:no\s+longer\s+need|don'?t\s+need|do\s+not\s+need|remove|forget|drop)\s+(?:(?:a|an|the)\s+)?(?:laundry|washer|dryer)\b/i.test(lower) &&
      /\b(?:in[- ]suite\s*(?:washer|laundry|washer\s*(?:and|&)\s*dryer)|washer\s*(?:and|&)\s*dryer|laundry|guest\s*laundry|dry\s*cleaning|valet\s*laundry)\b/i.test(lower)) {
    let laundryType: 'IN_SUITE_WASHER_DRYER' | 'SHARED_GUEST_LAUNDRY' | 'LAUNDRY_SERVICE' | 'UNKNOWN_LAUNDRY_TYPE' = 'UNKNOWN_LAUNDRY_TYPE';
    let reqName = 'laundry_facility';

    if (/\b(?:in[- ]suite|in[- ]room|inside\s+the\s+(?:room|suite|unit)|private\s*(?:washer|dryer|laundry))\b/i.test(lower)) {
      laundryType = 'IN_SUITE_WASHER_DRYER';
      reqName = 'in_suite_laundry';
    } else if (/\b(?:shared\s*(?:guest\s*)?laundry|communal\s*laundry|guest\s*laundry(?:\s*facilities)?|coin[- ](?:op|operated)\s*laundry|on[- ]site\s*laundry(?:\s*room|\s*facilities)?)\b/i.test(lower)) {
      laundryType = 'SHARED_GUEST_LAUNDRY';
      reqName = 'shared_guest_laundry';
    } else if (/\b(?:laundry\s*service|valet\s*laundry|dry\s*cleaning|wash\s*(?:and|&)\s*fold)\b/i.test(lower)) {
      laundryType = 'LAUNDRY_SERVICE';
      reqName = 'laundry_service';
    }

    const laundryClauseMatch = lower.match(/([^.,;!?]*(?:laundry|washer|dryer)[^.,;!?]*)/i);
    const priority = determinePriority(laundryClauseMatch ? laundryClauseMatch[1] : lower);

    requirements.push({
      name: reqName,
      field: 'laundry',
      value: laundryType,
      classification: priority,
      source_type: 'explicit',
      status: 'CONFIRMED',
      confidence: 0.95,
      source_message_id: sourceMessageId,
      created_at: now,
      updated_at: now,
    });
  }

  // 4. Swimming Pool
  const removesPool = /\b(?:no\s+longer\s+need|don'?t\s+need|do\s+not\s+need|remove|forget|drop)\s+(?:(?:a|an|the)\s+)?(?:swimming\s+)?pool\b/i.test(lower);
  if (!removesPool && /\b(?:swimming\s*pool|pool|heated\s*pool|water\s*park)\b/i.test(lower)) {
    // If user says "pool would be nice, but it's optional", it is explicitly PREFERRED
    const isOptional = /\boptional|would\s+be\s+nice|bonus|if\s+possible\b/i.test(lower);
    const priority: RequirementClassification = isOptional ? 'PREFERRED' : determinePriority(lower);

    requirements.push({
      name: 'swimming_pool',
      field: 'pool',
      value: true,
      classification: priority,
      source_type: 'explicit',
      status: 'CONFIRMED',
      confidence: 0.95,
      source_message_id: sourceMessageId,
      created_at: now,
      updated_at: now,
    });
  }

  // 5. Connecting Rooms
  if (/\b(?:connecting\s*rooms?|adjoining\s*rooms?)\b/i.test(lower)) {
    const isGuaranteed = /\bguaranteed|confirmed\s+at\s+booking\b/i.test(lower);
    const priority = determinePriority(lower);

    requirements.push({
      name: isGuaranteed ? 'guaranteed_connecting_rooms' : 'connecting_rooms',
      field: 'connecting_rooms',
      value: isGuaranteed ? 'GUARANTEED' : 'REQUESTED',
      classification: priority,
      source_type: 'explicit',
      status: 'CONFIRMED',
      confidence: 0.95,
      source_message_id: sourceMessageId,
      created_at: now,
      updated_at: now,
    });
  }

  // 6. Kids Club / Supervised Childcare
  const explicitlyRejectsKidsClub =
    /\b(?:do\s+not\s+add|don't\s+add|dont\s+add|do\s+not\s+need|don't\s+need|dont\s+need|no\s+longer\s+need|not\s+needed|not\s+required|remove|forget|drop|avoid|without)\b.{0,45}\b(?:kids?\s*club|children'?s\s*club|supervised\s*(?:childcare|activities))\b/i.test(lower) ||
    /\b(?:kids?\s*club|children'?s\s*club|supervised\s*(?:childcare|activities))\b.{0,30}\b(?:not\s+needed|not\s+required|unnecessary)\b/i.test(lower);
  if (!explicitlyRejectsKidsClub && /\b(?:kids?\s*club|children'?s\s*club|supervised\s*(?:childcare|activities))\b/i.test(lower)) {
    const priority = determinePriority(lower);
    requirements.push({
      name: 'kids_club',
      field: 'kids_club',
      value: true,
      classification: priority,
      source_type: 'explicit',
      status: 'CONFIRMED',
      confidence: 0.92,
      source_message_id: sourceMessageId,
      created_at: now,
      updated_at: now,
    });
  }

  // 7. Crib / Pack 'n Play
  if (/\b(?:crib|pack\s*['n-]\s*play|baby\s*bed)\b/i.test(lower)) {
    const priority = determinePriority(lower);
    requirements.push({
      name: 'crib',
      field: 'crib',
      value: true,
      classification: priority,
      source_type: 'explicit',
      status: 'CONFIRMED',
      confidence: 0.95,
      source_message_id: sourceMessageId,
      created_at: now,
      updated_at: now,
    });
  }

  // 8. Accessibility Features
  if (/\b(?:wheelchair|accessible|step[- ]free|roll[- ]in\s*shower|elevator)\b/i.test(lower)) {
    const isRollIn = /\broll[- ]in\s*shower\b/i.test(lower);
    const isStepFree = /\bstep[- ]free\b/i.test(lower);
    const priority = determinePriority(lower);

    requirements.push({
      name: isRollIn ? 'roll_in_shower' : isStepFree ? 'step_free_access' : 'accessible_room',
      field: 'accessibility',
      value: isRollIn ? 'ROLL_IN_SHOWER' : isStepFree ? 'STEP_FREE' : 'ACCESSIBLE_ROOM',
      classification: priority,
      source_type: 'explicit',
      status: 'CONFIRMED',
      confidence: 0.94,
      source_message_id: sourceMessageId,
      created_at: now,
      updated_at: now,
    });
  }

  // 9. Complimentary breakfast
  if (!/\b(?:no\s+longer\s+need|don'?t\s+need|do\s+not\s+need|remove|forget|drop)\s+(?:(?:a|an|the)\s+)?(?:complimentary\s+|free\s+)?breakfast\b/i.test(lower) &&
      /\b(?:breakfast|complimentary\s+breakfast|free\s+breakfast)\b|নাস্তা/i.test(lower)) {
    const breakfastClause = lower.match(/([^.,;!?]*(?:breakfast|নাস্তা)[^.,;!?]*)/i);
    const priority = determinePriority(breakfastClause ? breakfastClause[1] : lower);
    requirements.push({
      name: 'breakfast',
      field: 'breakfast',
      value: 'BREAKFAST',
      classification: priority,
      source_type: 'explicit',
      status: priority === 'UNDECIDED' ? 'NEEDS_CLARIFICATION' : 'CONFIRMED',
      confidence: 0.95,
      source_message_id: sourceMessageId,
      created_at: now,
      updated_at: now,
    });
  }

  return requirements;
}
