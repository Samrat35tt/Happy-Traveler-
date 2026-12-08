import {
  ParsedTripIntent,
  ChatHistoryMessage,
  RecommendedHotel,
  StructuredTravelRequirementOutput,
  RequirementMetadataItem,
} from './types';
import { applyGenericTombstoneSuppression, isFieldTombstoned } from './canonical-state/tombstone-enforcer';

/**
 * Enterprise Conversational Context Manager & Memory Engine
 * Implements Section 11 & Section 12: Context Management, Merging, Corrections & Invalidation.
 *
 * Guarantees:
 * 1. Preserves multi-turn state across conversational turns.
 * 2. Applies explicit corrections & retractions without corrupting unaffected fields.
 * 3. Tracks context versions and invalidated retrieval scopes.
 * 4. Maintains full backward compatibility with ParsedTripIntent consumers.
 */

export interface ConversationalContextState {
  contextVersion: number;
  currentIntent: ParsedTripIntent;
  lastRecommendedHotels: RecommendedHotel[];
  turnCount: number;
  activeRequirementIds: string[];
  supersededRequirementIds: string[];
  supersededRequirements: Record<string, { previousValue: any; supersededAt: string; reason: string }>;
  invalidatedScopes: ('DESTINATION' | 'FAMILY_ELIGIBILITY' | 'BUDGET' | 'ALL' | 'NONE')[];
}

export const KNOWN_DESTINATION_MAP: Record<string, string> = {
  'orlando': 'Orlando, FL',
  'অরল্যান্ডো': 'Orlando, FL',
  'ऑरलैंडो': 'Orlando, FL',
  'miami': 'Miami, FL',
  'মায়ামি': 'Miami, FL',
  'মায়ামি': 'Miami, FL',
  'मियामी': 'Miami, FL',
  'tampa': 'Tampa, FL',
  'ট্যাম্পা': 'Tampa, FL',
  'new york': 'New York, NY',
  'নিউ ইয়র্ক': 'New York, NY',
  'নিউইয়র্ক': 'New York, NY',
  'hawaii': 'Hawaii',
  'হাওয়াই': 'Hawaii',
  'হাওয়াই': 'Hawaii',
  'honolulu': 'Honolulu, HI',
  'হনুলুলু': 'Honolulu, HI',
  'cancun': 'Cancun, Mexico',
  'কানকুন': 'Cancun, Mexico',
  'ক্যানকুন': 'Cancun, Mexico',
  'paris': 'Paris, France',
  'london': 'London, UK',
  'anaheim': 'Anaheim, CA',
  'san diego': 'San Diego, CA',
  'সান দিয়েগো': 'San Diego, CA',
  'সান দিয়েগো': 'San Diego, CA',
  'san francisco': 'San Francisco, CA',
  'cox\'s bazar': 'Cox\'s Bazar',
  'কক্সবাজার': 'Cox\'s Bazar',
  'maldives': 'Maldives',
  'মালদ্বীপ': 'Maldives',
  'dubai': 'Dubai, UAE',
  'দুবাই': 'Dubai, UAE',
  'bali': 'Bali, Indonesia',
  'goa': 'Goa, India',
};

const STOP_WORDS = new Set([
  'a resort', 'resort', 'a hotel', 'hotel', 'villa', 'vacation', 'family resort',
  'trip', 'place', 'room', 'stay', 'booking', 'arrival', 'flight'
]);

/**
 * Checks whether user message explicitly requested retraction or removal of a requirement.
 */
