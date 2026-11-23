import { parseMoneyAmount, resolveCurrencyCode } from '../../utils/currency';
/**
 * HappyTraveler — Canonical Conversation State & Requirement Lifecycle Engine
 * Module: Context Change Classifier
 *
 * Implements Section 5, Section 6, and Context Change Classification.
 */

import {
  CanonicalConversationState,
  ContextChangeType,
  RequirementField,
  RequirementPriority,
  RequirementProvenance,
  TravelRequirement,
} from './types';
import { getActiveRequirementForField, getRemovedRequirementForField } from './lifecycle-engine';

function normalizeBengaliNumerals(value: string): string {
  const digits = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
  return digits.reduce((normalized, digit, index) =>
    normalized.replace(new RegExp(digit, 'g'), String(index)), value);
}

export interface ClassifiedSignal {
  changeType: ContextChangeType;
  field: RequirementField;
  value: any;
  budget_metadata?: TravelRequirement['budget_metadata'];
  priority: RequirementPriority;
  provenance: RequirementProvenance;
  confidence: number;
  reason: string;
  isCorrection: boolean;
  isRemoval: boolean;
  isConfirmation: boolean;
  isReaddition: boolean;
}

export interface ClassificationResult {
  signals: ClassifiedSignal[];
  isVagueOrUnspecified: boolean;
  rawIntentSummary: string;
  isGeographicallyAmbiguous?: boolean;
  geographicAmbiguityReason?: string;
  suggestedClarificationQuestion?: string;
}

const KNOWN_DESTINATIONS: Record<string, string> = {
  'orlando': 'Orlando, FL',
  'অরল্যান্ডো': 'Orlando, FL',
  'miami': 'Miami, FL',
  'মায়ামি': 'Miami, FL',
  'মায়ামি': 'Miami, FL',
  'tampa': 'Tampa, FL',
  'goa': 'Goa, India',
  'ট্যাম্পা': 'Tampa, FL',
  'san diego': 'San Diego, CA',
  'সান দিয়েগো': 'San Diego, CA',
  'san francisco': 'San Francisco, CA',
  'new york': 'New York, NY',
  'নিউ ইয়র্ক': 'New York, NY',
  'honolulu': 'Honolulu, HI',
  'হনুলুলু': 'Honolulu, HI',
  'hawaii': 'Hawaii',
  'হাওয়াই': 'Hawaii',
  'cancun': 'Cancun, Mexico',
  'কানকুন': 'Cancun, Mexico',
  'paris': 'Paris, France',
  'london': 'London, UK',
  'dubai': 'Dubai, UAE',
  'দুবাই': 'Dubai, UAE',
  'chicago': 'Chicago, IL',
  'boston': 'Boston, MA',
  'seattle': 'Seattle, WA',
  'austin': 'Austin, TX',
  'denver': 'Denver, CO',
  'las vegas': 'Las Vegas, NV',
  'vegas': 'Las Vegas, NV',
  'los angeles': 'Los Angeles, CA',
  'atlanta': 'Atlanta, GA',
};

/**
 * Classifies an incoming customer message against the current canonical conversation state.
 */
