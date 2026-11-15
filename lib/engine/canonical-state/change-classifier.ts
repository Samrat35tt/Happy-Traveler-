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

export interface ClassifiedSignal {
  changeType: ContextChangeType;
  field: RequirementField;
  value: any;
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
}

const KNOWN_DESTINATIONS: Record<string, string> = {
  'orlando': 'Orlando, FL',
  'অরল্যান্ডো': 'Orlando, FL',
  'miami': 'Miami, FL',
  'মায়ামি': 'Miami, FL',
  'মায়ামি': 'Miami, FL',
  'tampa': 'Tampa, FL',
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
};

/**
 * Classifies an incoming customer message against the current canonical conversation state.
 */
export function classifyContextChange(
  message: string,
  state: CanonicalConversationState
): ClassificationResult {
  const text = (message || '').trim();
  const lower = text.toLowerCase();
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
  if (/\b(?:no\s+longer\s+need|don'?t\s+need|cancel|remove|drop|skip|forget)\s+(?:the\s+|a\s+)?(?:proper\s+|full\s+)?(?:kitchen|cooking)\b/i.test(lower) ||
      /\b(?:without|no)\s+kitchen\b/i.test(lower)) {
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
  if (/\b(?:no\s+longer\s+need|don'?t\s+need|cancel|remove|drop|skip|forget)\s+(?:the\s+|a\s+)?(?:pool|swimming\s*pool)\b/i.test(lower) ||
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
  if (/\b(?:no\s+longer\s+need|don'?t\s+need|cancel|remove|drop|skip|forget)\s+(?:the\s+|a\s+)?(?:laundry|washer|dryer)\b/i.test(lower)) {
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

  // Connecting rooms removal
  if (/\b(?:no\s+longer\s+need|don'?t\s+need|cancel|remove|drop|skip|forget)\s+(?:the\s+|a\s+)?connecting\s*rooms?\b/i.test(lower)) {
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

  // ─── 2. DESTINATION DETECTION, CORRECTION & RE-ADDITION ───────────────────────
  let detectedDestination: string | null = null;
  for (const [key, dest] of Object.entries(KNOWN_DESTINATIONS)) {
    if (lower.includes(key)) {
      detectedDestination = dest;
      break;
    }
  }

  if (detectedDestination) {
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
  const adultsMatch = lower.match(/\b([1-9]|one|two|three|four|five|six)\s+adults?\b/i);
  if (adultsMatch && adultsMatch[1]) {
    const wordMap: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };
    const num = wordMap[adultsMatch[1].toLowerCase()] || parseInt(adultsMatch[1], 10);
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

  // Children count detection
  const kidsMatch = lower.match(/\b([1-9]|one|two|three|four|five)\s+(?:kids?|children|child)\b/i);
  if (kidsMatch && kidsMatch[1]) {
    const wordMap: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5 };
    const num = wordMap[kidsMatch[1].toLowerCase()] || parseInt(kidsMatch[1], 10);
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
  const connectingMentioned = /\bconnecting\s*rooms?\b/i.test(lower);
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

    if (existingKitchen) {
      signals.push({
        changeType: 'EXISTING_INFORMATION',
        field: 'kitchen',
        value: true,
        priority: 'MUST_HAVE',
        provenance: 'EXPLICIT',
        confidence: 1.0,
        reason: 'Kitchen already active',
        isCorrection: false,
        isRemoval: false,
        isConfirmation: true,
        isReaddition: false,
      });
    } else {
      signals.push({
        changeType: 'ADDITION',
        field: 'kitchen',
        value: true,
        priority: 'MUST_HAVE',
        provenance: 'EXPLICIT',
        confidence: 1.0,
        reason: removedKitchen ? 'Re-added kitchen requirement after prior retraction' : 'Customer requested kitchen',
        isCorrection: false,
        isRemoval: false,
        isConfirmation: false,
        isReaddition: Boolean(removedKitchen),
      });
    }
  }

  // ─── 5. CONTRADICTION DETECTION ──────────────────────────────────────────────
  // e.g. "beachfront in Orlando" (geographically impossible / contradiction)
  const destSignal = signals.find((s) => s.field === 'destination')?.value || getActiveRequirementForField(state, 'destination')?.value;
  if (destSignal && typeof destSignal === 'string' && destSignal.toLowerCase().includes('orlando')) {
    if (/\b(?:beachfront|on\s+the\s+beach|oceanfront|beach\s*resort)\b/i.test(lower)) {
      signals.push({
        changeType: 'CONTRADICTION',
        field: 'beachfront',
        value: 'CONFLICTED_ORLANDO_BEACH',
        priority: 'MUST_HAVE',
        provenance: 'EXPLICIT',
        confidence: 1.0,
        reason: 'Contradiction: Orlando is landlocked and cannot satisfy a beachfront requirement',
        isCorrection: false,
        isRemoval: false,
        isConfirmation: false,
        isReaddition: false,
      });
    }
  }

  return {
    signals,
    isVagueOrUnspecified: signals.length === 0,
    rawIntentSummary: text,
  };
}
