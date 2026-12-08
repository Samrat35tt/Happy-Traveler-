/**
 * HappyTraveler — Phase 2: Understanding & Context Layer
 * Module 05: Entity Extractor
 *
 * Extracts core trip entities: Destination, Travel Dates, Travelers, and Budget.
 * Attaches explicit metadata (source, confidence, confirmation status, timestamp).
 */

import { parseMoneyAmount, resolveCurrencyCode } from '../../utils/currency';

import {
  EntityMetadata,
  StructuredDates,
  StructuredTravelers,
  StructuredBudget,
  StructuredStayDuration,
  ChildTravelerSpec,
  AgeBand,
} from '../types';

export interface ExtractedTripEntities {
  destination?: EntityMetadata<string>;
  travel_dates?: EntityMetadata<StructuredDates>;
  stay_duration?: EntityMetadata<StructuredStayDuration>;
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
  goa: 'Goa',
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
  res = res.replace(/(?:দুইটি|দুটি|দুটো|দুই|twoটি|২)\s*(?:জন\s*)?(?:বাচ্চা|শিশু|সন্তান|kids?|children)/gi, '2 children');
  res = res.replace(/(?:তিনটি|তিনটে|তিন|৩)\s*(?:জন\s*)?(?:বাচ্চা|শিশু|সন্তান|kids?|children)/gi, '3 children');
  res = res.replace(/(?:চারটি|চারটে|চার|৪)\s*(?:জন\s*)?(?:বাচ্চা|শিশু|সন্তান|kids?|children)/gi, '4 children');
  res = res.replace(/(?:পাঁচটি|পাঁচটে|পাঁচ|৫)\s*(?:জন\s*)?(?:বাচ্চা|শিশু|সন্তান|kids?|children)/gi, '5 children');
  res = res.replace(/(?:একটি|এক|১)\s*(?:জন\s*)?(?:বাচ্চা|শিশু|সন্তান|kids?|children)/gi, '1 child');

  // Reverse pattern: "kids দুটো" / "children ২ জন"
  res = res.replace(/(?:kids?|children|বাচ্চা|শিশু|সন্তান)\s*(?:দুইটি|দুটি|দুটো|দুই|twoটি|২)(?:\s*জন)?/gi, '2 children');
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

  // Normalize Hinglish child & adult terms
  res = res.replace(/\b(?:bachhe|bacche|bache|bacha|baccha|bachon)\b/gi, 'children');
  res = res.replace(/\b(?:log|logo)\b/gi, 'guests');

  return res;
}