export function detectRetraction(message: string): {
  isRetraction: boolean;
  retractedField?: 'kitchen' | 'laundry' | 'babysitting' | 'infant_care' | 'connecting_rooms' | 'budget' | 'pool' | 'destination' | 'breakfast' | 'kids_club';
  reason?: string;
} {
  const lower = message.toLowerCase();

  // Destination retraction
  if (/\b(?:forget|clear|remove|drop|reset|delete)\s+(?:the\s+)?(?:previous\s+)?destination\b/i.test(lower) ||
      /\b(?:forget|clear)\s+(?:where\s+we\s+are\s+going|the\s+city)\b/i.test(lower) ||
      /(?:আগের\s+গন্তব্য\s+ভুলে\s+যাও|গন্তব্য\s+বাতিল\s+কর)/i.test(lower)) {
    return { isRetraction: true, retractedField: 'destination', reason: 'User cleared destination.' };
  }

  // Kitchen retraction: "We no longer need a kitchen", "Ignore kitchen", "No kitchen needed", "Cancel the kitchen", "Forget the kitchen"
  if (/\b(?:forget|no\s+longer\s+need|don'?t\s+need|ignore|cancel|remove|skip|drop)\s+(?:the\s+|a\s+|my\s+)?(?:proper\s+|full\s+)?(?:kitchen|cooking)\b/i.test(lower) ||
      /\b(?:without|no)\s+kitchen\b/i.test(lower) ||
      /(?:রান্নাঘর|কিচেন)\s*(?:আর\s*)?(?:লাগবে\s*না|দরকার\s*নেই)/.test(lower)) {
    return { isRetraction: true, retractedField: 'kitchen', reason: 'User retracted kitchen requirement.' };
  }

  // Laundry retraction
  if (/\b(?:no\s+longer\s+need|don'?t\s+need|ignore|cancel|remove|skip|drop)\s+(?:the\s+|a\s+|my\s+)?(?:laundry|washer|dryer)(?:\s+requirement)?\b/i.test(lower) ||
      /(?:লন্ড্রি|লন্ড্রী)\s*(?:আর\s*)?(?:লাগবে\s*না|দরকার\s*নেই)/.test(lower)) {
    return { isRetraction: true, retractedField: 'laundry', reason: 'User retracted laundry requirement.' };
  }

  // Pool retraction
  if (/\b(?:forget|no\s+longer\s+need|don'?t\s+need|ignore|cancel|remove|skip|drop)\s+(?:the\s+|a\s+|my\s+)?(?:swimming\s+)?pool\b/i.test(lower) ||
      /\b(?:without|no)\s+pool\b/i.test(lower) ||
      /(?:সুইমিং\s*পুল|পুল)\s*(?:আর\s*)?(?:লাগবে\s*না|দরকার\s*নেই)/.test(lower)) {
    return { isRetraction: true, retractedField: 'pool', reason: 'User retracted pool requirement.' };
  }

  // Breakfast retraction
  if (/\b(?:forget|no\s+longer\s+need|don'?t\s+need|ignore|cancel|remove|skip|drop)\s+(?:the\s+|a\s+|my\s+)?(?:free\s+|complimentary\s+)?breakfast\b/i.test(lower) ||
      /(?:ব্রেকফাস্ট|নাস্তা)\s*(?:আর\s*)?(?:লাগবে\s*না|দরকার\s*নেই)/.test(lower)) {
    return { isRetraction: true, retractedField: 'breakfast', reason: 'User retracted breakfast requirement.' };
  }

  // Kids club retraction
  if (/\b(?:forget|no\s+longer\s+need|don'?t\s+need|ignore|cancel|remove|skip|drop|do\s+not\s+add|don'?t\s+add)\s+(?:the\s+|a\s+)?kids?\s*club\b/i.test(lower) ||
      /(?:কিডস\s*ক্লাব)\s*(?:আর\s*)?(?:লাগবে\s*না|দরকার\s*নেই)/.test(lower)) {
    return { isRetraction: true, retractedField: 'kids_club', reason: 'User retracted kids club requirement.' };
  }

  // Babysitting / Infant care retraction (kept separate from crib so crib removal never conflates with infant care)
  if (/\b(?:no\s+longer\s+need|don'?t\s+need|ignore|cancel|remove|skip|do\s+not\s+add|don'?t\s+add)\s+(?:the\s+|a\s+|my\s+)?(?:babysitt(?:ing|er)|infant\s*care|nursery|daycare)\b/i.test(lower) ||
      /(?:শিশু\s*যত্ন|বেবিসিটিং)\s*(?:আর\s*)?(?:লাগবে\s*না|দরকার\s*নেই)/.test(lower)) {
    return { isRetraction: true, retractedField: 'infant_care', reason: 'User retracted infant care requirement.' };
  }

  // Connecting rooms retraction
  if (/\b(?:no\s+longer\s+need|don'?t\s+need|ignore|cancel|remove|skip)\s+(?:the\s+|a\s+)?connecting\s*rooms?\b/i.test(lower)) {
    return { isRetraction: true, retractedField: 'connecting_rooms', reason: 'User retracted connecting rooms requirement.' };
  }

  // Budget retraction: "Ignore my previous budget", "No budget limit", "Any price is fine"
  if (/\b(?:ignore\s+(?:my\s+)?(?:previous\s+)?budget|no\s+budget\s*(?:limit)?|flexible\s+on\s+budget|forget\s+the\s+budget)\b/i.test(lower)) {
    return { isRetraction: true, retractedField: 'budget', reason: 'User retracted budget constraint.' };
  }

  return { isRetraction: false };
}

/**
 * Checks whether user message is upgrading a requirement to mandatory.
 * e.g., "Actually, laundry is mandatory too", "The kitchen is strictly required"
 */
export function detectPriorityUpgrade(message: string): {
  isUpgrade: boolean;
  upgradedField?: 'laundry' | 'kitchen' | 'connecting_rooms' | 'pool' | 'accessible_room' | 'infant_care';
} {
  const lower = message.toLowerCase();
  const mandTerms = /\b(mandatory|strictly|must|must\s*have|required|non[- ]negotiable|dealbreaker|definitely\s+(?:need|require|want))\b/i;

  if (mandTerms.test(lower)) {
    // If a field is explicitly retracted in the same sentence, do not treat it as upgraded
    const isKitchenRetracted = /\b(?:forget|no\s+longer\s+need|don'?t\s+need|cancel|remove|without|no)\s+(?:the\s+|a\s+)?(?:proper\s+|full\s+)?(?:kitchen|cooking)\b/i.test(lower);
    const isLaundryRetracted = /\b(?:forget|no\s+longer\s+need|don'?t\s+need|cancel|remove|without|no)\s+(?:the\s+|a\s+)?(?:laundry|washer|dryer)\b/i.test(lower);

    if (/\bpool|swimming\b/i.test(lower)) return { isUpgrade: true, upgradedField: 'pool' };
    if (/\blaundry|washer|dryer\b/i.test(lower) && !isLaundryRetracted) return { isUpgrade: true, upgradedField: 'laundry' };
    if (/\bkitchen|cooking\b/i.test(lower) && !isKitchenRetracted) return { isUpgrade: true, upgradedField: 'kitchen' };
    if (/\bconnecting\s*rooms?\b/i.test(lower)) return { isUpgrade: true, upgradedField: 'connecting_rooms' };
    if (/\baccessibility|accessible|wheelchair\b/i.test(lower)) return { isUpgrade: true, upgradedField: 'accessible_room' };
    if (/\binfant\s*care|nursery\b/i.test(lower)) return { isUpgrade: true, upgradedField: 'infant_care' };
  }

  return { isUpgrade: false };
}

/**
 * Checks whether user message indicates starting an independent fresh search.
 * e.g. "Start a new search for Orlando", "Let's start over", "Different trip"
 */
export function isNewSearchRequest(message: string): boolean {
  const lower = (message || '').toLowerCase();
  if (/\b(?:start\s+(?:a\s+)?new\s+search|new\s+search\s+for|fresh\s+search|start\s+over|different\s+trip|reset\s+(?:my\s+)?search)\b/i.test(lower)) {
    return true;
  }
  // Complete independent search request specifying both "find / search hotels in [destination]" AND family party
  if (/\b(?:find|search|look(?:ing)?\s+for)\s+hotels\s+in\b/i.test(lower) && /\b(?:adults?|kids?|children|baby|infant)\b/i.test(lower)) {
    return true;
  }
  return false;
}

/**
 * Enhanced Conversational Context Merging.
 * Preserves multi-turn state, handles corrections/retractions, and records invalidations.
 */
export function mergeConversationalContext(
  newIntent: Partial<ParsedTripIntent>,
  historyOrMsg?: ChatHistoryMessage[] | string,
  userMessageOrHistory?: string | ChatHistoryMessage[],
  canonicalState?: any
): ParsedTripIntent {
  const history: ChatHistoryMessage[] = Array.isArray(historyOrMsg)
    ? historyOrMsg
    : (Array.isArray(userMessageOrHistory) ? userMessageOrHistory : []);
  const userMessage: string = typeof historyOrMsg === 'string'
    ? historyOrMsg
    : (typeof userMessageOrHistory === 'string' ? userMessageOrHistory : '');

  const isTombstoned = (field: string): boolean => {
    return isFieldTombstoned(field, canonicalState);
  };

  const isTextNegated = (targetRegex: RegExp, messageText: string): boolean => {
    const lower = (messageText || '').toLowerCase();
    const match = lower.match(targetRegex);
    if (!match || match.index === undefined) return false;
    const start = Math.max(0, match.index - 60);
    const end = Math.min(lower.length, match.index + match[0].length + 60);
    const windowText = lower.slice(start, end);
    const negationPatterns = /\b(?:no\s+longer\s+need|don'?t\s+need|do\s+not\s+need|forget|remove|drop|without|no\s+need\s+for|not\s+needed|not\s+required|do\s+not\s+add|don'?t\s+add|do\s+not\s+include|don'?t\s+include|do\s+not\s+want|don'?t\s+want|cancel|stop)\b/i;
    const bengaliNegationPatterns = /(?:লাগবে\s*না|দরকার\s*নেই|চাই\s*না|বাদ\s*(?:দিন|দাও)|মুছে\s*ফেলুন|যোগ\s*করবেন\s*না)/;
    return negationPatterns.test(windowText) || bengaliNegationPatterns.test(messageText);
  };

  const baseIntent: ParsedTripIntent = {
    destination: null,
    maxBudgetPerNight: null,
    minRating: null,
    kidsAges: [],
    requiresInfantCare: false,
    requiresConnectingRooms: false,
    preferredCategory: null,
    keyAmenities: [],
    summaryOfIntent: '',
    ...newIntent,
  };

  const userMsgText = userMessage || '';

  // Independent search boundary: If user explicitly starts a new search, do NOT inherit stale history
  if (isNewSearchRequest(userMsgText)) {
    return baseIntent;
  }

  if (history.length === 0 && !userMessage) {
    return baseIntent;
  }

  // Truncate history scanning at the most recent independent search boundary
  let effectiveHistory = history;
  for (let i = history.length - 1; i >= 0; i--) {
    const rawText = String(history[i]?.text || (history[i] as any)?.content || '');
    if (history[i]?.sender === 'user' && isNewSearchRequest(rawText)) {
      effectiveHistory = history.slice(i);
      break;
    }
  }

  const retraction = detectRetraction(userMsgText);
  const upgrade = detectPriorityUpgrade(userMsgText);

  const mergedMandatory = [...(baseIntent.mandatoryRequirements || [])];
  const mergedPreference = [...(baseIntent.preferenceRequirements || [])];

  const merged: ParsedTripIntent = {
    ...baseIntent,
    kidsAges: [...(baseIntent.kidsAges || [])],
    keyAmenities: [...(baseIntent.keyAmenities || [])],
    mandatoryRequirements: mergedMandatory,
    preferenceRequirements: mergedPreference,
  };

  // Direct budget update in current turn
  const directBudgetMatch = userMsgText.match(/(?:budget\s+is|budget\s+of|budget|max|under|below|less\s+than|\$)\s*\$?([0-9]+)/i);
  if (directBudgetMatch && directBudgetMatch[1]) {
    const parsedBudget = parseInt(directBudgetMatch[1], 10);
    if (!isNaN(parsedBudget) && parsedBudget >= 50) {
      merged.maxBudgetPerNight = parsedBudget;
      merged.hasMandatoryBudget = true;
    }
  }

  // 1. Handle Explicit Retractions
  if (retraction.isRetraction) {
    if (retraction.retractedField === 'destination') {
      merged.destination = null;
    } else if (retraction.retractedField === 'kitchen') {
      merged.requiresKitchen = false;
      merged.requiresKitchenette = false;
      merged.requiresFullKitchen = false;
      merged.requiresFullKitchenOnly = false;
      merged.requiresKitchenetteOrFull = false;
      merged.keyAmenities = merged.keyAmenities.filter(a => a !== 'Kitchen');
      merged.mandatoryRequirements = mergedMandatory.filter(r => !['kitchen', 'full_kitchen', 'kitchenette'].includes(r));
      merged.preferenceRequirements = mergedPreference.filter(r => !['kitchen', 'full_kitchen', 'kitchenette'].includes(r));
    } else if (retraction.retractedField === 'laundry') {
      merged.requiresLaundry = false;
      merged.requiresInSuiteLaundry = false;
      merged.requiresInSuiteWasherDryer = false;
      merged.requiresSharedGuestLaundry = false;
      merged.requiresLaundryService = false;
      merged.keyAmenities = merged.keyAmenities.filter(a => a !== 'Laundry');
      merged.mandatoryRequirements = mergedMandatory.filter(r => !['laundry', 'in_suite_laundry', 'shared_laundry', 'laundry_service'].includes(r));
      merged.preferenceRequirements = mergedPreference.filter(r => !['laundry', 'in_suite_laundry', 'shared_laundry', 'laundry_service'].includes(r));
    } else if (retraction.retractedField === 'pool') {
      merged.requiresPool = false;
      merged.keyAmenities = merged.keyAmenities.filter(a => a !== 'Pool');
      merged.mandatoryRequirements = mergedMandatory.filter(r => r !== 'pool');
      merged.preferenceRequirements = mergedPreference.filter(r => r !== 'pool');
    } else if (retraction.retractedField === 'breakfast') {
      merged.keyAmenities = merged.keyAmenities.filter(a => a !== 'Breakfast');
      merged.mandatoryRequirements = mergedMandatory.filter(r => r !== 'breakfast' && r !== 'free_breakfast');
      merged.preferenceRequirements = mergedPreference.filter(r => r !== 'breakfast' && r !== 'free_breakfast');
    } else if (retraction.retractedField === 'kids_club') {
      merged.requiresKidsClub = false;
      merged.mandatoryRequirements = mergedMandatory.filter(r => r !== 'kids_club');
      merged.preferenceRequirements = mergedPreference.filter(r => r !== 'kids_club');
    } else if (retraction.retractedField === 'babysitting') {
      merged.requiresBabysitting = false;
      merged.requiresInfantCareOrBabysitting = false;
      merged.mandatoryRequirements = mergedMandatory.filter(r => !['babysitting', 'infant_care_or_babysitting'].includes(r));
      merged.preferenceRequirements = mergedPreference.filter(r => !['babysitting', 'infant_care_or_babysitting'].includes(r));
    } else if (retraction.retractedField === 'infant_care') {
      merged.requiresInfantCare = false;
      merged.requiresSupervisedInfantCare = false;
      merged.requiresCrib = false;
      merged.requiresPackAndPlay = false;
      merged.requiresBabysitting = false;
      merged.requiresInfantCareOrBabysitting = false;
      merged.keyAmenities = merged.keyAmenities.filter(a => a !== 'Baby Gear');
      merged.mandatoryRequirements = mergedMandatory.filter(r => !['infant_care', 'supervised_infant_care', 'crib', 'pack_and_play', 'babysitting', 'infant_care_or_babysitting'].includes(r));
      merged.preferenceRequirements = mergedPreference.filter(r => !['infant_care', 'supervised_infant_care', 'crib', 'pack_and_play', 'babysitting', 'infant_care_or_babysitting'].includes(r));
    } else if (retraction.retractedField === 'connecting_rooms') {
      merged.requiresConnectingRooms = false;
      merged.requiresGuaranteedConnectingRooms = false;
      merged.mandatoryRequirements = mergedMandatory.filter(r => !['connecting_rooms', 'guaranteed_connecting_rooms'].includes(r));
      merged.preferenceRequirements = mergedPreference.filter(r => !['connecting_rooms', 'guaranteed_connecting_rooms'].includes(r));
    } else if (retraction.retractedField === 'budget') {
      merged.maxBudgetPerNight = null;
      merged.hasMandatoryBudget = false;
      merged.mandatoryRequirements = mergedMandatory.filter(r => r !== 'budget');
      merged.preferenceRequirements = mergedPreference.filter(r => r !== 'budget');
    }
  }

  // 1b. Handle Explicit Destination Correction in userMessage
  if (userMsgText && /\b(?:actually|instead|not\s+[a-z\s]+?,\s*(?:we(?:'re|\s+are)\s+)?going\s+to|change\s+(?:the\s+)?destination\s+to|let'?s\s+go\s+to)\b/i.test(userMsgText)) {
    const destMatch = userMsgText.match(/(?:actually[,\s]+)?(?:not\s+[a-z\s]+?[,\s]+)?(?:we\s+(?:are|'re)\s+(?:definitely\s+)?going\s+to|change\s+(?:the\s+)?destination\s+to|let'?s\s+go\s+to|how\s+about)\s+([a-z\s]+?)(?:\.|\s+instead|$)/i);
    if (destMatch && destMatch[1]) {
      const cand = destMatch[1].trim().toLowerCase();
      for (const [key, dest] of Object.entries(KNOWN_DESTINATION_MAP)) {
        if (cand.includes(key)) {
          merged.destination = dest;
          break;
        }
      }
    }
  }

  // 2. Handle Explicit Priority Upgrades
  if (upgrade.isUpgrade && upgrade.upgradedField) {
    const f = upgrade.upgradedField;
    const currentMand = merged.mandatoryRequirements || [];
    const currentPref = merged.preferenceRequirements || [];
    if (f === 'laundry') {
      merged.requiresLaundry = true;
      if (!currentMand.includes('laundry')) currentMand.push('laundry');
      merged.preferenceRequirements = currentPref.filter(r => r !== 'laundry');
      merged.mandatoryRequirements = currentMand;
    } else if (f === 'kitchen') {
      merged.requiresKitchen = true;
      if (!currentMand.includes('kitchen')) currentMand.push('kitchen');
      merged.preferenceRequirements = currentPref.filter(r => r !== 'kitchen');
      merged.mandatoryRequirements = currentMand;
    } else if (f === 'connecting_rooms') {
      merged.requiresConnectingRooms = true;
      merged.requiresGuaranteedConnectingRooms = true;
      if (!currentMand.includes('guaranteed_connecting_rooms')) currentMand.push('guaranteed_connecting_rooms');
      merged.mandatoryRequirements = currentMand;
    } else if (f === 'pool') {
      merged.requiresPool = true;
      if (!currentMand.includes('pool')) currentMand.push('pool');
      merged.mandatoryRequirements = currentMand;
    } else if (f === 'accessible_room') {
      merged.requiresAccessibleRoom = true;
      if (!currentMand.includes('accessible_room')) currentMand.push('accessible_room');
      merged.mandatoryRequirements = currentMand;
    }
  }

  // 2b. Handle direct amenity additions in latest message
  if (userMsgText) {
    if (/\b(?:pool|heated\s*pool|swimming\s*pool)\b/i.test(userMsgText)) {
      merged.requiresPool = true;
      if (!merged.keyAmenities.includes('Pool')) merged.keyAmenities.push('Pool');
    }
  }

  // 3. Multi-Turn History Merge (Most recent -> oldest within active search scope)
  for (let i = effectiveHistory.length - 1; i >= 0; i--) {
    const msg = effectiveHistory[i] || {};
    // CRITICAL HARD RULE: Only user messages define family requirements, budgets, destinations, and party sizes.
    // Assistant messages contain hotel prices (e.g. "$350/night") and candidate comparisons which must NEVER pollute user intent.
    if (msg.sender && msg.sender !== 'user') continue;

    const rawText = String(msg.text || (msg as any).content || '').trim();
    const text = rawText.toLowerCase();

    // Preserve Destination if not present in new turn and not explicitly reset
    if (!merged.destination && retraction.retractedField !== 'destination') {
      for (const [key, dest] of Object.entries(KNOWN_DESTINATION_MAP)) {
        if (text.includes(key)) {
          merged.destination = dest;
          break;
        }
      }

      if (!merged.destination && rawText) {
        const bMatch = rawText.match(/([\u0980-\u09FFA-Za-z\s]+?)(?:ে|তে|র)?\s*(?:যাব|যেতে চাই|ভ্রমণ|ট্যুর|ঘুরতে)/i);
        if (bMatch && bMatch[1]) {
          const cand = bMatch[1].trim();
          if (cand.length >= 2 && !STOP_WORDS.has(cand.toLowerCase())) {
            merged.destination = cand;
          }
        }
      }

      if (!merged.destination && rawText) {
        const destMatch = rawText.match(/\b(?:in|to|at|visiting|trip to)\s+([A-Za-z\s,]+?)(?:\s+(?:with|for|under|around|this|next|\.|$)|$)/i);
        if (destMatch && destMatch[1] && destMatch[1].trim().length > 2) {
          const cand = destMatch[1].trim().replace(/,\s*$/, '');
          if (!STOP_WORDS.has(cand.toLowerCase())) {
            merged.destination = cand;
          }
        }
      }
    }

    // Preserve Budget if not specified and not retracted
    if (!merged.maxBudgetPerNight && retraction.retractedField !== 'budget') {
      const budgetMatch = text.match(/(?:under|below|budget|max|less than|\$)\s*\$?([0-9]+)/i);
      if (budgetMatch && budgetMatch[1]) {
        const parsedBudget = parseInt(budgetMatch[1], 10);
        if (!isNaN(parsedBudget) && parsedBudget > 50) {
          merged.maxBudgetPerNight = parsedBudget;
        }
      }
    }

    // Preserve Adults Count
    if (!merged.adultsCount) {
      const aMatch = text.match(/\b([0-9]{1,2}|one|two|three|four|five|six)\s*adults?\b/i);
      if (aMatch && aMatch[1]) {
        const words: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };
        merged.adultsCount = words[aMatch[1].toLowerCase()] || parseInt(aMatch[1], 10);
      }
    }

    // Preserve Children Count
    if (!merged.childrenCount) {
      const cMatch = text.match(/\b([0-9]{1,2}|one|two|three|four|five|six)\s*(?:kids?|children)\b/i);
      if (cMatch && cMatch[1]) {
        const words: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };
        merged.childrenCount = words[cMatch[1].toLowerCase()] || parseInt(cMatch[1], 10);
      }
    }

    // Preserve Infants Count
    if (!merged.infantsCount) {
      if (/\b(?:a\s+baby|an?\s+infant|one\s+infant|one\s+baby)\b/i.test(text)) {
        merged.infantsCount = 1;
      } else {
        const iMatch = text.match(/\b([0-9]{1,2}|one|two|three)\s*(?:infants?|bab(?:y|ies))\b/i);
        if (iMatch && iMatch[1]) {
          const words: Record<string, number> = { one: 1, two: 2, three: 3 };
          merged.infantsCount = words[iMatch[1].toLowerCase()] || parseInt(iMatch[1], 10);
        }
      }
    }

    // Preserve Total Guests
    if (!merged.totalGuests) {
      const famMatch = text.match(/\bfamily\s+of\s*([0-9]{1,2})\b/i);
      if (famMatch && famMatch[1]) {
        merged.totalGuests = parseInt(famMatch[1], 10);
      } else if (merged.adultsCount || merged.childrenCount || merged.infantsCount) {
        merged.totalGuests = (merged.adultsCount || 0) + (merged.childrenCount || 0) + (merged.infantsCount || 0);
      }
    }

    if (!merged.minRoomCapacity && merged.totalGuests) {
      merged.minRoomCapacity = merged.totalGuests;
      merged.hasMandatoryCapacity = true;
    }

    // Preserve Infant Care if not retracted or tombstoned
    // Keep infant_care strictly separate from crib/baby/stroller so crib add/remove never leaks supervised infant care
    if (!merged.requiresInfantCare && retraction.retractedField !== 'infant_care' && !isTombstoned('infant_care') && !isTextNegated(/\b(?:supervised\s+infant\s+care|infant\s+care|nursery|daycare|cr[eè]che)\b/i, text)) {
      if (/\b(?:supervised\s+infant\s+care|infant\s+care|nursery|daycare|cr[eè]che)\b|শিশু\s*যত্ন/i.test(text)) {
        merged.requiresInfantCare = true;
      }
    }
    if (!merged.requiresCrib && !isTombstoned('crib') && !isTextNegated(/crib|pack\s*['’n\s-]*play|pack-and-play/i, text)) {
      if (/crib|pack\s*['’n\s-]*play|pack-and-play/i.test(text)) {
        merged.requiresCrib = true;
      }
    }
    if (!merged.requiresBabysitting && retraction.retractedField !== 'babysitting' && !isTombstoned('babysitting') && !isTextNegated(/babysitt|babysit/i, text)) {
      if (/babysitt|babysit/i.test(text)) {
        merged.requiresBabysitting = true;
      }
    }

    // Preserve Accessibility (strictly independent fields; never infer accessible room from roll-in shower)
    if (!merged.requiresElevator && !isTombstoned('elevator_access') && /elevator|lift\s*access|lift\b/i.test(text)) {
      merged.requiresElevator = true;
      merged.requiresElevatorAccess = true;
    }
    if (!merged.requiresStepFreeAccess && !isTombstoned('step_free_access') && /step-free|step\s*free|ramp\s*access/i.test(text)) {
      merged.requiresStepFreeAccess = true;
      merged.requiresStepFreeAreas = true;
    }
    if (!merged.requiresAccessibleRoom && !isTombstoned('accessible_room') && /accessible\s*(?:family\s*)?rooms?|accessible\s*suites?|ada\s*rooms?/i.test(text)) {
      merged.requiresAccessibleRoom = true;
    }
    if (!merged.requiresAccessibleBathroom && !isTombstoned('accessible_bathroom') && /accessible\s*bath(?:rooms?)?|roll[- ]in\s*shower|grab\s*bars|ada\s*tub/i.test(text)) {
      merged.requiresAccessibleBathroom = true;
    }
    if (!merged.requiresWheelchairRoutes && !isTombstoned('wheelchair_access') && /wheelchair/i.test(text)) {
      merged.requiresWheelchairRoutes = true;
    }

    // Preserve Connecting Rooms if not retracted or tombstoned
    if (!merged.requiresConnectingRooms && retraction.retractedField !== 'connecting_rooms' && !isTombstoned('connecting_rooms') && !isTextNegated(/connecting|adjoining|2\s*bedroom|two\s*bedroom|interconnected|family\s*suite/i, text)) {
      if (/connecting|adjoining|2\s*bedroom|two\s*bedroom|interconnected|family\s*suite/i.test(text)) {
        merged.requiresConnectingRooms = true;
      }
    }

    // Preserve Kitchen if not retracted or tombstoned
    if (!merged.requiresKitchen && retraction.retractedField !== 'kitchen' && !isTombstoned('kitchen') && !isTextNegated(/kitchen|kitchenette|in-room\s*cooking/i, text)) {
      if (/kitchen|kitchenette|in-room\s*cooking/i.test(text)) {
        merged.requiresKitchen = true;
        merged.requiresKitchenetteOrFull = true;
      }
    }
    if (!merged.requiresFullKitchenOnly && retraction.retractedField !== 'kitchen' && !isTombstoned('kitchen') && !isTextNegated(/full\s*kitchen/i, text)) {
      if (/full\s*kitchen\s*only|strictly\s*full\s*kitchen/i.test(text)) {
        merged.requiresFullKitchenOnly = true;
      }
    }

    // Preserve Laundry if not retracted or tombstoned
    if (!merged.requiresLaundry && retraction.retractedField !== 'laundry' && !isTombstoned('laundry') && !isTextNegated(/laundry|washer|dryer|washing\s*machine/i, text)) {
      if (/laundry|washer|dryer|washing\s*machine/i.test(text)) {
        merged.requiresLaundry = true;
      }
    }
    if (!merged.requiresInSuiteLaundry && retraction.retractedField !== 'laundry' && !isTombstoned('laundry') && !isTextNegated(/in-suite\s*(?:washer|laundry)|in-unit\s*washer/i, text)) {
      if (/in-suite\s*(?:washer|laundry)|in-unit\s*washer/i.test(text)) {
        merged.requiresInSuiteLaundry = true;
      }
    }

    // Preserve Kids Ages
    if (merged.kidsAges.length === 0) {
      const extractedAges: number[] = [];
      const ageMatches = text.match(/\b([0-9]{1,2})\s*(?:year|yr|old|yo|মাস|বছর)/gi);
      if (ageMatches) {
        ageMatches.forEach(m => {
          const n = parseInt(m, 10);
          if (!isNaN(n) && n >= 0 && n <= 18 && !extractedAges.includes(n)) extractedAges.push(n);
        });
      }
      const agesListMatch = text.match(/\b(?:ages?|aged)\s*([0-9]{1,2})(?:\s*(?:and|&|,)\s*([0-9]{1,2}))?(?:\s*(?:and|&|,)\s*([0-9]{1,2}))?\b/i);
      if (agesListMatch) {
        [agesListMatch[1], agesListMatch[2], agesListMatch[3]].forEach(v => {
          if (v) {
            const n = parseInt(v, 10);
            if (!isNaN(n) && n >= 0 && n <= 18 && !extractedAges.includes(n)) extractedAges.push(n);
          }
        });
      }
      if (extractedAges.length > 0) {
        merged.kidsAges = extractedAges;
      }
    }

    // Preserve Category
    if (!merged.preferredCategory) {
      if (text.includes('resort')) merged.preferredCategory = 'Resort';
      else if (text.includes('villa')) merged.preferredCategory = 'Villa';
      else if (text.includes('hotel')) merged.preferredCategory = 'Hotel';
      else if (text.includes('boutique')) merged.preferredCategory = 'Boutique';
    }

    // Accumulate Amenities
    const amenityCheckers: [RegExp, string][] = [
      [/pool|সুইমিং\s*পুল/i, 'Pool'],
      [/water\s*park|পানি\s*পার্ক/i, 'Water Park'],
      [/beach|সৈকত/i, 'Beach'],
      [/breakfast|নাস্তা/i, 'Breakfast'],
      [/shuttle|শাটল/i, 'Shuttle'],
      [/kitchen|রান্নাঘর/i, 'Kitchen'],
    ];

    for (const [re, name] of amenityCheckers) {
      if (re.test(text) && !isTextNegated(re, text) && !isTombstoned(name.toLowerCase()) && !merged.keyAmenities.includes(name)) {
        merged.keyAmenities.push(name);
      }
    }
  }

  // Re-sync mandatory requirements list
  const mandatories = new Set(merged.mandatoryRequirements || []);
  if (merged.minRoomCapacity && merged.minRoomCapacity > 0) mandatories.add('occupancy');
  if (merged.requiresCrib && retraction.retractedField !== 'infant_care' && !isTombstoned('crib')) mandatories.add('crib');
  if (merged.requiresInfantCareOrBabysitting && retraction.retractedField !== 'babysitting' && !isTombstoned('babysitting')) mandatories.add('infant_care_or_babysitting');
  else {
    if (merged.requiresInfantCare && retraction.retractedField !== 'infant_care' && !isTombstoned('infant_care')) mandatories.add('infant_care');
    if (merged.requiresBabysitting && retraction.retractedField !== 'babysitting' && !isTombstoned('babysitting')) mandatories.add('babysitting');
  }
  if (merged.requiresElevator && !isTombstoned('elevator')) mandatories.add('elevator');
  if (merged.requiresStepFreeAccess && !isTombstoned('step_free')) mandatories.add('step_free');
  if (merged.requiresAccessibleRoom && !isTombstoned('accessible_room')) mandatories.add('accessible_room');
  if (retraction.retractedField !== 'kitchen' && !isTombstoned('kitchen')) {
    if (merged.requiresFullKitchenOnly) mandatories.add('full_kitchen');
    else if (merged.requiresKitchen && (merged.mandatoryRequirements || []).includes('kitchen')) mandatories.add('kitchen');
  }
  if (retraction.retractedField !== 'laundry' && !isTombstoned('laundry')) {
    if (merged.requiresInSuiteLaundry) mandatories.add('in_suite_laundry');
    else if (merged.requiresLaundry && (merged.mandatoryRequirements || []).includes('laundry')) mandatories.add('laundry');
  }

  // Canonical generic tombstone suppression: If field was tombstoned, prevent historical resurrection
  merged.mandatoryRequirements = Array.from(mandatories);
  return applyGenericTombstoneSuppression(merged, canonicalState);
}
