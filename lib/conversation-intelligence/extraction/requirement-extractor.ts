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
    if (
      /\b(?:would\s+be\s+nice|would\s+be\s+useful|useful|preferred|prefer|if\s+possible|bonus|ideally|optional|like\s+to\s+have|helpful|handy)\b/i.test(clause) ||
      /(?:পছন্দ|অপশনাল|সুবিধা\s*হয়|ভালো\s*হতো|উপকারী)/.test(clause)
    ) {
      return 'PREFERRED';
    }
    if (/\b(?:does\s+it\s+have|is\s+there|do\s+they\s+offer)\b/i.test(clause)) {
      return 'INFORMATIONAL';
    }
    if (
      /\b(?:must\s+have|absolutely|need|required|mandatory|essential|only|have\s+to|definitely|strictly)\b/i.test(clause) ||
      /(?:অবশ্যই|জরুরি|দরকার|বাধ্যতামূলক)/.test(clause)
    ) {
      return 'MUST_HAVE';
    }
    // Default to MUST_HAVE if stated declaratively ("We need ...")
    return 'MUST_HAVE';
  }

  // 1. Kitchen Facilities
  const removesKitchen = /\b(?:no\s+longer\s+need|don'?t\s+need|do\s+not\s+need|remove|forget|drop)\s+(?:(?:a|an|the)\s+)?(?:full\s+|small\s+)?kitchen\b/i.test(lower);
  if (!removesKitchen && (/\b(?:full\s*kitchen|cooking\s*facilities|kitchenette|kitchen|stove|oven)\b|কিচেন|রান্নাঘর/i.test(lower))) {
    const isNegated =
      /\b(?:forget|remove|don'?t\s+need|no\s+longer\s+need|drop|without|no\s+need\s+for|not\s+needed|not\s+required)\s+(?:a\s+|an\s+|the\s+)?(?:full\s+|cooking\s+)?(?:kitchen|cooking(?: facilities)?|kitchenette)\b/i.test(lower) ||
      /\b(?:a\s+|an\s+|the\s+)?(?:full\s+)?kitchen\s+(?:is\s+)?(?:no\s+longer\s+required|not\s+needed|not\s+required)\b/i.test(lower) ||
      /(?:কিচেন|রান্নাঘর)\s*(?:আর\s*)?(?:লাগবে\s*না|দরকার\s*নেই|চাই\s*না)/.test(raw);

    if (!isNegated) {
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
  }

  // 2. Free Parking
  if (/\b(?:free\s*parking|parking|garage|valet)\b|পার্কিং/i.test(lower)) {
    const isNegated =
      /\b(?:forget|remove|don'?t\s+need|no\s+longer\s+need|drop|without|no\s+need\s+for|not\s+needed|not\s+required)\s+(?:a\s+|an\s+|the\s+)?(?:free\s+)?parking\b/i.test(lower) ||
      /\b(?:a\s+|an\s+|the\s+)?parking\s+(?:is\s+)?(?:no\s+longer\s+required|not\s+needed|not\s+required)\b/i.test(lower) ||
      /(?:পার্কিং)\s*(?:আর\s*)?(?:লাগবে\s*না|দরকার\s*নেই|চাই\s*না)/.test(raw);

    if (!isNegated) {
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
  }

  // 3. Laundry Facilities
  if (/\b(?:in[- ]suite\s*(?:washer|laundry|washer\s*(?:and|&)\s*dryer)|washer\s*(?:and|&)\s*dryer|laundry|guest\s*laundry|dry\s*cleaning|valet\s*laundry)\b|লন্ড্রি|লন্ড্রী/i.test(lower)) {
    const isNegated =
      /\b(?:forget|remove|don'?t\s+need|no\s+longer\s+need|drop|without|no\s+need\s+for|not\s+needed|not\s+required)\s+(?:a\s+|an\s+|the\s+)?(?:in[- ]suite\s+|guest\s+)?(?:laundry|washer|dryer)\b/i.test(lower) ||
      /\b(?:a\s+|an\s+|the\s+)?laundry\s+(?:is\s+)?(?:no\s+longer\s+required|not\s+needed|not\s+required)\b/i.test(lower) ||
      /(?:লন্ড্রি|লন্ড্রী)\s*(?:আর\s*)?(?:লাগবে\s*না|দরকার\s*নেই|চাই\s*না)/.test(raw);

    if (!isNegated) {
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
  }

  // 4. Swimming Pool
  if (/\b(?:swimming\s*pool|pool|heated\s*pool|water\s*park)\b|সুইমিং\s*পুল|পুল/i.test(lower)) {
    const isNegated =
      /\b(?:forget|remove|don'?t\s+need|no\s+longer\s+need|drop|without|no\s+need\s+for|not\s+needed|not\s+required)\s+(?:a\s+|an\s+|the\s+)?(?:swimming\s+)?pool\b/i.test(lower) ||
      /\b(?:a\s+|an\s+|the\s+)?(?:swimming\s+)?pool\s+(?:is\s+)?(?:no\s+longer\s+required|not\s+needed|not\s+required)\b/i.test(lower) ||
      /(?:সুইমিং\s*পুল|পুল)\s*(?:আর\s*)?(?:লাগবে\s*না|দরকার\s*নেই|চাই\s*না)/.test(raw);

    if (!isNegated) {
      // If user says "pool would be nice, but it's optional", it is explicitly PREFERRED
      const isOptional = /\boptional|would\s+be\s+nice|bonus|if\s+possible\b/i.test(lower) || /(?:পছন্দ|অপশনাল|ভালো\s*হতো)/.test(raw);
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
  }

  // 5. Breakfast Facilities (First-class requirement)
  if (/\b(?:free\s*breakfast|complimentary\s*breakfast|breakfast|morning\s*meal)\b|ব্রেকফাস্ট|নাস্তা/i.test(lower)) {
    const isNegated =
      /\b(?:forget|remove|don'?t\s+need|no\s+longer\s+need|drop|without|no\s+need\s+for|not\s+needed|not\s+required)\s+(?:a\s+|an\s+|the\s+)?(?:free\s+|complimentary\s+)?breakfast\b/i.test(lower) ||
      /\b(?:a\s+|an\s+|the\s+)?breakfast\s+(?:is\s+)?(?:no\s+longer\s+required|not\s+needed|not\s+required)\b/i.test(lower) ||
      /(?:ব্রেকফাস্ট|নাস্তা)\s*(?:আর\s*)?(?:লাগবে\s*না|দরকার\s*নেই|চাই\s*না)/.test(raw);

    if (!isNegated) {
      const isFree = /\b(?:free|complimentary|included)\b/i.test(lower) || /ফ্রি|কমপ্লিমেন্টারি/.test(raw);
      const bfClauseMatch = lower.match(/([^.,;!?]*(?:breakfast|morning\s*meal|ব্রেকফাস্ট|নাস্তা)[^.,;!?]*)/i);
      const priority = determinePriority(bfClauseMatch ? bfClauseMatch[1] : lower);

      requirements.push({
        name: isFree ? 'free_breakfast' : 'breakfast',
        field: 'breakfast',
        value: isFree ? 'FREE_BREAKFAST' : 'BREAKFAST',
        classification: priority,
        source_type: 'explicit',
        status: 'CONFIRMED',
        confidence: 0.95,
        source_message_id: sourceMessageId,
        created_at: now,
        updated_at: now,
      });
    }
  }

  // 6. Connecting Rooms
  if (/\b(?:connecting\s*rooms?|adjoining\s*rooms?)\b|কানেক্টিং/i.test(lower)) {
    const isNegated =
      /\b(?:forget|remove|don'?t\s+need|no\s+longer\s+need|drop|without|no\s+need\s+for|not\s+needed|not\s+required)\s+(?:a\s+|an\s+|the\s+)?connecting\s*rooms?\b/i.test(lower);

    if (!isNegated) {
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
  }

  // 7. Kids Club / Supervised Childcare
  if (/\b(?:kids?\s*club|children'?s\s*club|supervised\s*(?:childcare|activities))\b|কিডস\s*ক্লাব/i.test(lower)) {
    const isNegated =
      /\b(?:forget|remove|don'?t\s+need|no\s+longer\s+need|drop|without|no\s+need\s+for|not\s+needed|not\s+required|do\s+not\s+add|don'?t\s+add|do\s+not\s+include|don'?t\s+include|do\s+not\s+want|don'?t\s+want)\b/i.test(lower) ||
      /\bkids?\s*club\s+(?:is\s+)?(?:no\s+longer\s+required|not\s+needed|not\s+required)\b/i.test(lower) ||
      /(?:কিডস\s*ক্লাব)\s*(?:আর\s*)?(?:লাগবে\s*না|দরকার\s*নেই|চাই\s*না)/.test(raw);

    if (!isNegated) {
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
  }

  // 8. Crib / Pack 'n Play
  if (/\b(?:crib|pack\s*['n-]\s*play|baby\s*bed)\b|ক্রিব|বেবি\s*কট/i.test(lower)) {
    const isNegated =
      /\b(?:forget|remove|don'?t\s+need|no\s+longer\s+need|drop|without|no\s+need\s+for|not\s+needed|not\s+required|do\s+not\s+add|don'?t\s+add|do\s+not\s+include|don'?t\s+include|do\s+not\s+want|don'?t\s+want)\b/i.test(lower) ||
      /\b(?:crib|pack\s*['n-]\s*play)\s+(?:is\s+)?(?:no\s+longer\s+required|not\s+needed|not\s+required)\b/i.test(lower) ||
      /(?:ক্রিব|দোলনা)\s*(?:আর\s*)?(?:লাগবে\s*না|দরকার\s*নেই|চাই\s*না)/.test(raw);

    if (!isNegated) {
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
  }

  // 8b. Supervised Infant Care / Babysitting
  if (/\b(?:supervised\s*infant\s*care|infant\s*care|babysitt(?:ing|er)|nursery|daycare)\b|শিশু\s*যত্ন/i.test(lower)) {
    const isNegated =
      /\b(?:forget|remove|don'?t\s+need|no\s+longer\s+need|drop|without|no\s+need\s+for|not\s+needed|not\s+required|do\s+not\s+add|don'?t\s+add|do\s+not\s+include|don'?t\s+include|do\s+not\s+want|don'?t\s+want)\b/i.test(lower) ||
      /\b(?:infant\s*care|babysitt(?:ing|er))\s+(?:is\s+)?(?:no\s+longer\s+required|not\s+needed|not\s+required)\b/i.test(lower) ||
      /(?:শিশু\s*যত্ন|বেবিসিটিং)\s*(?:আর\s*)?(?:লাগবে\s*না|দরকার\s*নেই|চাই\s*না)/.test(raw);

    if (!isNegated) {
      const isBabysitting = /\bbabysitt/i.test(lower);
      const priority = determinePriority(lower);
      requirements.push({
        name: isBabysitting ? 'babysitting' : 'infant_care',
        field: isBabysitting ? 'babysitting' : 'infant_care',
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
  }

  // 9. Accessibility Features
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