export function extractTripEntities(
  userMessage: string,
  sourceMessageId: string | null = null
): ExtractedTripEntities {
  const raw = (userMessage || '').trim();
  const lower = raw.toLowerCase()
    .replace(/[০-৯]/g, digit => String("০১২৩৪৫৬৭৮৯".indexOf(digit)))
    .replace(/দুটো|দুটি|দুই/g, 'two')
    .replace(/তিনটি|তিন/g, 'three')
    .replace(/চারটি|চার/g, 'four')
    .replace(/পাঁচটি|পাঁচ/g, 'five')
    .replace(/আর/g, 'and')
    .replace(/বাচ্চা|শিশু|সন্তান/g, 'children');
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
  const arrivalMatch = raw.match(/\b(?:arrive|arrival|check-?in)\s+(?:on\s+)?(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(\d{1,2})\b/i);
  const departureMatch = raw.match(/\b(?:leave|leaving|depart|departure|check-?out)\s+(?:on\s+)?(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(\d{1,2})\b/i);
  if (arrivalMatch && departureMatch) {
    const checkIn = `${arrivalMatch[1].charAt(0).toUpperCase()}${arrivalMatch[1].slice(1).toLowerCase()} ${arrivalMatch[2]}`;
    const checkOut = `${departureMatch[1].charAt(0).toUpperCase()}${departureMatch[1].slice(1).toLowerCase()} ${departureMatch[2]}`;
    const sameMonth = arrivalMatch[1].toLowerCase().slice(0, 3) === departureMatch[1].toLowerCase().slice(0, 3);
    const dayDifference = parseInt(departureMatch[2], 10) - parseInt(arrivalMatch[2], 10);
    result.travel_dates = {
      value: {
        check_in: checkIn,
        check_out: checkOut,
        duration_nights: sameMonth && dayDifference > 0 ? dayDifference : undefined,
        is_flexible: /flexible|anytime/i.test(lower),
        is_contradictory: sameMonth && dayDifference < 0,
      },
      source_message_id: sourceMessageId,
      source_type: 'explicit',
      confidence: sameMonth && dayDifference < 0 ? 0.60 : 0.96,
      confirmation_status: sameMonth && dayDifference < 0 ? 'disputed' : 'confirmed',
      updated_at: now,
    };
  }

  const dateMatch = raw.match(dateRegex);
  if (dateMatch && !result.travel_dates) {
    const startMonth = `${dateMatch[1].charAt(0).toUpperCase()}${dateMatch[1].slice(1).toLowerCase()}`;
    const startDay = dateMatch[2];
    const rawEndMonth = dateMatch[3] || dateMatch[1];
    const endMonth = `${rawEndMonth.charAt(0).toUpperCase()}${rawEndMonth.slice(1).toLowerCase()}`;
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
    }
  }

  // Stay duration is independent of travel dates; never create placeholder dates.
  const durationWords: Record<string, number> = {
    a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5,
    six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  };
  const durationMatch =
    lower.match(/\b(?:stay(?:ing)?|spend(?:ing)?|trip|visit(?:ing)?)\s+(?:for\s+)?(\d+|a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s*(nights?|days?|weeks?)\b/i) ||
    lower.match(/\b(\d+|a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)[ -]?(nights?|days?|weeks?)(?:\s+(?:stay|trip))?\b/i);
  if (durationMatch) {
    const count = durationWords[durationMatch[1].toLowerCase()] ?? parseInt(durationMatch[1], 10);
    const unit = durationMatch[2].toLowerCase();
    if (Number.isFinite(count) && count > 0) {
      const value: StructuredStayDuration = unit.startsWith('week')
        ? { nights: count * 7, days: null, source: 'user_explicit', status: 'CONFIRMED' }
        : unit.startsWith('night')
          ? { nights: count, days: null, source: 'user_explicit', status: 'CONFIRMED' }
          : { nights: null, days: count, source: 'user_explicit', status: 'CONFIRMED' };
      result.stay_duration = {
        value, source_message_id: sourceMessageId, source_type: 'explicit',
        confidence: 0.98, confirmation_status: 'confirmed', updated_at: now,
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
    normalized.match(/\b(?:the\s+)?(younger|older|eldest|oldest|first|second)\s+(?:child|kid|one)\s+(?:is|is\s+actually|actually)\s*([0-9]+)\b/i) ||
    normalized.match(/\bmy\s+(younger|older)\s+(?:child|kid)\s+is\s*(?:actually\s*)?([0-9]+)\b/i) ||
    normalized.match(/(?:ছোট|ছোটটি|ছোটটির|প্রথম)\s*(?:বাচ্চাটির|সন্তানের|বাচ্চার)?\s*বয়স\s*([0-9]+)/i) ||
    normalized.match(/(?:বড়|বড়টি|বড়টির|দ্বিতীয়|দ্বিতীয়)\s*(?:বাচ্চাটির|সন্তানের|বাচ্চার)?\s*বয়স\s*([0-9]+)/i);

  if (relationalMatch) {
    let role: 'younger' | 'older' | 'first' | 'second' = 'younger';
    let ageStr = relationalMatch[2] || relationalMatch[1];
    const fullMatch = relationalMatch[0].toLowerCase();
    if (/older|eldest|oldest|বড়|বড়টি|দ্বিতীয়|দ্বিতীয়|second/i.test(fullMatch)) {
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

  // Adults detection (on normalized string) — prefer latest correction when multiple appear
  const adultMatches = [...normalized.matchAll(/\b(?:([0-9]+)|two|three|four|five|six|seven|eight)\s*adults?\b/gi)];
  if (adultMatches.length > 0) {
    const lastAdultMatch = adultMatches[adultMatches.length - 1];
    adultsFound = true;
    const rawWord = lastAdultMatch[0].toLowerCase();
    if (/\btwo\b/.test(rawWord)) adults = 2;
    else if (/\bthree\b/.test(rawWord)) adults = 3;
    else if (/\bfour\b/.test(rawWord)) adults = 4;
    else if (/\bfive\b/.test(rawWord)) adults = 5;
    else if (/\bsix\b/.test(rawWord)) adults = 6;
    else if (/\bseven\b/.test(rawWord)) adults = 7;
    else if (/\beight\b/.test(rawWord)) adults = 8;
    else if (lastAdultMatch[1]) adults = parseInt(lastAdultMatch[1], 10);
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
    // Extract explicit child counts including singular "1 child" / "one child" / "a child",
    // preferring the latest mention on compound corrections (e.g. "not 2 children, 1 child").
    const countWordMap: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5 };
    const explicitChildCountMatches = [
      ...normalized.matchAll(
        /\b([0-9]+|one|two|three|four|five|a)\s*(?:kids?|children|child)\b|\b(?:kids?|children|child)\s+(?:are\s+)?(one|two|three|four|five|[0-9]+)\b(?!\s*(?:and|,)\s*[0-9]+|\s*(?:years?\s*old|yo)\b)/gi
      ),
    ];
    if (explicitChildCountMatches.length > 0) {
      const lastChildMatch = explicitChildCountMatches[explicitChildCountMatches.length - 1];
      const countToken = (lastChildMatch[1] || lastChildMatch[2] || '').toLowerCase();
      const parsedCount = countWordMap[countToken] ?? parseInt(countToken, 10);
      if (Number.isFinite(parsedCount) && parsedCount >= 0) {
        childCount = parsedCount;
        childrenFound = true;
      }
    }

  // Ages e.g. "ages 4 and 9", "age 5, 8", "4 and 9 years old", "the kids are 4 and 9", "they are 4 and 9"
  const indexedChildAgeMatch = normalized.match(/\b(?:first|older|eldest|oldest|second|younger|youngest)\s+child\s+(?:is\s+(?:actually\s+)?|age(?:d)?\s*)([0-9]+)\b/i);
  const agesMatch =
    indexedChildAgeMatch ||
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

  // 4. Budget Extraction (supports English, Bengali, and compound latest-wins corrections)
  let rawVal: string | undefined;
  let winningBudgetClause = normalized;
  const compoundUpdateMatch = normalized.match(
    /(?:change\s+(?:it|the\s+budget|budget)\s+to|switch\s+(?:it\s+)?to|make\s+(?:it|the\s+budget)\s+|actually[,\s]+(?:make\s+it\s+|my\s+budget\s+is\s+|budget\s+is\s+)?|instead\s+(?:use\s+|make\s+it\s+)?|i\s+meant\s+)([^.!?]*(?:(?:\$|₹|\bUSD\b|\bINR\b|\bEUR\b|\bGBP\b)\s*[0-9,]+|[0-9,]+\s*(?:per\s*night|\/night|nightly|total|entire\s*(?:stay|trip)|dollars?|bucks?))[^.!?]*)/i
  );
  const correctionMatch = normalized.match(/(?:from\s+\$?([0-9,]+)\s+to\s+\$?([0-9,]+))|(?:to\s+\$?([0-9,]+)\s+from\s+\$?([0-9,]+))/i);
  if (compoundUpdateMatch) {
    winningBudgetClause = compoundUpdateMatch[1];
    const m = winningBudgetClause.match(/(?:₹|INR\s*|\$)?\s*([0-9,]+(?:\.\d{1,2})?)/i);
    if (m) rawVal = m[1];
  } else if (correctionMatch) {
    rawVal = correctionMatch[2] || correctionMatch[3];
  } else {
    const updateMatch = normalized.match(/(?:update|change|increase|decrease|raise|make)\s+(?:the\s+)?budget\s+to\s+\$?([0-9,]+)/i);
    if (updateMatch) {
      rawVal = updateMatch[1];
    } else {
      const budgetRegex = /₹\s*([0-9,]+(?:\.\d{1,2})?)|\bINR\s*([0-9,]+(?:\.\d{1,2})?)|\$([0-9,]+(?:\.\d{1,2})?)(?:\s*(?:\/|per)\s*night|\s*(?:a\s*night|nightly))?|\b(?:budget\s*(?:is|of)?\s*(?:₹|INR\s*|\$)?([0-9,]+(?:\.\d{1,2})?))\b|(?:বাজেট|টাকা|ডলার)\s*(?:হলো|হবে|হচ্ছে|is)?\s*(?:₹|INR\s*|\$)?([0-9,]+(?:\.\d{1,2})?)|([0-9,]+(?:\.\d{1,2})?)\s*(?:(?:USD|INR|AUD|CAD|NZD|SGD|HKD|EUR|GBP|AED|JPY|CNY|RMB|CHF|MXN|BRL|ZAR|THB|KRW|TRY|IDR|MYR|PHP|VND|SAR|QAR|KWD|BHD|OMR|BDT|PKR|LKR|NPR|AFN|ALL|AMD|ANG|AOA|ARS|AWG|AZN|BAM|BBD|BIF|BMD|BND|BOB|BSD|BTN|BWP|BYN|BZD|CDF|CLP|COP|CRC|CUP|CVE|CZK|DJF|DKK|DOP|DZD|EGP|ERN|ETB|FJD|FKP|GEL|GHS|GIP|GMD|GNF|GTQ|GYD|HNL|HTG|HUF|ILS|IQD|IRR|ISK|JMD|JOD|KES|KGS|KHR|KMF|KPW|KYD|KZT|LAK|LBP|LRD|LSL|LYD|MAD|MDL|MGA|MKD|MMK|MNT|MOP|MRU|MUR|MVR|MWK|MZN|NAD|NGN|NIO|NOK|PAB|PEN|PGK|PLN|PYG|RON|RSD|RUB|RWF|SBD|SCR|SDG|SEK|SHP|SLE|SOS|SRD|SSP|STN|SVC|SYP|SZL|TJS|TMT|TND|TOP|TTD|TWD|TZS|UAH|UGX|UYU|UZS|VES|WST|XAF|XCD|XOF|XPF|YER|ZMW|ZWL)|ডলার|বাজেট|রুপি|টাকা)/gi;
      const allMatches = [...normalized.matchAll(budgetRegex)];
      if (allMatches.length > 0) {
        const lastMatch = allMatches[allMatches.length - 1];
        rawVal = lastMatch[1] || lastMatch[2] || lastMatch[3] || lastMatch[4] || lastMatch[5] || lastMatch[6];
        winningBudgetClause = normalized.slice(Math.max(0, (lastMatch.index ?? 0) - 20));
      }
    }
  }

  const parsedMoney = parseMoneyAmount(raw);
  if (!rawVal && parsedMoney) rawVal = String(parsedMoney.amount);

  const amountFromRaw = rawVal ? Number.parseFloat(rawVal.replace(/,/g, '')) : Number.NaN;
  const amount = Number.isFinite(amountFromRaw) ? amountFromRaw : parsedMoney?.amount;

  if (typeof amount === 'number' && Number.isFinite(amount)) {
    // Determine scope from the winning budget clause, guarding against "not per night" / "not total"
    const isPerNight = (/\b(?:per\s*night|\/night|a\s*night|nightly)\b/i.test(winningBudgetClause) &&
      !/\bnot\s+(?:per\s*night|nightly|a\s*night)\b/i.test(winningBudgetClause)) || /(?:প্রতি\s*রাত|\/রাত)/.test(raw);
    const isTotal = (/\b(?:total|entire\s*(?:stay|trip)|total\s*budget|all\s*together|total\s+accommodation\s+budget)\b/i.test(winningBudgetClause) &&
      !/\bnot\s+(?:total|for\s+the\s+entire)\b/i.test(winningBudgetClause)) || /(?:টোটাল|মোট|সম্পূর্ণ)/.test(raw);
    const scope: 'total_stay' | 'per_night' | 'unspecified' = isTotal ? 'total_stay' : isPerNight ? 'per_night' : 'unspecified';

    result.budget = {
      value: {
        amount,
        currency: resolveCurrencyCode(raw) || 'UNKNOWN',
        scope,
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
