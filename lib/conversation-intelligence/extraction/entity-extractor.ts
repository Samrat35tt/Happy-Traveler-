/**
 * HappyTraveler — Phase 2: Understanding & Context Layer
 * Module 05: Entity Extractor
 *
 * Extracts core trip entities: Destination, Travel Dates, Travelers, and Budget.
 * Attaches explicit metadata (source, confidence, confirmation status, timestamp).
 */

import {
  EntityMetadata,
  StructuredDates,
  StructuredTravelers,
  StructuredBudget,
  ChildTravelerSpec,
  AgeBand,
} from '../types';

export interface ExtractedTripEntities {
  destination?: EntityMetadata<string>;
  travel_dates?: EntityMetadata<StructuredDates>;
  stay_duration_nights?: EntityMetadata<number>;
  travelers?: EntityMetadata<StructuredTravelers>;
  budget?: EntityMetadata<StructuredBudget>;
  trip_type?: EntityMetadata<string>;
}

export function classifyChildAgeBand(age?: number): AgeBand {
  if (age === undefined || age === null || isNaN(age)) return 'unknown';
  if (age < 2) return 'infant_0_2';
  if (age < 4) return 'toddler_2_4';
  if (age < 13) return 'child_4_12';
  if (age < 18) return 'teen_13_17';
  if (age < 65) return 'adult_18_64';
  return 'senior_65_plus';
}

const KNOWN_DESTINATIONS: Record<string, string> = {
  orlando: 'Orlando',
  miami: 'Miami',
  'san diego': 'San Diego',
  sandiego: 'San Diego',
  honolulu: 'Honolulu',
  tampa: 'Tampa',
  cancun: 'Cancun',
  'new york': 'New York',
  'cox bazar': "Cox's Bazar",
  'cox\'s bazar': "Cox's Bazar",
  'কক্সবাজার': "Cox's Bazar",
  'অরল্যান্ডো': 'Orlando',
  'মায়ামি': 'Miami',
  'স্যান ডিয়েগো': 'San Diego',
};

export function normalizeBengaliDigitsAndWords(text: string): string {
  if (!text) return '';
  const bengaliDigits = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
  let res = text;
  for (let i = 0; i < 10; i++) {
    res = res.replace(new RegExp(bengaliDigits[i], 'g'), i.toString());
  }

  // Normalize Bengali conjunctions
  res = res.replace(/\s+(?:আর|এবং)\s+/g, ' and ');

  // Normalize Bengali child count phrases
  res = res.replace(/(?:দুটি|দুটো|দুই|২)\s*(?:জন\s*)?(?:বাচ্চা|শিশু|সন্তান|kids?|children)/gi, '2 children');
  res = res.replace(/(?:তিনটি|তিনটে|তিন|৩)\s*(?:জন\s*)?(?:বাচ্চা|শিশু|সন্তান|kids?|children)/gi, '3 children');
  res = res.replace(/(?:চারটি|চারটে|চার|৪)\s*(?:জন\s*)?(?:বাচ্চা|শিশু|সন্তান|kids?|children)/gi, '4 children');
  res = res.replace(/(?:পাঁচটি|পাঁচটে|পাঁচ|৫)\s*(?:জন\s*)?(?:বাচ্চা|শিশু|সন্তান|kids?|children)/gi, '5 children');
  res = res.replace(/(?:একটি|এক|১)\s*(?:জন\s*)?(?:বাচ্চা|শিশু|সন্তান|kids?|children)/gi, '1 child');

  // Reverse pattern: "kids দুটো" / "children ২ জন"
  res = res.replace(/(?:kids?|children|বাচ্চা|শিশু|সন্তান)\s*(?:দুটি|দুটো|দুই|২)(?:\s*জন)?/gi, '2 children');
  res = res.replace(/(?:kids?|children|বাচ্চা|শিশু|সন্তান)\s*(?:তিনটি|তিনটে|তিন|৩)(?:\s*জন)?/gi, '3 children');
  res = res.replace(/(?:kids?|children|বাচ্চা|শিশু|সন্তান)\s*(?:চারটি|চারটে|চার|৪)(?:\s*জন)?/gi, '4 children');
  res = res.replace(/(?:kids?|children|বাচ্চা|শিশু|সন্তান)\s*(?:একটি|এক|১)(?:\s*জন)?/gi, '1 child');

  // Normalize Bengali adult count phrases
  res = res.replace(/(?:দুটি|দুটো|দুই|২)\s*(?:জন\s*)?(?:প্রাপ্তবয়স্ক|প্রাপ্তবয়স্ক|বড়|বড়|adults?)/gi, '2 adults');
  res = res.replace(/(?:তিনটি|তিনটে|তিন|৩)\s*(?:জন\s*)?(?:প্রাপ্তবয়স্ক|প্রাপ্তবয়স্ক|বড়|বড়|adults?)/gi, '3 adults');
  res = res.replace(/(?:চারটি|চারটে|চার|৪)\s*(?:জন\s*)?(?:প্রাপ্তবয়স্ক|প্রাপ্তবয়স্ক|বড়|বড়|adults?)/gi, '4 adults');
  res = res.replace(/(?:একটি|এক|১)\s*(?:জন\s*)?(?:প্রাপ্তবয়স্ক|প্রাপ্তবয়স্ক|বড়|বড়|adults?)/gi, '1 adult');
  res = res.replace(/(?:adults?|প্রাপ্তবয়স্ক|প্রাপ্তবয়স্ক|বড়|বড়)\s*(?:দুটি|দুটো|দুই|২)(?:\s*জন)?/gi, '2 adults');

  // Normalize "বয়স ৪ এবং ৯" -> "ages 4 and 9"
  res = res.replace(/(?:বয়স|বয়স)\s*([0-9]+(?:\s*(?:and|,)\s*[0-9]+)*)/gi, 'ages $1');

  return res;
}