export function classifyContextChange(
  message: string,
  state: CanonicalConversationState
): ClassificationResult {
  const text = (message || '').trim();
  const lower = normalizeBengaliNumerals(text).toLowerCase();
  const signals: ClassifiedSignal[] = [];

  // Guard against meaningless or vague inputs ("something nice", "anything good")
  const isVagueGreetingOrVaguePhrase =
    /^(?:something\s+nice|anything\s+good|a\s+nice\s+place|somewhere\s+fun|good\s+hotel|nice\s+hotel|hello|hi|hey|help|find\s+something|whatever)\b/i.test(lower) &&
    !/\b(?:orlando|miami|san diego|tampa|adults?|kids?|budget|pool|kitchen|rooms?)\b/i.test(lower);

  if (isVagueGreetingOrVaguePhrase) {
    return {
      signals: [],
      isVagueOrUnspecified: true,
      rawIntentSummary: text,
    };
  }

  // ─── 1. REMOVAL / RETRACTION DETECTION ────────────────────────────────────────
  // Kitchen removal
  if (/\b(?:no\s+longer\s+need|(?:don'?t|do\s+not)\s+need|cancel|remove|drop|skip|forget|do\s+not\s+add|don't\s+add|do\s+not\s+include|don't\s+include)\s+(?:the\s+|a\s+)?(?:proper\s+|full\s+)?(?:kitchen|cooking)\b/i.test(lower) ||
      /\b(?:without|no)\s+kitchen\b/i.test(lower) ||
      /\bkitchen\s*(?:and\s+laundry)?\s*[:=-]?\s*(?:(?:is|are)\s+)?(?:not\s+required|not\s+needed|not\s+necessary)\b/i.test(lower)) {
    signals.push({
      changeType: 'REMOVAL',
      field: 'kitchen',
      value: false,
      priority: 'INFORMATIONAL',
      provenance: 'EXPLICIT',
      confidence: 1.0,
      reason: 'Customer explicitly retracted kitchen requirement',
      isCorrection: false,
      isRemoval: true,
      isConfirmation: false,
      isReaddition: false,
    });
  }

  // Pool removal
  if (/\b(?:no\s+longer\s+need|(?:don'?t|do\s+not)\s+need|cancel|remove|drop|skip|forget)\s+(?:the\s+|a\s+)?(?:pool|swimming\s*pool)\b/i.test(lower) ||
      /\b(?:without|no)\s+pool\b/i.test(lower)) {
    signals.push({
      changeType: 'REMOVAL',
      field: 'pool',
      value: false,
      priority: 'INFORMATIONAL',
      provenance: 'EXPLICIT',
      confidence: 1.0,
      reason: 'Customer explicitly retracted pool requirement',
      isCorrection: false,
      isRemoval: true,
      isConfirmation: false,
      isReaddition: false,
    });
  }

  // Laundry removal
  if (/\b(?:do\s+not|don't)\s+(?:add|include)\b[^.!?]{0,100}\blaundry\b/i.test(lower) ||
      /\b(?:no\s+longer\s+need|(?:don'?t|do\s+not)\s+need|cancel|remove|drop|skip|forget|without)\s+(?:the\s+|a\s+)?(?:laundry|washer|dryer)\b/i.test(lower) ||
      /\bkitchen\s*(?:and\s+laundry)?\s*[:=-]?\s*(?:(?:is|are)\s+)?(?:not\s+required|not\s+needed|not\s+necessary)\b/i.test(lower) ||
      /\blaundry\s*[:=-]?\s*(?:(?:is|are)\s+)?(?:not\s+required|not\s+needed|not\s+necessary)\b/i.test(lower)) {
    signals.push({
      changeType: 'REMOVAL',
      field: 'laundry',
      value: false,
      priority: 'INFORMATIONAL',
      provenance: 'EXPLICIT',
      confidence: 1.0,
      reason: 'Customer explicitly retracted laundry requirement',
      isCorrection: false,
      isRemoval: true,
      isConfirmation: false,
      isReaddition: false,
    });
  }

  // Parking removal
  if (/\b(?:no\s+longer\s+need|(?:don'?t|do\s+not)\s+need|cancel|remove|drop|skip|forget|without)\s+(?:the\s+|a\s+)?(?:free\s+)?parking\b/i.test(lower)) {
    signals.push({
      changeType: 'REMOVAL',
      field: 'parking',
      value: false,
      priority: 'INFORMATIONAL',
      provenance: 'EXPLICIT',
      confidence: 1.0,
      reason: 'Customer explicitly retracted parking requirement',
      isCorrection: false,
      isRemoval: true,
      isConfirmation: false,
      isReaddition: false,
    });
  }

  // Connecting rooms removal
  if (/\b(?:no\s+longer\s+need|(?:don'?t|do\s+not)\s+need|cancel|remove|drop|skip|forget|without)\s+(?:the\s+|a\s+)?connecting\s*rooms?\b/i.test(lower)) {
    signals.push({
      changeType: 'REMOVAL',
      field: 'connecting_rooms',
      value: false,
      priority: 'INFORMATIONAL',
      provenance: 'EXPLICIT',
      confidence: 1.0,
      reason: 'Customer explicitly retracted connecting rooms requirement',
      isCorrection: false,
      isRemoval: true,
      isConfirmation: false,
      isReaddition: false,
    });
  }

  // Destination removal / cancellation
  if (/\b(?:cancel|remove|drop|forget)\s+(?:the\s+destination|orlando|miami|san diego)\b/i.test(lower) ||
      /\bnot\s+going\s+to\s+[a-z\s,]+\s+anymore\b/i.test(lower)) {
    const existingDest = getActiveRequirementForField(state, 'destination');
    if (existingDest) {
      signals.push({
        changeType: 'REMOVAL',
        field: 'destination',
        value: existingDest.value,
        priority: 'MUST_HAVE',
        provenance: 'EXPLICIT',
        confidence: 1.0,
        reason: 'Customer explicitly cancelled or removed destination',
        isCorrection: false,
        isRemoval: true,
        isConfirmation: false,
        isReaddition: false,
      });
    }
  }

  // Budget removal
  if (/\b(?:remove|cancel|drop|skip|forget)\s+(?:the\s+)?budget(?:\s+limit|\s+cap)?\b/i.test(lower) ||
      /\bprice\s+is\s+no\s+object\b/i.test(lower)) {
    const existingBudget = getActiveRequirementForField(state, 'budget');
    if (existingBudget) {
      signals.push({
        changeType: 'REMOVAL',
        field: 'budget',
        value: null,
        priority: 'INFORMATIONAL',
        provenance: 'EXPLICIT',
        confidence: 1.0,
        reason: 'Customer explicitly removed budget limit',
        isCorrection: false,
        isRemoval: true,
        isConfirmation: false,
        isReaddition: false,
      });
    }
  }

  // Pet-friendly removal
  if (/\b(?:no\s+longer\s+need|(?:don'?t|do\s+not)\s+need|cancel|remove|drop|skip|forget|not\s+required)\s+(?:the\s+|a\s+)?(?:pet-?friendly|pets?|dog)\b/i.test(lower) ||
      /\bpet-?friendly\s+is\s+not\s+required\b/i.test(lower)) {
    signals.push({
      changeType: 'REMOVAL',
      field: 'pet_friendly',
      value: false,
      priority: 'INFORMATIONAL',
      provenance: 'EXPLICIT',
      confidence: 1.0,
      reason: 'Customer explicitly retracted pet-friendly requirement',
      isCorrection: false,
      isRemoval: true,
      isConfirmation: false,
      isReaddition: false,
    });
  }

  // Kids Club removal
  if (/\b(?:no\s+longer\s+need|(?:don'?t|do\s+not)\s+need|cancel|remove|drop|skip|forget|without)\s+(?:the\s+|a\s+)?(?:kids\s*club|children['’\s]*club|child\s*care)\b/i.test(lower) ||
      /\bkids\s*club\s+(?:is\s+)?not\s+required\b/i.test(lower)) {
    signals.push({
      changeType: 'REMOVAL',
      field: 'kids_club',
      value: false,
      priority: 'INFORMATIONAL',
      provenance: 'EXPLICIT',
      confidence: 1.0,
      reason: 'Customer explicitly retracted kids club requirement',
      isCorrection: false,
      isRemoval: true,
      isConfirmation: false,
      isReaddition: false,
    });
  }

  // Infant Care / Crib removal
  if (/\b(?:no\s+longer\s+need|(?:don'?t|do\s+not)\s+need|cancel|remove|drop|skip|forget|without)\s+(?:the\s+|a\s+)?(?:infant\s*care|crib|cot|baby\s*gear|babysitt(?:ing|er))\b/i.test(lower)) {
    signals.push({
      changeType: 'REMOVAL',
      field: 'infant_care',
      value: false,
      priority: 'INFORMATIONAL',
      provenance: 'EXPLICIT',
      confidence: 1.0,
      reason: 'Customer explicitly retracted infant care / crib requirement',
      isCorrection: false,
      isRemoval: true,
      isConfirmation: false,
      isReaddition: false,
    });
  }

  // Shuttle removal
  if (/\b(?:no\s+longer\s+need|(?:don'?t|do\s+not)\s+need|cancel|remove|drop|skip|forget|without)\s+(?:the\s+|a\s+)?(?:airport\s*shuttle|theme\s*park\s*shuttle|shuttle)\b/i.test(lower)) {
    signals.push({
      changeType: 'REMOVAL',
      field: 'shuttle',
      value: false,
      priority: 'INFORMATIONAL',
      provenance: 'EXPLICIT',
      confidence: 1.0,
      reason: 'Customer explicitly retracted shuttle requirement',
      isCorrection: false,
      isRemoval: true,
      isConfirmation: false,
      isReaddition: false,
    });
  }

  // Breakfast removal
  if (/\b(?:no\s+longer\s+need|(?:don'?t|do\s+not)\s+need|cancel|remove|drop|skip|forget|without)\s+(?:the\s+|a\s+)?(?:free\s+breakfast|complimentary\s+breakfast|breakfast)\b/i.test(lower)) {
    signals.push({
      changeType: 'REMOVAL',
      field: 'breakfast',
      value: false,
      priority: 'INFORMATIONAL',
      provenance: 'EXPLICIT',
      confidence: 1.0,
      reason: 'Customer explicitly retracted breakfast requirement',
      isCorrection: false,
      isRemoval: true,
      isConfirmation: false,
      isReaddition: false,
    });
  }

  // Beachfront removal
  if (/\b(?:no\s+longer\s+need|(?:don'?t|do\s+not)\s+need|cancel|remove|drop|skip|forget|without)\s+(?:the\s+|a\s+)?(?:beachfront|oceanfront|beach\s*access)\b/i.test(lower)) {
    signals.push({
      changeType: 'REMOVAL',
      field: 'beachfront',
      value: false,
      priority: 'INFORMATIONAL',
      provenance: 'EXPLICIT',
      confidence: 1.0,
      reason: 'Customer explicitly retracted beachfront requirement',
      isCorrection: false,
      isRemoval: true,
      isConfirmation: false,
      isReaddition: false,
    });
  }

  // ─── 2. DESTINATION DETECTION, CORRECTION & RE-ADDITION ───────────────────────
  let detectedDestination: string | null = null;

  // Check explicit destination correction phrase first (e.g. "change destination to Miami instead of Orlando", "to Miami, FL instead of Orlando")
  const correctionMatch = lower.match(/(?:(?:update|change|switch|set)\s+(?:the\s+)?destination\s*(?:to|:|=)?|destination\s*(?:will\s*be|is|:|=)|let'?s\s+(?:go|switch)\s+to|going\s+to|head\s+to|to)\s+([a-z\s,]+?)(?:\s+instead\s+of|\s+not\s+[a-z\s]+|\.|$)/i);
  if (correctionMatch && correctionMatch[1]) {
    const cand = correctionMatch[1].trim().toLowerCase();
    for (const [key, dest] of Object.entries(KNOWN_DESTINATIONS)) {
      if (cand.includes(key)) {
        detectedDestination = dest;
        break;
      }
    }
  }

  // Fallback: check other destination mentions, ignoring anything after "instead of" or "not"
  if (!detectedDestination) {
    const cleanLower = lower.replace(/\b(?:instead\s+of|rather\s+than|not)\s+[a-z\s,]+/i, '');
    for (const [key, dest] of Object.entries(KNOWN_DESTINATIONS)) {
      if (cleanLower.includes(key)) {
        detectedDestination = dest;
        break;
      }
    }
  }

  // Final fallback to raw mention if still not found
  if (!detectedDestination) {
    for (const [key, dest] of Object.entries(KNOWN_DESTINATIONS)) {
      if (lower.includes(key)) {
        detectedDestination = dest;
        break;
      }
    }
  }

  const isDestRetracted = signals.some((s) => s.field === 'destination' && s.isRemoval);
  if (detectedDestination && !isDestRetracted) {
    const existingDest = getActiveRequirementForField(state, 'destination');
    const isExplicitCorrection =
      /\b(?:actually|instead|rather|make\s+it|change\s+(?:the\s+)?destination\s+to|let'?s\s+go\s+to)\b/i.test(lower) ||
      (existingDest && existingDest.value !== detectedDestination);

    if (existingDest && existingDest.value === detectedDestination) {
      signals.push({
        changeType: 'EXISTING_INFORMATION',
        field: 'destination',
        value: detectedDestination,
        priority: 'MUST_HAVE',
        provenance: 'EXPLICIT',
        confidence: 1.0,
        reason: 'Destination matches existing active canonical state',
        isCorrection: false,
        isRemoval: false,
        isConfirmation: true,
        isReaddition: false,
      });
    } else if (existingDest && isExplicitCorrection) {
      signals.push({
        changeType: 'CORRECTION',
        field: 'destination',
        value: detectedDestination,
        priority: 'MUST_HAVE',
        provenance: 'EXPLICIT',
        confidence: 1.0,
        reason: `Destination corrected from ${existingDest.value} to ${detectedDestination}`,
        isCorrection: true,
        isRemoval: false,
        isConfirmation: false,
        isReaddition: false,
      });
    } else {
      // Check if it was previously removed
      const removedDest = getRemovedRequirementForField(state, 'destination');
      const isReadded = Boolean(removedDest);

      signals.push({
        changeType: isReadded ? 'ADDITION' : (state.turn_count === 0 ? 'NEW_INFORMATION' : 'ADDITION'),
        field: 'destination',
        value: detectedDestination,
        priority: 'MUST_HAVE',
        provenance: 'EXPLICIT',
        confidence: 1.0,
        reason: isReadded ? 'Re-added destination after prior removal' : 'Explicitly stated destination',
        isCorrection: false,
        isRemoval: false,
        isConfirmation: false,
        isReaddition: isReadded,
      });
    }
  }

  // ─── 3. FAMILY COMPOSITION (Adults & Children) ──────────────────────────────
  const adultsMatch =
    lower.match(/(?:adults?|grown-?ups?)\s*(?::|=|is|are)?\s*([0-9]|one|two|three|four|five|six|seven|eight)/i) ||
    lower.match(/\b([1-9]|one|two|three|four|five|six|seven|eight)\s+(?:adults?|grown-?ups?)\b/i);
  if (adultsMatch && adultsMatch[1]) {
    const wordMap: Record<string, number> = { zero: 0, none: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8 };
    const num = wordMap[adultsMatch[1].toLowerCase()] ?? parseInt(adultsMatch[1], 10);
    const existingAdults = getActiveRequirementForField(state, 'adults_count');

    if (existingAdults && existingAdults.value === num) {
      signals.push({
        changeType: 'EXISTING_INFORMATION',
        field: 'adults_count',
        value: num,
        priority: 'MUST_HAVE',
        provenance: 'EXPLICIT',
        confidence: 1.0,
        reason: 'Adults count matches existing active state',
        isCorrection: false,
        isRemoval: false,
        isConfirmation: true,
        isReaddition: false,
      });
    } else if (existingAdults && existingAdults.value !== num) {
      signals.push({
        changeType: 'CORRECTION',
        field: 'adults_count',
        value: num,
        priority: 'MUST_HAVE',
        provenance: 'EXPLICIT',
        confidence: 1.0,
        reason: `Adults count corrected from ${existingAdults.value} to ${num}`,
        isCorrection: true,
        isRemoval: false,
        isConfirmation: false,
        isReaddition: false,
      });
    } else {
      signals.push({
        changeType: state.turn_count === 0 ? 'NEW_INFORMATION' : 'FOLLOW_UP_ANSWER',
        field: 'adults_count',
        value: num,
        priority: 'MUST_HAVE',
        provenance: 'EXPLICIT',
        confidence: 1.0,
        reason: 'Customer provided adults count',
        isCorrection: false,
        isRemoval: false,
        isConfirmation: false,
        isReaddition: false,
      });
    }
  }

  // Check if text has ages list like "kids are 4 and 9", "ages 4 and 9", "they are 4 and 9"
  const isAgesList = /(?:(?:the\s+)?(?:kids?|children|they)\s+(?:are|is)|ages?|aged?)\s*([0-9]{1,2}(?:\s*(?:and|,)\s*[0-9]{1,2})+)/i.test(lower);

  // Children count detection
  if (!isAgesList) {
    const kidsMatch =
      lower.match(/(?:kids?|children|child)\s*(?::|=|is|are)?\s*([0-9]|zero|none|one|two|three|four|five|six|seven|eight)/i) ||
      lower.match(/\b([0-9]|zero|none|one|two|three|four|five|six|seven|eight)\s+(?:kids?|children|child)\b/i);
    if (kidsMatch && kidsMatch[1]) {
      const wordMap: Record<string, number> = { zero: 0, none: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8 };
      const num = wordMap[kidsMatch[1].toLowerCase()] ?? parseInt(kidsMatch[1], 10);
      const existingKids = getActiveRequirementForField(state, 'children_count');

      if (existingKids && existingKids.value === num) {
        signals.push({
          changeType: 'EXISTING_INFORMATION',
          field: 'children_count',
          value: num,
          priority: 'MUST_HAVE',
          provenance: 'EXPLICIT',
          confidence: 1.0,
          reason: 'Children count matches existing active state',
          isCorrection: false,
          isRemoval: false,
          isConfirmation: true,
          isReaddition: false,
        });
      } else if (existingKids && existingKids.value !== num) {
        signals.push({
          changeType: 'CORRECTION',
          field: 'children_count',
          value: num,
          priority: 'MUST_HAVE',
          provenance: 'EXPLICIT',
          confidence: 1.0,
          reason: `Children count corrected from ${existingKids.value} to ${num}`,
          isCorrection: true,
          isRemoval: false,
          isConfirmation: false,
          isReaddition: false,
        });
      } else {
        signals.push({
          changeType: state.turn_count === 0 ? 'NEW_INFORMATION' : 'FOLLOW_UP_ANSWER',
          field: 'children_count',
          value: num,
          priority: 'MUST_HAVE',
          provenance: 'EXPLICIT',
          confidence: 1.0,
          reason: 'Customer provided children count',
          isCorrection: false,
          isRemoval: false,
          isConfirmation: false,
          isReaddition: false,
        });
      }
    }
  }

  // Children ages detection (e.g. "ages 5 and 8", "kids ages: 5, 8", "(ages 5 and 8)", "the kids are 4 and 9")
  const ageMatch =
    lower.match(/(?:(?:the\s+)?(?:kids?|children|they)\s+(?:are|is)|ages?|aged?)\s*(?:of|is|are)?\s*:?\s*([0-9\s,and&]+)/i) ||
    lower.match(/\b([0-9]{1,2})\s*(?:and|,)\s*([0-9]{1,2})\s*(?:years?\s*old|yo)\b/i) ||
    lower.match(/(?:children|kids?)\s*\(\s*(?:ages?|aged)?\s*([0-9\s,and&]+)\s*\)/i);

  if (ageMatch) {
    const rawAgeStr = ageMatch[1] || `${ageMatch[1]} and ${ageMatch[2]}`;
    const numbers = (rawAgeStr.match(/\b([0-9]{1,2})\b/g) || [])
      .map(n => parseInt(n, 10))
      .filter(n => n >= 0 && n <= 17);

    if (numbers.length > 0) {
      // Keep children_count synchronized with identified children ages if not already explicitly set
      const existingKidsCount = getActiveRequirementForField(state, 'children_count');
      if (!existingKidsCount || existingKidsCount.value !== numbers.length) {
        signals.push({
          changeType: existingKidsCount ? 'CORRECTION' : (state.turn_count === 0 ? 'NEW_INFORMATION' : 'FOLLOW_UP_ANSWER'),
          field: 'children_count',
          value: numbers.length,
          priority: 'MUST_HAVE',
          provenance: 'EXPLICIT',
          confidence: 1.0,
          reason: `Inferred children count (${numbers.length}) from specified ages (${numbers.join(', ')})`,
          isCorrection: Boolean(existingKidsCount),
          isRemoval: false,
          isConfirmation: false,
          isReaddition: false,
        });
      }
      const existingAges = getActiveRequirementForField(state, 'kids_ages');
      const isSame = existingAges && Array.isArray(existingAges.value) &&
        existingAges.value.length === numbers.length &&
        existingAges.value.every((v: number, idx: number) => v === numbers[idx]);

      if (isSame) {
        signals.push({
          changeType: 'EXISTING_INFORMATION',
          field: 'kids_ages',
          value: numbers,
          priority: 'MUST_HAVE',
          provenance: 'EXPLICIT',
          confidence: 1.0,
          reason: 'Kids ages match existing active state',
          isCorrection: false,
          isRemoval: false,
          isConfirmation: true,
          isReaddition: false,
        });
      } else if (existingAges) {
        signals.push({
          changeType: 'CORRECTION',
          field: 'kids_ages',
          value: numbers,
          priority: 'MUST_HAVE',
          provenance: 'EXPLICIT',
          confidence: 1.0,
          reason: `Kids ages updated to ${numbers.join(', ')}`,
          isCorrection: true,
          isRemoval: false,
          isConfirmation: false,
          isReaddition: false,
        });
      } else {
        signals.push({
          changeType: state.turn_count === 0 ? 'NEW_INFORMATION' : 'FOLLOW_UP_ANSWER',
          field: 'kids_ages',
          value: numbers,
          priority: 'MUST_HAVE',
          provenance: 'EXPLICIT',
          confidence: 1.0,
          reason: 'Customer provided children ages',
          isCorrection: false,
          isRemoval: false,
          isConfirmation: false,
          isReaddition: false,
        });
      }
    }
  }

  // ─── 3b. TRAVEL DATES DETECTION, CORRECTION & RE-ADDITION ────────────────────
  let detectedDates: string | null = null;
  const isoDateMatch = text.match(/\b(202[4-9]-[0-1][0-9]-[0-3][0-9])\s*(?:to|-|until|through)\s*(202[4-9]-[0-1][0-9]-[0-3][0-9])\b/i);
  const textDateMatch = text.match(/\b(?:(?:travel\s+|trip\s+)?dates?(?:\s*(?:are|is|will\s*be|:|=))?|from|between)?\s*(?:check-?in|arriving?)?\s*(?:on\s+)?(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+([0-9]{1,2})(?:st|nd|rd|th)?(?:\s*,\s*202[4-9])?\s*(?:to|-|until|through|and|\s+check-?out\s+(?:on\s+)?)\s*(?:(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+)?([0-9]{1,2})(?:st|nd|rd|th)?(?:\s*,\s*(202[4-9]))?\b/i);
  const explicitDatesPrefixMatch = text.match(/(?:travel\s+dates?|trip\s+dates?|dates?)\s*(?:are|is|will\s*be|:|=)\s*([a-z0-9\s,-]+?)(?:\.|$)/i);

  if (isoDateMatch) {
    detectedDates = `${isoDateMatch[1]} to ${isoDateMatch[2]}`;
  } else if (textDateMatch) {
    const month1 = textDateMatch[1].charAt(0).toUpperCase() + textDateMatch[1].slice(1).toLowerCase();
    const day1 = textDateMatch[2];
    const rawMonth2 = textDateMatch[3] || textDateMatch[1];
    const month2 = rawMonth2.charAt(0).toUpperCase() + rawMonth2.slice(1).toLowerCase();
    const day2 = textDateMatch[4];
    const year = textDateMatch[5] ? `, ${textDateMatch[5]}` : '';
    detectedDates = `${month1} ${day1} to ${month2} ${day2}${year}`;
  } else if (explicitDatesPrefixMatch && explicitDatesPrefixMatch[1]) {
    const cand = explicitDatesPrefixMatch[1].trim();
    if (cand.length >= 4 && /\d/.test(cand)) {
      detectedDates = cand;
    }
  }

  if (detectedDates) {
    const existingDates = getActiveRequirementForField(state, 'dates');
    if (existingDates && existingDates.value === detectedDates) {
      signals.push({
        changeType: 'EXISTING_INFORMATION',
        field: 'dates',
        value: detectedDates,
        priority: 'MUST_HAVE',
        provenance: 'EXPLICIT',
        confidence: 1.0,
        reason: 'Travel dates match existing active canonical state',
        isCorrection: false,
        isRemoval: false,
        isConfirmation: true,
        isReaddition: false,
      });
    } else if (existingDates && existingDates.value !== detectedDates) {
      signals.push({
        changeType: 'CORRECTION',
        field: 'dates',
        value: detectedDates,
        priority: 'MUST_HAVE',
        provenance: 'EXPLICIT',
        confidence: 1.0,
        reason: `Travel dates corrected from ${existingDates.value} to ${detectedDates}`,
        isCorrection: true,
        isRemoval: false,
        isConfirmation: false,
        isReaddition: false,
      });
    } else {
      signals.push({
        changeType: state.turn_count === 0 ? 'NEW_INFORMATION' : 'ADDITION',
        field: 'dates',
        value: detectedDates,
        priority: 'MUST_HAVE',
        provenance: 'EXPLICIT',
        confidence: 1.0,
        reason: 'Customer specified travel dates',
        isCorrection: false,
        isRemoval: false,
        isConfirmation: false,
        isReaddition: false,
      });
    }
  }

  // ─── 4. AMENITY ADDITIONS & RE-ADDITIONS ──────────────────────────────────────
  // Pool addition/re-addition
  const poolMentioned = /\b(?:pool|swimming\s*pool|heated\s*pool)\b/i.test(lower);
  const isPoolRetracted = signals.some((s) => s.field === 'pool' && s.isRemoval);

  if (poolMentioned && !isPoolRetracted) {
    const existingPool = getActiveRequirementForField(state, 'pool');
    const removedPool = getRemovedRequirementForField(state, 'pool');
    const isMandatory = /\b(?:must\s*have|mandatory|required|strictly|need)\s+.*pool\b/i.test(lower) || /\bpool\s+is\s+(?:mandatory|must)\b/i.test(lower);
    const priority: RequirementPriority = isMandatory ? 'MUST_HAVE' : 'PREFERRED';

    if (existingPool) {
      if (existingPool.priority !== priority) {
        signals.push({
          changeType: 'CORRECTION',
          field: 'pool',
          value: true,
          priority,
          provenance: 'EXPLICIT',
          confidence: 1.0,
          reason: `Pool priority changed from ${existingPool.priority} to ${priority}`,
          isCorrection: true,
          isRemoval: false,
          isConfirmation: true,
          isReaddition: false,
        });
      } else {
        signals.push({
          changeType: 'EXISTING_INFORMATION',
          field: 'pool',
          value: true,
          priority,
          provenance: 'EXPLICIT',
          confidence: 1.0,
          reason: 'Pool already active in canonical state',
          isCorrection: false,
          isRemoval: false,
          isConfirmation: true,
          isReaddition: false,
        });
      }
    } else if (removedPool) {
      signals.push({
        changeType: 'ADDITION',
        field: 'pool',
        value: true,
        priority,
        provenance: 'EXPLICIT',
        confidence: 1.0,
        reason: 'Re-added pool requirement after prior retraction',
        isCorrection: false,
        isRemoval: false,
        isConfirmation: false,
        isReaddition: true,
      });
    } else {
      signals.push({
        changeType: 'ADDITION',
        field: 'pool',
        value: true,
        priority,
        provenance: 'EXPLICIT',
        confidence: 1.0,
        reason: 'Customer explicitly requested pool',
        isCorrection: false,
        isRemoval: false,
        isConfirmation: false,
        isReaddition: false,
      });
    }
  }

  // Connecting rooms addition
  const connectingMentioned =
    /\b(?:(?:two|2)\s+(?:separate\s+)?)?connecting\s*rooms?\b/i.test(lower) ||
    /\b(?:connected|adjoining)\s*rooms?\b/i.test(lower) ||
    /\bseparate\s+connecting\s*rooms?\b/i.test(lower);
  const isConnectingRetracted = signals.some((s) => s.field === 'connecting_rooms' && s.isRemoval);

  if (connectingMentioned && !isConnectingRetracted) {
    const existingConn = getActiveRequirementForField(state, 'connecting_rooms');
    const removedConn = getRemovedRequirementForField(state, 'connecting_rooms');

    if (existingConn) {
      signals.push({
        changeType: 'EXISTING_INFORMATION',
        field: 'connecting_rooms',
        value: true,
        priority: 'MUST_HAVE',
        provenance: 'EXPLICIT',
        confidence: 1.0,
        reason: 'Connecting rooms already active',
        isCorrection: false,
        isRemoval: false,
        isConfirmation: true,
        isReaddition: false,
      });
    } else {
      signals.push({
        changeType: 'ADDITION',
        field: 'connecting_rooms',
        value: true,
        priority: 'MUST_HAVE',
        provenance: 'EXPLICIT',
        confidence: 1.0,
        reason: removedConn ? 'Re-added connecting rooms after prior retraction' : 'Customer requested connecting rooms',
        isCorrection: false,
        isRemoval: false,
        isConfirmation: false,
        isReaddition: Boolean(removedConn),
      });
    }
  }

  // Kitchen addition/re-addition
  const kitchenMentioned = /\b(?:kitchen|full\s*kitchen|cooking\s*facilities)\b/i.test(lower);
  const isKitchenRetracted = signals.some((s) => s.field === 'kitchen' && s.isRemoval);

  if (kitchenMentioned && !isKitchenRetracted) {
    const existingKitchen = getActiveRequirementForField(state, 'kitchen');
    const removedKitchen = getRemovedRequirementForField(state, 'kitchen');
    const isKitchenTentative = /\b(?:might\s*(?:be|need|want)|thinking\s+about|maybe|could\s+(?:use|be\s+useful)|would\s+be\s+useful|not\s+sure|undecided|still\s+deciding)\b/i.test(lower);
    const kitchenPriority = isKitchenTentative ? 'UNDECIDED' : 'MUST_HAVE';

    if (existingKitchen) {
      signals.push({
        changeType: 'EXISTING_INFORMATION',
        field: 'kitchen',
        value: true,
        priority: kitchenPriority,
        provenance: isKitchenTentative ? 'UNKNOWN' : 'EXPLICIT',
        confidence: isKitchenTentative ? 0.55 : 1.0,
        reason: 'Kitchen already active',
        isCorrection: false,
        isRemoval: false,
        isConfirmation: !isKitchenTentative,
        isReaddition: false,
      });
    } else {
      signals.push({
        changeType: 'ADDITION',
        field: 'kitchen',
        value: true,
        priority: kitchenPriority,
        provenance: isKitchenTentative ? 'UNKNOWN' : 'EXPLICIT',
        confidence: isKitchenTentative ? 0.55 : 1.0,
        reason: removedKitchen ? 'Re-added kitchen requirement after prior retraction' : 'Customer requested kitchen',
        isCorrection: false,
        isRemoval: false,
        isConfirmation: false,
        isReaddition: Boolean(removedKitchen),
      });
    }
  }

  // Laundry addition/re-addition
  const laundryMentioned = /\b(?:laundry|washer|dryer|washing\s*machine|valet\s*laundry)\b/i.test(lower);
  const isLaundryRetracted = signals.some((s) => s.field === 'laundry' && s.isRemoval);
  if (laundryMentioned && !isLaundryRetracted) {
    let laundryType: 'IN_SUITE_WASHER_DRYER' | 'SHARED_GUEST_LAUNDRY' | 'LAUNDRY_SERVICE' | 'UNKNOWN_LAUNDRY_TYPE' = 'UNKNOWN_LAUNDRY_TYPE';
    if (/\b(?:in[- ]suite|in[- ]room|inside\s+the\s+(?:room|suite|unit)|private\s*(?:washer|dryer|laundry))\b/i.test(lower)) {
      laundryType = 'IN_SUITE_WASHER_DRYER';
    } else if (/\b(?:shared\s*(?:guest\s*)?laundry|communal\s*laundry|guest\s*laundry(?:\s*facilities)?|coin[- ](?:op|operated)\s*laundry|on[- ]site\s*laundry(?:\s*room|\s*facilities)?)\b/i.test(lower)) {
      laundryType = 'SHARED_GUEST_LAUNDRY';
    } else if (/\b(?:laundry\s*service|valet\s*laundry|dry\s*cleaning|wash\s*(?:and|&)\s*fold)\b/i.test(lower)) {
      laundryType = 'LAUNDRY_SERVICE';
    }

    const existingLaundry = getActiveRequirementForField(state, 'laundry');
    const removedLaundry = getRemovedRequirementForField(state, 'laundry');
    if (existingLaundry) {
      const isDiffType = existingLaundry.value !== laundryType && laundryType !== 'UNKNOWN_LAUNDRY_TYPE';
      signals.push({
        changeType: isDiffType ? 'CORRECTION' : 'EXISTING_INFORMATION',
        field: 'laundry',
        value: isDiffType ? laundryType : existingLaundry.value,
        priority: 'MUST_HAVE',
        provenance: 'EXPLICIT',
        confidence: 1.0,
        reason: isDiffType ? `Customer updated laundry requirement to ${laundryType}` : 'Laundry already active',
        isCorrection: isDiffType,
        isRemoval: false,
        isConfirmation: !isDiffType,
        isReaddition: false,
      });
    } else {
      signals.push({
        changeType: 'ADDITION',
        field: 'laundry',
        value: laundryType,
        priority: 'MUST_HAVE',
        provenance: 'EXPLICIT',
        confidence: 1.0,
        reason: removedLaundry ? 'Re-added laundry requirement after prior retraction' : `Customer requested ${laundryType}`,
        isCorrection: false,
        isRemoval: false,
        isConfirmation: false,
        isReaddition: Boolean(removedLaundry),
      });
    }
  }

  // Parking addition/re-addition
  const parkingMentioned = /\b(?:free\s*parking|parking|garage|valet)\b/i.test(lower);
  const isParkingRetracted = signals.some((s) => s.field === 'parking' && s.isRemoval);
  if (parkingMentioned && !isParkingRetracted) {
    const existingParking = getActiveRequirementForField(state, 'parking');
    const removedParking = getRemovedRequirementForField(state, 'parking');
    const isParkingTentative = /\b(?:might|maybe|could\s+use|not\s+sure)\b/i.test(lower);
    const parkingPriority = isParkingTentative ? 'UNDECIDED' : 'MUST_HAVE';
    if (existingParking) {
      signals.push({
        changeType: 'EXISTING_INFORMATION',
        field: 'parking',
        value: true,
        priority: parkingPriority,
        provenance: 'EXPLICIT',
        confidence: 1.0,
        reason: 'Parking already active',
        isCorrection: false,
        isRemoval: false,
        isConfirmation: true,
        isReaddition: false,
      });
    } else {
      signals.push({
        changeType: 'ADDITION',
        field: 'parking',
        value: true,
        priority: parkingPriority,
        provenance: 'EXPLICIT',
        confidence: 1.0,
        reason: removedParking ? 'Re-added parking requirement after prior retraction' : 'Customer requested parking',
        isCorrection: false,
        isRemoval: false,
        isConfirmation: false,
        isReaddition: Boolean(removedParking),
      });
    }
  }

  // Pet-friendly addition/re-addition
  const petMentioned = /\b(?:pet-?friendly|bringing\s+(?:our\s+)?(?:dog|pet|cat)|dog\s+is\s+coming|must\s+be\s+pet-?friendly)\b/i.test(lower);
  const isPetRetracted = signals.some((s) => s.field === 'pet_friendly' && s.isRemoval);
  if (petMentioned && !isPetRetracted) {
    const existingPet = getActiveRequirementForField(state, 'pet_friendly');
    const removedPet = getRemovedRequirementForField(state, 'pet_friendly');
    if (existingPet) {
      signals.push({
        changeType: 'EXISTING_INFORMATION',
        field: 'pet_friendly',
        value: true,
        priority: 'MUST_HAVE',
        provenance: 'EXPLICIT',
        confidence: 1.0,
        reason: 'Pet-friendly already active',
        isCorrection: false,
        isRemoval: false,
        isConfirmation: true,
        isReaddition: false,
      });
    } else {
      signals.push({
        changeType: 'ADDITION',
        field: 'pet_friendly',
        value: true,
        priority: 'MUST_HAVE',
        provenance: 'EXPLICIT',
        confidence: 1.0,
        reason: removedPet ? 'Re-added pet-friendly requirement after prior retraction' : 'Customer requested pet-friendly hotel',
        isCorrection: false,
        isRemoval: false,
        isConfirmation: false,
        isReaddition: Boolean(removedPet),
      });
    }
  }

  // Kids Club addition/re-addition
  const kidsClubMentioned = /\b(?:kids\s*club|children['’\s]*club|child\s*care|supervised\s*(?:play|program|activities)|কিডস\s*ক্লাব)\b/i.test(lower);
  const isKidsClubRetracted = signals.some((s) => s.field === 'kids_club' && s.isRemoval);
  if (kidsClubMentioned && !isKidsClubRetracted) {
    const existing = getActiveRequirementForField(state, 'kids_club');
    const removed = getRemovedRequirementForField(state, 'kids_club');
    const isMandatory = /\b(?:must\s*have|mandatory|required|strictly|need)\s+.*kids\s*club\b/i.test(lower) || /\bkids\s*club\s+is\s+(?:mandatory|must)\b/i.test(lower);
    const priority: RequirementPriority = isMandatory ? 'MUST_HAVE' : 'PREFERRED';
    if (existing) {
      signals.push({
        changeType: existing.priority !== priority ? 'CORRECTION' : 'EXISTING_INFORMATION',
        field: 'kids_club',
        value: true,
        priority,
        provenance: 'EXPLICIT',
        confidence: 1.0,
        reason: existing.priority !== priority ? `Kids club priority updated to ${priority}` : 'Kids club already active',
        isCorrection: existing.priority !== priority,
        isRemoval: false,
        isConfirmation: true,
        isReaddition: false,
      });
    } else {
      signals.push({
        changeType: 'ADDITION',
        field: 'kids_club',
        value: true,
        priority,
        provenance: 'EXPLICIT',
        confidence: 1.0,
        reason: removed ? 'Re-added kids club requirement after prior retraction' : 'Customer requested kids club',
        isCorrection: false,
        isRemoval: false,
        isConfirmation: false,
        isReaddition: Boolean(removed),
      });
    }
  }

  // Infant Care / Crib addition/re-addition
  const infantCareMentioned = /\b(?:infant\s*care|baby\s*(?:crib|cot|gear|food)|crib|cot|pack\s*['’n\s-]*play|nursery|daycare|babysitt(?:ing|er))\b/i.test(lower);
  const isInfantCareRetracted = signals.some((s) => s.field === 'infant_care' && s.isRemoval);
  if (infantCareMentioned && !isInfantCareRetracted) {
    const existing = getActiveRequirementForField(state, 'infant_care');
    const removed = getRemovedRequirementForField(state, 'infant_care');
    const isMandatory = /\b(?:must\s*have|mandatory|required|strictly|need)\s+.*(?:crib|infant|baby)\b/i.test(lower) || /\b(?:crib|infant\s*care)\s+is\s+(?:mandatory|must)\b/i.test(lower);
    const priority: RequirementPriority = isMandatory ? 'MUST_HAVE' : 'PREFERRED';
    if (existing) {
      signals.push({
        changeType: existing.priority !== priority ? 'CORRECTION' : 'EXISTING_INFORMATION',
        field: 'infant_care',
        value: true,
        priority,
        provenance: 'EXPLICIT',
        confidence: 1.0,
        reason: existing.priority !== priority ? `Infant care / crib priority updated to ${priority}` : 'Infant care already active',
        isCorrection: existing.priority !== priority,
        isRemoval: false,
        isConfirmation: true,
        isReaddition: false,
      });
    } else {
      signals.push({
        changeType: 'ADDITION',
        field: 'infant_care',
        value: true,
        priority,
        provenance: 'EXPLICIT',
        confidence: 1.0,
        reason: removed ? 'Re-added infant care / crib requirement after prior retraction' : 'Customer requested infant care / crib',
        isCorrection: false,
        isRemoval: false,
        isConfirmation: false,
        isReaddition: Boolean(removed),
      });
    }
  }

  // Shuttle addition/re-addition
  const shuttleMentioned = /\b(?:airport\s*shuttle|theme\s*park\s*shuttle|free\s*shuttle|shuttle\s*service|shuttle|শাটল)\b/i.test(lower);
  const isShuttleRetracted = signals.some((s) => s.field === 'shuttle' && s.isRemoval);
  if (shuttleMentioned && !isShuttleRetracted) {
    const existing = getActiveRequirementForField(state, 'shuttle');
    const removed = getRemovedRequirementForField(state, 'shuttle');
    const isMandatory = /\b(?:must\s*have|mandatory|required|strictly|need)\s+.*shuttle\b/i.test(lower) || /\bshuttle\s+is\s+(?:mandatory|must)\b/i.test(lower);
    const priority: RequirementPriority = isMandatory ? 'MUST_HAVE' : 'PREFERRED';
    if (existing) {
      signals.push({
        changeType: 'EXISTING_INFORMATION',
        field: 'shuttle',
        value: true,
        priority,
        provenance: 'EXPLICIT',
        confidence: 1.0,
        reason: 'Shuttle already active',
        isCorrection: false,
        isRemoval: false,
        isConfirmation: true,
        isReaddition: false,
      });
    } else {
      signals.push({
        changeType: 'ADDITION',
        field: 'shuttle',
        value: true,
        priority,
        provenance: 'EXPLICIT',
        confidence: 1.0,
        reason: removed ? 'Re-added shuttle requirement after prior retraction' : 'Customer requested shuttle transportation',
        isCorrection: false,
        isRemoval: false,
        isConfirmation: false,
        isReaddition: Boolean(removed),
      });
    }
  }

  // Breakfast addition/re-addition
  const breakfastMentioned = /\b(?:free\s*breakfast|complimentary\s*breakfast|breakfast\s*included|breakfast|নাস্তা)\b/i.test(lower);
  const isBreakfastRetracted = signals.some((s) => s.field === 'breakfast' && s.isRemoval);
  if (breakfastMentioned && !isBreakfastRetracted) {
    const existing = getActiveRequirementForField(state, 'breakfast');
    const removed = getRemovedRequirementForField(state, 'breakfast');
    const isMandatory = /\b(?:must\s*have|mandatory|required|strictly|need)\s+.*breakfast\b/i.test(lower) || /\bbreakfast\s+is\s+(?:mandatory|must)\b/i.test(lower);
    const priority: RequirementPriority = isMandatory ? 'MUST_HAVE' : 'PREFERRED';
    if (existing) {
      signals.push({
        changeType: 'EXISTING_INFORMATION',
        field: 'breakfast',
        value: true,
        priority,
        provenance: 'EXPLICIT',
        confidence: 1.0,
        reason: 'Breakfast already active',
        isCorrection: false,
        isRemoval: false,
        isConfirmation: true,
        isReaddition: false,
      });
    } else {
      signals.push({
        changeType: 'ADDITION',
        field: 'breakfast',
        value: true,
        priority,
        provenance: 'EXPLICIT',
        confidence: 1.0,
        reason: removed ? 'Re-added breakfast requirement after prior retraction' : 'Customer requested breakfast',
        isCorrection: false,
        isRemoval: false,
        isConfirmation: false,
        isReaddition: Boolean(removed),
      });
    }
  }

  // Beachfront addition/re-addition
  const beachfrontMentioned = /\b(?:beachfront|oceanfront|beach\s*access|direct\s*beach|on\s+the\s+beach|সৈকত)\b/i.test(lower);
  const isBeachfrontRetracted = signals.some((s) => s.field === 'beachfront' && s.isRemoval);
  if (beachfrontMentioned && !isBeachfrontRetracted) {
    const existing = getActiveRequirementForField(state, 'beachfront');
    const removed = getRemovedRequirementForField(state, 'beachfront');
    const isMandatory = /\b(?:must\s*have|mandatory|required|strictly|need)\s+.*beach\b/i.test(lower) || /\bbeach\s+is\s+(?:mandatory|must)\b/i.test(lower);
    const priority: RequirementPriority = isMandatory ? 'MUST_HAVE' : 'PREFERRED';
    if (existing) {
      signals.push({
        changeType: 'EXISTING_INFORMATION',
        field: 'beachfront',
        value: true,
        priority,
        provenance: 'EXPLICIT',
        confidence: 1.0,
        reason: 'Beachfront already active',
        isCorrection: false,
        isRemoval: false,
        isConfirmation: true,
        isReaddition: false,
      });
    } else {
      signals.push({
        changeType: 'ADDITION',
        field: 'beachfront',
        value: true,
        priority,
        provenance: 'EXPLICIT',
        confidence: 1.0,
        reason: removed ? 'Re-added beachfront requirement after prior retraction' : 'Customer requested beachfront access',
        isCorrection: false,
        isRemoval: false,
        isConfirmation: false,
        isReaddition: Boolean(removed),
      });
    }
  }

  // Family Suite / Room Type addition/re-addition
  const roomTypeMentioned = /\b(?:family\s*suites?|multi[- ]bedroom|2[- ]bedroom|two[- ]bedroom|separate\s*(?:living|bedroom))\b/i.test(lower);
  const isRoomTypeRetracted = signals.some((s) => s.field === 'room_type' && s.isRemoval);
  if (roomTypeMentioned && !isRoomTypeRetracted) {
    const existing = getActiveRequirementForField(state, 'room_type');
    const removed = getRemovedRequirementForField(state, 'room_type');
    signals.push({
      changeType: existing ? 'EXISTING_INFORMATION' : 'ADDITION',
      field: 'room_type',
      value: 'Family Suite',
      priority: 'MUST_HAVE',
      provenance: 'EXPLICIT',
      confidence: 1.0,
      reason: existing ? 'Family Suite already active' : (removed ? 'Re-added Family Suite requirement' : 'Customer requested Family Suite'),
      isCorrection: false,
      isRemoval: false,
      isConfirmation: Boolean(existing),
      isReaddition: Boolean(removed),
    });
  }

  // Accessibility addition/re-addition
  const accessibilityMentioned = /\b(?:accessible\s*room|roll[- ]in\s*shower|wheelchair\s*accessible|elevator\s*access|step[- ]free\s*access)\b/i.test(lower);
  const isAccessibilityRetracted = signals.some((s) => s.field === 'accessibility' && s.isRemoval);
  if (accessibilityMentioned && !isAccessibilityRetracted) {
    const existing = getActiveRequirementForField(state, 'accessibility');
    const removed = getRemovedRequirementForField(state, 'accessibility');
    signals.push({
      changeType: existing ? 'EXISTING_INFORMATION' : 'ADDITION',
      field: 'accessibility',
      value: true,
      priority: 'MUST_HAVE',
      provenance: 'EXPLICIT',
      confidence: 1.0,
      reason: existing ? 'Accessibility already active' : (removed ? 'Re-added accessibility requirement' : 'Customer requested accessible facilities'),
      isCorrection: false,
      isRemoval: false,
      isConfirmation: Boolean(existing),
      isReaddition: Boolean(removed),
    });
  }

  // Fitness & Spa addition/re-addition
  const fitnessMentioned = /\b(?:fitness\s*center|gym|workout\s*room|exercise)\b/i.test(lower);
  if (fitnessMentioned) {
    const existing = getActiveRequirementForField(state, 'fitness');
    signals.push({
      changeType: existing ? 'EXISTING_INFORMATION' : 'ADDITION',
      field: 'fitness',
      value: true,
      priority: 'PREFERRED',
      provenance: 'EXPLICIT',
      confidence: 1.0,
      reason: 'Customer requested fitness facilities',
      isCorrection: false,
      isRemoval: false,
      isConfirmation: Boolean(existing),
      isReaddition: false,
    });
  }
  const spaMentioned = /\b(?:spa\s*services?|wellness\s*center|sauna|massage)\b/i.test(lower);
  if (spaMentioned) {
    const existing = getActiveRequirementForField(state, 'spa');
    signals.push({
      changeType: existing ? 'EXISTING_INFORMATION' : 'ADDITION',
      field: 'spa',
      value: true,
      priority: 'PREFERRED',
      provenance: 'EXPLICIT',
      confidence: 1.0,
      reason: 'Customer requested spa facilities',
      isCorrection: false,
      isRemoval: false,
      isConfirmation: Boolean(existing),
      isReaddition: false,
    });
  }

  // ─── 4. INDEPENDENT TRAVEL-DATE EXTRACTION ──────────────────────────────────
  const arrivalMatch = text.match(/\b(?:arrive|arrival|check-?in)\s+(?:on\s+)?(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(\d{1,2})\b/i);
  const departureMatch = text.match(/\b(?:leave|leaving|depart|departure|check-?out)\s+(?:on\s+)?(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(\d{1,2})\b/i);
  if (arrivalMatch && departureMatch) {
    const dateValue = {
      checkIn: arrivalMatch[1].charAt(0).toUpperCase() + arrivalMatch[1].slice(1).toLowerCase() + ' ' + arrivalMatch[2],
      checkOut: departureMatch[1].charAt(0).toUpperCase() + departureMatch[1].slice(1).toLowerCase() + ' ' + departureMatch[2],
      formatted: arrivalMatch[1].charAt(0).toUpperCase() + arrivalMatch[1].slice(1).toLowerCase() + ' ' + arrivalMatch[2] + ' to ' + departureMatch[1].charAt(0).toUpperCase() + departureMatch[1].slice(1).toLowerCase() + ' ' + departureMatch[2],
    };
    const existingDates = getActiveRequirementForField(state, 'dates');
    const sameDates = existingDates?.value?.checkIn === dateValue.checkIn &&
      existingDates?.value?.checkOut === dateValue.checkOut;
    signals.push({
      changeType: sameDates ? 'EXISTING_INFORMATION' : (existingDates ? 'CORRECTION' : 'ADDITION'),
      field: 'dates',
      value: dateValue,
      priority: 'MUST_HAVE',
      provenance: 'EXPLICIT',
      confidence: 1.0,
      reason: existingDates && !sameDates ? 'Travel dates explicitly corrected by the customer' : 'Customer explicitly provided arrival and departure dates',
      isCorrection: Boolean(existingDates && !sameDates),
      isRemoval: false,
      isConfirmation: Boolean(sameDates),
      isReaddition: false,
    });
  }

  // ─── 4A. INDEPENDENT STAY-DURATION EXTRACTION ───────────────────────────────
  // Duration is its own canonical requirement. It must never manufacture travel dates.
  const numberWords: Record<string, number> = {
    a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5,
    six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  };
  const durationMatch =
    lower.match(/\b(?:stay(?:ing)?|spend(?:ing)?|trip(?:ping)?|visit(?:ing)?)\s+(?:for\s+)?(\d+|a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s*(nights?|days?|weeks?)\b/i) ||
    lower.match(/\b(\d+|a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)[ -]?(nights?|days?|weeks?)(?:\s+(?:stay|trip))?\b/i);
  if (durationMatch) {
    const count = numberWords[durationMatch[1].toLowerCase()] ?? parseInt(durationMatch[1], 10);
    const unit = durationMatch[2].toLowerCase();
    const durationValue = unit.startsWith('week')
      ? { nights: count * 7, days: null, source: 'user_explicit', status: 'CONFIRMED' }
      : unit.startsWith('night')
        ? { nights: count, days: null, source: 'user_explicit', status: 'CONFIRMED' }
        : { nights: null, days: count, source: 'user_explicit', status: 'CONFIRMED' };
    if (Number.isFinite(count) && count > 0) {
      const existingDuration = getActiveRequirementForField(state, 'stay_duration');
      const sameDuration = existingDuration &&
        existingDuration.value?.nights === durationValue.nights &&
        existingDuration.value?.days === durationValue.days;
      signals.push({
        changeType: sameDuration ? 'EXISTING_INFORMATION' : (existingDuration ? 'CORRECTION' : 'ADDITION'),
        field: 'stay_duration',
        value: durationValue,
        priority: 'MUST_HAVE',
        provenance: 'EXPLICIT',
        confidence: 1.0,
        reason: existingDuration && !sameDuration
          ? 'Stay duration explicitly corrected by the customer'
          : 'Customer explicitly provided stay duration',
        isCorrection: Boolean(existingDuration && !sameDuration),
        isRemoval: false,
        isConfirmation: Boolean(sameDuration),
        isReaddition: false,
      });
    }
  }

  // ─── 4B. BUDGET SCOPE-PRESERVING EXTRACTION ──────────────────────────────────
  // Scope is determined only by explicit wording, never by the amount.
  let budgetAmount: number | null = null;
  const budgetCorrectionMatch =
    lower.match(/(?:from\s+(?:(?:₹|inr|\$)\s*)?([0-9,]+)\s+to\s+(?:(?:₹|inr|\$)\s*)?([0-9,]+))|(?:to\s+(?:(?:₹|inr|\$)\s*)?([0-9,]+)\s+from\s+(?:(?:₹|inr|\$)\s*)?([0-9,]+))/i);
  const updateBudgetMatch = lower.match(/(?:update|change|increase|decrease|raise|make)\s+(?:the\s+)?budget\s+to\s+(?:(?:₹|inr|\$)\s*)?([0-9,]+)/i);
  const budgetAmountMatch = lower.match(/₹\s*([0-9][0-9,]*(?:\.\d{1,2})?)|\binr\s*([0-9][0-9,]*(?:\.\d{1,2})?)|\$\s*([0-9][0-9,]*(?:\.\d{1,2})?)|\b(?:budget|cap|limit)\s*(?:is|of|at|to|:|=)?\s*(?:₹|inr\s*|\$)?([0-9][0-9,]*(?:\.\d{1,2})?)|([0-9][0-9,]*(?:\.\d{1,2})?)\s*(?:(?:USD|INR|AUD|CAD|NZD|SGD|HKD|EUR|GBP|AED|JPY|CNY|RMB|CHF|MXN|BRL|ZAR|THB|KRW|TRY|IDR|MYR|PHP|VND|SAR|QAR|KWD|BHD|OMR|BDT|PKR|LKR|NPR|AFN|ALL|AMD|ANG|AOA|ARS|AWG|AZN|BAM|BBD|BIF|BMD|BND|BOB|BSD|BTN|BWP|BYN|BZD|CDF|CLP|COP|CRC|CUP|CVE|CZK|DJF|DKK|DOP|DZD|EGP|ERN|ETB|FJD|FKP|GEL|GHS|GIP|GMD|GNF|GTQ|GYD|HNL|HTG|HUF|ILS|IQD|IRR|ISK|JMD|JOD|KES|KGS|KHR|KMF|KPW|KYD|KZT|LAK|LBP|LRD|LSL|LYD|MAD|MDL|MGA|MKD|MMK|MNT|MOP|MRU|MUR|MVR|MWK|MZN|NAD|NGN|NIO|NOK|PAB|PEN|PGK|PLN|PYG|RON|RSD|RUB|RWF|SBD|SCR|SDG|SEK|SHP|SLE|SOS|SRD|SSP|STN|SVC|SYP|SZL|TJS|TMT|TND|TOP|TTD|TWD|TZS|UAH|UGX|UYU|UZS|VES|WST|XAF|XCD|XOF|XPF|YER|ZMW|ZWL)|dollars?|rupees?|euros?|pounds?|yen|yuan|dirhams?|ডলার|রুপি|টাকা)/i);
  const rawBudgetAmount = budgetCorrectionMatch
    ? (budgetCorrectionMatch[2] || budgetCorrectionMatch[3])
    : updateBudgetMatch?.[1] || budgetAmountMatch?.[1] || budgetAmountMatch?.[2] || budgetAmountMatch?.[3] || budgetAmountMatch?.[4] || budgetAmountMatch?.[5];
  if (rawBudgetAmount) budgetAmount = Number(rawBudgetAmount.replace(/,/g, ''));
  if (budgetAmount === null) {
    const parsedMoney = parseMoneyAmount(message);
    if (parsedMoney) budgetAmount = parsedMoney.amount;
  }

  const isBudgetRetracted = signals.some((signal) => signal.field === 'budget' && signal.isRemoval);
  if (budgetAmount !== null && Number.isFinite(budgetAmount) && budgetAmount > 0 && !isBudgetRetracted) {
    const explicitlyPerNight = /\b(?:per\s+night|\/night|nightly|a\s+night)\b|(?:প্রতি\s*রাত(?:ে|ের)?|রাতের\s+জন্য|রাত্রির\s+জন্য|রাতপ্রতি)/i.test(lower);
    const explicitlyTotalStay = /\b(?:total(?:\s+accommodation)?\s+budget|entire\s+stay|whole\s+stay|for\s+the\s+entire\s+stay|total\s+stay|all\s+nights)\b/i.test(lower);
    const scope: 'PER_NIGHT' | 'TOTAL_STAY' | 'UNSPECIFIED' =
      explicitlyTotalStay ? 'TOTAL_STAY' : explicitlyPerNight ? 'PER_NIGHT' : 'UNSPECIFIED';
    const value = budgetAmount;
    const existingBudget = getActiveRequirementForField(state, 'budget');
    const budgetCurrency =
      resolveCurrencyCode(message) ||
      existingBudget?.budget_metadata?.currency ||
      (typeof existingBudget?.value?.currency === 'string' ? existingBudget.value.currency : null) ||
      'UNKNOWN';
    const budget_metadata: TravelRequirement['budget_metadata'] = {
      amount: budgetAmount,
      currency: budgetCurrency,
      scope,
    };
    const oldAmount = typeof existingBudget?.value === 'number' ? existingBudget.value : existingBudget?.value?.amount;
    const oldScope = existingBudget?.budget_metadata?.scope || existingBudget?.value?.scope || 'UNSPECIFIED';
    const sameBudget = Boolean(existingBudget && oldAmount === budgetAmount && oldScope === scope);
    signals.push({
      changeType: sameBudget ? 'EXISTING_INFORMATION' : (existingBudget ? 'CORRECTION' : 'ADDITION'),
      field: 'budget',
      value,
      budget_metadata,
      priority: 'MUST_HAVE',
      provenance: 'EXPLICIT',
      confidence: 1.0,
      reason: existingBudget && !sameBudget
        ? 'Budget amount or scope explicitly updated by the customer'
        : 'Customer specified an accommodation budget with explicit or unspecified scope',
      isCorrection: Boolean(existingBudget && !sameBudget),
      isRemoval: false,
      isConfirmation: sameBudget,
      isReaddition: false,
    });
  }

  // ─── 5. CONFLICT RESOLUTION DETECTION ────────────────────────────────────────
  // If an active requirement is in CONFLICTED status and the customer provides an explicit resolution
  const conflictedParty = Object.values(state?.active_requirements || {}).find(
    (r) => r.field === 'party_composition' && r.status === 'CONFLICTED'
  );
  if (conflictedParty) {
    if (/\b(?:just\s+(?:the\s+)?two\s+adults|no\s+children|adults\s+only|child-free|two\s+adults\s+only|strictly\s+for\s+(?:the\s+)?(?:two\s+)?adults|grandparents)\b/i.test(lower)) {
      signals.push({
        changeType: 'CORRECTION',
        field: 'party_composition',
        value: '2 Adults (Adults Only)',
        priority: 'MUST_HAVE',
        provenance: 'EXPLICIT',
        confidence: 1.0,
        reason: 'Customer clarified and resolved party composition conflict: adults only',
        isCorrection: true,
        isRemoval: false,
        isConfirmation: true,
        isReaddition: false,
      });
    } else if (/\b(?:with\s+(?:our\s+)?[0-9a-z]+\s+(?:kids|children|toddlers)|bringing\s+(?:our\s+)?[0-9a-z]+\s+(?:kids|children)|not\s+child-free|traveling\s+with\s+kids)\b/i.test(lower)) {
      signals.push({
        changeType: 'CORRECTION',
        field: 'party_composition',
        value: 'Family with Children',
        priority: 'MUST_HAVE',
        provenance: 'EXPLICIT',
        confidence: 1.0,
        reason: 'Customer clarified and resolved party composition conflict: traveling with children',
        isCorrection: true,
        isRemoval: false,
        isConfirmation: true,
        isReaddition: false,
      });
    }
  }

  // ─── 6. GENUINE INCOMPATIBLE REQUIREMENT DETECTION (CONTRADICTION) ────────────
  // A. Party Composition Contradiction: Adults-only / child-free assertion combined with traveling children
  const isNegatedAdultsOnly = /\b(?:not|never|no\s+longer)\s+(?:an?\s+)?(?:adults?[\s-]*only|child-free)\b/i.test(lower);
  const hasAdultsOnlyClaim = !isNegatedAdultsOnly &&
    /\b(?:adults?[\s-]*only|child-free|strictly\s*(?:with\s*)?no\s*(?:kids|children)|no\s*(?:kids|children)\s*allowed)\b/i.test(lower);

  const activeChildrenReq = getActiveRequirementForField(state, 'children_count');
  const activeKidsAgesReq = getActiveRequirementForField(state, 'kids_ages');
  const hasChildrenInCanonicalState = Boolean(
    (activeChildrenReq && typeof activeChildrenReq.value === 'number' && activeChildrenReq.value > 0) ||
    (activeKidsAgesReq && Array.isArray(activeKidsAgesReq.value) && activeKidsAgesReq.value.length > 0)
  );

  const hasChildrenClaim =
    /\b(?:with\s+(?:our\s+)?[0-9a-z]+\s*(?:kids?|children|toddlers?)|bringing\s+(?:our\s+)?[0-9a-z]+\s*(?:kids?|children|toddlers?)|kids?\s+ages?\s+[0-9]+)\b/i.test(lower) ||
    signals.some((s) => s.field === 'children_count' && (typeof s.value === 'number' ? s.value > 0 : true)) ||
    hasChildrenInCanonicalState;

  // Only emit contradiction if not already resolved in this turn
  const partyResolvedInTurn = signals.some((s) => s.field === 'party_composition' && (s.isConfirmation || s.isCorrection));
  if (!partyResolvedInTurn && hasAdultsOnlyClaim && hasChildrenClaim) {
    signals.push({
      changeType: 'CONTRADICTION',
      field: 'party_composition',
      value: 'CONFLICTED_ADULTS_ONLY_WITH_CHILDREN',
      priority: 'MUST_HAVE',
      provenance: 'EXPLICIT',
      confidence: 1.0,
      reason: 'Incompatible requirements: Trip requested as adults-only/child-free while also specifying traveling children.',
      isCorrection: false,
      isRemoval: false,
      isConfirmation: false,
      isReaddition: false,
    });
  }

  // B. Date Inversion Contradiction: Checkout earlier than Checkin
  const checkinMatch = lower.match(/(?:check-?in|arriving?|arrival)\s+(?:on\s+)?(?:dec(?:ember)?|jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?)\s+([0-9]{1,2})/i);
  const checkoutMatch = lower.match(/(?:check-?out|departing?|departure)\s+(?:on\s+)?(?:dec(?:ember)?|jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?)\s+([0-9]{1,2})/i);
  if (checkinMatch && checkoutMatch) {
    const inDay = parseInt(checkinMatch[1], 10);
    const outDay = parseInt(checkoutMatch[1], 10);
    if (!isNaN(inDay) && !isNaN(outDay) && outDay < inDay) {
      signals.push({
        changeType: 'CONTRADICTION',
        field: 'dates',
        value: 'CONFLICTED_INVERTED_DATES',
        priority: 'MUST_HAVE',
        provenance: 'EXPLICIT',
        confidence: 1.0,
        reason: 'Incompatible requirements: Departure date is earlier than arrival date.',
        isCorrection: false,
        isRemoval: false,
        isConfirmation: false,
        isReaddition: false,
      });
    }
  }

  // ─── 7. BEACHFRONT AMENITY & GEOGRAPHIC AMBIGUITY DETECTION ─────────────────
  // E.g. "beachfront in Orlando": Orlando is an inland city without ocean beaches.
  // We preserve the customer's exact requirement (beachfront: true) with EXPLICIT provenance,
  // do NOT invent substitute requirements or change destinations, and flag geographic ambiguity
  // so the system can ask whether they mean a waterfront/lagoon accommodation or coastal beach.
  let isGeographicallyAmbiguous = false;
  let geographicAmbiguityReason: string | undefined;
  let suggestedClarificationQuestion: string | undefined;

  if (/\b(?:beachfront|on\s+the\s+beach|oceanfront|beach\s*resort|coastal)\b/i.test(lower)) {
    const destSignal = signals.find((s) => s.field === 'destination')?.value || getActiveRequirementForField(state, 'destination')?.value;
    const isOrlando = destSignal && typeof destSignal === 'string' && destSignal.toLowerCase().includes('orlando');

    signals.push({
      changeType: 'ADDITION',
      field: 'beachfront',
      value: true,
      priority: 'PREFERRED',
      provenance: 'EXPLICIT',
      confidence: 1.0,
      reason: isOrlando
        ? 'Customer requested beachfront accommodation for an inland destination (Orlando).'
        : 'Customer requested beachfront / oceanfront property preference.',
      isCorrection: false,
      isRemoval: false,
      isConfirmation: false,
      isReaddition: false,
    });

    if (isOrlando) {
      isGeographicallyAmbiguous = true;
      geographicAmbiguityReason = 'Orlando is an inland destination without an ocean coastline.';
      suggestedClarificationQuestion = 'Orlando is an inland city without ocean beaches. Did you mean a waterfront accommodation in Orlando (such as a lakeside resort or pool lagoon), or are you looking for a genuine beach destination on the coast?';
    }
  }

  // ─── 8. WATERFRONT / LAKE CLARIFICATION (Resolves Beachfront in Inland Destinations) ───
  if (/\b(?:waterfront|lake|lakefront|pool\s*lagoon|lakeside)\b/i.test(lower)) {
    const existingBeachfront = getActiveRequirementForField(state, 'beachfront');
    if (existingBeachfront) {
      signals.push({
        changeType: 'CORRECTION',
        field: 'beachfront',
        value: 'waterfront',
        priority: 'PREFERRED',
        provenance: 'EXPLICIT',
        confidence: 1.0,
        reason: 'Customer clarified beachfront preference to inland waterfront/lake accommodation.',
        isCorrection: true,
        isRemoval: false,
        isConfirmation: false,
        isReaddition: false,
      });
    } else {
      signals.push({
        changeType: 'ADDITION',
        field: 'beachfront',
        value: 'waterfront',
        priority: 'PREFERRED',
        provenance: 'EXPLICIT',
        confidence: 1.0,
        reason: 'Customer requested waterfront / lake accommodation preference.',
        isCorrection: false,
        isRemoval: false,
        isConfirmation: false,
        isReaddition: false,
      });
    }
  }

  // A different value is not automatically a correction. Only explicit correction
  // language may replace an already accepted value; otherwise preserve both sides
  // as a conflict so the lifecycle engine can ask the customer to resolve it.
  const explicitCorrectionIntent =
    /\b(?:actually|instead|rather\s+than|change|switch|update|correct(?:ion)?|i\s+meant|make\s+it|sorry)\b/i.test(lower) ||
    /\bnot\s+.+\s+but\s+.+/i.test(lower);

  const normalizedSignals = signals.map((signal) => {
    if (signal.changeType !== 'CORRECTION' || signal.isRemoval) return signal;
    const existing = getActiveRequirementForField(state, signal.field);
    if (!existing || JSON.stringify(existing.value) === JSON.stringify(signal.value)) return signal;

    // A total-stay budget and a per-night cap are compatible constraints.
    if (signal.field === 'budget') {
      const oldScope = existing.value?.scope || existing.budget_metadata?.scope || 'UNSPECIFIED';
      const newScope = signal.budget_metadata?.scope || signal.value?.scope || 'UNSPECIFIED';
      if (oldScope !== 'UNSPECIFIED' && newScope !== 'UNSPECIFIED' && oldScope !== newScope) {
        return {
          ...signal,
          field: newScope === 'PER_NIGHT' ? 'budget_per_night' : 'budget_total_stay',
          changeType: 'ADDITION' as const,
          isCorrection: false,
          isConfirmation: false,
          reason: 'A second budget scope was supplied and is retained as a separate canonical constraint; downstream matching mapping is handled in a later integration work package.',
        };
      }
    }

    const durationNewCount = signal.value?.nights ?? signal.value?.days;
    const durationOldCount = existing.value?.nights ?? existing.value?.days;
    const isExplicitDurationCorrection =
      signal.field === 'stay_duration' &&
      Number.isFinite(durationNewCount) &&
      Number.isFinite(durationOldCount) &&
      (
        new RegExp('\\b' + durationNewCount + '\\s*(?:nights?|days?)\\b.{0,24}\\b(?:not|instead\\s+of|rather\\s+than)\\s*' + durationOldCount + '\\b', 'i').test(lower) ||
        new RegExp('\\b(?:not|instead\\s+of|rather\\s+than)\\s*' + durationOldCount + '\\b.{0,24}\\b(?:but|to)\\s*' + durationNewCount + '\\s*(?:nights?|days?)\\b', 'i').test(lower)
      );
    const fieldSpecificCorrection =
      (['adults_count', 'children_count'].includes(String(signal.field)) &&
        /\bfrom\s+\d+\s+(?:adults?|children?|kids?)\s+to\s+\d+\s+(?:adults?|children?|kids?)\b/i.test(lower)) ||
      (signal.field === 'budget' &&
        /\bfrom\s+\$?\d[\d,]*(?:\.\d{1,2})?\s+to\s+\$?\d[\d,]*(?:\.\d{1,2})?\b/i.test(lower)) ||
      isExplicitDurationCorrection;
    if (explicitCorrectionIntent || fieldSpecificCorrection) return signal;
    return {
      ...signal,
      changeType: 'CONTRADICTION' as const,
      isCorrection: false,
      isConfirmation: false,
      reason: `A different ${String(signal.field).replace(/_/g, ' ')} value was supplied without explicit correction language; previous value and incoming value require customer resolution.`,
    };
  });

  return {
    signals: normalizedSignals,
    isVagueOrUnspecified: normalizedSignals.length === 0,
    rawIntentSummary: text,
    isGeographicallyAmbiguous,
    geographicAmbiguityReason,
    suggestedClarificationQuestion,
  };
}
