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

  function extractRequirementClause(text: string, keywordPattern: RegExp): string {
    const subClauses = text
      .split(/[.,;!?]+|\b(?:but|while|whereas|however)\b|\band\b(?=\s+(?:(?:a|an|the|make|keep|need|want|require)\s+)*(?:full\s+|small\s+|in[- ]suite\s+|free\s+|complimentary\s+|swimming\s+|heated\s+|guaranteed\s+|supervised\s+)?(?:kitchen|kitchenette|cooking|laundry|washer|dryer|pool|water\s*park|connecting|adjoining|parking|garage|valet|breakfast|crib|pack\s*['n-]\s*play|baby\s*bed|kids?\s*club|infant\s*care|babysitt|nursery|daycare|wheelchair|step[- ]?free|accessible|elevator))/i)
      .map(s => s.trim())
      .filter(Boolean);
    const matched = subClauses.filter(c => keywordPattern.test(c));
    return matched.length > 0 ? matched[matched.length - 1] : text;
  }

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
  const kitchenNegated =
    /\b(?:have\s+no|no)\s+(?:full\s+|small\s+)?kitchen\b/i.test(lower) ||
    /\b(?:no\s+longer\s+need|don'?t\s+need|do\s+not\s+need|remove|forget|drop|do\s+not\s+add|don't\s+add|do\s+not\s+include|don't\s+include)\s+(?:(?:a|an|the)\s+)?(?:full\s+|small\s+)?kitchen\b/i.test(lower) ||
    /\bkitchen\b[^.!?]{0,65}\b(?:(?:is|are)\s+)?(?:not\s+(?:a\s+)?requirements?|not\s+required|not\s+needed|not\s+necessary|no\s+longer\s+required|no\s+longer\s+needed)\b/i.test(lower);
  const removesKitchen = kitchenNegated;
  if (!removesKitchen && (/\b(?:full\s*kitchen|cooking\s*facilities|kitchenette|kitchen|stove|oven)\b|কিচেন|রান্নাঘর/i.test(lower))) {
    const isNegated = kitchenNegated ||
      /\b(?:forget|remove|don'?t\s+need|no\s+longer\s+need|drop|without|no\s+need\s+for|not\s+needed|not\s+required|do\s+not\s+add|don't\s+add|do\s+not\s+include|don't\s+include)\s+(?:a\s+|an\s+|the\s+)?(?:full\s+|cooking\s+)?(?:kitchen|cooking(?: facilities)?|kitchenette)\b/i.test(lower) ||
      /\b(?:a\s+|an\s+|the\s+)?(?:full\s+)?kitchen\s+(?:is\s+)?(?:no\s+longer\s+required|not\s+needed|not\s+required)\b/i.test(lower) ||
      /(?:কিচেন|রান্নাঘর)\s*(?:আর\s*)?(?:লাগবে\s*না|দরকার\s*নেই|চাই\s*না)/.test(raw);

    if (!isNegated) {
      const isFull = /\bfull\s*kitchen\b/i.test(lower);
      const isKitchenette = /\bkitchenette\b/i.test(lower);
      const kitchenClause = extractRequirementClause(lower, /kitchen|cooking|kitchenette|stove|oven|কিচেন|রান্নাঘর/i);
      const priority = determinePriority(kitchenClause);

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
      const parkingClause = extractRequirementClause(lower, /parking|garage|valet|পার্কিং/i);
      const priority = determinePriority(parkingClause);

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
    const laundryNegated =
      /\b(?:have\s+no|no)\s+(?:kitchen\s*(?:,|and|or)\s*)?(?:in[- ]suite\s+|guest\s+)?(?:laundry|washer|dryer)\b/i.test(lower) ||
      /\b(?:do\s+not|don't)\s+(?:add|include)\b[^.!?]{0,100}\blaundry\b/i.test(lower) || /\b(?:forget|remove|don'?t\s+need|no\s+longer\s+need|drop|without|no\s+need\s+for|not\s+needed|not\s+required)\s+(?:a\s+|an\s+|the\s+)?(?:in[- ]suite\s+|guest\s+)?(?:laundry|washer|dryer)\b/i.test(lower) ||
      /\b(?:laundry|washer|dryer)\b[^.!?]{0,65}\b(?:(?:is|are)\s+)?(?:not\s+(?:a\s+)?requirements?|no\s+longer\s+required|no\s+longer\s+needed|not\s+needed|not\s+required|not\s+necessary)\b/i.test(lower) ||
      /(?:লন্ড্রি|লন্ড্রী)\s*(?:আর\s*)?(?:লাগবে\s*না|দরকার\s*নেই|চাই\s*না)/.test(raw);
    const isNegated = laundryNegated;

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

      const laundryClause = extractRequirementClause(lower, /laundry|washer|dryer|লন্ড্রি|লন্ড্রী/i);
      const priority = determinePriority(laundryClause);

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
      // Evaluate priority strictly from the pool clause so another amenity's "preferred/optional" never downgrades mandatory pool
      const poolClause = extractRequirementClause(lower, /swimming\s*pool|heated\s*pool|water\s*park|pool|সুইমিং\s*পুল|পুল/i);
      const priority: RequirementClassification = determinePriority(poolClause);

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
      const bfClause = extractRequirementClause(lower, /breakfast|morning\s*meal|ব্রেকফাস্ট|নাস্তা/i);
      const priority = determinePriority(bfClause);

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
      /\b(?:have\s+no|no)\s+(?:connecting|adjoining)\s*rooms?\b/i.test(lower) ||
      /\b(?:forget|remove|don'?t\s+need|do\s+not\s+need|no\s+longer\s+need|drop|without|no\s+need\s+for|not\s+needed|not\s+required|do\s+not\s+add|don'?t\s+add|do\s+not\s+include|don'?t\s+include)\s+(?:a\s+|an\s+|the\s+)?(?:connecting|adjoining)\s*rooms?\b/i.test(lower) ||
      /\b(?:connecting|adjoining)\s*rooms?\b[^.!?]{0,50}\b(?:(?:is|are)\s+)?(?:not\s+(?:a\s+)?requirements?|not\s+required|not\s+needed|not\s+necessary|no\s+longer\s+required|no\s+longer\s+needed)\b/i.test(lower);

    if (!isNegated) {
      const isGuaranteed = /\bguaranteed|confirmed\s+at\s+booking\b/i.test(lower);
      const connClause = extractRequirementClause(lower, /connecting\s*rooms?|adjoining\s*rooms?|কানেক্টিং/i);
      const priority = determinePriority(connClause);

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

  // 6b. Bedroom Count (kept separate from connecting_rooms)
  const bedroomMatches = [...lower.matchAll(/\b(one|two|three|four|1|2|3|4)\s+bedrooms?\b/gi)];
  if (bedroomMatches.length > 0) {
    const lastBed = bedroomMatches[bedroomMatches.length - 1];
    const wordMap: Record<string, number> = { one: 1, two: 2, three: 3, four: 4 };
    const count = wordMap[lastBed[1].toLowerCase()] ?? parseInt(lastBed[1], 10);
    if (Number.isFinite(count) && count > 0) {
      requirements.push({
        name: 'bedroom_count',
        field: 'bedroom_count',
        value: count,
        classification: 'MUST_HAVE',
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
      const kidsClubClause = extractRequirementClause(lower, /kids?\s*club|children'?s\s*club|supervised\s*(?:childcare|activities)|কিডস\s*ক্লাব/i);
      const priority = determinePriority(kidsClubClause);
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
      const cribClause = extractRequirementClause(lower, /crib|pack\s*['n-]\s*play|baby\s*bed|ক্রিব|বেবি\s*কট/i);
      const priority = determinePriority(cribClause);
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
      const isEither = /\b(?:infant\s*care\s*or\s*babysitt(?:ing|er)|babysitt(?:ing|er)\s*or\s*infant\s*care)\b/i.test(lower);
      const infantCareClause = extractRequirementClause(lower, /supervised\s*infant\s*care|infant\s*care|babysitt(?:ing|er)|nursery|daycare|শিশু\s*যত্ন/i);
      const priority = determinePriority(infantCareClause);
      if (isEither) {
        requirements.push({
          name: 'infant_care_or_babysitting',
          field: 'infant_care_or_babysitting',
          value: true,
          classification: priority,
          source_type: 'explicit',
          status: 'CONFIRMED',
          confidence: 0.95,
          source_message_id: sourceMessageId,
          created_at: now,
          updated_at: now,
        });
      } else {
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
  }

  // 8c. Airport / Theme Park Shuttle
  if (/\b(?:shuttle|airport\s*transfer)\b/i.test(lower)) {
    const isNegated =
      /\b(?:have\s+no|no)\s+(?:airport\s+|park\s+)?shuttle\b/i.test(lower) ||
      /\b(?:forget|remove|don'?t\s+need|do\s+not\s+need|no\s+longer\s+need|drop|without|not\s+needed|not\s+required)\s+(?:a\s+|an\s+|the\s+)?(?:airport\s+|park\s+)?shuttle\b/i.test(lower) ||
      /\bshuttle\b[^.!?]{0,45}\b(?:is\s+)?(?:not\s+(?:a\s+)?requirements?|not\s+needed|not\s+required)\b/i.test(lower);
    if (!isNegated) {
      const shuttleClause = extractRequirementClause(lower, /shuttle|airport\s*transfer/i);
      const priority = determinePriority(shuttleClause);
      requirements.push({
        name: 'shuttle',
        field: 'shuttle',
        value: true,
        classification: priority,
        source_type: 'explicit',
        status: 'CONFIRMED',
        confidence: 0.93,
        source_message_id: sourceMessageId,
        created_at: now,
        updated_at: now,
      });
    }
  }

  // 9. Accessibility Features (extracted independently so each requirement persists separately)
  const accAllMandatory = /\b(?:all\s+accessibility|accessibility\s+requirements?\s+(?:are\s+)?mandatory|keep\s+wheelchair\s+accessibility\s+mandatory)\b/i.test(lower);
  const accChecks: Array<{ regex: RegExp; name: string; field: string; value: string }> = [
    { regex: /\bwheelchair\b/i, name: 'wheelchair_access', field: 'wheelchair_access', value: 'WHEELCHAIR_ACCESS' },
    { regex: /\bstep[- ]free\b/i, name: 'step_free_access', field: 'step_free_access', value: 'STEP_FREE' },
    { regex: /\baccessible\s*bath(?:rooms?)?\b|\bada\s*(?:bath|tub)\b|\bgrab\s*bars\b/i, name: 'accessible_bathroom', field: 'accessible_bathroom', value: 'ACCESSIBLE_BATHROOM' },
    { regex: /\broll[- ]in\s*shower\b/i, name: 'roll_in_shower', field: 'roll_in_shower', value: 'ROLL_IN_SHOWER' },
    { regex: /\belevator\b/i, name: 'elevator_access', field: 'elevator_access', value: 'ELEVATOR_ACCESS' },
    { regex: /\baccessible\s*rooms?\b|\bada\s*rooms?\b/i, name: 'accessible_room', field: 'accessible_room', value: 'ACCESSIBLE_ROOM' },
  ];

  for (const chk of accChecks) {
    if (chk.regex.test(lower)) {
      const clauseMatch = lower.match(new RegExp(`([^.,;!?]*(?:${chk.regex.source})[^.,;!?]*)`, 'i'));
      const priority = accAllMandatory ? 'MUST_HAVE' : determinePriority(clauseMatch ? clauseMatch[1] : lower);
      requirements.push({
        name: chk.name,
        field: chk.field,
        value: chk.value,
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


  return requirements;
}