export function extractTripEntities(
  userMessage: string,
  sourceMessageId: string | null = null
): ExtractedTripEntities {
  const raw = (userMessage || '').trim();
  const lower = raw.toLowerCase();
  const normalized = normalizeBengaliDigitsAndWords(lower);
  const now = new Date().toISOString();
  const result: ExtractedTripEntities = {};

  // 1. Destination Extraction
  // Check for destination correction patterns first (e.g., "from Orlando to Miami", "change destination to Miami", "Miami instead of Orlando")
  let targetDestName: string | null = null;
  const fromToMatch = lower.match(
    /(?:(?:change|update|switch|move|set)\s+(?:the\s+|our\s+)?destination\s+(?:from\s+[a-z\s'-]+\s+)?to\s+([a-z\s'-]+))|(?:from\s+[a-z\s'-]+\s+to\s+([a-z\s'-]+))|(?:to\s+([a-z\s'-]+)\s+(?:instead\s+of|rather\s+than)\s+[a-z\s'-]+)/i
  );
  if (fromToMatch) {
    const rawTarget = (fromToMatch[1] || fromToMatch[2] || fromToMatch[3] || '').trim().toLowerCase();
    for (const [key, canonicalName] of Object.entries(KNOWN_DESTINATIONS)) {
      if (rawTarget.includes(key.toLowerCase())) {
        targetDestName = canonicalName;
        break;
      }
    }
  }

  if (targetDestName) {
    result.destination = {
      value: targetDestName,
      source_message_id: sourceMessageId,
      source_type: 'explicit',
      confidence: 0.98,
      confirmation_status: 'confirmed',
      updated_at: now,
    };
  } else {
    for (const [key, canonicalName] of Object.entries(KNOWN_DESTINATIONS)) {
      const isAscii = /^[a-z0-9\s'-]+$/i.test(key);
      const matches = isAscii
        ? new RegExp(`\\b${key}\\b`, 'i').test(lower)
        : lower.includes(key.toLowerCase());
      if (matches) {
        result.destination = {
          value: canonicalName,
          source_message_id: sourceMessageId,
          source_type: 'explicit',
          confidence: 0.98,
          confirmation_status: 'confirmed',
          updated_at: now,
        };
        break;
      }
    }
  }

  // 2. Travel Dates & Duration
  // Matches "December 15 to December 22", "Dec 15 - 22", etc.
  const dateRegex = /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(\d{1,2})(?:\s*(?:to|-|–|through)\s*(?:(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+)?(\d{1,2}))?\b/i;
  const dateMatch = raw.match(dateRegex);
  if (dateMatch) {
    const startMonth = dateMatch[1];
    const startDay = dateMatch[2];
    const endMonth = dateMatch[3] || startMonth;
    const endDay = dateMatch[4];

    if (endDay) {
      const checkInStr = `${startMonth} ${startDay}`;
      const checkOutStr = `${endMonth} ${endDay}`;
      
      // Calculate duration if same month
      let duration: number | undefined;
      let isContradictory = false;
      const sDay = parseInt(startDay, 10);
      const eDay = parseInt(endDay, 10);
      if (sDay && eDay) {
        if (startMonth.toLowerCase() === endMonth.toLowerCase()) {
          if (eDay < sDay) {
            isContradictory = true;
          } else {
            duration = eDay - sDay;
          }
        }
      }

      result.travel_dates = {
        value: {
          check_in: checkInStr,
          check_out: checkOutStr,
          duration_nights: duration,
          is_flexible: /flexible|anytime/i.test(lower),
          is_contradictory: isContradictory,
        },
        source_message_id: sourceMessageId,
        source_type: 'explicit',
        confidence: isContradictory ? 0.60 : 0.96,
        confirmation_status: isContradictory ? 'disputed' : 'confirmed',
        updated_at: now,
      };
      if (typeof duration === 'number' && duration > 0 && !isContradictory) {
        result.stay_duration_nights = {
          value: duration,
          source_message_id: sourceMessageId,
          source_type: 'explicit',
          confidence: 0.96,
          confirmation_status: 'confirmed',
          updated_at: now,
        };
      }
    }
  }

  // Standalone duration is independent of check-in/check-out dates.
  // A correction such as "7 nights, not 5 nights" resolves to the first stated value.
  if (!result.stay_duration_nights) {
    const nightsMatch = normalized.match(/\b([0-9]+)\s*nights?\b/i);
    const weekMatch = normalized.match(/\b(?:one|a)\s+week\b|\b1\s+week\b/i);
    const nights = nightsMatch ? parseInt(nightsMatch[1], 10) : weekMatch ? 7 : null;
    if (nights !== null && Number.isInteger(nights) && nights > 0 && nights <= 365) {
      result.stay_duration_nights = {
        value: nights,
        source_message_id: sourceMessageId,
        source_type: 'explicit',
        confidence: 0.96,
        confirmation_status: 'confirmed',
        updated_at: now,
      };
    }
  }

  // 3. Travelers (Adults & Children)
  let adults = 0;
  let adultsFound = false;
  let children: ChildTravelerSpec[] = [];
  let childrenFound = false;

  // Check for relational child update first:
  // e.g. "The younger child is actually 5", "My older kid is 10", "The first child is 5", "The second child is 11"
  const relationalMatch =
    normalized.match(/\b(?:the\s+)?(younger|older|first|second)\s+(?:child|kid|one)\s+(?:is|is\s+actually|actually)\s*([0-9]+)\b/i) ||
    normalized.match(/\bmy\s+(younger|older)\s+(?:child|kid)\s+is\s*(?:actually\s*)?([0-9]+)\b/i) ||
    normalized.match(/(?:ছোট|ছোটটি|ছোটটির|প্রথম)\s*(?:বাচ্চাটির|সন্তানের|বাচ্চার)?\s*বয়স\s*([0-9]+)/i) ||
    normalized.match(/(?:বড়|বড়টি|বড়টির|দ্বিতীয়|দ্বিতীয়)\s*(?:বাচ্চাটির|সন্তানের|বাচ্চার)?\s*বয়স\s*([0-9]+)/i);

  if (relationalMatch) {
    let role: 'younger' | 'older' | 'first' | 'second' = 'younger';
    let ageStr = relationalMatch[2] || relationalMatch[1];
    const fullMatch = relationalMatch[0].toLowerCase();
    if (/older|বড়|বড়টি|দ্বিতীয়|দ্বিতীয়|second/i.test(fullMatch)) {
      role = /second|দ্বিতীয়|দ্বিতীয়/i.test(fullMatch) ? 'second' : 'older';
    } else if (/first|প্রথম/i.test(fullMatch)) {
      role = 'first';
    }
    const parsedAge = parseInt(ageStr, 10);
    if (!isNaN(parsedAge)) {
      children = [{
        age: parsedAge,
        age_band: classifyChildAgeBand(parsedAge),
        target_ref: role,
      }];
      childrenFound = true;
      // childCount remains 0 to signify a partial update, preventing overwriting total children count
    }
  }

  // Adults detection (on normalized string)
  const adultMatch = normalized.match(/\b([0-9]+)\s*adults?\b|\b(?:two|three|four|five)\s*adults?\b/);
  if (adultMatch) {
    adultsFound = true;
    if (/\b(?:two)\b/.test(adultMatch[0])) adults = 2;
    else if (/\b(?:three)\b/.test(adultMatch[0])) adults = 3;
    else if (/\b(?:four)\b/.test(adultMatch[0])) adults = 4;
    else if (/\b(?:five)\b/.test(adultMatch[0])) adults = 5;
    else if (adultMatch[1]) adults = parseInt(adultMatch[1], 10);
  } else if (/\bjust\s+(?:my\s+partner\s+and\s+me|me\s+and\s+my\s+wife|my\s+husband\s+and\s+me|the\s+two\s+of\s+us)\b/i.test(normalized)) {
    adults = 2;
    adultsFound = true;
  } else if (/\bsolo|just\s+me\b/i.test(normalized)) {
    adults = 1;
    adultsFound = true;
  }

  // Children count & ages detection (on normalized string)
  let childCount = 0;
  if (!relationalMatch) {
    // Guard against "kids are 4 and 9" being treated as count = 4
    const isAgesList = /(?:(?:the\s+)?(?:kids?|children)\s+(?:are|is)|ages?|aged?)\s*([0-9]+(?:\s*(?:and|,)\s*[0-9]+)*)/i.test(normalized);

    if (!isAgesList) {
      const childrenMatch = normalized.match(/\b([0-9]+)\s*(?:kids?|children)\b|\b(?:two|three|four)\s*(?:kids?|children)\b/);
      if (childrenMatch) {
        childrenFound = true;
        if (/\btwo\b/.test(childrenMatch[0])) childCount = 2;
        else if (/\bthree\b/.test(childrenMatch[0])) childCount = 3;
        else if (/\bfour\b/.test(childrenMatch[0])) childCount = 4;
        else if (childrenMatch[1]) childCount = parseInt(childrenMatch[1], 10);
      }
    }

    // Ages e.g. "ages 4 and 9", "age 5, 8", "4 and 9 years old", "the kids are 4 and 9", "they are 4 and 9"
    const agesMatch =
      normalized.match(/(?:(?:the\s+)?(?:kids?|children|they)\s+(?:are|is)|ages?|aged?)\s*([0-9]+(?:\s*(?:and|,)\s*[0-9]+)*)/i) ||
      normalized.match(/\b([0-9]+(?:\s*(?:and|,)\s*[0-9]+)*)\s*(?:years?\s*old|yo)\b/i);

    if (agesMatch) {
      const matchedSegment = agesMatch[1] || agesMatch[0];
      const rawAges = matchedSegment.match(/[0-9]+/g);
      if (rawAges && rawAges.length > 0) {
        children = rawAges.map(a => {
          const parsed = parseInt(a, 10);
          return {
            age: parsed,
            age_band: classifyChildAgeBand(parsed),
          };
        });
        childCount = Math.max(childCount, children.length);
        childrenFound = true;
      }
    }

    // If child count specified but no ages given
    if (childrenFound && children.length === 0 && childCount > 0) {
      for (let i = 0; i < childCount; i++) {
        children.push({ age_band: 'unknown' });
      }
    }

    // Family of N shorthand
    const familyMatch = normalized.match(/\bfamily\s+of\s*([0-9]+)\b/);
    if (familyMatch && !adultsFound && !childrenFound) {
      const total = parseInt(familyMatch[1], 10);
      adults = Math.min(2, total);
      childCount = Math.max(0, total - adults);
      children = Array.from({ length: childCount }, () => ({ age_band: 'unknown' as AgeBand }));
      adultsFound = true;
      childrenFound = true;
    }
  }

  if (adultsFound || childrenFound) {
    result.travelers = {
      value: {
        adults: adultsFound ? adults : (relationalMatch ? 0 : 2),
        children_count: childCount,
        children,
      },
      source_message_id: sourceMessageId,
      source_type: 'explicit',
      confidence: 0.98,
      confirmation_status: 'confirmed',
      updated_at: now,
    };
  }

  // 4. Budget Extraction (supports English and Bengali)
  let rawVal: string | undefined;
  const correctionMatch = normalized.match(/(?:from\s+\$?([0-9,]+)\s+to\s+\$?([0-9,]+))|(?:to\s+\$?([0-9,]+)\s+from\s+\$?([0-9,]+))/i);
  if (correctionMatch) {
    rawVal = correctionMatch[2] || correctionMatch[3];
  } else {
    const updateMatch = normalized.match(/(?:update|change|increase|decrease|raise|make)\s+(?:the\s+)?budget\s+to\s+\$?([0-9,]+)/i);
    if (updateMatch) {
      rawVal = updateMatch[1];
    } else {
      const budgetRegex = /\$([0-9,]+)(?:\s*(?:\/|per)\s*night|\s*(?:a\s*night|nightly))?|\b(?:budget\s*(?:is|of)?\s*\$?([0-9,]+))\b|(?:বাজেট|টাকা|ডলার)\s*(?:হলো|হবে|হচ্ছে|is)?\s*\$?([0-9,]+)|([0-9,]+)\s*(?:ডলার|বাজেট)/i;
      const budgetMatch = normalized.match(budgetRegex);
      if (budgetMatch) {
        rawVal = budgetMatch[1] || budgetMatch[2] || budgetMatch[3] || budgetMatch[4];
      }
    }
  }

  if (rawVal) {
    const amount = parseInt(rawVal.replace(/,/g, ''), 10);

    // Determine scope
    const isPerNight = /\b(?:per\s*night|\/night|a\s*night|nightly)\b/i.test(normalized) || /(?:প্রতি\s*রাত|\/রাত)/.test(raw);
    const isTotal = /\b(?:total\s+(?:accommodation\s+)?budget|entire\s+stay|whole\s+stay|whole\s+trip|all\s+together)\b/i.test(normalized) || /(?:টোটাল\s*বাজেট|মোট\s*(?:আবাসন\s*)?বাজেট|সম্পূর্ণ\s*(?:থাকা|ভ্রমণ)|পুরো\s*(?:থাকা|ভ্রমণ))/.test(raw);
    const scope: 'total_stay' | 'per_night' = isPerNight ? 'per_night' : isTotal ? 'total_stay' : (amount > 600 ? 'total_stay' : 'per_night');

    let calculatedPerNight: number | undefined;
    if (scope === 'per_night') {
      calculatedPerNight = amount;
    } else if (result.stay_duration_nights?.value && result.stay_duration_nights.value > 0) {
      calculatedPerNight = Math.round((amount / result.stay_duration_nights.value) * 100) / 100;
    }

    result.budget = {
      value: {
        amount,
        currency: 'USD',
        scope,
        calculated_per_night: calculatedPerNight,
      },
      source_message_id: sourceMessageId,
      source_type: 'explicit',
      confidence: 0.96,
      confirmation_status: 'confirmed',
      updated_at: now,
    };
  }

  return result;
}
