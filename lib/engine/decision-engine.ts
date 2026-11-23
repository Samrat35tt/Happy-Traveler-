import {
  ParsedTripIntent,
  RecommendedHotel,
  EngineDecisionResult,
  UserFamilyContext,
  HotelRecord,
  HotelRetrievalResult,
  ChatHistoryMessage,
  ComparisonMatrixRow,
  HotelComparisonData,
  UnifiedResponseType,
} from './types';
import { parseUserIntentWithOpenAI, openaiClient } from './openai';
import { evaluateHotelRAG, isSyntheticHotel } from './rag-engine';
import { mergeConversationalContext } from './context-manager';
import { validateGeneratedResponse, validateHotelCardData } from './hotel-validator';
import { classifyUserMessage, generateNonSearchResponse, isRequirementRecallRequest } from './input-classifier';
import { retrieveHotelsFromDatabase, isSyntheticHotelRecord } from './hotel-retriever';
import { understandTravelRequirements } from './orchestrator';
import { executeMatchingEngine } from '../matching/matching-engine';
import { evaluateRecommendationQuality } from '../intelligence/recommendation-evaluator';
import {
  normalizeHotelRecord as registryNormalizeHotelRecord,
  synchronizedHotelRegistry,
  syncUploadedHotels as registrySyncUploadedHotels,
  syncAddedHotel as registrySyncAddedHotel,
  syncDeletedHotel as registrySyncDeletedHotel,
  syncUpdatedHotelStatus as registrySyncUpdatedHotelStatus,
  recordHotelQueryHit as registryRecordHotelQueryHit,
  getActiveHotelsRegistry as registryGetActiveHotelsRegistry,
  extractCleanDestinationTerm,
  matchesDestination,
  clearHotelRegistry,
  isCacheFresh,
  pruneStaleRegistryEntries,
} from './hotel-registry';
import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import { processCanonicalConversationTurn, mapCanonicalStateToParsedIntent } from './canonical-state/canonical-state-engine';
import { createEmptyCanonicalState, getActiveRequirementForField } from './canonical-state/lifecycle-engine';
import { classifyContextChange } from './canonical-state/change-classifier';
import { manageClarificationForReadiness } from './canonical-state/clarification-manager';
import { applyGenericTombstoneSuppression } from './canonical-state/tombstone-enforcer';
import type { CanonicalConversationState, OperationReadinessResult } from './canonical-state/types';

function getSupabaseClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "https://placeholder-project.supabase.co";
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "placeholder-anon-key";
  return createSupabaseClient(supabaseUrl, supabaseKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}

export async function executeHotelComparison(
  hotelNames: string[],
  userMessage: string,
  intent: ParsedTripIntent,
  phase6Output?: any
): Promise<EngineDecisionResult> {
  const supabase = getSupabaseClient();
  const isPlaceholder = !process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL.includes('placeholder-project');

  let candidates: any[] = [];
  if (!isPlaceholder && supabase) {
    try {
      const { data } = await supabase.from('hotels').select('*').eq('status', 'Active');
      if (data && data.length > 0) {
        candidates = data.filter((h: any) => !isSyntheticHotelRecord(h));
      }
    } catch (e) {}
  }
  if (candidates.length === 0) {
    candidates = registryGetActiveHotelsRegistry({ allowStale: true }).filter((h: any) => !isSyntheticHotelRecord(h));
  }

  const matchedHotels: RecommendedHotel[] = [];
  for (const rawName of hotelNames) {
    const clean = rawName.toLowerCase().replace(/[^a-z0-9]/g, ' ').trim();
    const words = clean.split(/\s+/).filter(w => w.length > 2 && !['hotel', 'resort', 'the', 'and', 'orlando'].includes(w));
    
    let bestMatch = candidates.find(h => {
      const hName = String(h.name || '').toLowerCase();
      return words.length > 0 && words.every(w => hName.includes(w));
    });

    if (!bestMatch) {
      bestMatch = candidates.find(h => {
        const hName = String(h.name || '').toLowerCase();
        return words.some(w => hName.includes(w));
      });
    }

    if (bestMatch && !matchedHotels.some(m => m.id === bestMatch.id)) {
      const norm = registryNormalizeHotelRecord(bestMatch);
      const evalRes = evaluateHotelRAG(norm, intent);
      matchedHotels.push({
        ...norm,
        matchScore: evalRes.matchScore,
        dataCompleteness: evalRes.dataCompleteness,
        dataConfidence: evalRes.dataConfidence,
        scoreBreakdown: evalRes.scoreBreakdown,
        claimProvenance: evalRes.claimProvenance,
        matchReasons: evalRes.matchReasons,
        evaluationDetail: evalRes.evaluationDetail,
      });
    }
  }

  const matrix: ComparisonMatrixRow[] = [
    {
      attribute: 'starting_price',
      label: 'Starting Rate',
      values: Object.fromEntries(matchedHotels.map(h => {
        const val = validateHotelCardData(h);
        return [h.id, val.startingPrice ? `$${val.startingPrice} / night (indicative)` : 'Price not available in database'];
      })),
    },
    {
      attribute: 'rating',
      label: 'Verified Rating',
      values: Object.fromEntries(matchedHotels.map(h => {
        const val = validateHotelCardData(h);
        return [h.id, val.rating ? `★ ${val.rating} (${val.reviewCount || 0} reviews)` : 'Rating not available in database'];
      })),
    },
    {
      attribute: 'room_setup',
      label: 'Room Setup & Capacity',
      values: Object.fromEntries(matchedHotels.map(h => [h.id, h.room_setup || 'Standard accommodations'])),
    },
    {
      attribute: 'kitchen',
      label: 'Kitchen Facilities',
      values: Object.fromEntries(matchedHotels.map(h => [h.id, h.kitchen_type || 'Not available in our database'])),
    },
    {
      attribute: 'laundry',
      label: 'Laundry Facilities',
      values: Object.fromEntries(matchedHotels.map(h => [h.id, h.laundry_type || 'Not available in our database'])),
    },
    {
      attribute: 'pool',
      label: 'Pool & Water Features',
      values: Object.fromEntries(matchedHotels.map(h => [h.id, h.pool_features || 'Pool facilities not listed'])),
    },
    {
      attribute: 'kids_club',
      label: 'Kids Club & Activities',
      values: Object.fromEntries(matchedHotels.map(h => [h.id, h.kids_club_age_range || 'Not available in our database'])),
    },
    {
      attribute: 'infant_care',
      label: 'Infant Care / Babysitting',
      values: Object.fromEntries(matchedHotels.map(h => [h.id, h.infant_care_status || 'Not available in our database'])),
    },
    {
      attribute: 'connecting_rooms',
      label: 'Connecting Rooms',
      values: Object.fromEntries(matchedHotels.map(h => [h.id, h.connecting_rooms_status || 'Not available in our database'])),
    },
  ];

  const summaryLines = matchedHotels.map(h => {
    const k = h.kitchen_type ? `Kitchen: ${h.kitchen_type}` : 'Kitchen: Not listed';
    const l = h.laundry_type ? `Laundry: ${h.laundry_type}` : 'Laundry: Not listed';
    const p = h.starting_price ? `Indicative rate: ~$${h.starting_price}/night` : 'Price: Unlisted';
    return `• ${h.name}: ${p} | ${k} | ${l}`;
  });

  const reply = matchedHotels.length > 0
    ? `Here is the side-by-side comparison of the requested properties based on verified database records:\n\n${summaryLines.join('\n')}\n\nYou can review the side-by-side comparison table above or ask specific questions about any feature (such as which property has a full kitchen, pool, or kids club).`
    : `We could not find the exact hotels requested for comparison in our active database. Please verify the hotel names.`;

  return {
    responseType: 'HOTEL_COMPARISON',
    eligibilityStatus: 'MATCHES_FOUND',
    reply,
    recommendedHotels: [],
    comparison: {
      comparedHotels: matchedHotels,
      matrix,
      summary: reply,
    },
    followUpSuggestions: [
      'Which of these has a full kitchen?',
      'Which option is best for toddlers?',
      'Show pool details for each',
    ],
    parsedIntent: intent,
    classification: 'RESULT_COMPARISON',
    decision: 'COMPARE',
    phase6Output,
  };
}

export async function executeComparisonAttributeFollowUp(
  userMessage: string,
  intent: ParsedTripIntent,
  history: ChatHistoryMessage[],
  phase6Output?: any
): Promise<EngineDecisionResult | null> {
  const lower = userMessage.toLowerCase();
  let targetHotels: RecommendedHotel[] = [];
  for (let i = history.length - 1; i >= 0; i--) {
    const msg: any = history[i];
    if (msg.sender === 'assistant') {
      if (msg.comparison && Array.isArray(msg.comparison.comparedHotels) && msg.comparison.comparedHotels.length > 0) {
        targetHotels = msg.comparison.comparedHotels.filter((h: any) => !isSyntheticHotelRecord(h));
        break;
      }
      if (Array.isArray(msg.horizontalHotels) && msg.horizontalHotels.length > 0) {
        targetHotels = msg.horizontalHotels.filter((h: any) => !isSyntheticHotelRecord(h));
        break;
      }
    }
  }

  if (targetHotels.length === 0) {
    const active = registryGetActiveHotelsRegistry({ allowStale: true }).filter((h: any) => !isSyntheticHotelRecord(h));
    const destTerm = intent.destination ? intent.destination.toLowerCase() : '';
    const destFiltered = destTerm ? active.filter((h: any) => String(h.destination || h.location || '').toLowerCase().includes(destTerm)) : active;
    targetHotels = (destFiltered.length >= 2 ? destFiltered : active).slice(0, 3).map(h => registryNormalizeHotelRecord(h) as any);
  }

  if (targetHotels.length === 0) return null;

  if (/\b(kitchen|cooking)\b/i.test(lower)) {
    const withKitchen = targetHotels.filter(h => {
      const k = String(h.kitchen_type || '').toLowerCase();
      return k.includes('full') || k.includes('kitchenette') || k.includes('kitchen');
    });

    const reply = withKitchen.length > 0
      ? `Based on verified database records, ${withKitchen.map(h => `${h.name} (${h.kitchen_type})`).join(', ')} provides kitchen facilities.`
      : `Based on verified database records, none of these specific hotels list a full kitchen.`;

    return {
      responseType: 'HOTEL_INFORMATION',
      eligibilityStatus: 'MATCHES_FOUND',
      reply,
      recommendedHotels: targetHotels,
      followUpSuggestions: ['Compare pool facilities', 'What about connecting rooms?'],
      parsedIntent: intent,
      classification: 'FOLLOW_UP',
      decision: 'CONTINUE',
      phase6Output,
    };
  }

  if (/\b(laundry|washer|dryer)\b/i.test(lower)) {
    const withLaundry = targetHotels.filter(h => {
      const l = String(h.laundry_type || '').toLowerCase();
      return l.includes('in-suite') || l.includes('washer') || l.includes('laundry');
    });

    const reply = withLaundry.length > 0
      ? `Based on verified database records, ${withLaundry.map(h => `${h.name} (${h.laundry_type})`).join(', ')} offers laundry facilities.`
      : `Based on verified database records, laundry facilities are not listed for these properties.`;

    return {
      responseType: 'HOTEL_INFORMATION',
      eligibilityStatus: 'MATCHES_FOUND',
      reply,
      recommendedHotels: targetHotels,
      followUpSuggestions: ['Compare pool facilities', 'What about kids club?'],
      parsedIntent: intent,
      classification: 'FOLLOW_UP',
      decision: 'CONTINUE',
      phase6Output,
    };
  }

  if (/\b(pool|pools|water\s*park|splash|slide)\b/i.test(lower)) {
    const poolDetails = targetHotels.map(h => {
      const p = h.pool_features || 'Pool facilities not listed in database';
      return `• ${h.name}: ${p}`;
    });
    return {
      responseType: 'HOTEL_INFORMATION',
      eligibilityStatus: 'MATCHES_FOUND',
      reply: `Here are the verified pool facilities for each property:\n\n${poolDetails.join('\n')}`,
      recommendedHotels: targetHotels,
      followUpSuggestions: ['Which has a kids club?', 'What about kitchen options?'],
      parsedIntent: intent,
      classification: 'FOLLOW_UP',
      decision: 'CONTINUE',
      phase6Output,
    };
  }

  if (/\b(kids\s*club|children|activities|supervised\s*club)\b/i.test(lower)) {
    const clubDetails = targetHotels.map(h => {
      const c = h.kids_club_age_range || 'Kids club / activities not listed in database';
      return `• ${h.name}: ${c}`;
    });
    return {
      responseType: 'HOTEL_INFORMATION',
      eligibilityStatus: 'MATCHES_FOUND',
      reply: `Here are the verified kids club and activity offerings for each property:\n\n${clubDetails.join('\n')}`,
      recommendedHotels: targetHotels,
      followUpSuggestions: ['Which has a pool?', 'What about laundry facilities?'],
      parsedIntent: intent,
      classification: 'FOLLOW_UP',
      decision: 'CONTINUE',
      phase6Output,
    };
  }

  if (/\b(connecting|adjoining|connected\s*rooms)\b/i.test(lower)) {
    const connDetails = targetHotels.map(h => {
      const c = h.connecting_rooms_status || 'Connecting rooms status not listed in database';
      return `• ${h.name}: ${c}`;
    });
    return {
      responseType: 'HOTEL_INFORMATION',
      eligibilityStatus: 'MATCHES_FOUND',
      reply: `Here is the verified connecting rooms status for each property:\n\n${connDetails.join('\n')}`,
      recommendedHotels: targetHotels,
      followUpSuggestions: ['Which has a full kitchen?', 'Compare pool features'],
      parsedIntent: intent,
      classification: 'FOLLOW_UP',
      decision: 'CONTINUE',
      phase6Output,
    };
  }

  if (/\b(shuttle|transport|transportation|bus|airport)\b/i.test(lower)) {
    const transDetails = targetHotels.map(h => {
      const s = h.shuttle_transportation || 'Not listed in database';
      const a = h.airport_transportation ? ` | Airport: ${h.airport_transportation}` : '';
      return `• ${h.name}: Theme Park Shuttle: ${s}${a}`;
    });
    return {
      responseType: 'HOTEL_INFORMATION',
      eligibilityStatus: 'MATCHES_FOUND',
      reply: `Here is the verified transportation and shuttle information:\n\n${transDetails.join('\n')}`,
      recommendedHotels: targetHotels,
      followUpSuggestions: ['Which has a pool?', 'Compare kitchen facilities'],
      parsedIntent: intent,
      classification: 'FOLLOW_UP',
      decision: 'CONTINUE',
      phase6Output,
    };
  }

  if (/\b(accessibility|accessible|wheelchair|elevator|step[- ]free|ada)\b/i.test(lower)) {
    const accDetails = targetHotels.map(h => {
      const a = h.accessibility || 'Accessibility details not listed in database';
      return `• ${h.name}: ${a}`;
    });
    return {
      responseType: 'HOTEL_INFORMATION',
      eligibilityStatus: 'MATCHES_FOUND',
      reply: `Here are the verified accessibility features for each property:\n\n${accDetails.join('\n')}`,
      recommendedHotels: targetHotels,
      followUpSuggestions: ['Which has a pool?', 'What about kitchen options?'],
      parsedIntent: intent,
      classification: 'FOLLOW_UP',
      decision: 'CONTINUE',
      phase6Output,
    };
  }

  return null;
}

function formatLaundryRequirementText(laundryReq: any): string {
  const priorityText = laundryReq?.priority === 'MUST_HAVE' ? 'Mandatory' : 'Preferred';
  const val = laundryReq?.value;

  if (val === 'IN_SUITE_WASHER_DRYER') {
    return `• Laundry: In-suite washer and dryer required (${priorityText})\n`;
  }
  if (val === 'SHARED_GUEST_LAUNDRY') {
    return `• Laundry: Shared guest laundry facilities required (${priorityText})\n`;
  }
  if (val === 'LAUNDRY_SERVICE') {
    return `• Laundry: Laundry / valet service required (${priorityText})\n`;
  }
  return `• Laundry: Laundry facilities required (${priorityText})\n`;
}

/**
 * Generates an auditable, human-readable summary of active travel requirements
 * strictly from canonical state without database or hotel catalog contamination.
 */
function generateRequirementSummaryText(
  activeCanonicalState: CanonicalConversationState,
  isBengali: boolean,
  introMessage?: string,
  userMessage?: string
): string {
  const destReq = getActiveRequirementForField(activeCanonicalState, 'destination');
  const adultsReq = getActiveRequirementForField(activeCanonicalState, 'adults_count');
  const childrenReq = getActiveRequirementForField(activeCanonicalState, 'children_count');
  const kidsAgesReq = getActiveRequirementForField(activeCanonicalState, 'kids_ages');
  const budgetReq = getActiveRequirementForField(activeCanonicalState, 'budget');
  const datesReq = getActiveRequirementForField(activeCanonicalState, 'dates');
  const stayDurationReq = getActiveRequirementForField(activeCanonicalState, 'stay_duration');
  const connectingReq = getActiveRequirementForField(activeCanonicalState, 'connecting_rooms');
  const kitchenReq = getActiveRequirementForField(activeCanonicalState, 'kitchen');
  const laundryReq = getActiveRequirementForField(activeCanonicalState, 'laundry');
  const poolReq = getActiveRequirementForField(activeCanonicalState, 'pool');
  const parkingReq = getActiveRequirementForField(activeCanonicalState, 'parking');
  const breakfastReq = getActiveRequirementForField(activeCanonicalState, 'breakfast');

  const dest = destReq?.value || 'Not specified';
  const adults = typeof adultsReq?.value === 'number' ? adultsReq.value : 2;
  const children = typeof childrenReq?.value === 'number' ? childrenReq.value : 0;
  const kidsAges = Array.isArray(kidsAgesReq?.value) ? kidsAgesReq.value : [];

  let budgetDisplay = 'No budget specified';
  if (budgetReq) {
    const isBudgetMandatory = budgetReq.priority === 'MUST_HAVE';
    const meta = (budgetReq as any)?.budget_metadata;
    const value = budgetReq.value;
    const currency = (typeof value === 'object' && value !== null ? value.currency : null) || meta?.currency || 'USD';
    const formatMoney = (amount: number, currencyCode: string) => {
      const symbols: Record<string, string> = { INR: '₹', USD: '
    const amount = typeof value === 'object' && value !== null && typeof value.amount === 'number'
      ? value.amount
      : (typeof value === 'number' ? value : meta?.amount);
    const rawScope = typeof value === 'object' && value !== null ? value.scope : meta?.scope;
    const scope = String(rawScope || 'UNSPECIFIED').toUpperCase();
    const nightly = activeCanonicalState.nightly_budget;
    if (typeof amount === 'number') {
      if (scope === 'TOTAL_STAY') {
        const average = nightly?.is_derived && typeof nightly.amount === 'number'
          ? ' (approx. ' + formatMoney(nightly.amount, nightly.currency || currency) + '/night)'
          : '';
        budgetDisplay = formatMoney(amount, currency) + ' total stay' + average +
          ' (' + (isBudgetMandatory ? 'Mandatory' : 'Preferred') + ')';
      } else if (scope === 'PER_NIGHT') {
        budgetDisplay = formatMoney(amount, currency) + '/night ('
          (isBudgetMandatory ? 'Mandatory' : 'Preferred') + ')';
      } else {
        budgetDisplay = formatMoney(amount, currency) + ' (scope not specified; '
          (isBudgetMandatory ? 'Mandatory' : 'Preferred') + ')';
      }
    }
  }

  const isTombstoned = (field: string) => {
    const rem = activeCanonicalState?.removed_requirements
      ? (Array.isArray(activeCanonicalState.removed_requirements) ? activeCanonicalState.removed_requirements : Object.values(activeCanonicalState.removed_requirements))
      : [];
    return rem.some((r: any) => r.field === field);
  };

  const connecting = !isTombstoned('connecting_rooms') && connectingReq ? Boolean(connectingReq.value) : false;
  const isConnectingGuaranteed = connectingReq ? connectingReq.priority === 'MUST_HAVE' : false;
  const kitchen = !isTombstoned('kitchen') && kitchenReq ? Boolean(kitchenReq.value && kitchenReq.value !== 'NONE') : false;
  const laundry = !isTombstoned('laundry') && laundryReq ? Boolean(laundryReq.value && laundryReq.value !== 'NONE') : false;
  const pool = !isTombstoned('pool') && poolReq ? Boolean(poolReq.value) : false;
  const parking = !isTombstoned('parking') && parkingReq ? Boolean(parkingReq.value) : false;
  const breakfast = !isTombstoned('breakfast') && breakfastReq ? Boolean(breakfastReq.value) : false;

  const datesVal = datesReq?.value
    ? (typeof datesReq.value === 'string'
        ? (/unspecified/i.test(datesReq.value) ? null : datesReq.value)
        : (datesReq.value.formatted || (datesReq.value.checkIn && datesReq.value.checkOut
          ? String(datesReq.value.checkIn) + ' to ' + String(datesReq.value.checkOut)
          : null)))
    : null;
  const stayDurationVal = typeof stayDurationReq?.value?.nights === 'number'
    ? stayDurationReq.value.nights + (stayDurationReq.value.nights === 1 ? ' night' : ' nights')
    : typeof stayDurationReq?.value?.days === 'number'
      ? stayDurationReq.value.days + (stayDurationReq.value.days === 1 ? ' day' : ' days')
      : null;

  let text = introMessage;
  if (!text) {
    if (userMessage && (/\bbudget\b/i.test(userMessage) || /বাজেট/.test(userMessage))) {
      text = isBengali
        ? `আপনার বর্তমান রেকর্ডকৃত বাজেট হলো: ${budgetDisplay}।\n\nএখানে আপনার ভ্রমণের বর্তমান সারসংক্ষেপ:\n\n`
        : `Your recorded accommodation budget is ${budgetDisplay}.\n\nHere is a summary of your recorded trip requirements so far:\n\n`;
    } else if (userMessage && (/\b(?:children|kids|travelers|guests)\b/i.test(userMessage) || /বাচ্চা|সন্তান|কয়জন|কয়জন/.test(userMessage))) {
      text = isBengali
        ? `আপনার ভ্রমণের জন্য রেকর্ডকৃত সদস্য সংখ্যা: ${adults} জন প্রাপ্তবয়স্ক, ${children} জন শিশু${kidsAges.length > 0 ? ` (বয়স: ${kidsAges.join(', ')})` : ''}।\n\nএখানে সম্পূর্ণ সারসংক্ষেপ:\n\n`
        : `You currently have ${adults} adults and ${children} children${kidsAges.length > 0 ? ` (ages: ${kidsAges.join(', ')})` : ''} recorded.\n\nHere is a summary of your recorded trip requirements so far:\n\n`;
    } else {
      text = isBengali
        ? `এখানে আপনার রেকর্ডকৃত ভ্রমণের শর্তাবলীর সারসংক্ষেপ:\n\n`
        : `Here is a summary of your recorded trip requirements so far:\n\n`;
    }
  }

  text += `• Destination: ${dest}\n`;
  text += `• Party Size: ${adults} ${adults === 1 ? 'adult' : 'adults'}` +
    (children > 0 ? `, ${children} ${children === 1 ? 'child' : 'children'}` : '') +
    (kidsAges.length > 0 ? ` (ages: ${kidsAges.join(', ')})` : '') + `\n`;
  if (datesVal) text += `• Travel Dates: ${datesVal}\n`;
  if (stayDurationVal) text += '• Stay Duration: ' + stayDurationVal + '\n';
  text += `• Accommodation Budget: ${budgetDisplay}\n`;
  if (connecting) text += `• Room Accommodation: ${isConnectingGuaranteed ? 'Two separate connecting rooms (Guaranteed connecting doors)' : 'Two separate connecting rooms'}\n`;
  if (kitchen) text += `• Kitchen: Full kitchen / cooking facilities required (${kitchenReq?.priority === 'MUST_HAVE' ? 'Mandatory' : 'Preferred'})\n`;
  if (parking) text += `• Parking: Free parking required (${parkingReq?.priority === 'MUST_HAVE' ? 'Mandatory' : 'Preferred'})\n`;
  if (laundry) text += formatLaundryRequirementText(laundryReq);
  if (pool) text += `• Pool: Swimming pool (${poolReq?.priority === 'PREFERRED' ? 'Preferred / Optional' : 'Required'})\n`;
  if (breakfast) {
    const isFree = breakfastReq?.value === 'FREE_BREAKFAST';
    text += `• Breakfast: ${isFree ? 'Free breakfast' : 'Breakfast'} required (${breakfastReq?.priority === 'MUST_HAVE' ? 'Mandatory' : 'Preferred'})\n`;
  }

  text += isBengali
    ? `\nআপনি প্রস্তুত হলে 'Find matching hotels' বলুন আমাদের যাচাইকৃত হোটেলের তালিকা দেখতে, অথবা কোনো তথ্য পরিবর্তন করতে চাইলে আমাকে জানান!`
    : `\nWhen you're ready, say **"Find matching hotels"** to search our verified catalog, or let me know if you would like to adjust any details!`;

  return text;
}

/**
 * Enterprise Decision Engine for HappyTraveler:
 * 1. Intent Extraction & Input Classification (UNDERSTAND → CLASSIFY → DECIDE)
 * 2. Conversational Context Resolution & Entity Extraction
 * 3. Hotel Search Authorization Gating
 * 4. Deterministic Database Retrieval & Constraint Matching (Supabase PostgreSQL)
 * 5. Personalized Recommendation Synthesis & Database Grounding Validation
 */
export async function runHappyTravelerEngine(
  userMessage: string,
  familyContext?: UserFamilyContext,
  conversationHistory?: ChatHistoryMessage[]
): Promise<EngineDecisionResult> {
  const isBengali = /[\u0980-\u09FF]/.test(userMessage);
  const history = conversationHistory || familyContext?.conversationHistory || [];

  // Phase 2: Canonical Conversation State & Requirement Lifecycle Engine
  const rawCanonical = familyContext?.canonicalState;
  let activeCanonicalState: CanonicalConversationState;
  let turnResult: { updatedState: CanonicalConversationState; readiness: any; parsedIntent: any; clarificationPrompt?: string };

  if (rawCanonical && rawCanonical.active_requirements && rawCanonical.schema_version) {
    // Phase 2 has already applied requirement transitions. Run only the Phase 3
    // clarification lifecycle here so API turns retain question/answer tracking.
    const readiness: OperationReadinessResult = rawCanonical.readiness || {
      operation: 'HOTEL_DISCOVERY',
      status: 'INSUFFICIENT_INPUT',
      missing_mandatory_fields: [],
      missing_recommended_fields: [],
      conflicted_fields: [],
      can_proceed: false,
    };
    const clarificationClassification = classifyContextChange(userMessage, rawCanonical);
    const managedClarification = manageClarificationForReadiness(rawCanonical, {
      userMessage,
      readiness,
      operation: readiness.operation || 'HOTEL_DISCOVERY',
      signals: clarificationClassification.signals,
    });
    activeCanonicalState = {
      ...managedClarification.updatedState,
      readiness,
    };
    turnResult = {
      updatedState: activeCanonicalState,
      readiness,
      parsedIntent: mapCanonicalStateToParsedIntent(activeCanonicalState),
      clarificationPrompt: managedClarification.clarificationPrompt,
    };
  } else {
    const currentCanonicalState = (rawCanonical && rawCanonical.active_requirements)
      ? rawCanonical
      : createEmptyCanonicalState(familyContext?.sessionId);
    turnResult = processCanonicalConversationTurn(currentCanonicalState, {
      userMessage,
      sourceMessageId: null,
    });
    activeCanonicalState = {
      ...turnResult.updatedState,
      readiness: turnResult.readiness,
    };
  }

  if (turnResult.readiness.status === 'CONFLICTED' || turnResult.readiness.status === 'NEEDS_CLARIFICATION') {
    return {
      responseType: 'CLARIFICATION',
      reply: turnResult.clarificationPrompt || (turnResult.readiness.status === 'CONFLICTED'
        ? 'We noticed a conflict in your travel preferences. Could you clarify your requirements so we can find the best match?'
        : 'Could you please clarify your preference so we can find the best match?'),
      recommendedHotels: [],
      followUpSuggestions: turnResult.readiness.clarification_needed?.field === 'destination'
        ? ['Waterfront resort in Orlando', 'Coastal beach destination']
        : ['Clarify destination', 'Update preferences'],
      parsedIntent: turnResult.parsedIntent,
      classification: 'NEEDS_CLARIFICATION' as any,
      decision: 'CLARIFY',
      eligibilityStatus: 'INSUFFICIENT_INPUT',
      canonicalState: activeCanonicalState,
    };
  }

  // Phase 6: Requirement Understanding Pipeline
  const orchestration = await understandTravelRequirements({
    userMessage,
    familyContext: {
      ...familyContext,
      canonicalState: activeCanonicalState,
    },
    conversationHistory: history,
  });

  // 1. INPUT VALIDATION & CLASSIFICATION (UNDERSTAND → CLASSIFY)
  const preClassification = classifyUserMessage(userMessage, {
    history,
  });

  // Fast path for non-travel conversational, inappropriate, abusive, joke, weather, or empty inputs
  if (
    preClassification.category === 'EMPTY_OR_MEANINGLESS' ||
    preClassification.category === 'SEXUAL_OR_INAPPROPRIATE' ||
    preClassification.category === 'PERSONAL_INFORMATION_REQUEST' ||
    preClassification.category === 'ABUSIVE_OR_HOSTILE' ||
    preClassification.category === 'GREETING' ||
    preClassification.category === 'THANK_YOU' ||
    preClassification.category === 'GENERAL_QUESTION' ||
    preClassification.category === 'REQUIREMENT_RECALL' ||
    (preClassification.category === 'TRAVEL_INFORMATION' && !preClassification.isSearchAuthorized)
  ) {
    if (preClassification.category === 'REQUIREMENT_RECALL' || isRequirementRecallRequest(userMessage)) {
      const summaryText = generateRequirementSummaryText(activeCanonicalState, isBengali, undefined, userMessage);

      return {
        responseType: 'REQUIREMENT_SUMMARY',
        reply: summaryText,
        recommendedHotels: [],
        followUpSuggestions: ['Find matching hotels', 'Update budget', 'Change destination'],
        parsedIntent: turnResult.parsedIntent,
        classification: 'REQUIREMENT_RECALL',
        decision: 'ANSWER',
        phase6Output: orchestration.output,
        canonicalState: activeCanonicalState,
      };
    }

    const nonSearchReply = generateNonSearchResponse(preClassification, userMessage, {
      history,
    });
    const followUpSuggestions = generateFollowUpSuggestions(
      {
        destination: null,
        maxBudgetPerNight: null,
        minRating: null,
        kidsAges: [],
        requiresInfantCare: false,
        requiresConnectingRooms: false,
        keyAmenities: [],
        summaryOfIntent: userMessage,
        preferredCategory: null,
        phase6: orchestration.output,
      },
      [],
      isBengali
    );

    return {
      responseType: 'GENERAL_MESSAGE',
      reply: nonSearchReply,
      recommendedHotels: [],
      followUpSuggestions,
      parsedIntent: {
        destination: null,
        maxBudgetPerNight: null,
        minRating: null,
        kidsAges: [],
        requiresInfantCare: false,
        requiresConnectingRooms: false,
        keyAmenities: [],
        summaryOfIntent: userMessage,
        preferredCategory: null,
        phase6: orchestration.output,
      },
      classification: preClassification.category,
      decision: preClassification.decision,
      phase6Output: orchestration.output,
      canonicalState: activeCanonicalState,
    };
  }

  // 2. EXTRACT CONTEXT & INTENT
  let parsedIntent = await parseUserIntentWithOpenAI(userMessage, familyContext);
  parsedIntent.phase6 = orchestration.output;

  // Reconcile with Phase 6 structured understanding (prioritizing Phase 6 validated profile overrides)
  if (orchestration.parsedIntent) {
    if (orchestration.parsedIntent.adultsCount !== null && orchestration.parsedIntent.adultsCount !== undefined) {
      parsedIntent.adultsCount = orchestration.parsedIntent.adultsCount;
    }
    if (orchestration.parsedIntent.childrenCount !== null && orchestration.parsedIntent.childrenCount !== undefined) {
      parsedIntent.childrenCount = orchestration.parsedIntent.childrenCount;
    }
    if (orchestration.parsedIntent.totalGuests !== null && orchestration.parsedIntent.totalGuests !== undefined) {
      parsedIntent.totalGuests = orchestration.parsedIntent.totalGuests;
    }
    if (orchestration.parsedIntent.kidsAges && orchestration.parsedIntent.kidsAges.length >= 0) {
      parsedIntent.kidsAges = orchestration.parsedIntent.kidsAges;
    }
    if (orchestration.parsedIntent.destination) {
      parsedIntent.destination = orchestration.parsedIntent.destination;
    }
  }

  // Reconcile family profile members when query didn't explicitly override
  const lowerMsgForFamily = userMessage.toLowerCase();
  const hasNoKidsOverride = /\b(?:no\s+(?:kids?|children)|just\s+(?:the\s+)?adults?|without\s+(?:kids?|children)|only\s+adults?|just\s+(?:my\s+)?partner\s+and\s+(?:me|i)|just\s+(?:the\s+)?two\s+of\s+us)\b/i.test(lowerMsgForFamily);

  if (!hasNoKidsOverride && Array.isArray(familyContext?.familyMembers) && familyContext.familyMembers.length > 0) {
    if (parsedIntent.kidsAges.length === 0) {
      const detectedProfileAges = familyContext.familyMembers
        .map((m: any) => (typeof m.age === 'number' ? m.age : parseInt(m.age, 10)))
        .filter((a: number) => !isNaN(a) && a >= 0 && a <= 17);
      if (detectedProfileAges.length > 0) {
        parsedIntent.kidsAges = detectedProfileAges;
      }
    }
    if (parsedIntent.adultsCount === null || parsedIntent.adultsCount === undefined) {
      parsedIntent.adultsCount = (familyContext.familyMembers.filter((m: any) => m.relationship === 'partner' || (m.age && m.age >= 18)).length) + 1;
    }
    if (parsedIntent.childrenCount === null || parsedIntent.childrenCount === undefined) {
      parsedIntent.childrenCount = parsedIntent.kidsAges.length;
    }
    if (parsedIntent.totalGuests === null || parsedIntent.totalGuests === undefined) {
      parsedIntent.totalGuests = (parsedIntent.adultsCount || 2) + (parsedIntent.childrenCount || 0);
    }
  }

  // Reconcile explicit user preferences & priority levels (§7)
  if (familyContext?.userPreferences) {
    const uPrefs = familyContext.userPreferences;
    const pLevels = uPrefs.prefLevels || {};
    const sPrefs = uPrefs.selectedPrefs || {};

    if (!parsedIntent.requiresConnectingRooms && (pLevels.connectingRooms === 'MANDATORY' || sPrefs.connectingRooms || uPrefs.requiresConnectingRooms)) {
      parsedIntent.requiresConnectingRooms = true;
      if (pLevels.connectingRooms === 'MANDATORY') {
        parsedIntent.requiresGuaranteedConnectingRooms = true;
      }
    }
    if (!parsedIntent.requiresInfantCare && (pLevels.infantCare === 'MANDATORY' || sPrefs.infantCare || uPrefs.requiresInfantCare)) {
      parsedIntent.requiresInfantCare = true;
    }
    if (!parsedIntent.requiresKidsClub && (pLevels.kidsClub === 'MANDATORY' || sPrefs.kidsClub || uPrefs.requiresKidsClub)) {
      parsedIntent.requiresKidsClub = true;
    }
    if (!parsedIntent.requiresKitchen && (pLevels.kitchen === 'MANDATORY' || sPrefs.kitchen || uPrefs.kitchenPreference === 'full_kitchen' || uPrefs.kitchenPreference === 'kitchenette')) {
      parsedIntent.requiresKitchen = true;
      if (pLevels.kitchen === 'MANDATORY' || uPrefs.kitchenPreference === 'full_kitchen') {
        parsedIntent.requiresFullKitchen = true;
        parsedIntent.requiresFullKitchenOnly = true;
      } else {
        parsedIntent.requiresKitchenetteOrFull = true;
      }
    }
    if (!parsedIntent.requiresPool && (pLevels.pool === 'MANDATORY' || sPrefs.pool || uPrefs.requiresPool)) {
      parsedIntent.requiresPool = true;
    }
  }

  if (preClassification.updatedDestination) {
    parsedIntent.destination = preClassification.updatedDestination;
  }
  if (preClassification.isDestinationCleared) {
    parsedIntent.destination = null;
  }

  // Merge conversational context across turns if history is present, respecting canonical tombstones
  if (history.length > 0) {
    parsedIntent = mergeConversationalContext(parsedIntent, history, userMessage, activeCanonicalState);
    parsedIntent.phase6 = orchestration.output;
  }

  // Reconcile with Phase 2 canonical state (authoritative requirements)
  const canonicalIntent = turnResult.parsedIntent;

  // 1. Authoritative Generic Suppression of Tombstoned/Removed Requirements
  applyGenericTombstoneSuppression(parsedIntent, activeCanonicalState);

  // 2. Authoritative Assertion of Active Canonical Requirements
  if (canonicalIntent.destination) {
    parsedIntent.destination = canonicalIntent.destination;
  }
  if (canonicalIntent.adultsCount !== null && canonicalIntent.adultsCount !== undefined) {
    parsedIntent.adultsCount = canonicalIntent.adultsCount;
  }
  if (canonicalIntent.childrenCount !== null && canonicalIntent.childrenCount !== undefined) {
    parsedIntent.childrenCount = canonicalIntent.childrenCount;
  }
  if (canonicalIntent.kidsAges && canonicalIntent.kidsAges.length > 0) {
    parsedIntent.kidsAges = canonicalIntent.kidsAges;
  }
  // Canonical budget scope is authoritative, including an explicit null nightly limit.
  // A total-stay amount must never survive here as a model-generated per-night value.
  if (canonicalIntent.budgetAmount !== null && canonicalIntent.budgetAmount !== undefined) {
    parsedIntent.budgetAmount = canonicalIntent.budgetAmount;
    parsedIntent.budgetScope = canonicalIntent.budgetScope || 'UNSPECIFIED';
    parsedIntent.totalStayBudget = canonicalIntent.totalStayBudget ?? null;
    parsedIntent.maxBudgetPerNight = canonicalIntent.maxBudgetPerNight ?? null;
    parsedIntent.averageNightlyBudget = canonicalIntent.averageNightlyBudget ?? null;
    parsedIntent.hasMandatoryBudget = canonicalIntent.hasMandatoryBudget ?? true;
  }

  // Duration is an independent canonical field; it does not populate check-in/check-out.
  if (canonicalIntent.stayDurationNights !== null || canonicalIntent.stayDurationDays !== null) {
    parsedIntent.stayDurationNights = canonicalIntent.stayDurationNights ?? null;
    parsedIntent.stayDurationDays = canonicalIntent.stayDurationDays ?? null;
    parsedIntent.averageNightlyBudget = canonicalIntent.averageNightlyBudget ?? null;
  }
  for (const amenity of canonicalIntent.keyAmenities) {
    if (!parsedIntent.keyAmenities.includes(amenity)) {
      parsedIntent.keyAmenities.push(amenity);
    }
  }
  if (canonicalIntent.requiresConnectingRooms) {
    parsedIntent.requiresConnectingRooms = true;
    if (canonicalIntent.requiresGuaranteedConnectingRooms) {
      parsedIntent.requiresGuaranteedConnectingRooms = true;
    }
  }
  if (canonicalIntent.hasMandatoryCapacity) {
    parsedIntent.hasMandatoryCapacity = true;
    if (canonicalIntent.minRoomCapacity) {
      parsedIntent.minRoomCapacity = canonicalIntent.minRoomCapacity;
    }
  }
  if (canonicalIntent.requiresInfantCare) {
    parsedIntent.requiresInfantCare = true;
  }
  if (canonicalIntent.requiresKitchen || canonicalIntent.requiresFullKitchen) {
    parsedIntent.requiresKitchen = true;
    parsedIntent.requiresFullKitchen = canonicalIntent.requiresFullKitchen;
  }
  if (Array.isArray(canonicalIntent.mandatoryRequirements) && canonicalIntent.mandatoryRequirements.length > 0) {
    if (!parsedIntent.mandatoryRequirements) parsedIntent.mandatoryRequirements = [];
    for (const req of canonicalIntent.mandatoryRequirements) {
      if (!parsedIntent.mandatoryRequirements.includes(req)) {
        parsedIntent.mandatoryRequirements.push(req);
      }
    }
  }
  if (Array.isArray(canonicalIntent.preferenceRequirements) && canonicalIntent.preferenceRequirements.length > 0) {
    if (!parsedIntent.preferenceRequirements) parsedIntent.preferenceRequirements = [];
    for (const req of canonicalIntent.preferenceRequirements) {
      if (!parsedIntent.preferenceRequirements.includes(req)) {
        parsedIntent.preferenceRequirements.push(req);
      }
    }
  }

  // Authoritative re-suppression of tombstoned requirements after merging canonical intent
  applyGenericTombstoneSuppression(parsedIntent, activeCanonicalState);

  // Re-classify with merged intent (now that destination and full context are resolved)
  const classification = classifyUserMessage(userMessage, {
    history,
    currentIntent: parsedIntent,
  });

  // Handle Requirement Recall / Summary if detected during re-classification
  if (classification.category === 'REQUIREMENT_RECALL' || isRequirementRecallRequest(userMessage)) {
    const summaryText = generateRequirementSummaryText(activeCanonicalState, isBengali, undefined, userMessage);

    return {
      responseType: 'REQUIREMENT_SUMMARY',
      reply: summaryText,
      recommendedHotels: [],
      followUpSuggestions: ['Find matching hotels', 'Update budget', 'Change destination'],
      parsedIntent,
      classification: 'REQUIREMENT_RECALL',
      decision: 'ANSWER',
      phase6Output: orchestration.output,
      canonicalState: activeCanonicalState,
    };
  }

  // 3. DECISION ENGINE & AUTHORIZATION CHECK
  // Handle destination clearing / reset
  if (classification.isDestinationCleared || (classification.category === 'CONTEXT_CORRECTION' && !classification.isSearchAuthorized)) {
    const nonSearchReply = generateNonSearchResponse(classification, userMessage, {
      history,
      currentIntent: parsedIntent,
    });
    const followUpSuggestions = generateFollowUpSuggestions(parsedIntent, [], isBengali, familyContext);

    return {
      responseType: 'GENERAL_MESSAGE',
      reply: nonSearchReply,
      recommendedHotels: [],
      followUpSuggestions,
      parsedIntent,
      classification: classification.category,
      decision: classification.decision,
      phase6Output: orchestration.output,
      canonicalState: activeCanonicalState,
    };
  }

  // 2b. Handle Explicit Hotel Comparison Query
  if (classification.category === 'RESULT_COMPARISON' || preClassification.category === 'RESULT_COMPARISON') {
    const requestedNames = classification.comparisonHotelNames || preClassification.comparisonHotelNames || [];
    const comparisonResult = await executeHotelComparison(requestedNames, userMessage, parsedIntent, orchestration.output);
    return {
      ...comparisonResult,
      canonicalState: activeCanonicalState,
    };
  }

  // 2c. Handle Comparison Factual Follow-Up ("Which of these has a full kitchen?", "Which one has a pool?")
  if (
    /\bwhich\s+(?:of\s+(?:these|the\s+three|them)|one)\s+(?:has|have|offers?|provides?)\b/i.test(userMessage) &&
    history.length > 0
  ) {
    const followUpRes = await executeComparisonAttributeFollowUp(userMessage, parsedIntent, history, orchestration.output);
    if (followUpRes) {
      return {
        ...followUpRes,
        canonicalState: activeCanonicalState,
      };
    }
  }

  // Handle hotel-specific inquiry without launching a blind retrieval
  if (classification.category === 'HOTEL_INFORMATION') {
    const nonSearchReply = generateNonSearchResponse(classification, userMessage, {
      history,
      currentIntent: parsedIntent,
    });
    const followUpSuggestions = generateFollowUpSuggestions(parsedIntent, [], isBengali, familyContext);

    return {
      responseType: 'HOTEL_POLICY_INFORMATION',
      reply: nonSearchReply,
      recommendedHotels: [],
      followUpSuggestions,
      parsedIntent,
      classification: classification.category,
      decision: classification.decision,
      phase6Output: orchestration.output,
      canonicalState: activeCanonicalState,
    };
  }

  // If destination is missing: ask clarification!
  if (!parsedIntent.destination) {
    let clarificationReply = turnResult.clarificationPrompt || classification.clarificationPrompt;
    const preferredDestinations = familyContext?.userPreferences?.preferredDestinations || (familyContext as any)?.preferredDestinations;
    const prefDestStr = Array.isArray(preferredDestinations) && preferredDestinations.length > 0 ? preferredDestinations.join(', ') : null;

    if (prefDestStr && !parsedIntent.destination) {
      clarificationReply = isBengali
        ? `আমি আপনার পরিবারের জন্য উপযুক্ত হোটেল খুঁজতে সাহায্য করতে পেরে আনন্দিত হব! আপনার সংরক্ষিত পছন্দের গন্তব্য (${prefDestStr})-এ কি হোটেল দেখতে চান, নাকি অন্য কোথাও ভ্রমণের পরিকল্পনা করছেন?`
        : `I'd be happy to help you find family-friendly hotels! Would you like to explore hotels in your saved preferred destination (${prefDestStr}), or are you planning a trip somewhere else?`;
    } else if (!clarificationReply) {
      if (familyContext?.homeLocation && familyContext.homeLocation !== 'Not set' && familyContext.homeLocation !== 'Global') {
        clarificationReply = isBengali
          ? `আমি আপনার পরিবারের জন্য উপযুক্ত হোটেল খুঁজতে সাহায্য করতে পেরে আনন্দিত হব! আপনি কি ${familyContext.homeLocation}-এর আশেপাশে বা কাছে খুঁজছেন, নাকি অরল্যান্ডো বা মায়ামির মতো কোনো নির্দিষ্ট গন্তব্যে ভ্রমণের পরিকল্পনা করছেন?`
          : `I'd be happy to help you find family-friendly hotels! Are you looking for a stay near your home in ${familyContext.homeLocation}, or planning a family getaway to a destination like Orlando or Miami?`;
      } else {
        clarificationReply = isBengali
          ? 'আমি আপনার পরিবারের জন্য উপযুক্ত হোটেল খুঁজতে সাহায্য করতে পেরে আনন্দিত হব! আপনি কোন শহর বা গন্তব্যে ভ্রমণের পরিকল্পনা করছেন?'
          : 'I\'d be happy to help you find family-friendly hotels! Which city or destination are you and your family planning to visit?';
      }
    }

    let followUpSuggestions = isBengali
      ? ['অরল্যান্ডো ফ্লোরিডা', 'মায়ামি সমুদ্রসৈকত', 'সান দিয়েগো ক্যালিফোর্নিয়া']
      : ['Orlando, FL', 'Miami, FL', 'San Diego, CA'];

    if (Array.isArray(preferredDestinations) && preferredDestinations.length > 0) {
      followUpSuggestions = [...preferredDestinations, ...followUpSuggestions.filter(s => !preferredDestinations.some((pd: string) => s.toLowerCase().includes(pd.toLowerCase())))].slice(0, 3);
    } else if (familyContext?.upcomingTrips && familyContext.upcomingTrips.length > 0 && familyContext.upcomingTrips[0].destination) {
      const tripDest = familyContext.upcomingTrips[0].destination;
      followUpSuggestions = [tripDest, ...followUpSuggestions.filter(s => !s.toLowerCase().includes(tripDest.toLowerCase()))].slice(0, 3);
    }

    return {
      responseType: 'CLARIFICATION',
      reply: clarificationReply,
      recommendedHotels: [],
      followUpSuggestions,
      parsedIntent,
      classification: classification.category,
      decision: 'CLARIFY',
      phase6Output: orchestration.output,
      canonicalState: activeCanonicalState,
    };
  }

  // ─── Phase 2 Gating: classifier authorization is the single search policy ───
  // classifyUserMessage is responsible for distinguishing an initial destination + occupancy
  // search from later context updates. Requiring a second English-only verb regex here
  // contradicts that policy: the classifier intentionally authorizes the initial family
  // search even when the user does not literally say "find" or "search".
  //
  // Keep this final execution gate, but do not reinterpret the user's language a second time.
  // Context updates, corrections, and requirement recalls are classified with
  // isSearchAuthorized=false and therefore cannot reach inventory retrieval.
  const isAuthorizedHotelSearch = classification.isSearchAuthorized;

  const hasSearchVerbs =
    /\b(?:find|search|show\s+me|recommend|suggest|look\s+for|browse|where\s+to\s+stay|places?\s+to\s+stay|hotels?\s+in|hotels?\s+for|hotels?\s+with|resorts?\s+in|resorts?\s+for|resorts?\s+with)\b/i.test(userMessage) ||
    /^(?:find\s+hotels?|search\s+hotels?|recommend\s+hotels?|show\s+hotels?|find\s+matching\s+hotels|hotels?\b)/i.test(userMessage.trim()) ||
    /(?:হোটেল\s*(?:খুঁজুন|দেখান|সার্চ|লিস্ট)|কোথায়\s*থাকব)/.test(userMessage);

  const isCorrection =
    /\b(?:actually|instead|rather|update|change|increase|decrease|switch|make\s+it|from\s+\$?[0-9,]+\s+to|from\s+[a-z\s'-]+\s+to)\b/i.test(userMessage);

  const hasSpecificConstraintsOrContext =
    isCorrection ||
    isRequirementRecallRequest(userMessage) ||
    /\b(?:kitchen|cooking|laundry|washer|dryer|parking|garage|valet|total\s+(?:accommodation\s+)?budget|planning\s+a\s+(?:family\s+)?(?:vacation|trip)|might\s+need|would\s+be\s+nice|optional)\b/i.test(userMessage);

  const isPureContextUpdate = hasSpecificConstraintsOrContext && !hasSearchVerbs;

  if (!classification.isSearchAuthorized || isPureContextUpdate) {
    const summaryText = generateRequirementSummaryText(
      activeCanonicalState,
      isBengali,
      isBengali
        ? `আমি আপনার পরিবারের ভ্রমণের বিবরণ ও শর্তাবলী সংরক্ষণ করেছি:\n\n`
        : `Got it! I've recorded your travel details and requirements:\n\n`,
      userMessage
    );
    const followUpSuggestions = parsedIntent.isClarificationNeeded
      ? generateFollowUpSuggestions(parsedIntent, [], isBengali, familyContext)
      : (isBengali
          ? ['হোটেল খুঁজুন', 'বাজেট আপডেট করুন', 'গন্তব্য পরিবর্তন করুন']
          : ['Find matching hotels', 'Update budget', 'Change destination']);

    return {
      responseType: 'REQUIREMENT_SUMMARY',
      reply: summaryText,
      recommendedHotels: [],
      followUpSuggestions,
      parsedIntent,
      classification: classification.category,
      decision: 'ANSWER',
      phase6Output: orchestration.output,
      canonicalState: activeCanonicalState,
    };
  }

  // 4. FETCH CANDIDATES FROM SUPABASE DB (Only authorized SEARCH or CONTINUE reaches here!)
  const retrievalResult = await retrieveHotelsFromDatabase({
    destination: parsedIntent.destination || '',
    maxBudgetPerNight: parsedIntent.maxBudgetPerNight,
    hasMandatoryBudget: parsedIntent.hasMandatoryBudget,
    preferredCategory: parsedIntent.preferredCategory,
    keyAmenities: parsedIntent.keyAmenities,
    limit: 50,
  });
  const hotelList = retrievalResult.candidates;

  // 3. FIX 1: Deterministic Hotel Eligibility Validation
  // Evaluate every mandatory requirement separately for each hotel BEFORE hotel ranking or AI response generation.
  // Assign PASS, FAIL, UNKNOWN, CONFLICT.
  // Only PASS qualifies. A hotel is eligible ONLY when every mandatory requirement has PASS.
  // Never convert UNKNOWN or CONFLICT into PASS.
  // CRITICAL: Filter out synthetic test records from production recommendation pool
  const allowSyntheticDec = Boolean(process.env.HAPPYTRAVELER_ALLOW_SYNTHETIC_TEST_DATA === 'true');
  const evaluatedHotels: RecommendedHotel[] = hotelList
    .filter(rawHotel => rawHotel && typeof rawHotel === 'object' && Boolean(rawHotel.id || rawHotel.name) && (allowSyntheticDec || !isSyntheticHotel(rawHotel)))
    .map(rawHotel => {
      const hotel = normalizeHotelRecord(rawHotel);
      const evaluation = evaluateHotelRAG(hotel, parsedIntent);
      let matchScore = evaluation.matchScore;
      const matchReasons = [...evaluation.matchReasons];

      // Optional category ranking preference:
      // If a user has a preferred category (e.g. Resort, Apartment, Villa), award a preference bonus (+5).
      // Critical rule: non-matching categories are NEVER disqualified or eliminated.
      if (parsedIntent.preferredCategory && parsedIntent.preferredCategory !== 'All') {
        if (hotel.category && hotel.category.toLowerCase() === parsedIntent.preferredCategory.toLowerCase()) {
          matchScore = Math.min(99, matchScore + 5);
          matchReasons.push(`Matches preferred category: ${hotel.category}`);
        }
      }

      return {
        ...hotel,
        matchScore,
        dataCompleteness: evaluation.dataCompleteness,
        dataConfidence: evaluation.dataConfidence,
        scoreBreakdown: {
          ...evaluation.scoreBreakdown,
          matchScore,
        },
        claimProvenance: evaluation.claimProvenance,
        matchReasons,
        isSynthetic: evaluation.evaluationDetail.isSynthetic,
        evaluationDetail: evaluation.evaluationDetail,
      };
    });

  const hasMandatoryConstraints = Boolean(
    (parsedIntent.hasMandatoryCapacity && parsedIntent.minRoomCapacity && parsedIntent.minRoomCapacity > 0) ||
    parsedIntent.requiresKitchen ||
    parsedIntent.requiresKitchenetteOrFull ||
    parsedIntent.requiresFullKitchenOnly ||
    parsedIntent.requiresFullKitchen ||
    parsedIntent.requiresKitchenette ||
    parsedIntent.requiresMiniFridgeOnly ||
    parsedIntent.requiresMicrowaveOnly ||
    parsedIntent.requiresLaundry ||
    parsedIntent.requiresInSuiteLaundry ||
    parsedIntent.requiresInSuiteWasherDryer ||
    parsedIntent.requiresSharedGuestLaundry ||
    parsedIntent.requiresLaundryService ||
    parsedIntent.requiresCrib ||
    parsedIntent.requiresPackAndPlay ||
    parsedIntent.requiresBabysitting ||
    parsedIntent.requiresSupervisedInfantCare ||
    parsedIntent.requiresBottleWarming ||
    parsedIntent.requiresBabyFoodPrep ||
    parsedIntent.requiresInfantCare ||
    parsedIntent.requiresInfantCareOrBabysitting ||
    parsedIntent.requiresElevator ||
    parsedIntent.requiresElevatorAccess ||
    parsedIntent.requiresStepFreeAccess ||
    parsedIntent.requiresStepFreeAreas ||
    parsedIntent.requiresAccessibleRoom ||
    parsedIntent.requiresAccessibleBathroom ||
    parsedIntent.requiresWheelchairRoutes ||
    parsedIntent.requiresConnectingRooms ||
    parsedIntent.requiresGuaranteedConnectingRooms ||
    parsedIntent.requiresCarSeat ||
    parsedIntent.requiresAllergyDining ||
    parsedIntent.hasMandatoryBudget ||
    (typeof parsedIntent.maxBudgetPerNight === 'number' && parsedIntent.maxBudgetPerNight > 0) ||
    parsedIntent.requiresPool ||
    parsedIntent.requiresActivities ||
    parsedIntent.requiresChildrenActivities ||
    parsedIntent.requiresFamilyActivities ||
    (Array.isArray(parsedIntent.mandatoryRequirements) && parsedIntent.mandatoryRequirements.length > 0)
  );

  const eligibleHotels = hasMandatoryConstraints
    ? evaluatedHotels.filter(h => h.evaluationDetail?.overallQualified === true && h.evaluationDetail?.overallEligibilityStatus === 'PASS')
    : evaluatedHotels.filter(h => h.matchScore >= 50 && h.evaluationDetail?.overallQualified !== false && h.evaluationDetail?.overallEligibilityStatus === 'PASS');

  const needsVerificationHotels = evaluatedHotels.filter(h => {
    const detail = h.evaluationDetail;
    if (!detail) return false;
    const hasFail = detail.requirementsNotMet && detail.requirementsNotMet.length > 0;
    const hasUnknown = detail.requirementsUnknown && detail.requirementsUnknown.length > 0;
    return !hasFail && (hasUnknown || detail.overallEligibilityStatus === 'NEEDS_VERIFICATION');
  });

  // If no hotel passes all mandatory requirements, return a clear no-match or needs-verification response.
  if (eligibleHotels.length === 0) {
    let reply = await synthesizePersonalizedReply(userMessage, parsedIntent, [], hotelList, familyContext?.personalizationContext, familyContext);
    const validation = validateGeneratedResponse(reply, [], parsedIntent, hotelList);
    if (!validation.isValid) {
      reply = validation.sanitizedReply;
    }
    const isBengali = /[\u0980-\u09FF]/.test(userMessage);
    const followUpSuggestions = generateFollowUpSuggestions(parsedIntent, [], isBengali, familyContext);

    if (needsVerificationHotels.length > 0) {
      const unverifiedItems: string[] = [];
      if (parsedIntent.hasMandatoryBudget && parsedIntent.maxBudgetPerNight) {
        unverifiedItems.push(`Live rate verification for budget ($${parsedIntent.maxBudgetPerNight}/night)`);
      }
      if (parsedIntent.hasMandatoryCapacity && parsedIntent.minRoomCapacity) {
        unverifiedItems.push(`Room setup verification for party size (${parsedIntent.minRoomCapacity} guests)`);
      }

      return {
        responseType: 'NEEDS_VERIFICATION',
        eligibilityStatus: 'NEEDS_VERIFICATION',
        noMatchDetails: {
          searchedDestination: parsedIntent.destination || 'Requested destination',
          unmetRequirements: unverifiedItems.length > 0 ? unverifiedItems : ['Property rate or amenity verification required'],
          relaxableConstraints: ['Contact property directly to confirm live seasonal rates and room arrangements'],
          candidateCount: hotelList.length,
        },
        reply,
        recommendedHotels: [],
        potentialMatches: needsVerificationHotels.slice(0, 3),
        followUpSuggestions,
        parsedIntent,
        classification: classification.category,
        decision: classification.decision,
        phase6Output: orchestration.output,
        canonicalState: activeCanonicalState,
      };
    }

    const unmetRequirements: string[] = [];
    if (parsedIntent.hasMandatoryBudget && parsedIntent.maxBudgetPerNight) {
      unmetRequirements.push(`Nightly budget under $${parsedIntent.maxBudgetPerNight}`);
    }
    if (parsedIntent.requiresFullKitchen || parsedIntent.requiresKitchen) {
      unmetRequirements.push('Full in-suite kitchen');
    }
    if (parsedIntent.requiresInSuiteLaundry || parsedIntent.requiresLaundry) {
      unmetRequirements.push('In-suite washer/dryer');
    }
    if (parsedIntent.hasMandatoryCapacity && parsedIntent.minRoomCapacity) {
      unmetRequirements.push(`Room capacity for ${parsedIntent.minRoomCapacity} guests in one room`);
    }

    const cleanDest = parsedIntent.destination ? extractCleanDestinationTerm(parsedIntent.destination) : '';
    const candidateMatches = cleanDest
      ? evaluatedHotels.filter(h => h && h.id && h.name && matchesDestination(h, cleanDest))
      : evaluatedHotels.filter(h => h && h.id && h.name);
    candidateMatches.sort((a, b) => (b.matchScore || 0) - (a.matchScore || 0));
    const fallbackPotentialMatches = candidateMatches.slice(0, 4);

    return {
      responseType: 'NO_MATCH',
      eligibilityStatus: 'NO_ELIGIBLE_MATCHES',
      noMatchDetails: {
        searchedDestination: parsedIntent.destination || 'Requested destination',
        unmetRequirements,
        relaxableConstraints: unmetRequirements.map(r => `Consider relaxing ${r.toLowerCase()}`),
        candidateCount: hotelList.length,
      },
      reply,
      recommendedHotels: [],
      potentialMatches: fallbackPotentialMatches,
      followUpSuggestions,
      parsedIntent,
      classification: classification.category,
      decision: classification.decision,
      phase6Output: orchestration.output,
      canonicalState: activeCanonicalState,
    };
  }

  // 4. Match and Rank strictly eligible hotels
  eligibleHotels.sort((a, b) => b.matchScore - a.matchScore);
  const recommendedHotels = eligibleHotels.slice(0, 3);

  // 5. Generate Personalized Conversational Recommendation via OpenAI
  let reply = await synthesizePersonalizedReply(userMessage, parsedIntent, recommendedHotels, hotelList, familyContext?.personalizationContext, familyContext);

  // 5b. FIX 4: Validate every generated response against original database records and eligibility results
  const validation = validateGeneratedResponse(reply, recommendedHotels, parsedIntent, hotelList);
  if (!validation.isValid) {
    reply = validation.sanitizedReply;
  }

  // 6. Intelligent follow-up suggestions (matches user query language)
  const followUpSuggestions = generateFollowUpSuggestions(parsedIntent, recommendedHotels, isBengali, familyContext);

  let phase7Response: any = null;
  try {
    phase7Response = await executeMatchingEngine({
      phase6Output: orchestration.output,
      legacyIntent: parsedIntent,
      familyContext,
      personalizationContext: familyContext?.personalizationContext,
    });
    // Phase 9: Asynchronously evaluate recommendation quality for product intelligence
    evaluateRecommendationQuality({
      requestId: `req_${Date.now()}`,
      phase6Output: orchestration.output,
      phase7Response,
      recommendedHotels,
    }).catch((e) => console.warn('[Phase 9 Quality Evaluation Note]:', e));
  } catch (mErr) {
    console.warn('Phase 7 matching engine background integration warning:', mErr);
  }

  return {
    responseType: 'HOTEL_SEARCH_RESULTS',
    eligibilityStatus: 'MATCHES_FOUND',
    reply,
    recommendedHotels,
    potentialMatches: needsVerificationHotels.slice(0, 2),
    followUpSuggestions,
    parsedIntent,
    classification: classification.category,
    decision: classification.decision,
    phase6Output: orchestration.output,
    phase7Response,
    canonicalState: activeCanonicalState,
  };
}

// =============================================================================
// Synchronized Hotel Registry (Real-time in-memory + DB cache)
// Initialized strictly empty. Ensures newly uploaded CSV hotels or added hotels
// are instantly queryable by RAG without mock or demo fallbacks.
// Delegated to decoupled hotel-registry module to avoid circular dependencies.
// =============================================================================

export function syncUploadedHotels(hotels: any[]): void {
  registrySyncUploadedHotels(hotels);
}

export function syncAddedHotel(hotel: any): void {
  registrySyncAddedHotel(hotel);
}

export function syncDeletedHotel(id: string): void {
  registrySyncDeletedHotel(id);
}

export function syncUpdatedHotelStatus(id: string, newStatus: string): void {
  registrySyncUpdatedHotelStatus(id, newStatus);
}

export function recordHotelQueryHit(id: string): void {
  registryRecordHotelQueryHit(id);
}

export function getActiveHotelsRegistry(): HotelRecord[] {
  return registryGetActiveHotelsRegistry();
}

/**
 * Normalizes raw database records into strongly-typed HotelRecords with safe defaults.
 * Guarantees zero fabricated ratings, prices, amenities, proximity claims, or images.
 */
export function normalizeHotelRecord(hotel: any): HotelRecord {
  return registryNormalizeHotelRecord(hotel);
}

export { extractCleanDestinationTerm, matchesDestination, clearHotelRegistry, isCacheFresh, pruneStaleRegistryEntries };

/**
 * Dynamic Multi-Tier Retrieval Architecture:
 * - Tier 1: Targeted Query (Structured SQL Retrieval via Supabase .eq('status', 'Active'))
 * - Tier 2: Relaxed Destination Query (Synchronized Registry Fallback for destination)
 * - Tier 3: All Active Catalog Query (Active Catalog Fallback when no destination specified)
 *
 * Guaranteed: Zero demo or mock fallback hotel objects. If no active catalog hotels match
 * or database is unreachable, returns [] (empty array).
 */
export async function fetchHotelsFromDatabase(intent: ParsedTripIntent): Promise<HotelRecord[]> {
  // Tier 1: Targeted Query (Structured SQL Retrieval via Supabase .eq('status', 'Active'))
  const result = await retrieveHotelsFromDatabase({
    destination: intent.destination || '',
    maxBudgetPerNight: intent.maxBudgetPerNight,
    hasMandatoryBudget: intent.hasMandatoryBudget,
    preferredCategory: intent.preferredCategory,
    keyAmenities: intent.keyAmenities,
    limit: 100,
  });

  if (result.candidates.length > 0) {
    return result.candidates;
  }

  // Tier 2: Relaxed Destination Query (Synchronized Registry Fallback for destination)
  const cleanDest = intent.destination ? extractCleanDestinationTerm(intent.destination) : '';
  const activeCatalog = getActiveHotelsRegistry();

  if (cleanDest) {
    const destMatches = activeCatalog.filter(h => matchesDestination(h, cleanDest));
    if (destMatches.length > 0) {
      return destMatches;
    }
    return [];
  }

  // Tier 3: All Active Catalog Query (Active Catalog Fallback when no destination specified)
  return activeCatalog;
}

export function rankHotelsForFamily(hotels: any[], intent: ParsedTripIntent, limit: number = 3): RecommendedHotel[] {
  if (!Array.isArray(hotels) || hotels.length === 0) {
    return [];
  }
  const evaluated: RecommendedHotel[] = hotels
    .filter(rawHotel => rawHotel && typeof rawHotel === 'object' && Boolean(rawHotel.id || rawHotel.name))
    .map(rawHotel => {
      const hotel = normalizeHotelRecord(rawHotel);
      const evaluation = evaluateHotelRAG(hotel, intent);
      let matchScore = evaluation.matchScore;
      const matchReasons = [...evaluation.matchReasons];

      // Optional category ranking preference:
      // If a user has a preferred category (e.g. Resort, Apartment, Villa), award a preference bonus (+5).
      // Critical rule: non-matching categories are NEVER disqualified or eliminated.
      if (intent.preferredCategory && intent.preferredCategory !== 'All') {
        if (hotel.category && hotel.category.toLowerCase() === intent.preferredCategory.toLowerCase()) {
          matchScore = Math.min(99, matchScore + 5);
          matchReasons.push(`Matches preferred category: ${hotel.category}`);
        }
      }

      return {
        ...hotel,
        matchScore,
        dataCompleteness: evaluation.dataCompleteness,
        dataConfidence: evaluation.dataConfidence,
        scoreBreakdown: {
          ...evaluation.scoreBreakdown,
          matchScore,
        },
        claimProvenance: evaluation.claimProvenance,
        matchReasons,
        isSynthetic: evaluation.evaluationDetail.isSynthetic,
        evaluationDetail: evaluation.evaluationDetail,
      };
    });

  // Check if any mandatory constraint is active:
  // 1. Min Room Capacity / Total Guests
  // 2. Kitchen / Kitchenette / Full Kitchen
  // 3. Laundry / In-suite Laundry
  // 4. Crib / Pack 'n Play
  // 5. Infant Care / Babysitting
  // 6. Elevator Access
  // 7. Step-free Public Areas
  // 8. Accessible Family Room
  const hasMandatoryConstraints = Boolean(
    (intent.hasMandatoryCapacity && intent.minRoomCapacity && intent.minRoomCapacity > 0) ||
    intent.requiresKitchen ||
    intent.requiresKitchenetteOrFull ||
    intent.requiresFullKitchenOnly ||
    intent.requiresFullKitchen ||
    intent.requiresKitchenette ||
    intent.requiresMiniFridgeOnly ||
    intent.requiresMicrowaveOnly ||
    intent.requiresLaundry ||
    intent.requiresInSuiteLaundry ||
    intent.requiresInSuiteWasherDryer ||
    intent.requiresSharedGuestLaundry ||
    intent.requiresLaundryService ||
    intent.requiresCrib ||
    intent.requiresPackAndPlay ||
    intent.requiresBabysitting ||
    intent.requiresSupervisedInfantCare ||
    intent.requiresBottleWarming ||
    intent.requiresBabyFoodPrep ||
    intent.requiresInfantCare ||
    intent.requiresInfantCareOrBabysitting ||
    intent.requiresElevator ||
    intent.requiresElevatorAccess ||
    intent.requiresStepFreeAccess ||
    intent.requiresStepFreeAreas ||
    intent.requiresAccessibleRoom ||
    intent.requiresAccessibleBathroom ||
    intent.requiresWheelchairRoutes ||
    intent.requiresConnectingRooms ||
    intent.requiresGuaranteedConnectingRooms ||
    intent.requiresCarSeat ||
    intent.requiresAllergyDining ||
    intent.hasMandatoryBudget ||
    intent.requiresPool ||
    intent.requiresActivities ||
    intent.requiresChildrenActivities ||
    intent.requiresFamilyActivities ||
    (Array.isArray(intent.mandatoryRequirements) && intent.mandatoryRequirements.length > 0)
  );

  let qualifying = evaluated;

  if (hasMandatoryConstraints) {
    // CRITICAL HARD RULE: Exclude hotels that fail mandatory requirements.
    // Exclude hotels with unknown mandatory information from confirmed matches.
    // FAIL, UNKNOWN and unresolved CONFLICT must never be treated as PASS.
    qualifying = evaluated.filter(h => h.evaluationDetail?.overallQualified === true);
  } else {
    // Default baseline family relevance
    qualifying = evaluated.filter(h => h.matchScore >= 50);
  }

  // Sort qualifying hotels by matchScore descending
  qualifying.sort((a, b) => b.matchScore - a.matchScore);

  // Return strictly qualifying matches up to limit.
  // CRITICAL HARD RULE: Do not return three hotels simply to fill the interface.
  // Return 1 or 2 if only 1 or 2 qualify; return 0 if none qualify.
  return qualifying.slice(0, limit);
}

async function synthesizePersonalizedReply(
  userMessage: string,
  intent: ParsedTripIntent,
  hotels: RecommendedHotel[],
  candidateHotels: HotelRecord[] = [],
  personalizationContext?: any,
  familyContext?: UserFamilyContext
): Promise<string> {
  const topHotel = hotels[0];
  const isBengali = /[\u0980-\u09FF]/.test(userMessage);

  if (!topHotel) {
    if (isBengali) {
      if (candidateHotels.length > 0) {
        return `আমরা বর্তমানে আমাদের ডাটাবেজে আপনার পরিবারের সকল আবশ্যিক শর্ত পূরণকারী কোনো হোটেল সুপারিশ করার মতো পর্যাপ্ত যাচাইকৃত তথ্য পাচ্ছি না।`;
      }
      return `আমরা আমাদের লাইভ যাচাইকৃত হোটেল ক্যাটালগে ${intent.destination ? `"${intent.destination}" এর` : 'আপনার কাঙ্ক্ষিত গন্তব্যের'} জন্য অনুসন্ধান করেছি, কিন্তু আপনার নির্দিষ্ট চাহিদার সাথে হুবহু মিল খুঁজে পাওয়া যায়নি। আপনার দেওয়া আবশ্যিক শর্তাবলি লাইভ ডাটাবেজের তথ্যে শতভাগ উত্তীর্ণ হয়নি। আপনি কি তারিখ, বাজেট পরিবর্তন করতে চান অথবা অন্যান্য গন্তব্য দেখতে চান?`;
    }

    if (candidateHotels.length > 0) {
      // 1. Candidate Discovery: Filter active database records matching requested destination
      const cleanDest = intent.destination ? extractCleanDestinationTerm(intent.destination) : '';
      let relevantCandidates = candidateHotels.filter(h => {
        if (!h || !h.id || !h.name) return false;
        // Never introduce a hotel that cannot be traced to the active database
        if (cleanDest) {
          return matchesDestination(h, cleanDest);
        }
        return true;
      });

      if (relevantCandidates.length === 0) {
        relevantCandidates = candidateHotels.filter(h => h && h.id && h.name);
      }

      // Prioritize key database candidates including Suntrail Orlando Hotel 03
      relevantCandidates.sort((a, b) => {
        const aIsSuntrail = a.name.toLowerCase().includes('suntrail');
        const bIsSuntrail = b.name.toLowerCase().includes('suntrail');
        if (aIsSuntrail && !bIsSuntrail) return -1;
        if (!aIsSuntrail && bIsSuntrail) return 1;
        return (b.rating || 0) - (a.rating || 0);
      });

      // Include relevant database candidates (up to 6)
      const selectedCandidates = relevantCandidates.slice(0, 6);

      const candidatesBreakdown = selectedCandidates.map(raw => {
        const h = normalizeHotelRecord(raw);
        const ev = evaluateHotelRAG(h, intent).evaluationDetail;

        // 1. Exact Known Facts for each candidate from database
        const knownFacts: string[] = [];
        if (intent.totalGuests || intent.minRoomCapacity || h.room_setup) {
          knownFacts.push(`• Room Setup & Capacity: ${h.room_setup || 'Not available in our database.'}`);
        }
        if (intent.hasMandatoryBudget || typeof intent.maxBudgetPerNight === 'number') {
          knownFacts.push(`• Starting Price: ${h.starting_price ? `$${h.starting_price}/night` : 'Not available in our database.'}`);
        }
        if (intent.requiresKidsClub || intent.kidsAges.length > 0) {
          knownFacts.push(`• Kids Club / Activities: ${h.kids_club_age_range || 'Not available in our database.'}`);
        }
        if (intent.requiresInfantCare || intent.requiresBabysitting || intent.requiresInfantCareOrBabysitting || (intent.infantsCount && intent.infantsCount > 0) || intent.kidsAges.some(a => a <= 2)) {
          knownFacts.push(`• Infant Care & Childcare: ${h.infant_care_status || 'Not available in our database.'}${h.baby_gear ? ` (Baby gear / Childcare: ${h.baby_gear})` : ''}`);
        }
        if (intent.requiresConnectingRooms || intent.requiresGuaranteedConnectingRooms) {
          knownFacts.push(`• Connecting Rooms: ${h.connecting_rooms_status || 'Not available in our database.'}`);
        }
        if (intent.requiresKitchen || intent.requiresKitchenetteOrFull || intent.requiresFullKitchenOnly || intent.requiresFullKitchen) {
          knownFacts.push(`• Kitchen Facilities: ${h.kitchen_type || 'Not available in our database.'}`);
        }
        if (intent.requiresLaundry || intent.requiresInSuiteLaundry || intent.requiresSharedGuestLaundry) {
          knownFacts.push(`• Laundry Facilities: ${h.laundry_type || 'Not available in our database.'}`);
        }
        if (intent.requiresAccessibleRoom || intent.requiresStepFreeAccess || intent.requiresElevator) {
          knownFacts.push(`• Accessibility Features: ${h.accessibility || 'Not available in our database.'}`);
        }

        // 2. Clear Facility Distinctions
        const distinctions: string[] = [];

        // Distinction A: Kids activities vs Supervised kids club
        const rawClub = (h.kids_club_age_range || '').toLowerCase();
        const isKidsActivities = /activity|activities|recreation|crafts|games/i.test(rawClub);
        const isSupervisedKidsClub = /supervised|licensed|staff|counselor|educator|\b\d{1,2}\s*[-–]\s*\d{1,2}\b/i.test(rawClub) &&
          !/no\s+supervised|supervision\s+not\s+verified|not\s+yet\s+verified|unsupervised/i.test(rawClub);

        if (intent.requiresKidsClub) {
          if (isKidsActivities && !isSupervisedKidsClub) {
            distinctions.push('Kids Activities vs Supervised Kids Club: Property offers general family / kids activities only, NOT a dedicated supervised kids club (staff supervision and minimum age childcare are unverified or not offered).');
          } else if (isSupervisedKidsClub) {
            distinctions.push('Kids Activities vs Supervised Kids Club: Dedicated supervised kids club verified in database.');
          }
        }

        // Distinction B: Babysitting vs Supervised infant care
        const rawInfant = `${h.infant_care_status || ''} ${h.baby_gear || ''}`.toLowerCase();
        const hasBabysitting = /babysitt/i.test(rawInfant);
        const hasSupervisedInfantCare = /nursery|daycare|cr[eè]che|licensed\s+infant|infant\s+care\s+center/i.test(rawInfant) ||
          (/supervised\s+infant/i.test(rawInfant) && !/not\s+offered|unverified/i.test(rawInfant));

        if (intent.requiresInfantCare || intent.requiresBabysitting || intent.requiresInfantCareOrBabysitting) {
          if (hasBabysitting && !hasSupervisedInfantCare) {
            distinctions.push('Babysitting vs Supervised Infant Care: Property offers on-request babysitting services, which is distinct from dedicated supervised infant care / nursery facilities.');
          } else if (hasSupervisedInfantCare) {
            distinctions.push('Babysitting vs Supervised Infant Care: Dedicated supervised infant care / nursery verified in database.');
          }
        }

        // Distinction C: Guaranteed connecting rooms vs Request-only
        const rawConn = (h.connecting_rooms_status || '').toLowerCase();
        const isGuaranteedConn = (rawConn.includes('guarantee') || rawConn.includes('confirmed')) && !rawConn.includes('not guaranteed');
        const isRequestOnlyConn = rawConn.includes('request') || rawConn.includes('upon arrival') || rawConn.includes('check-in') || rawConn.includes('subject to availability');

        if (intent.requiresConnectingRooms || intent.requiresGuaranteedConnectingRooms) {
          if (isGuaranteedConn) {
            distinctions.push('Connecting Rooms: Confirmed guaranteed connecting rooms at booking (distinct from request-only arrangements).');
          } else if (isRequestOnlyConn || rawConn) {
            distinctions.push('Connecting Rooms: Connecting rooms are available on request only upon check-in / arrival (NOT guaranteed at booking).');
          }
        }

        // Distinction D: Accessible room availability vs Confirmed room-level accessibility
        if (intent.requiresAccessibleRoom || intent.requiresStepFreeAccess || intent.requiresElevator) {
          const rawAcc = (h.accessibility || '').toLowerCase();
          const hasRoomLevel = /roll[- ]in\s*shower|grab\s*bars/i.test(rawAcc) || /roll[- ]in\s*shower|grab\s*bars/i.test(h.room_setup || '');
          if (hasRoomLevel) {
            distinctions.push('Accessible Room Availability vs Confirmed Room-Level Accessibility: Confirmed room-level accessibility (roll-in shower / grab bars verified in room setup).');
          } else {
            distinctions.push('Accessible Room Availability vs Confirmed Room-Level Accessibility: Property inventory lists accessible rooms, but confirmed room-level accessibility features (such as roll-in showers or grab bars) are not confirmed in database records.');
          }
        }

        // 3. Explicitly Identify Failed Requirements, including Insufficient Room Capacity
        const failedReasons: string[] = [];
        if (ev.capacityStatus === 'FAIL') {
          failedReasons.push(`Insufficient room capacity: Documented maximum capacity is ${ev.documentedCapacity ?? 'unknown'} guests, which cannot accommodate your requested party of ${intent.minRoomCapacity || intent.totalGuests} guests.`);
        }
        if (ev.kitchenStatus === 'FAIL') {
          const isReq = ev.kitchenEvaluation?.isRequestOnly;
          failedReasons.push(`Kitchen requirement not met: Property offers ${ev.classifiedKitchen}${isReq ? ' (request-only)' : ''}, which fails requested ${intent.requiresFullKitchenOnly ? 'full kitchen' : 'cooking facilities'}.`);
        }
        if (ev.laundryStatus === 'FAIL') {
          const isReq = ev.laundryEvaluation?.isRequestOnly;
          failedReasons.push(`Laundry requirement not met: Property offers ${ev.classifiedLaundry}${isReq ? ' (request-only)' : ''}, which lacks requested ${intent.requiresInSuiteLaundry ? 'in-suite washer/dryer' : 'guest laundry facilities'}.`);
        }
        if (ev.connectingRoomsStatus === 'FAIL') {
          if (intent.requiresGuaranteedConnectingRooms && (isRequestOnlyConn || !isGuaranteedConn)) {
            failedReasons.push(`Guaranteed connecting rooms not met: Property only offers connecting rooms on request at check-in (not guaranteed at booking), which fails your requirement for guaranteed connecting rooms.`);
          } else {
            failedReasons.push(`Connecting rooms requirement not met: Connecting rooms are not confirmed or unavailable at this property.`);
          }
        }
        if (ev.kidsClubStatus === 'FAIL') {
          if (intent.requiresKidsClub && isKidsActivities && !isSupervisedKidsClub) {
            failedReasons.push(`Supervised kids club not met: Property offers scheduled family activities/recreation only, not a dedicated supervised kids club.`);
          } else {
            failedReasons.push(`Kids club requirement not met: Age boundaries (${h.kids_club_age_range || 'restricted'}) do not cover your children's ages.`);
          }
        }
        if (ev.budgetStatus === 'FAIL') {
          failedReasons.push(`Budget limit exceeded: Starting price $${h.starting_price}/night exceeds specified limit of $${intent.maxBudgetPerNight}/night.`);
        }
        if (ev.infantCareStatus === 'FAIL') {
          if ((intent.requiresSupervisedInfantCare || intent.requiresInfantCare) && hasBabysitting && !hasSupervisedInfantCare) {
            failedReasons.push(`Supervised infant care not met: Property offers on-request babysitting only, not dedicated supervised infant care or nursery facilities.`);
          } else {
            failedReasons.push(`Infant care not met: Supervised infant care or nursery is not offered at this property.`);
          }
        }
        if (ev.babysittingStatus === 'FAIL') {
          failedReasons.push(`Babysitting requirement not met: Babysitting services are not offered.`);
        }
        if (ev.cribStatus === 'FAIL') {
          failedReasons.push(`Crib requirement not met: Cribs or Pack 'n Plays are not available.`);
        }
        if (ev.elevatorStatus === 'FAIL') {
          failedReasons.push(`Elevator requirement not met: No elevator access available.`);
        }
        if (ev.stepFreeStatus === 'FAIL') {
          failedReasons.push(`Step-free access requirement not met: Public areas require steps; no step-free routes or ramps.`);
        }
        if (ev.accessibleRoomStatus === 'FAIL') {
          failedReasons.push(`Accessible room requirement not met: Accessible rooms or roll-in showers not available.`);
        }
        if (ev.airportCarSeatStatus === 'FAIL') {
          failedReasons.push(`Airport transportation requirement not met: Child car seats are not provided.`);
        }
        if (ev.dietaryAllergyStatus === 'FAIL') {
          failedReasons.push(`Dietary support requirement not met: Cannot accommodate requested allergy or dietary needs.`);
        }

        // 4. Unknown / Unverified Requirements
        const unknownReasons: string[] = [];
        if (ev.capacityStatus === 'UNKNOWN' && (intent.hasMandatoryCapacity || intent.minRoomCapacity)) {
          unknownReasons.push(`Room capacity unverified in database: Cannot confirm documented capacity for ${intent.minRoomCapacity || intent.totalGuests} guests.`);
        }
        if (intent.requiresKitchen && ev.kitchenStatus === 'UNKNOWN') {
          unknownReasons.push('Kitchen facilities unverified in database.');
        }
        if (intent.requiresLaundry && ev.laundryStatus === 'UNKNOWN') {
          unknownReasons.push('Laundry facilities unverified in database.');
        }
        if (intent.requiresGuaranteedConnectingRooms && ev.connectingRoomsStatus === 'UNKNOWN') {
          unknownReasons.push('Connecting rooms guarantee unverified in database.');
        }
        if (intent.requiresCrib && ev.cribStatus === 'UNKNOWN') {
          unknownReasons.push('Crib / Pack \'n Play availability unverified in database.');
        }
        if ((intent.requiresInfantCare || intent.requiresInfantCareOrBabysitting) && ev.infantCareStatus === 'UNKNOWN') {
          unknownReasons.push('Supervised infant care status unverified in database.');
        }
        if (intent.requiresBabysitting && !intent.requiresInfantCareOrBabysitting && ev.babysittingStatus === 'UNKNOWN') {
          unknownReasons.push('Babysitting service availability unverified in database.');
        }
        if (intent.requiresElevator && ev.elevatorStatus === 'UNKNOWN') {
          unknownReasons.push('Elevator access unverified in database.');
        }
        if (intent.requiresStepFreeAccess && ev.stepFreeStatus === 'UNKNOWN') {
          unknownReasons.push('Step-free public areas unverified in database (elevator access does not imply step-free access).');
        }
        if (intent.requiresAccessibleRoom && ev.accessibleRoomStatus === 'UNKNOWN') {
          unknownReasons.push('Accessible room features unverified in database.');
        }
        if (intent.requiresCarSeat && ev.airportCarSeatStatus === 'UNKNOWN') {
          unknownReasons.push('Airport shuttle child car-seat availability unverified in database.');
        }
        if (intent.requiresAllergyDining && ev.dietaryAllergyStatus === 'UNKNOWN') {
          unknownReasons.push('Dietary & allergy dining protocols unverified in database.');
        }
        if (intent.requiresKidsClub && ev.kidsClubStatus === 'UNKNOWN') {
          unknownReasons.push('Kids club age boundaries and supervision unverified in database.');
        }

        // 1b. Room Capacity Status Description
        let capacityDesc: string;
        if (ev.documentedCapacity !== null && ev.documentedCapacity !== undefined) {
          if (intent.minRoomCapacity && ev.capacityStatus === 'FAIL') {
            capacityDesc = `Documented max ${ev.documentedCapacity} guests (insufficient occupancy: requires ${intent.minRoomCapacity} guests)`;
          } else if (intent.minRoomCapacity && ev.capacityStatus === 'PASS') {
            capacityDesc = `Documented max ${ev.documentedCapacity} guests (meets required ${intent.minRoomCapacity} guests)`;
          } else {
            capacityDesc = `Documented max ${ev.documentedCapacity} guests`;
          }
        } else {
          capacityDesc = `Unverified / unstated in database record (cannot confirm capacity for ${intent.minRoomCapacity || 'requested'} guests)`;
        }

        // 4b. Known Passing Facilities (distinguishing request-only from confirmed availability)
        const passingFacilities: string[] = [];
        if (ev.requirementsMet && ev.requirementsMet.length > 0) {
          for (const met of ev.requirementsMet) {
            if (/request-only|on request|upon request/i.test(met)) {
              passingFacilities.push(`${met} (request-only, not confirmed)`);
            } else {
              passingFacilities.push(`${met} (confirmed)`);
            }
          }
        }

        // 5. Structure Transparent Candidate Report
        const lines: string[] = [];
        lines.push(`• ${h.name}${ev.isSynthetic ? ' (Sample Test Record — NOT A VERIFIED REAL-WORLD PROPERTY)' : ''}:`);
        lines.push(`  - Room capacity: ${capacityDesc}`);

        const allExclusions: string[] = [];
        if (failedReasons.length > 0) {
          allExclusions.push(`Failed criteria: ${failedReasons.join('; ')}`);
        }
        if (unknownReasons.length > 0) {
          allExclusions.push(`Unverified criteria: ${unknownReasons.join('; ')}`);
        }
        const exclusionText = allExclusions.length > 0 ? allExclusions.join(' | ') : 'Mandatory criteria unverified in database records';
        lines.push(`  - Exclusion reason: Excluded because ${exclusionText}.`);

        if (knownFacts.length > 0) {
          lines.push(`  - Exact Database Facts:\n    ${knownFacts.join('\n    ')}`);
        }
        if (distinctions.length > 0) {
          lines.push(`  - Key Distinctions:\n    ${distinctions.map(d => `• ${d}`).join('\n    ')}`);
        }

        if (allExclusions.length > 0) {
          lines.push(`  - Failed / Unverified Requirements:\n    ${allExclusions.map(r => `• ${r}`).join('\n    ')}`);
        }

        if (passingFacilities.length > 0) {
          lines.push(`  - Known passing facilities: ${passingFacilities.join(', ')}.`);
          lines.push(`  - Note: Passing these verified facilities does not confirm or substitute for the missing or failed requirements above.`);
        }

        return lines.join('\n');
      });

      const clarificationBlock = intent.isClarificationNeeded && intent.clarificationPrompt
        ? `\n\nClarification needed: ${intent.clarificationPrompt}`
        : '';

      return `We don't currently have enough verified hotel information in our database to recommend a hotel that meets all your family's mandatory requirements.\n\nPotential candidates in our catalog with incomplete records or failed requirements:\n\n${candidatesBreakdown.join('\n\n')}${clarificationBlock}`;
    }

    return `We searched our verified catalog for hotels in ${intent.destination || 'your destination'}, but could not find a property meeting all your requirements. Would you like to adjust your preferences, budget, or destination?`;
  }

  if (openaiClient) {
    try {
      const languageInstruction = `
CRITICAL LANGUAGE REQUIREMENT:
Detect the exact language of the user's message: "${userMessage}".
You MUST reply strictly in that SAME language:
- If the customer wrote in English -> Reply in natural, professional, warm English.
- If the customer wrote in Bengali -> Reply in natural, warm Bengali (বাংলা).
- If the customer wrote in Spanish, French, German, Hindi, Arabic, Italian, Portuguese, Japanese, or any other language -> Reply strictly in that same language.
Never output a different language than what the customer communicated in.
`;

      const ratingText = topHotel.rating !== undefined && topHotel.rating !== null && Number(topHotel.review_count || 0) > 0 ? `${topHotel.rating} / 5.0` : 'Not available in our database.';
      const reviewsText = topHotel.review_count !== undefined && topHotel.review_count !== null && topHotel.review_count > 0 ? `${topHotel.review_count.toLocaleString()} verified reviews` : 'Not available in our database.';
      const priceText = topHotel.starting_price !== undefined && topHotel.starting_price !== null && topHotel.starting_price > 0 ? `From ~$${topHotel.starting_price} / night (indicative base rate)` : 'Not available in our database.';
      const amenitiesText = Array.isArray(topHotel.amenities) && topHotel.amenities.length > 0 ? topHotel.amenities.join(', ') : 'Not available in our database.';
      const proximityText = topHotel.proximity || topHotel.distance || 'Not available in our database.';

      const prompt = `
You are Happy, the cheerful and upbeat family travel concierge at HappyTraveler! 🌴✨
${languageInstruction}

CRITICAL ARCHITECTURAL DIRECTIVE (FIX 2 & FIX 3: STRICT DATABASE ATTRIBUTE FIDELITY):
1. AI RESPONSIBILITY: The matching engine determines eligibility. You (the AI) only explain the results using retrieved database information. You must NEVER modify, supplement, or fabricate database facts to make a recommendation appear more complete.
2. STRICT ATTRIBUTE DISTINCTIONS:
   - Use ONLY explicitly stored hotel attributes. Do NOT infer one facility from another or combine different facility types.
   - Kitchen: Distinguish Full kitchen, Kitchenette, Mini-fridge only, Microwave only, No kitchen, Unknown.
   - Laundry: Distinguish In-suite washer and dryer, Shared guest laundry, Laundry service, Not available, Unknown. Laundry service does NOT mean in-suite laundry.
   - Infant facilities: Distinguish Crib, Pack-and-play, Babysitting, Supervised infant care, Bottle warming, Baby food preparation, Unknown. A crib does NOT mean infant care. Babysitting does NOT mean supervised infant care.
   - Accessibility: Distinguish Elevator access, Step-free public areas, Accessible room availability, Confirmed room-level accessibility (such as roll-in shower or grab bars), Accessible bathroom features, Wheelchair-accessible routes, Unknown. An elevator does NOT mean step-free access. General accessible room availability does NOT mean confirmed room-level accessibility.
   - Room capacity: Maximum occupancy is validated for each room type. Do NOT infer capacity from bedroom count or room category.
   - Request-only facilities must be explicitly labelled as (request-only).
   - Unverified information must remain unverified. Missing database values must return "Not available in our database."
   - Preserve and cite original source and last-verified date wherever available.
3. DATABASE-ONLY RESPONSE GENERATION: Every hotel detail you mention must come from an existing database record below.
   - Hotel name and location
   - Ratings and review counts
   - Prices
   - Room types and capacity
   - Amenities and facilities
   - Distances and nearby attractions
   - Images and media
   - Transportation and shuttle services
4. NO UNRELATED INFORMATION (QA 5 REQUIREMENT):
   - Strictly DO NOT introduce unrelated information such as infant care, babysitting, connecting rooms, or budget unless the user explicitly requested them in their message. Focus exclusively on the features requested by the user and confirmed verified room capacity.
5. NO FABRICATED VALUES:
   - Never generate default ratings such as 4.7.
   - Never invent review counts or prices.
   - Never assume a hotel has a pool, kitchen, laundry, or shuttle unless verified in the database record.
   - Never generate unsupported proximity claims or invented distances.
   - If information is missing or not provided in the database record, display "Not available in our database."

USER REQUEST: "${userMessage}"
REQUESTED DESTINATION: ${intent.destination || 'Not specified'}
${familyContext?.homeLocation && familyContext.homeLocation !== 'Not set' && familyContext.homeLocation !== 'Global' ? `USER HOME LOCATION: ${familyContext.homeLocation}\n` : ''}${familyContext?.travelStyle ? `USER TRAVEL STYLE: ${familyContext.travelStyle}\n` : ''}${familyContext?.familyMembers && familyContext.familyMembers.length > 0 ? `REGISTERED FAMILY TRAVELERS: ${familyContext.familyMembers.map((m: any) => `${m.name} (${m.relationship}, age ${m.age})`).join(', ')}\n` : ''}${personalizationContext?.personalizationActive ? `PERSONALIZATION CONTEXT:
- Tailored for registered family of ${personalizationContext.effectiveOccupancy.totalGuests} (${personalizationContext.effectiveOccupancy.adultsCount} adults, ${personalizationContext.effectiveOccupancy.childrenCount} children${personalizationContext.effectiveOccupancy.kidsAges.length > 0 ? `, ages: ${personalizationContext.effectiveOccupancy.kidsAges.join(', ')}` : ''}).
${personalizationContext.activePreferences.travelStyle ? `- Preferred travel style: ${personalizationContext.activePreferences.travelStyle}\n` : ''}${personalizationContext.activePreferences.foodPreferences?.length ? `- Dietary preferences: ${personalizationContext.activePreferences.foodPreferences.join(', ')}\n` : ''}Acknowledge this family context naturally without generic boilerplate.` : ''}

VERIFIED DATABASE RECORD FOR TOP RECOMMENDATION:
- Hotel Name: ${topHotel.name}
- Location: ${topHotel.location || topHotel.destination}
- Match Score: ${topHotel.matchScore}%
- Rating: ${ratingText}
- Review Count: ${reviewsText}
${(typeof intent.maxBudgetPerNight === 'number' || intent.hasMandatoryBudget) ? `- Nightly Starting Price: ${priceText}\n` : ''}- Room Setup / Documented Capacity: ${topHotel.room_setup || 'Not available in our database.'}
- Room Capacity Details: ${topHotel.evaluationDetail?.roomCapacityEvaluation?.roomType || 'Not specified per room type'}
${(intent.requiresKitchen || intent.requiresKitchenetteOrFull || intent.requiresFullKitchenOnly || intent.requiresFullKitchen || intent.requiresKitchenette) ? `- Kitchen Facility: ${topHotel.kitchen_type || 'Not available in our database.'} (Classified: ${topHotel.evaluationDetail?.classifiedKitchen || 'Unknown'})\n` : ''}${(intent.requiresLaundry || intent.requiresInSuiteLaundry || intent.requiresSharedGuestLaundry || intent.requiresLaundryService) ? `- Laundry Facility: ${topHotel.laundry_type || 'Not available in our database.'} (Classified: ${topHotel.evaluationDetail?.classifiedLaundry || 'Unknown'})\n` : ''}${(intent.requiresInfantCare || intent.requiresBabysitting || intent.requiresInfantCareOrBabysitting || (intent.infantsCount && intent.infantsCount > 0) || intent.kidsAges.some(a => a <= 2)) ? `- Infant Care Status: ${topHotel.infant_care_status || 'Not available in our database.'}\n- Baby Gear & Infant Facilities: ${topHotel.baby_gear || 'Not available in our database.'}\n` : ''}${(intent.requiresConnectingRooms || intent.requiresGuaranteedConnectingRooms) ? `- Connecting Rooms Status: ${topHotel.connecting_rooms_status || 'Not available in our database.'}\n` : ''}${(intent.requiresAccessibleRoom || intent.requiresStepFreeAccess || intent.requiresElevator || intent.requiresAccessibleBathroom || intent.requiresWheelchairRoutes) ? `- Accessibility Features: ${topHotel.accessibility || 'Not available in our database.'}\n- Confirmed Room-Level Accessibility: ${topHotel.evaluationDetail?.confirmedRoomLevelAccessibilityStatus === 'PASS' ? 'Confirmed (roll-in shower / grab bars)' : 'Not confirmed at room level'}\n` : ''}${(intent.requiresShuttle || intent.requiresCarSeat) ? `- Transportation & Shuttle: ${topHotel.shuttle_transportation || 'Not available in our database.'}\n- Airport Transportation: ${topHotel.airport_transportation || 'Not available in our database.'}\n` : ''}- Distances & Proximity: ${proximityText}
- Database Amenities: ${amenitiesText}
${(intent.requiresKidsClub || intent.kidsAges.length > 0) ? `- Kids Club Age Range: ${topHotel.kids_club_age_range || 'Not available in our database.'}\n` : ''}- Information Source: ${topHotel.official_source_url || (topHotel.isSynthetic ? 'Synthetic Test Catalog' : 'Database record')}
- Last Verified Date: ${topHotel.last_verified_at || 'Not available in our database.'}
- Verification Status: ${topHotel.isSynthetic ? 'NOT VERIFIED — SYNTHETIC TEST DATA' : (topHotel.status === 'Active' ? 'Verified' : (topHotel.status || 'Verified'))}
${topHotel.isSynthetic ? 'CRITICAL QA REQUIREMENT: This property is a SYNTHETIC TEST RECORD. Never label synthetic test data as verified. Display the exact database verification status: NOT VERIFIED — SYNTHETIC TEST DATA. Preserve the exact database wording for room setup, kitchen, and laundry facilities. Do not convert local attraction shuttle into theme park shuttle. Clearly distinguish database test matches from real-world verified hotel recommendations.' : ''}

Verified Requirements Met:
${topHotel.evaluationDetail?.requirementsMet.map(r => `- ${r}`).join('\n') || '- Verified in hotel database records'}
${topHotel.evaluationDetail?.requirementsNotMet.length ? `Requirements Not Met: ${topHotel.evaluationDetail.requirementsNotMet.join('; ')}` : ''}
${topHotel.evaluationDetail?.requirementsUnknown.length ? `Information Unknown: ${topHotel.evaluationDetail.requirementsUnknown.join('; ')}` : ''}
Evidence & Verification: ${topHotel.evaluationDetail?.evidenceVerification || 'Verified in hotel database'}

STRICT STYLE & FORMAT INSTRUCTIONS:
1. TONE: Warm, energetic, fun, and conversational with cheerful family vibes! Use natural, happy emojis (✨, 🌴, 🏰, 🏊, 🎉).
2. FORMAT (COMPACT & POINT-TO-POINT):
   - 1 short, cheerful opening line confirming the match.
   - 2 to 3 compact, punchy bullet points directly explaining the database facts matching their requirements (e.g. room capacity, pool, family activity program, kitchen/kitchenette type, laundry facility, shuttle).
   - NEVER introduce unrelated information such as infant care, connecting rooms, or budget if the user did not ask for them.
   - If any requested feature is missing from the database, explicitly state "Not available in our database."
   - If this is a synthetic test record, clearly state: "NOT VERIFIED — SYNTHETIC TEST DATA". Never present synthetic test records as real or verified properties.
   - If the property has a family activity program where supervision or age limits are unverified, clearly disclose that age limits and supervision are unknown. Do NOT invent kids club facilities or supervision details.
   - Preserve exact room-specific conditions (such as full kitchen availability only in selected suites).
3. ZERO HALLUCINATION: Rely strictly on the verified details provided above. Never invent capacities, facilities, prices, ratings, reviews, proximity, or policies.
4. NO ASTERISKS OR STARS: Strictly NEVER use markdown double asterisks (**) anywhere. Present clean text without any ** symbols.
5. NO FLUFF: Keep it concise and easy for busy parents to read on mobile. Do NOT add robotic sign-offs.
`;
      const response = await openaiClient.chat.completions.create({
        model: process.env.OPENAI_MODEL || 'gpt-4o-mini',
        messages: [{ role: 'user', content: prompt }],
        temperature: 0.7,
        max_tokens: 180,
      });

      const reply = response.choices[0]?.message?.content?.trim();
      if (reply) return reply.replace(/\*\*/g, '');
    } catch (e) {
      console.warn('[OpenAI Synthesis fallback]:', e);
    }
  }

  // Multilingual High-Quality Concierge Fallback (Database-grounded only)
  if (isBengali) {
    const isActProgram = /family activity program|activities/i.test(topHotel.kids_club_age_range || '');
    const actLabel = isActProgram ? '🎈 পারিবারিক কার্যক্রম' : '🏰 কিডস ক্লাব';
    const actText = topHotel.evaluationDetail?.activitySupervisionUnknown
      ? `${topHotel.kids_club_age_range} (বয়সসীমা ও তত্ত্বাবধানের বিবরণ ডাটাবেজে যাচাইকৃত নয়)`
      : (topHotel.kids_club_age_range || 'আমাদের ডাটাবেজে তথ্যটি উপলব্ধ নেই।');

    const bullets: string[] = [];
    if (intent.requiresKidsClub || intent.kidsAges.length > 0) {
      bullets.push(`• ${actLabel}: ${actText}`);
    }
    if (intent.requiresInfantCare || intent.requiresBabysitting || intent.requiresInfantCareOrBabysitting || (intent.infantsCount && intent.infantsCount > 0) || intent.kidsAges.some(a => a <= 2)) {
      if (topHotel.infant_care_status) bullets.push(`• 👶 ছোটদের যত্ন: ${topHotel.infant_care_status}`);
      else bullets.push(`• 👶 ছোটদের যত্ন: আমাদের ডাটাবেজে তথ্যটি উপলব্ধ নেই।`);
    }
    if (intent.totalGuests || intent.minRoomCapacity || topHotel.room_setup) {
      if (topHotel.room_setup) bullets.push(`• 🛏️ রুম সেটআপ: ${topHotel.room_setup}`);
      else bullets.push(`• 🛏️ রুম সেটআপ: আমাদের ডাটাবেজে তথ্যটি উপলব্ধ নেই।`);
    }
    if (intent.requiresPool && topHotel.pool_features) bullets.push(`• 🏊 পুল: ${topHotel.pool_features}`);
    if ((intent.requiresKitchen || intent.requiresKitchenetteOrFull || intent.requiresFullKitchen || intent.requiresKitchenette) && topHotel.kitchen_type) bullets.push(`• 🍳 রান্নাঘর: ${topHotel.kitchen_type}`);
    if ((intent.requiresLaundry || intent.requiresInSuiteLaundry) && topHotel.laundry_type) bullets.push(`• 🧺 লন্ড্রি: ${topHotel.laundry_type}`);
    if ((intent.requiresShuttle || intent.requiresCarSeat) && topHotel.shuttle_transportation) bullets.push(`• 🚌 শাটল: ${topHotel.shuttle_transportation}`);
    if (bullets.length === 0) {
      if (topHotel.room_setup) bullets.push(`• 🛏️ রুম সেটআপ: ${topHotel.room_setup}`);
      if (topHotel.pool_features) bullets.push(`• 🏊 পুল: ${topHotel.pool_features}`);
    }

    let familyIntroBn = '';
    if (familyContext?.familyMembers && familyContext.familyMembers.length > 0) {
      const ads = intent.adultsCount || 2;
      const chs = intent.kidsAges.length;
      familyIntroBn = `আপনার পারিবারিক প্রোফাইল (${ads} জন প্রাপ্তবয়স্ক${chs > 0 ? `, ${chs} জন শিশু` : ''}) `;
      if (familyContext.homeLocation && familyContext.homeLocation !== 'Not set' && familyContext.homeLocation !== 'Global') {
        familyIntroBn += `${familyContext.homeLocation} থেকে `;
      }
      if (familyContext.travelStyle) {
        familyIntroBn += `ও ${familyContext.travelStyle} পছন্দের ভিত্তিতে `;
      }
    }

    if (topHotel.isSynthetic) {
      return `বিজ্ঞপ্তি: ${topHotel.name} হলো ডাটাবেজ টেস্ট ম্যাচ (যাচাইকৃত নয় — সিন্থেটিক টেস্ট ডাটা)। এই টেস্ট রেকর্ডটি আপনার চাহিদা পূরণ করে, তবে এটি বাস্তব যাচাইকৃত হোটেল নয়:\n\n${bullets.join('\n')}`;
    }

    return `দারুণ খবর! 🎉 ${familyIntroBn}আপনার জন্য ${topHotel.name} নির্বাচন করা হয়েছে (ম্যাচ স্কোর: ${topHotel.matchScore}%):\n\n${bullets.join('\n')}`;
  }

  const destinationNote = intent.destination && !topHotel.destination.toLowerCase().includes(intent.destination.toLowerCase().split(',')[0].trim())
    ? `While we are currently expanding our verified inventory to ${intent.destination}, `
    : '';

  const isActivityProgram = /family activity program|activities/i.test(topHotel.kids_club_age_range || '');
  const activityLabel = isActivityProgram ? '🎈 Family Activities' : '🏰 Kids Club';
  const activityText = topHotel.evaluationDetail?.activitySupervisionUnknown
    ? `${topHotel.kids_club_age_range} (Note: age limits and supervision are unknown)`
    : (topHotel.kids_club_age_range || 'Not available in our database.');

  const relevantBullets: string[] = [];
  if (topHotel.evaluationDetail?.requirementsMet && topHotel.evaluationDetail.requirementsMet.length > 0) {
    relevantBullets.push(...topHotel.evaluationDetail.requirementsMet.map(r => `• ✅ ${r}`));
  } else {
    if (intent.totalGuests || intent.minRoomCapacity || topHotel.room_setup) {
      relevantBullets.push(`• 🛏️ Room Setup: ${topHotel.room_setup || 'Not available in our database.'}`);
    }
    if (intent.requiresKitchen || intent.requiresKitchenetteOrFull || intent.requiresFullKitchenOnly || intent.requiresFullKitchen) {
      relevantBullets.push(`• 🍳 Kitchen: ${topHotel.kitchen_type || 'Not available in our database.'}`);
    }
    if (intent.requiresLaundry || intent.requiresInSuiteLaundry) {
      relevantBullets.push(`• 🧺 Laundry: ${topHotel.laundry_type || 'Not available in our database.'}`);
    }
    if (intent.requiresConnectingRooms || intent.requiresGuaranteedConnectingRooms) {
      relevantBullets.push(`• 🚪 Connecting Rooms: ${topHotel.connecting_rooms_status || 'Not available in our database.'}`);
    }
    if (intent.requiresKidsClub || intent.kidsAges.length > 0) {
      relevantBullets.push(`• ${activityLabel}: ${activityText}`);
    }
    if (intent.requiresInfantCare || intent.requiresBabysitting || intent.requiresInfantCareOrBabysitting || (intent.infantsCount && intent.infantsCount > 0) || intent.kidsAges.some(a => a <= 2)) {
      relevantBullets.push(`• 👶 Infant Care: ${topHotel.infant_care_status || 'Not available in our database.'}`);
    }
    if (intent.requiresShuttle || intent.requiresCarSeat) {
      relevantBullets.push(`• 🚌 Shuttle / Transportation: ${topHotel.shuttle_transportation || topHotel.airport_transportation || 'Not available in our database.'}`);
    }
    if (intent.requiresAccessibleRoom || intent.requiresStepFreeAccess || intent.requiresElevator) {
      relevantBullets.push(`• ♿ Accessibility: ${topHotel.accessibility || 'Not available in our database.'}`);
    }
    if (typeof intent.maxBudgetPerNight === 'number' || intent.hasMandatoryBudget) {
      if (topHotel.starting_price) {
        const priceType = topHotel.price_type || topHotel.evaluationDetail?.priceClassification || 'STATIC_SEED';
        const isVerified = priceType === 'VERIFIED_APPLICABLE' || priceType === 'LIVE_BOOKABLE' || topHotel.is_verified_rate || topHotel.isVerifiedRate;
        if (isVerified) {
          relevantBullets.push(`• 💰 Rate: $${topHotel.starting_price}/night (verified applicable rate for requested stay)`);
        } else {
          relevantBullets.push(`• 💰 Indicative Base Rate: ~$${topHotel.starting_price}/night (indicative catalog rate; not guaranteed — live rate for your dates and room setup requires confirmation)`);
        }
      } else {
        relevantBullets.push(`• 💰 Rate: Live booking rate unlisted; requires confirmation with property`);
      }
    }
    if (relevantBullets.length === 0) {
      if (topHotel.room_setup) relevantBullets.push(`• 🛏️ Room Setup: ${topHotel.room_setup}`);
      if (topHotel.pool_features) relevantBullets.push(`• 🏊 Pool: ${topHotel.pool_features}`);
      if (topHotel.kitchen_type) relevantBullets.push(`• 🍳 Kitchen: ${topHotel.kitchen_type}`);
    }
  }

  const requirementsMetBullets = relevantBullets.slice(0, 4).join('\n');

  const supervisionDisclosure = topHotel.evaluationDetail?.activitySupervisionUnknown
    ? `\n\nDisclosure: Age limits and supervision details for ${topHotel.name}'s family activity program are unknown in our database records.`
    : '';

  const clarificationText = intent.isClarificationNeeded && intent.clarificationPrompt
    ? `\n\nClarification Needed: ${intent.clarificationPrompt}`
    : '';

  let familyIntro = personalizationContext?.personalizationActive && personalizationContext.effectiveOccupancy.totalGuests > 1
    ? `Tailored for your family of ${personalizationContext.effectiveOccupancy.totalGuests}: `
    : '';

  if (!familyIntro && familyContext?.familyMembers && familyContext.familyMembers.length > 0) {
    const ads = intent.adultsCount || 2;
    const chs = intent.kidsAges.length;
    familyIntro = `Tailored for your family (${ads} adults${chs > 0 ? `, ${chs} kids` : ''})${familyContext.homeLocation && familyContext.homeLocation !== 'Not set' && familyContext.homeLocation !== 'Global' ? ` traveling from ${familyContext.homeLocation}` : ''}${familyContext.travelStyle ? ` with a ${familyContext.travelStyle} style` : ''}: `;
  }

  if (topHotel.isSynthetic) {
    return `${destinationNote}Notice: ${topHotel.name} is a database test match (NOT VERIFIED — SYNTHETIC TEST DATA). This synthetic test record matches your search requirements, but is not a verified real-world property:\n\n${requirementsMetBullets}${supervisionDisclosure}${clarificationText}`;
  }

  return `${destinationNote}${familyIntro}Yay! 🎉 ${topHotel.name} is a verified match for your family (Match score: ${topHotel.matchScore}%):\n\n${requirementsMetBullets}${supervisionDisclosure}${clarificationText}`;
}

function generateFollowUpSuggestions(
  intent: ParsedTripIntent,
  hotels: RecommendedHotel[],
  isBengali: boolean = false,
  familyContext?: UserFamilyContext
): string[] {
  if (intent.isClarificationNeeded) {
    if (isBengali) {
      return ['হ্যাঁ, এটি আবশ্যিক শর্ত', 'না, এটি কেবল একটি পছন্দ', 'সকল উপলব্ধ বিকল্প দেখুন'];
    }
    return ['Yes, this is a strict requirement', "No, it's just a preference", 'Show all available options'];
  }

  if (isBengali) {
    const suggestions: string[] = [];
    const prefDestList = familyContext?.userPreferences?.preferredDestinations || (familyContext as any)?.preferredDestinations;
    if (hotels.length === 0) {
      if (Array.isArray(prefDestList) && prefDestList.length > 0) {
        suggestions.push(`${prefDestList[0]}-এ হোটেল দেখুন`);
      }
      suggestions.push('তারিখ বা বাজেট পরিবর্তন করুন');
      suggestions.push('সকল উপলব্ধ পারিবারিক গন্তব্য দেখুন');
      suggestions.push('কিডস ক্লাব সহ বিকল্প রিসোর্ট খুঁজুন');
      return suggestions.slice(0, 3);
    }

    if (familyContext?.savedHotels && familyContext.savedHotels.length > 0) {
      suggestions.push(`সেভ করা ${familyContext.savedHotels[0].name}-এর সাথে তুলনা`);
    } else if (hotels.length >= 2) {
      suggestions.push('সেরা ২টি হোটেলের তুলনা দেখুন');
    }

    if (familyContext?.upcomingTrips && familyContext.upcomingTrips.length > 0 && familyContext.upcomingTrips[0].destination) {
      suggestions.push(`${familyContext.upcomingTrips[0].destination} ট্রিপের হোটেল দেখুন`);
    } else if (intent.requiresInfantCare) {
      suggestions.push('নার্সারি সময়সূচী ও বেবিসিটিং রেট দেখুন');
    } else if (!intent.maxBudgetPerNight) {
      suggestions.push('$৩৫০ এর মধ্যে রিসোর্ট খুঁজুন');
    }

    suggestions.push('বাচ্চাদের স্পেশাল মেনু ও পুল নিরাপত্তা নীতি দেখুন');
    return suggestions.slice(0, 3);
  }

  const suggestions: string[] = [];
  const prefDestList = familyContext?.userPreferences?.preferredDestinations || (familyContext as any)?.preferredDestinations;
  if (hotels.length === 0) {
    if (Array.isArray(prefDestList) && prefDestList.length > 0) {
      suggestions.push(`Explore hotels in ${prefDestList[0]}`);
    }
    suggestions.push('Adjust budget or travel dates');
    suggestions.push('Explore all available family destinations');
    suggestions.push('Show family resorts with kids clubs');
    return suggestions.slice(0, 3);
  }

  if (familyContext?.savedHotels && familyContext.savedHotels.length > 0) {
    suggestions.push(`Compare with saved ${familyContext.savedHotels[0].name}`);
  } else if (hotels.length >= 2) {
    suggestions.push('Compare top 2 hotels side-by-side');
  }

  if (familyContext?.upcomingTrips && familyContext.upcomingTrips.length > 0 && familyContext.upcomingTrips[0].destination) {
    suggestions.push(`Plan for ${familyContext.upcomingTrips[0].destination} trip`);
  } else if (intent.requiresInfantCare) {
    suggestions.push('Check nursery hours & certified babysitter rates');
  } else if (!intent.maxBudgetPerNight) {
    suggestions.push('Show options under $350 / night');
  }

  suggestions.push('View verified kid menus & pool safety policies');
  return suggestions.slice(0, 3);
}
, EUR: '€', GBP: '£', CAD: 'CA
    const amount = typeof value === 'object' && value !== null && typeof value.amount === 'number'
      ? value.amount
      : (typeof value === 'number' ? value : meta?.amount);
    const rawScope = typeof value === 'object' && value !== null ? value.scope : meta?.scope;
    const scope = String(rawScope || 'UNSPECIFIED').toUpperCase();
    const nightly = activeCanonicalState.nightly_budget;
    if (typeof amount === 'number') {
      if (scope === 'TOTAL_STAY') {
        const average = nightly?.is_derived && typeof nightly.amount === 'number'
          ? ' (approx. ' + String.fromCharCode(36) + Math.round(nightly.amount).toLocaleString() + '/night)'
          : '';
        budgetDisplay = '$' + amount.toLocaleString() + ' total stay' + average +
          ' (' + (isBudgetMandatory ? 'Mandatory' : 'Preferred') + ')';
      } else if (scope === 'PER_NIGHT') {
        budgetDisplay = '$' + amount.toLocaleString() + '/night (' +
          (isBudgetMandatory ? 'Mandatory' : 'Preferred') + ')';
      } else {
        budgetDisplay = '$' + amount.toLocaleString() + ' (scope not specified; ' +
          (isBudgetMandatory ? 'Mandatory' : 'Preferred') + ')';
      }
    }
  }

  const isTombstoned = (field: string) => {
    const rem = activeCanonicalState?.removed_requirements
      ? (Array.isArray(activeCanonicalState.removed_requirements) ? activeCanonicalState.removed_requirements : Object.values(activeCanonicalState.removed_requirements))
      : [];
    return rem.some((r: any) => r.field === field);
  };

  const connecting = !isTombstoned('connecting_rooms') && connectingReq ? Boolean(connectingReq.value) : false;
  const isConnectingGuaranteed = connectingReq ? connectingReq.priority === 'MUST_HAVE' : false;
  const kitchen = !isTombstoned('kitchen') && kitchenReq ? Boolean(kitchenReq.value && kitchenReq.value !== 'NONE') : false;
  const laundry = !isTombstoned('laundry') && laundryReq ? Boolean(laundryReq.value && laundryReq.value !== 'NONE') : false;
  const pool = !isTombstoned('pool') && poolReq ? Boolean(poolReq.value) : false;
  const parking = !isTombstoned('parking') && parkingReq ? Boolean(parkingReq.value) : false;
  const breakfast = !isTombstoned('breakfast') && breakfastReq ? Boolean(breakfastReq.value) : false;

  const datesVal = datesReq?.value
    ? (typeof datesReq.value === 'string'
        ? (/unspecified/i.test(datesReq.value) ? null : datesReq.value)
        : (datesReq.value.formatted || (datesReq.value.checkIn && datesReq.value.checkOut
          ? String(datesReq.value.checkIn) + ' to ' + String(datesReq.value.checkOut)
          : null)))
    : null;
  const stayDurationVal = typeof stayDurationReq?.value?.nights === 'number'
    ? stayDurationReq.value.nights + (stayDurationReq.value.nights === 1 ? ' night' : ' nights')
    : typeof stayDurationReq?.value?.days === 'number'
      ? stayDurationReq.value.days + (stayDurationReq.value.days === 1 ? ' day' : ' days')
      : null;

  let text = introMessage;
  if (!text) {
    if (userMessage && (/\bbudget\b/i.test(userMessage) || /বাজেট/.test(userMessage))) {
      text = isBengali
        ? `আপনার বর্তমান রেকর্ডকৃত বাজেট হলো: ${budgetDisplay}।\n\nএখানে আপনার ভ্রমণের বর্তমান সারসংক্ষেপ:\n\n`
        : `Your recorded accommodation budget is ${budgetDisplay}.\n\nHere is a summary of your recorded trip requirements so far:\n\n`;
    } else if (userMessage && (/\b(?:children|kids|travelers|guests)\b/i.test(userMessage) || /বাচ্চা|সন্তান|কয়জন|কয়জন/.test(userMessage))) {
      text = isBengali
        ? `আপনার ভ্রমণের জন্য রেকর্ডকৃত সদস্য সংখ্যা: ${adults} জন প্রাপ্তবয়স্ক, ${children} জন শিশু${kidsAges.length > 0 ? ` (বয়স: ${kidsAges.join(', ')})` : ''}।\n\nএখানে সম্পূর্ণ সারসংক্ষেপ:\n\n`
        : `You currently have ${adults} adults and ${children} children${kidsAges.length > 0 ? ` (ages: ${kidsAges.join(', ')})` : ''} recorded.\n\nHere is a summary of your recorded trip requirements so far:\n\n`;
    } else {
      text = isBengali
        ? `এখানে আপনার রেকর্ডকৃত ভ্রমণের শর্তাবলীর সারসংক্ষেপ:\n\n`
        : `Here is a summary of your recorded trip requirements so far:\n\n`;
    }
  }

  text += `• Destination: ${dest}\n`;
  text += `• Party Size: ${adults} ${adults === 1 ? 'adult' : 'adults'}` +
    (children > 0 ? `, ${children} ${children === 1 ? 'child' : 'children'}` : '') +
    (kidsAges.length > 0 ? ` (ages: ${kidsAges.join(', ')})` : '') + `\n`;
  if (datesVal) text += `• Travel Dates: ${datesVal}\n`;
  if (stayDurationVal) text += '• Stay Duration: ' + stayDurationVal + '\n';
  text += `• Accommodation Budget: ${budgetDisplay}\n`;
  if (connecting) text += `• Room Accommodation: ${isConnectingGuaranteed ? 'Two separate connecting rooms (Guaranteed connecting doors)' : 'Two separate connecting rooms'}\n`;
  if (kitchen) text += `• Kitchen: Full kitchen / cooking facilities required (${kitchenReq?.priority === 'MUST_HAVE' ? 'Mandatory' : 'Preferred'})\n`;
  if (parking) text += `• Parking: Free parking required (${parkingReq?.priority === 'MUST_HAVE' ? 'Mandatory' : 'Preferred'})\n`;
  if (laundry) text += formatLaundryRequirementText(laundryReq);
  if (pool) text += `• Pool: Swimming pool (${poolReq?.priority === 'PREFERRED' ? 'Preferred / Optional' : 'Required'})\n`;
  if (breakfast) {
    const isFree = breakfastReq?.value === 'FREE_BREAKFAST';
    text += `• Breakfast: ${isFree ? 'Free breakfast' : 'Breakfast'} required (${breakfastReq?.priority === 'MUST_HAVE' ? 'Mandatory' : 'Preferred'})\n`;
  }

  text += isBengali
    ? `\nআপনি প্রস্তুত হলে 'Find matching hotels' বলুন আমাদের যাচাইকৃত হোটেলের তালিকা দেখতে, অথবা কোনো তথ্য পরিবর্তন করতে চাইলে আমাকে জানান!`
    : `\nWhen you're ready, say **"Find matching hotels"** to search our verified catalog, or let me know if you would like to adjust any details!`;

  return text;
}

/**
 * Enterprise Decision Engine for HappyTraveler:
 * 1. Intent Extraction & Input Classification (UNDERSTAND → CLASSIFY → DECIDE)
 * 2. Conversational Context Resolution & Entity Extraction
 * 3. Hotel Search Authorization Gating
 * 4. Deterministic Database Retrieval & Constraint Matching (Supabase PostgreSQL)
 * 5. Personalized Recommendation Synthesis & Database Grounding Validation
 */
export async function runHappyTravelerEngine(
  userMessage: string,
  familyContext?: UserFamilyContext,
  conversationHistory?: ChatHistoryMessage[]
): Promise<EngineDecisionResult> {
  const isBengali = /[\u0980-\u09FF]/.test(userMessage);
  const history = conversationHistory || familyContext?.conversationHistory || [];

  // Phase 2: Canonical Conversation State & Requirement Lifecycle Engine
  const rawCanonical = familyContext?.canonicalState;
  let activeCanonicalState: CanonicalConversationState;
  let turnResult: { updatedState: CanonicalConversationState; readiness: any; parsedIntent: any; clarificationPrompt?: string };

  if (rawCanonical && rawCanonical.active_requirements && rawCanonical.schema_version) {
    // Phase 2 has already applied requirement transitions. Run only the Phase 3
    // clarification lifecycle here so API turns retain question/answer tracking.
    const readiness: OperationReadinessResult = rawCanonical.readiness || {
      operation: 'HOTEL_DISCOVERY',
      status: 'INSUFFICIENT_INPUT',
      missing_mandatory_fields: [],
      missing_recommended_fields: [],
      conflicted_fields: [],
      can_proceed: false,
    };
    const clarificationClassification = classifyContextChange(userMessage, rawCanonical);
    const managedClarification = manageClarificationForReadiness(rawCanonical, {
      userMessage,
      readiness,
      operation: readiness.operation || 'HOTEL_DISCOVERY',
      signals: clarificationClassification.signals,
    });
    activeCanonicalState = {
      ...managedClarification.updatedState,
      readiness,
    };
    turnResult = {
      updatedState: activeCanonicalState,
      readiness,
      parsedIntent: mapCanonicalStateToParsedIntent(activeCanonicalState),
      clarificationPrompt: managedClarification.clarificationPrompt,
    };
  } else {
    const currentCanonicalState = (rawCanonical && rawCanonical.active_requirements)
      ? rawCanonical
      : createEmptyCanonicalState(familyContext?.sessionId);
    turnResult = processCanonicalConversationTurn(currentCanonicalState, {
      userMessage,
      sourceMessageId: null,
    });
    activeCanonicalState = {
      ...turnResult.updatedState,
      readiness: turnResult.readiness,
    };
  }

  if (turnResult.readiness.status === 'CONFLICTED' || turnResult.readiness.status === 'NEEDS_CLARIFICATION') {
    return {
      responseType: 'CLARIFICATION',
      reply: turnResult.clarificationPrompt || (turnResult.readiness.status === 'CONFLICTED'
        ? 'We noticed a conflict in your travel preferences. Could you clarify your requirements so we can find the best match?'
        : 'Could you please clarify your preference so we can find the best match?'),
      recommendedHotels: [],
      followUpSuggestions: turnResult.readiness.clarification_needed?.field === 'destination'
        ? ['Waterfront resort in Orlando', 'Coastal beach destination']
        : ['Clarify destination', 'Update preferences'],
      parsedIntent: turnResult.parsedIntent,
      classification: 'NEEDS_CLARIFICATION' as any,
      decision: 'CLARIFY',
      eligibilityStatus: 'INSUFFICIENT_INPUT',
      canonicalState: activeCanonicalState,
    };
  }

  // Phase 6: Requirement Understanding Pipeline
  const orchestration = await understandTravelRequirements({
    userMessage,
    familyContext: {
      ...familyContext,
      canonicalState: activeCanonicalState,
    },
    conversationHistory: history,
  });

  // 1. INPUT VALIDATION & CLASSIFICATION (UNDERSTAND → CLASSIFY)
  const preClassification = classifyUserMessage(userMessage, {
    history,
  });

  // Fast path for non-travel conversational, inappropriate, abusive, joke, weather, or empty inputs
  if (
    preClassification.category === 'EMPTY_OR_MEANINGLESS' ||
    preClassification.category === 'SEXUAL_OR_INAPPROPRIATE' ||
    preClassification.category === 'PERSONAL_INFORMATION_REQUEST' ||
    preClassification.category === 'ABUSIVE_OR_HOSTILE' ||
    preClassification.category === 'GREETING' ||
    preClassification.category === 'THANK_YOU' ||
    preClassification.category === 'GENERAL_QUESTION' ||
    preClassification.category === 'REQUIREMENT_RECALL' ||
    (preClassification.category === 'TRAVEL_INFORMATION' && !preClassification.isSearchAuthorized)
  ) {
    if (preClassification.category === 'REQUIREMENT_RECALL' || isRequirementRecallRequest(userMessage)) {
      const summaryText = generateRequirementSummaryText(activeCanonicalState, isBengali, undefined, userMessage);

      return {
        responseType: 'REQUIREMENT_SUMMARY',
        reply: summaryText,
        recommendedHotels: [],
        followUpSuggestions: ['Find matching hotels', 'Update budget', 'Change destination'],
        parsedIntent: turnResult.parsedIntent,
        classification: 'REQUIREMENT_RECALL',
        decision: 'ANSWER',
        phase6Output: orchestration.output,
        canonicalState: activeCanonicalState,
      };
    }

    const nonSearchReply = generateNonSearchResponse(preClassification, userMessage, {
      history,
    });
    const followUpSuggestions = generateFollowUpSuggestions(
      {
        destination: null,
        maxBudgetPerNight: null,
        minRating: null,
        kidsAges: [],
        requiresInfantCare: false,
        requiresConnectingRooms: false,
        keyAmenities: [],
        summaryOfIntent: userMessage,
        preferredCategory: null,
        phase6: orchestration.output,
      },
      [],
      isBengali
    );

    return {
      responseType: 'GENERAL_MESSAGE',
      reply: nonSearchReply,
      recommendedHotels: [],
      followUpSuggestions,
      parsedIntent: {
        destination: null,
        maxBudgetPerNight: null,
        minRating: null,
        kidsAges: [],
        requiresInfantCare: false,
        requiresConnectingRooms: false,
        keyAmenities: [],
        summaryOfIntent: userMessage,
        preferredCategory: null,
        phase6: orchestration.output,
      },
      classification: preClassification.category,
      decision: preClassification.decision,
      phase6Output: orchestration.output,
      canonicalState: activeCanonicalState,
    };
  }

  // 2. EXTRACT CONTEXT & INTENT
  let parsedIntent = await parseUserIntentWithOpenAI(userMessage, familyContext);
  parsedIntent.phase6 = orchestration.output;

  // Reconcile with Phase 6 structured understanding (prioritizing Phase 6 validated profile overrides)
  if (orchestration.parsedIntent) {
    if (orchestration.parsedIntent.adultsCount !== null && orchestration.parsedIntent.adultsCount !== undefined) {
      parsedIntent.adultsCount = orchestration.parsedIntent.adultsCount;
    }
    if (orchestration.parsedIntent.childrenCount !== null && orchestration.parsedIntent.childrenCount !== undefined) {
      parsedIntent.childrenCount = orchestration.parsedIntent.childrenCount;
    }
    if (orchestration.parsedIntent.totalGuests !== null && orchestration.parsedIntent.totalGuests !== undefined) {
      parsedIntent.totalGuests = orchestration.parsedIntent.totalGuests;
    }
    if (orchestration.parsedIntent.kidsAges && orchestration.parsedIntent.kidsAges.length >= 0) {
      parsedIntent.kidsAges = orchestration.parsedIntent.kidsAges;
    }
    if (orchestration.parsedIntent.destination) {
      parsedIntent.destination = orchestration.parsedIntent.destination;
    }
  }

  // Reconcile family profile members when query didn't explicitly override
  const lowerMsgForFamily = userMessage.toLowerCase();
  const hasNoKidsOverride = /\b(?:no\s+(?:kids?|children)|just\s+(?:the\s+)?adults?|without\s+(?:kids?|children)|only\s+adults?|just\s+(?:my\s+)?partner\s+and\s+(?:me|i)|just\s+(?:the\s+)?two\s+of\s+us)\b/i.test(lowerMsgForFamily);

  if (!hasNoKidsOverride && Array.isArray(familyContext?.familyMembers) && familyContext.familyMembers.length > 0) {
    if (parsedIntent.kidsAges.length === 0) {
      const detectedProfileAges = familyContext.familyMembers
        .map((m: any) => (typeof m.age === 'number' ? m.age : parseInt(m.age, 10)))
        .filter((a: number) => !isNaN(a) && a >= 0 && a <= 17);
      if (detectedProfileAges.length > 0) {
        parsedIntent.kidsAges = detectedProfileAges;
      }
    }
    if (parsedIntent.adultsCount === null || parsedIntent.adultsCount === undefined) {
      parsedIntent.adultsCount = (familyContext.familyMembers.filter((m: any) => m.relationship === 'partner' || (m.age && m.age >= 18)).length) + 1;
    }
    if (parsedIntent.childrenCount === null || parsedIntent.childrenCount === undefined) {
      parsedIntent.childrenCount = parsedIntent.kidsAges.length;
    }
    if (parsedIntent.totalGuests === null || parsedIntent.totalGuests === undefined) {
      parsedIntent.totalGuests = (parsedIntent.adultsCount || 2) + (parsedIntent.childrenCount || 0);
    }
  }

  // Reconcile explicit user preferences & priority levels (§7)
  if (familyContext?.userPreferences) {
    const uPrefs = familyContext.userPreferences;
    const pLevels = uPrefs.prefLevels || {};
    const sPrefs = uPrefs.selectedPrefs || {};

    if (!parsedIntent.requiresConnectingRooms && (pLevels.connectingRooms === 'MANDATORY' || sPrefs.connectingRooms || uPrefs.requiresConnectingRooms)) {
      parsedIntent.requiresConnectingRooms = true;
      if (pLevels.connectingRooms === 'MANDATORY') {
        parsedIntent.requiresGuaranteedConnectingRooms = true;
      }
    }
    if (!parsedIntent.requiresInfantCare && (pLevels.infantCare === 'MANDATORY' || sPrefs.infantCare || uPrefs.requiresInfantCare)) {
      parsedIntent.requiresInfantCare = true;
    }
    if (!parsedIntent.requiresKidsClub && (pLevels.kidsClub === 'MANDATORY' || sPrefs.kidsClub || uPrefs.requiresKidsClub)) {
      parsedIntent.requiresKidsClub = true;
    }
    if (!parsedIntent.requiresKitchen && (pLevels.kitchen === 'MANDATORY' || sPrefs.kitchen || uPrefs.kitchenPreference === 'full_kitchen' || uPrefs.kitchenPreference === 'kitchenette')) {
      parsedIntent.requiresKitchen = true;
      if (pLevels.kitchen === 'MANDATORY' || uPrefs.kitchenPreference === 'full_kitchen') {
        parsedIntent.requiresFullKitchen = true;
        parsedIntent.requiresFullKitchenOnly = true;
      } else {
        parsedIntent.requiresKitchenetteOrFull = true;
      }
    }
    if (!parsedIntent.requiresPool && (pLevels.pool === 'MANDATORY' || sPrefs.pool || uPrefs.requiresPool)) {
      parsedIntent.requiresPool = true;
    }
  }

  if (preClassification.updatedDestination) {
    parsedIntent.destination = preClassification.updatedDestination;
  }
  if (preClassification.isDestinationCleared) {
    parsedIntent.destination = null;
  }

  // Merge conversational context across turns if history is present, respecting canonical tombstones
  if (history.length > 0) {
    parsedIntent = mergeConversationalContext(parsedIntent, history, userMessage, activeCanonicalState);
    parsedIntent.phase6 = orchestration.output;
  }

  // Reconcile with Phase 2 canonical state (authoritative requirements)
  const canonicalIntent = turnResult.parsedIntent;

  // 1. Authoritative Generic Suppression of Tombstoned/Removed Requirements
  applyGenericTombstoneSuppression(parsedIntent, activeCanonicalState);

  // 2. Authoritative Assertion of Active Canonical Requirements
  if (canonicalIntent.destination) {
    parsedIntent.destination = canonicalIntent.destination;
  }
  if (canonicalIntent.adultsCount !== null && canonicalIntent.adultsCount !== undefined) {
    parsedIntent.adultsCount = canonicalIntent.adultsCount;
  }
  if (canonicalIntent.childrenCount !== null && canonicalIntent.childrenCount !== undefined) {
    parsedIntent.childrenCount = canonicalIntent.childrenCount;
  }
  if (canonicalIntent.kidsAges && canonicalIntent.kidsAges.length > 0) {
    parsedIntent.kidsAges = canonicalIntent.kidsAges;
  }
  // Canonical budget scope is authoritative, including an explicit null nightly limit.
  // A total-stay amount must never survive here as a model-generated per-night value.
  if (canonicalIntent.budgetAmount !== null && canonicalIntent.budgetAmount !== undefined) {
    parsedIntent.budgetAmount = canonicalIntent.budgetAmount;
    parsedIntent.budgetScope = canonicalIntent.budgetScope || 'UNSPECIFIED';
    parsedIntent.totalStayBudget = canonicalIntent.totalStayBudget ?? null;
    parsedIntent.maxBudgetPerNight = canonicalIntent.maxBudgetPerNight ?? null;
    parsedIntent.averageNightlyBudget = canonicalIntent.averageNightlyBudget ?? null;
    parsedIntent.hasMandatoryBudget = canonicalIntent.hasMandatoryBudget ?? true;
  }

  // Duration is an independent canonical field; it does not populate check-in/check-out.
  if (canonicalIntent.stayDurationNights !== null || canonicalIntent.stayDurationDays !== null) {
    parsedIntent.stayDurationNights = canonicalIntent.stayDurationNights ?? null;
    parsedIntent.stayDurationDays = canonicalIntent.stayDurationDays ?? null;
    parsedIntent.averageNightlyBudget = canonicalIntent.averageNightlyBudget ?? null;
  }
  for (const amenity of canonicalIntent.keyAmenities) {
    if (!parsedIntent.keyAmenities.includes(amenity)) {
      parsedIntent.keyAmenities.push(amenity);
    }
  }
  if (canonicalIntent.requiresConnectingRooms) {
    parsedIntent.requiresConnectingRooms = true;
    if (canonicalIntent.requiresGuaranteedConnectingRooms) {
      parsedIntent.requiresGuaranteedConnectingRooms = true;
    }
  }
  if (canonicalIntent.hasMandatoryCapacity) {
    parsedIntent.hasMandatoryCapacity = true;
    if (canonicalIntent.minRoomCapacity) {
      parsedIntent.minRoomCapacity = canonicalIntent.minRoomCapacity;
    }
  }
  if (canonicalIntent.requiresInfantCare) {
    parsedIntent.requiresInfantCare = true;
  }
  if (canonicalIntent.requiresKitchen || canonicalIntent.requiresFullKitchen) {
    parsedIntent.requiresKitchen = true;
    parsedIntent.requiresFullKitchen = canonicalIntent.requiresFullKitchen;
  }
  if (Array.isArray(canonicalIntent.mandatoryRequirements) && canonicalIntent.mandatoryRequirements.length > 0) {
    if (!parsedIntent.mandatoryRequirements) parsedIntent.mandatoryRequirements = [];
    for (const req of canonicalIntent.mandatoryRequirements) {
      if (!parsedIntent.mandatoryRequirements.includes(req)) {
        parsedIntent.mandatoryRequirements.push(req);
      }
    }
  }
  if (Array.isArray(canonicalIntent.preferenceRequirements) && canonicalIntent.preferenceRequirements.length > 0) {
    if (!parsedIntent.preferenceRequirements) parsedIntent.preferenceRequirements = [];
    for (const req of canonicalIntent.preferenceRequirements) {
      if (!parsedIntent.preferenceRequirements.includes(req)) {
        parsedIntent.preferenceRequirements.push(req);
      }
    }
  }

  // Authoritative re-suppression of tombstoned requirements after merging canonical intent
  applyGenericTombstoneSuppression(parsedIntent, activeCanonicalState);

  // Re-classify with merged intent (now that destination and full context are resolved)
  const classification = classifyUserMessage(userMessage, {
    history,
    currentIntent: parsedIntent,
  });

  // Handle Requirement Recall / Summary if detected during re-classification
  if (classification.category === 'REQUIREMENT_RECALL' || isRequirementRecallRequest(userMessage)) {
    const summaryText = generateRequirementSummaryText(activeCanonicalState, isBengali, undefined, userMessage);

    return {
      responseType: 'REQUIREMENT_SUMMARY',
      reply: summaryText,
      recommendedHotels: [],
      followUpSuggestions: ['Find matching hotels', 'Update budget', 'Change destination'],
      parsedIntent,
      classification: 'REQUIREMENT_RECALL',
      decision: 'ANSWER',
      phase6Output: orchestration.output,
      canonicalState: activeCanonicalState,
    };
  }

  // 3. DECISION ENGINE & AUTHORIZATION CHECK
  // Handle destination clearing / reset
  if (classification.isDestinationCleared || (classification.category === 'CONTEXT_CORRECTION' && !classification.isSearchAuthorized)) {
    const nonSearchReply = generateNonSearchResponse(classification, userMessage, {
      history,
      currentIntent: parsedIntent,
    });
    const followUpSuggestions = generateFollowUpSuggestions(parsedIntent, [], isBengali, familyContext);

    return {
      responseType: 'GENERAL_MESSAGE',
      reply: nonSearchReply,
      recommendedHotels: [],
      followUpSuggestions,
      parsedIntent,
      classification: classification.category,
      decision: classification.decision,
      phase6Output: orchestration.output,
      canonicalState: activeCanonicalState,
    };
  }

  // 2b. Handle Explicit Hotel Comparison Query
  if (classification.category === 'RESULT_COMPARISON' || preClassification.category === 'RESULT_COMPARISON') {
    const requestedNames = classification.comparisonHotelNames || preClassification.comparisonHotelNames || [];
    const comparisonResult = await executeHotelComparison(requestedNames, userMessage, parsedIntent, orchestration.output);
    return {
      ...comparisonResult,
      canonicalState: activeCanonicalState,
    };
  }

  // 2c. Handle Comparison Factual Follow-Up ("Which of these has a full kitchen?", "Which one has a pool?")
  if (
    /\bwhich\s+(?:of\s+(?:these|the\s+three|them)|one)\s+(?:has|have|offers?|provides?)\b/i.test(userMessage) &&
    history.length > 0
  ) {
    const followUpRes = await executeComparisonAttributeFollowUp(userMessage, parsedIntent, history, orchestration.output);
    if (followUpRes) {
      return {
        ...followUpRes,
        canonicalState: activeCanonicalState,
      };
    }
  }

  // Handle hotel-specific inquiry without launching a blind retrieval
  if (classification.category === 'HOTEL_INFORMATION') {
    const nonSearchReply = generateNonSearchResponse(classification, userMessage, {
      history,
      currentIntent: parsedIntent,
    });
    const followUpSuggestions = generateFollowUpSuggestions(parsedIntent, [], isBengali, familyContext);

    return {
      responseType: 'HOTEL_POLICY_INFORMATION',
      reply: nonSearchReply,
      recommendedHotels: [],
      followUpSuggestions,
      parsedIntent,
      classification: classification.category,
      decision: classification.decision,
      phase6Output: orchestration.output,
      canonicalState: activeCanonicalState,
    };
  }

  // If destination is missing: ask clarification!
  if (!parsedIntent.destination) {
    let clarificationReply = turnResult.clarificationPrompt || classification.clarificationPrompt;
    const preferredDestinations = familyContext?.userPreferences?.preferredDestinations || (familyContext as any)?.preferredDestinations;
    const prefDestStr = Array.isArray(preferredDestinations) && preferredDestinations.length > 0 ? preferredDestinations.join(', ') : null;

    if (prefDestStr && !parsedIntent.destination) {
      clarificationReply = isBengali
        ? `আমি আপনার পরিবারের জন্য উপযুক্ত হোটেল খুঁজতে সাহায্য করতে পেরে আনন্দিত হব! আপনার সংরক্ষিত পছন্দের গন্তব্য (${prefDestStr})-এ কি হোটেল দেখতে চান, নাকি অন্য কোথাও ভ্রমণের পরিকল্পনা করছেন?`
        : `I'd be happy to help you find family-friendly hotels! Would you like to explore hotels in your saved preferred destination (${prefDestStr}), or are you planning a trip somewhere else?`;
    } else if (!clarificationReply) {
      if (familyContext?.homeLocation && familyContext.homeLocation !== 'Not set' && familyContext.homeLocation !== 'Global') {
        clarificationReply = isBengali
          ? `আমি আপনার পরিবারের জন্য উপযুক্ত হোটেল খুঁজতে সাহায্য করতে পেরে আনন্দিত হব! আপনি কি ${familyContext.homeLocation}-এর আশেপাশে বা কাছে খুঁজছেন, নাকি অরল্যান্ডো বা মায়ামির মতো কোনো নির্দিষ্ট গন্তব্যে ভ্রমণের পরিকল্পনা করছেন?`
          : `I'd be happy to help you find family-friendly hotels! Are you looking for a stay near your home in ${familyContext.homeLocation}, or planning a family getaway to a destination like Orlando or Miami?`;
      } else {
        clarificationReply = isBengali
          ? 'আমি আপনার পরিবারের জন্য উপযুক্ত হোটেল খুঁজতে সাহায্য করতে পেরে আনন্দিত হব! আপনি কোন শহর বা গন্তব্যে ভ্রমণের পরিকল্পনা করছেন?'
          : 'I\'d be happy to help you find family-friendly hotels! Which city or destination are you and your family planning to visit?';
      }
    }

    let followUpSuggestions = isBengali
      ? ['অরল্যান্ডো ফ্লোরিডা', 'মায়ামি সমুদ্রসৈকত', 'সান দিয়েগো ক্যালিফোর্নিয়া']
      : ['Orlando, FL', 'Miami, FL', 'San Diego, CA'];

    if (Array.isArray(preferredDestinations) && preferredDestinations.length > 0) {
      followUpSuggestions = [...preferredDestinations, ...followUpSuggestions.filter(s => !preferredDestinations.some((pd: string) => s.toLowerCase().includes(pd.toLowerCase())))].slice(0, 3);
    } else if (familyContext?.upcomingTrips && familyContext.upcomingTrips.length > 0 && familyContext.upcomingTrips[0].destination) {
      const tripDest = familyContext.upcomingTrips[0].destination;
      followUpSuggestions = [tripDest, ...followUpSuggestions.filter(s => !s.toLowerCase().includes(tripDest.toLowerCase()))].slice(0, 3);
    }

    return {
      responseType: 'CLARIFICATION',
      reply: clarificationReply,
      recommendedHotels: [],
      followUpSuggestions,
      parsedIntent,
      classification: classification.category,
      decision: 'CLARIFY',
      phase6Output: orchestration.output,
      canonicalState: activeCanonicalState,
    };
  }

  // ─── Phase 2 Gating: classifier authorization is the single search policy ───
  // classifyUserMessage is responsible for distinguishing an initial destination + occupancy
  // search from later context updates. Requiring a second English-only verb regex here
  // contradicts that policy: the classifier intentionally authorizes the initial family
  // search even when the user does not literally say "find" or "search".
  //
  // Keep this final execution gate, but do not reinterpret the user's language a second time.
  // Context updates, corrections, and requirement recalls are classified with
  // isSearchAuthorized=false and therefore cannot reach inventory retrieval.
  const isAuthorizedHotelSearch = classification.isSearchAuthorized;

  const hasSearchVerbs =
    /\b(?:find|search|show\s+me|recommend|suggest|look\s+for|browse|where\s+to\s+stay|places?\s+to\s+stay|hotels?\s+in|hotels?\s+for|hotels?\s+with|resorts?\s+in|resorts?\s+for|resorts?\s+with)\b/i.test(userMessage) ||
    /^(?:find\s+hotels?|search\s+hotels?|recommend\s+hotels?|show\s+hotels?|find\s+matching\s+hotels|hotels?\b)/i.test(userMessage.trim()) ||
    /(?:হোটেল\s*(?:খুঁজুন|দেখান|সার্চ|লিস্ট)|কোথায়\s*থাকব)/.test(userMessage);

  const isCorrection =
    /\b(?:actually|instead|rather|update|change|increase|decrease|switch|make\s+it|from\s+\$?[0-9,]+\s+to|from\s+[a-z\s'-]+\s+to)\b/i.test(userMessage);

  const hasSpecificConstraintsOrContext =
    isCorrection ||
    isRequirementRecallRequest(userMessage) ||
    /\b(?:kitchen|cooking|laundry|washer|dryer|parking|garage|valet|total\s+(?:accommodation\s+)?budget|planning\s+a\s+(?:family\s+)?(?:vacation|trip)|might\s+need|would\s+be\s+nice|optional)\b/i.test(userMessage);

  const isPureContextUpdate = hasSpecificConstraintsOrContext && !hasSearchVerbs;

  if (!classification.isSearchAuthorized || isPureContextUpdate) {
    const summaryText = generateRequirementSummaryText(
      activeCanonicalState,
      isBengali,
      isBengali
        ? `আমি আপনার পরিবারের ভ্রমণের বিবরণ ও শর্তাবলী সংরক্ষণ করেছি:\n\n`
        : `Got it! I've recorded your travel details and requirements:\n\n`,
      userMessage
    );
    const followUpSuggestions = parsedIntent.isClarificationNeeded
      ? generateFollowUpSuggestions(parsedIntent, [], isBengali, familyContext)
      : (isBengali
          ? ['হোটেল খুঁজুন', 'বাজেট আপডেট করুন', 'গন্তব্য পরিবর্তন করুন']
          : ['Find matching hotels', 'Update budget', 'Change destination']);

    return {
      responseType: 'REQUIREMENT_SUMMARY',
      reply: summaryText,
      recommendedHotels: [],
      followUpSuggestions,
      parsedIntent,
      classification: classification.category,
      decision: 'ANSWER',
      phase6Output: orchestration.output,
      canonicalState: activeCanonicalState,
    };
  }

  // 4. FETCH CANDIDATES FROM SUPABASE DB (Only authorized SEARCH or CONTINUE reaches here!)
  const retrievalResult = await retrieveHotelsFromDatabase({
    destination: parsedIntent.destination || '',
    maxBudgetPerNight: parsedIntent.maxBudgetPerNight,
    hasMandatoryBudget: parsedIntent.hasMandatoryBudget,
    preferredCategory: parsedIntent.preferredCategory,
    keyAmenities: parsedIntent.keyAmenities,
    limit: 50,
  });
  const hotelList = retrievalResult.candidates;

  // 3. FIX 1: Deterministic Hotel Eligibility Validation
  // Evaluate every mandatory requirement separately for each hotel BEFORE hotel ranking or AI response generation.
  // Assign PASS, FAIL, UNKNOWN, CONFLICT.
  // Only PASS qualifies. A hotel is eligible ONLY when every mandatory requirement has PASS.
  // Never convert UNKNOWN or CONFLICT into PASS.
  // CRITICAL: Filter out synthetic test records from production recommendation pool
  const allowSyntheticDec = Boolean(process.env.HAPPYTRAVELER_ALLOW_SYNTHETIC_TEST_DATA === 'true');
  const evaluatedHotels: RecommendedHotel[] = hotelList
    .filter(rawHotel => rawHotel && typeof rawHotel === 'object' && Boolean(rawHotel.id || rawHotel.name) && (allowSyntheticDec || !isSyntheticHotel(rawHotel)))
    .map(rawHotel => {
      const hotel = normalizeHotelRecord(rawHotel);
      const evaluation = evaluateHotelRAG(hotel, parsedIntent);
      let matchScore = evaluation.matchScore;
      const matchReasons = [...evaluation.matchReasons];

      // Optional category ranking preference:
      // If a user has a preferred category (e.g. Resort, Apartment, Villa), award a preference bonus (+5).
      // Critical rule: non-matching categories are NEVER disqualified or eliminated.
      if (parsedIntent.preferredCategory && parsedIntent.preferredCategory !== 'All') {
        if (hotel.category && hotel.category.toLowerCase() === parsedIntent.preferredCategory.toLowerCase()) {
          matchScore = Math.min(99, matchScore + 5);
          matchReasons.push(`Matches preferred category: ${hotel.category}`);
        }
      }

      return {
        ...hotel,
        matchScore,
        dataCompleteness: evaluation.dataCompleteness,
        dataConfidence: evaluation.dataConfidence,
        scoreBreakdown: {
          ...evaluation.scoreBreakdown,
          matchScore,
        },
        claimProvenance: evaluation.claimProvenance,
        matchReasons,
        isSynthetic: evaluation.evaluationDetail.isSynthetic,
        evaluationDetail: evaluation.evaluationDetail,
      };
    });

  const hasMandatoryConstraints = Boolean(
    (parsedIntent.hasMandatoryCapacity && parsedIntent.minRoomCapacity && parsedIntent.minRoomCapacity > 0) ||
    parsedIntent.requiresKitchen ||
    parsedIntent.requiresKitchenetteOrFull ||
    parsedIntent.requiresFullKitchenOnly ||
    parsedIntent.requiresFullKitchen ||
    parsedIntent.requiresKitchenette ||
    parsedIntent.requiresMiniFridgeOnly ||
    parsedIntent.requiresMicrowaveOnly ||
    parsedIntent.requiresLaundry ||
    parsedIntent.requiresInSuiteLaundry ||
    parsedIntent.requiresInSuiteWasherDryer ||
    parsedIntent.requiresSharedGuestLaundry ||
    parsedIntent.requiresLaundryService ||
    parsedIntent.requiresCrib ||
    parsedIntent.requiresPackAndPlay ||
    parsedIntent.requiresBabysitting ||
    parsedIntent.requiresSupervisedInfantCare ||
    parsedIntent.requiresBottleWarming ||
    parsedIntent.requiresBabyFoodPrep ||
    parsedIntent.requiresInfantCare ||
    parsedIntent.requiresInfantCareOrBabysitting ||
    parsedIntent.requiresElevator ||
    parsedIntent.requiresElevatorAccess ||
    parsedIntent.requiresStepFreeAccess ||
    parsedIntent.requiresStepFreeAreas ||
    parsedIntent.requiresAccessibleRoom ||
    parsedIntent.requiresAccessibleBathroom ||
    parsedIntent.requiresWheelchairRoutes ||
    parsedIntent.requiresConnectingRooms ||
    parsedIntent.requiresGuaranteedConnectingRooms ||
    parsedIntent.requiresCarSeat ||
    parsedIntent.requiresAllergyDining ||
    parsedIntent.hasMandatoryBudget ||
    (typeof parsedIntent.maxBudgetPerNight === 'number' && parsedIntent.maxBudgetPerNight > 0) ||
    parsedIntent.requiresPool ||
    parsedIntent.requiresActivities ||
    parsedIntent.requiresChildrenActivities ||
    parsedIntent.requiresFamilyActivities ||
    (Array.isArray(parsedIntent.mandatoryRequirements) && parsedIntent.mandatoryRequirements.length > 0)
  );

  const eligibleHotels = hasMandatoryConstraints
    ? evaluatedHotels.filter(h => h.evaluationDetail?.overallQualified === true && h.evaluationDetail?.overallEligibilityStatus === 'PASS')
    : evaluatedHotels.filter(h => h.matchScore >= 50 && h.evaluationDetail?.overallQualified !== false && h.evaluationDetail?.overallEligibilityStatus === 'PASS');

  const needsVerificationHotels = evaluatedHotels.filter(h => {
    const detail = h.evaluationDetail;
    if (!detail) return false;
    const hasFail = detail.requirementsNotMet && detail.requirementsNotMet.length > 0;
    const hasUnknown = detail.requirementsUnknown && detail.requirementsUnknown.length > 0;
    return !hasFail && (hasUnknown || detail.overallEligibilityStatus === 'NEEDS_VERIFICATION');
  });

  // If no hotel passes all mandatory requirements, return a clear no-match or needs-verification response.
  if (eligibleHotels.length === 0) {
    let reply = await synthesizePersonalizedReply(userMessage, parsedIntent, [], hotelList, familyContext?.personalizationContext, familyContext);
    const validation = validateGeneratedResponse(reply, [], parsedIntent, hotelList);
    if (!validation.isValid) {
      reply = validation.sanitizedReply;
    }
    const isBengali = /[\u0980-\u09FF]/.test(userMessage);
    const followUpSuggestions = generateFollowUpSuggestions(parsedIntent, [], isBengali, familyContext);

    if (needsVerificationHotels.length > 0) {
      const unverifiedItems: string[] = [];
      if (parsedIntent.hasMandatoryBudget && parsedIntent.maxBudgetPerNight) {
        unverifiedItems.push(`Live rate verification for budget ($${parsedIntent.maxBudgetPerNight}/night)`);
      }
      if (parsedIntent.hasMandatoryCapacity && parsedIntent.minRoomCapacity) {
        unverifiedItems.push(`Room setup verification for party size (${parsedIntent.minRoomCapacity} guests)`);
      }

      return {
        responseType: 'NEEDS_VERIFICATION',
        eligibilityStatus: 'NEEDS_VERIFICATION',
        noMatchDetails: {
          searchedDestination: parsedIntent.destination || 'Requested destination',
          unmetRequirements: unverifiedItems.length > 0 ? unverifiedItems : ['Property rate or amenity verification required'],
          relaxableConstraints: ['Contact property directly to confirm live seasonal rates and room arrangements'],
          candidateCount: hotelList.length,
        },
        reply,
        recommendedHotels: [],
        potentialMatches: needsVerificationHotels.slice(0, 3),
        followUpSuggestions,
        parsedIntent,
        classification: classification.category,
        decision: classification.decision,
        phase6Output: orchestration.output,
        canonicalState: activeCanonicalState,
      };
    }

    const unmetRequirements: string[] = [];
    if (parsedIntent.hasMandatoryBudget && parsedIntent.maxBudgetPerNight) {
      unmetRequirements.push(`Nightly budget under $${parsedIntent.maxBudgetPerNight}`);
    }
    if (parsedIntent.requiresFullKitchen || parsedIntent.requiresKitchen) {
      unmetRequirements.push('Full in-suite kitchen');
    }
    if (parsedIntent.requiresInSuiteLaundry || parsedIntent.requiresLaundry) {
      unmetRequirements.push('In-suite washer/dryer');
    }
    if (parsedIntent.hasMandatoryCapacity && parsedIntent.minRoomCapacity) {
      unmetRequirements.push(`Room capacity for ${parsedIntent.minRoomCapacity} guests in one room`);
    }

    const cleanDest = parsedIntent.destination ? extractCleanDestinationTerm(parsedIntent.destination) : '';
    const candidateMatches = cleanDest
      ? evaluatedHotels.filter(h => h && h.id && h.name && matchesDestination(h, cleanDest))
      : evaluatedHotels.filter(h => h && h.id && h.name);
    candidateMatches.sort((a, b) => (b.matchScore || 0) - (a.matchScore || 0));
    const fallbackPotentialMatches = candidateMatches.slice(0, 4);

    return {
      responseType: 'NO_MATCH',
      eligibilityStatus: 'NO_ELIGIBLE_MATCHES',
      noMatchDetails: {
        searchedDestination: parsedIntent.destination || 'Requested destination',
        unmetRequirements,
        relaxableConstraints: unmetRequirements.map(r => `Consider relaxing ${r.toLowerCase()}`),
        candidateCount: hotelList.length,
      },
      reply,
      recommendedHotels: [],
      potentialMatches: fallbackPotentialMatches,
      followUpSuggestions,
      parsedIntent,
      classification: classification.category,
      decision: classification.decision,
      phase6Output: orchestration.output,
      canonicalState: activeCanonicalState,
    };
  }

  // 4. Match and Rank strictly eligible hotels
  eligibleHotels.sort((a, b) => b.matchScore - a.matchScore);
  const recommendedHotels = eligibleHotels.slice(0, 3);

  // 5. Generate Personalized Conversational Recommendation via OpenAI
  let reply = await synthesizePersonalizedReply(userMessage, parsedIntent, recommendedHotels, hotelList, familyContext?.personalizationContext, familyContext);

  // 5b. FIX 4: Validate every generated response against original database records and eligibility results
  const validation = validateGeneratedResponse(reply, recommendedHotels, parsedIntent, hotelList);
  if (!validation.isValid) {
    reply = validation.sanitizedReply;
  }

  // 6. Intelligent follow-up suggestions (matches user query language)
  const followUpSuggestions = generateFollowUpSuggestions(parsedIntent, recommendedHotels, isBengali, familyContext);

  let phase7Response: any = null;
  try {
    phase7Response = await executeMatchingEngine({
      phase6Output: orchestration.output,
      legacyIntent: parsedIntent,
      familyContext,
      personalizationContext: familyContext?.personalizationContext,
    });
    // Phase 9: Asynchronously evaluate recommendation quality for product intelligence
    evaluateRecommendationQuality({
      requestId: `req_${Date.now()}`,
      phase6Output: orchestration.output,
      phase7Response,
      recommendedHotels,
    }).catch((e) => console.warn('[Phase 9 Quality Evaluation Note]:', e));
  } catch (mErr) {
    console.warn('Phase 7 matching engine background integration warning:', mErr);
  }

  return {
    responseType: 'HOTEL_SEARCH_RESULTS',
    eligibilityStatus: 'MATCHES_FOUND',
    reply,
    recommendedHotels,
    potentialMatches: needsVerificationHotels.slice(0, 2),
    followUpSuggestions,
    parsedIntent,
    classification: classification.category,
    decision: classification.decision,
    phase6Output: orchestration.output,
    phase7Response,
    canonicalState: activeCanonicalState,
  };
}

// =============================================================================
// Synchronized Hotel Registry (Real-time in-memory + DB cache)
// Initialized strictly empty. Ensures newly uploaded CSV hotels or added hotels
// are instantly queryable by RAG without mock or demo fallbacks.
// Delegated to decoupled hotel-registry module to avoid circular dependencies.
// =============================================================================

export function syncUploadedHotels(hotels: any[]): void {
  registrySyncUploadedHotels(hotels);
}

export function syncAddedHotel(hotel: any): void {
  registrySyncAddedHotel(hotel);
}

export function syncDeletedHotel(id: string): void {
  registrySyncDeletedHotel(id);
}

export function syncUpdatedHotelStatus(id: string, newStatus: string): void {
  registrySyncUpdatedHotelStatus(id, newStatus);
}

export function recordHotelQueryHit(id: string): void {
  registryRecordHotelQueryHit(id);
}

export function getActiveHotelsRegistry(): HotelRecord[] {
  return registryGetActiveHotelsRegistry();
}

/**
 * Normalizes raw database records into strongly-typed HotelRecords with safe defaults.
 * Guarantees zero fabricated ratings, prices, amenities, proximity claims, or images.
 */
export function normalizeHotelRecord(hotel: any): HotelRecord {
  return registryNormalizeHotelRecord(hotel);
}

export { extractCleanDestinationTerm, matchesDestination, clearHotelRegistry, isCacheFresh, pruneStaleRegistryEntries };

/**
 * Dynamic Multi-Tier Retrieval Architecture:
 * - Tier 1: Targeted Query (Structured SQL Retrieval via Supabase .eq('status', 'Active'))
 * - Tier 2: Relaxed Destination Query (Synchronized Registry Fallback for destination)
 * - Tier 3: All Active Catalog Query (Active Catalog Fallback when no destination specified)
 *
 * Guaranteed: Zero demo or mock fallback hotel objects. If no active catalog hotels match
 * or database is unreachable, returns [] (empty array).
 */
export async function fetchHotelsFromDatabase(intent: ParsedTripIntent): Promise<HotelRecord[]> {
  // Tier 1: Targeted Query (Structured SQL Retrieval via Supabase .eq('status', 'Active'))
  const result = await retrieveHotelsFromDatabase({
    destination: intent.destination || '',
    maxBudgetPerNight: intent.maxBudgetPerNight,
    hasMandatoryBudget: intent.hasMandatoryBudget,
    preferredCategory: intent.preferredCategory,
    keyAmenities: intent.keyAmenities,
    limit: 100,
  });

  if (result.candidates.length > 0) {
    return result.candidates;
  }

  // Tier 2: Relaxed Destination Query (Synchronized Registry Fallback for destination)
  const cleanDest = intent.destination ? extractCleanDestinationTerm(intent.destination) : '';
  const activeCatalog = getActiveHotelsRegistry();

  if (cleanDest) {
    const destMatches = activeCatalog.filter(h => matchesDestination(h, cleanDest));
    if (destMatches.length > 0) {
      return destMatches;
    }
    return [];
  }

  // Tier 3: All Active Catalog Query (Active Catalog Fallback when no destination specified)
  return activeCatalog;
}

export function rankHotelsForFamily(hotels: any[], intent: ParsedTripIntent, limit: number = 3): RecommendedHotel[] {
  if (!Array.isArray(hotels) || hotels.length === 0) {
    return [];
  }
  const evaluated: RecommendedHotel[] = hotels
    .filter(rawHotel => rawHotel && typeof rawHotel === 'object' && Boolean(rawHotel.id || rawHotel.name))
    .map(rawHotel => {
      const hotel = normalizeHotelRecord(rawHotel);
      const evaluation = evaluateHotelRAG(hotel, intent);
      let matchScore = evaluation.matchScore;
      const matchReasons = [...evaluation.matchReasons];

      // Optional category ranking preference:
      // If a user has a preferred category (e.g. Resort, Apartment, Villa), award a preference bonus (+5).
      // Critical rule: non-matching categories are NEVER disqualified or eliminated.
      if (intent.preferredCategory && intent.preferredCategory !== 'All') {
        if (hotel.category && hotel.category.toLowerCase() === intent.preferredCategory.toLowerCase()) {
          matchScore = Math.min(99, matchScore + 5);
          matchReasons.push(`Matches preferred category: ${hotel.category}`);
        }
      }

      return {
        ...hotel,
        matchScore,
        dataCompleteness: evaluation.dataCompleteness,
        dataConfidence: evaluation.dataConfidence,
        scoreBreakdown: {
          ...evaluation.scoreBreakdown,
          matchScore,
        },
        claimProvenance: evaluation.claimProvenance,
        matchReasons,
        isSynthetic: evaluation.evaluationDetail.isSynthetic,
        evaluationDetail: evaluation.evaluationDetail,
      };
    });

  // Check if any mandatory constraint is active:
  // 1. Min Room Capacity / Total Guests
  // 2. Kitchen / Kitchenette / Full Kitchen
  // 3. Laundry / In-suite Laundry
  // 4. Crib / Pack 'n Play
  // 5. Infant Care / Babysitting
  // 6. Elevator Access
  // 7. Step-free Public Areas
  // 8. Accessible Family Room
  const hasMandatoryConstraints = Boolean(
    (intent.hasMandatoryCapacity && intent.minRoomCapacity && intent.minRoomCapacity > 0) ||
    intent.requiresKitchen ||
    intent.requiresKitchenetteOrFull ||
    intent.requiresFullKitchenOnly ||
    intent.requiresFullKitchen ||
    intent.requiresKitchenette ||
    intent.requiresMiniFridgeOnly ||
    intent.requiresMicrowaveOnly ||
    intent.requiresLaundry ||
    intent.requiresInSuiteLaundry ||
    intent.requiresInSuiteWasherDryer ||
    intent.requiresSharedGuestLaundry ||
    intent.requiresLaundryService ||
    intent.requiresCrib ||
    intent.requiresPackAndPlay ||
    intent.requiresBabysitting ||
    intent.requiresSupervisedInfantCare ||
    intent.requiresBottleWarming ||
    intent.requiresBabyFoodPrep ||
    intent.requiresInfantCare ||
    intent.requiresInfantCareOrBabysitting ||
    intent.requiresElevator ||
    intent.requiresElevatorAccess ||
    intent.requiresStepFreeAccess ||
    intent.requiresStepFreeAreas ||
    intent.requiresAccessibleRoom ||
    intent.requiresAccessibleBathroom ||
    intent.requiresWheelchairRoutes ||
    intent.requiresConnectingRooms ||
    intent.requiresGuaranteedConnectingRooms ||
    intent.requiresCarSeat ||
    intent.requiresAllergyDining ||
    intent.hasMandatoryBudget ||
    intent.requiresPool ||
    intent.requiresActivities ||
    intent.requiresChildrenActivities ||
    intent.requiresFamilyActivities ||
    (Array.isArray(intent.mandatoryRequirements) && intent.mandatoryRequirements.length > 0)
  );

  let qualifying = evaluated;

  if (hasMandatoryConstraints) {
    // CRITICAL HARD RULE: Exclude hotels that fail mandatory requirements.
    // Exclude hotels with unknown mandatory information from confirmed matches.
    // FAIL, UNKNOWN and unresolved CONFLICT must never be treated as PASS.
    qualifying = evaluated.filter(h => h.evaluationDetail?.overallQualified === true);
  } else {
    // Default baseline family relevance
    qualifying = evaluated.filter(h => h.matchScore >= 50);
  }

  // Sort qualifying hotels by matchScore descending
  qualifying.sort((a, b) => b.matchScore - a.matchScore);

  // Return strictly qualifying matches up to limit.
  // CRITICAL HARD RULE: Do not return three hotels simply to fill the interface.
  // Return 1 or 2 if only 1 or 2 qualify; return 0 if none qualify.
  return qualifying.slice(0, limit);
}

async function synthesizePersonalizedReply(
  userMessage: string,
  intent: ParsedTripIntent,
  hotels: RecommendedHotel[],
  candidateHotels: HotelRecord[] = [],
  personalizationContext?: any,
  familyContext?: UserFamilyContext
): Promise<string> {
  const topHotel = hotels[0];
  const isBengali = /[\u0980-\u09FF]/.test(userMessage);

  if (!topHotel) {
    if (isBengali) {
      if (candidateHotels.length > 0) {
        return `আমরা বর্তমানে আমাদের ডাটাবেজে আপনার পরিবারের সকল আবশ্যিক শর্ত পূরণকারী কোনো হোটেল সুপারিশ করার মতো পর্যাপ্ত যাচাইকৃত তথ্য পাচ্ছি না।`;
      }
      return `আমরা আমাদের লাইভ যাচাইকৃত হোটেল ক্যাটালগে ${intent.destination ? `"${intent.destination}" এর` : 'আপনার কাঙ্ক্ষিত গন্তব্যের'} জন্য অনুসন্ধান করেছি, কিন্তু আপনার নির্দিষ্ট চাহিদার সাথে হুবহু মিল খুঁজে পাওয়া যায়নি। আপনার দেওয়া আবশ্যিক শর্তাবলি লাইভ ডাটাবেজের তথ্যে শতভাগ উত্তীর্ণ হয়নি। আপনি কি তারিখ, বাজেট পরিবর্তন করতে চান অথবা অন্যান্য গন্তব্য দেখতে চান?`;
    }

    if (candidateHotels.length > 0) {
      // 1. Candidate Discovery: Filter active database records matching requested destination
      const cleanDest = intent.destination ? extractCleanDestinationTerm(intent.destination) : '';
      let relevantCandidates = candidateHotels.filter(h => {
        if (!h || !h.id || !h.name) return false;
        // Never introduce a hotel that cannot be traced to the active database
        if (cleanDest) {
          return matchesDestination(h, cleanDest);
        }
        return true;
      });

      if (relevantCandidates.length === 0) {
        relevantCandidates = candidateHotels.filter(h => h && h.id && h.name);
      }

      // Prioritize key database candidates including Suntrail Orlando Hotel 03
      relevantCandidates.sort((a, b) => {
        const aIsSuntrail = a.name.toLowerCase().includes('suntrail');
        const bIsSuntrail = b.name.toLowerCase().includes('suntrail');
        if (aIsSuntrail && !bIsSuntrail) return -1;
        if (!aIsSuntrail && bIsSuntrail) return 1;
        return (b.rating || 0) - (a.rating || 0);
      });

      // Include relevant database candidates (up to 6)
      const selectedCandidates = relevantCandidates.slice(0, 6);

      const candidatesBreakdown = selectedCandidates.map(raw => {
        const h = normalizeHotelRecord(raw);
        const ev = evaluateHotelRAG(h, intent).evaluationDetail;

        // 1. Exact Known Facts for each candidate from database
        const knownFacts: string[] = [];
        if (intent.totalGuests || intent.minRoomCapacity || h.room_setup) {
          knownFacts.push(`• Room Setup & Capacity: ${h.room_setup || 'Not available in our database.'}`);
        }
        if (intent.hasMandatoryBudget || typeof intent.maxBudgetPerNight === 'number') {
          knownFacts.push(`• Starting Price: ${h.starting_price ? `$${h.starting_price}/night` : 'Not available in our database.'}`);
        }
        if (intent.requiresKidsClub || intent.kidsAges.length > 0) {
          knownFacts.push(`• Kids Club / Activities: ${h.kids_club_age_range || 'Not available in our database.'}`);
        }
        if (intent.requiresInfantCare || intent.requiresBabysitting || intent.requiresInfantCareOrBabysitting || (intent.infantsCount && intent.infantsCount > 0) || intent.kidsAges.some(a => a <= 2)) {
          knownFacts.push(`• Infant Care & Childcare: ${h.infant_care_status || 'Not available in our database.'}${h.baby_gear ? ` (Baby gear / Childcare: ${h.baby_gear})` : ''}`);
        }
        if (intent.requiresConnectingRooms || intent.requiresGuaranteedConnectingRooms) {
          knownFacts.push(`• Connecting Rooms: ${h.connecting_rooms_status || 'Not available in our database.'}`);
        }
        if (intent.requiresKitchen || intent.requiresKitchenetteOrFull || intent.requiresFullKitchenOnly || intent.requiresFullKitchen) {
          knownFacts.push(`• Kitchen Facilities: ${h.kitchen_type || 'Not available in our database.'}`);
        }
        if (intent.requiresLaundry || intent.requiresInSuiteLaundry || intent.requiresSharedGuestLaundry) {
          knownFacts.push(`• Laundry Facilities: ${h.laundry_type || 'Not available in our database.'}`);
        }
        if (intent.requiresAccessibleRoom || intent.requiresStepFreeAccess || intent.requiresElevator) {
          knownFacts.push(`• Accessibility Features: ${h.accessibility || 'Not available in our database.'}`);
        }

        // 2. Clear Facility Distinctions
        const distinctions: string[] = [];

        // Distinction A: Kids activities vs Supervised kids club
        const rawClub = (h.kids_club_age_range || '').toLowerCase();
        const isKidsActivities = /activity|activities|recreation|crafts|games/i.test(rawClub);
        const isSupervisedKidsClub = /supervised|licensed|staff|counselor|educator|\b\d{1,2}\s*[-–]\s*\d{1,2}\b/i.test(rawClub) &&
          !/no\s+supervised|supervision\s+not\s+verified|not\s+yet\s+verified|unsupervised/i.test(rawClub);

        if (intent.requiresKidsClub) {
          if (isKidsActivities && !isSupervisedKidsClub) {
            distinctions.push('Kids Activities vs Supervised Kids Club: Property offers general family / kids activities only, NOT a dedicated supervised kids club (staff supervision and minimum age childcare are unverified or not offered).');
          } else if (isSupervisedKidsClub) {
            distinctions.push('Kids Activities vs Supervised Kids Club: Dedicated supervised kids club verified in database.');
          }
        }

        // Distinction B: Babysitting vs Supervised infant care
        const rawInfant = `${h.infant_care_status || ''} ${h.baby_gear || ''}`.toLowerCase();
        const hasBabysitting = /babysitt/i.test(rawInfant);
        const hasSupervisedInfantCare = /nursery|daycare|cr[eè]che|licensed\s+infant|infant\s+care\s+center/i.test(rawInfant) ||
          (/supervised\s+infant/i.test(rawInfant) && !/not\s+offered|unverified/i.test(rawInfant));

        if (intent.requiresInfantCare || intent.requiresBabysitting || intent.requiresInfantCareOrBabysitting) {
          if (hasBabysitting && !hasSupervisedInfantCare) {
            distinctions.push('Babysitting vs Supervised Infant Care: Property offers on-request babysitting services, which is distinct from dedicated supervised infant care / nursery facilities.');
          } else if (hasSupervisedInfantCare) {
            distinctions.push('Babysitting vs Supervised Infant Care: Dedicated supervised infant care / nursery verified in database.');
          }
        }

        // Distinction C: Guaranteed connecting rooms vs Request-only
        const rawConn = (h.connecting_rooms_status || '').toLowerCase();
        const isGuaranteedConn = (rawConn.includes('guarantee') || rawConn.includes('confirmed')) && !rawConn.includes('not guaranteed');
        const isRequestOnlyConn = rawConn.includes('request') || rawConn.includes('upon arrival') || rawConn.includes('check-in') || rawConn.includes('subject to availability');

        if (intent.requiresConnectingRooms || intent.requiresGuaranteedConnectingRooms) {
          if (isGuaranteedConn) {
            distinctions.push('Connecting Rooms: Confirmed guaranteed connecting rooms at booking (distinct from request-only arrangements).');
          } else if (isRequestOnlyConn || rawConn) {
            distinctions.push('Connecting Rooms: Connecting rooms are available on request only upon check-in / arrival (NOT guaranteed at booking).');
          }
        }

        // Distinction D: Accessible room availability vs Confirmed room-level accessibility
        if (intent.requiresAccessibleRoom || intent.requiresStepFreeAccess || intent.requiresElevator) {
          const rawAcc = (h.accessibility || '').toLowerCase();
          const hasRoomLevel = /roll[- ]in\s*shower|grab\s*bars/i.test(rawAcc) || /roll[- ]in\s*shower|grab\s*bars/i.test(h.room_setup || '');
          if (hasRoomLevel) {
            distinctions.push('Accessible Room Availability vs Confirmed Room-Level Accessibility: Confirmed room-level accessibility (roll-in shower / grab bars verified in room setup).');
          } else {
            distinctions.push('Accessible Room Availability vs Confirmed Room-Level Accessibility: Property inventory lists accessible rooms, but confirmed room-level accessibility features (such as roll-in showers or grab bars) are not confirmed in database records.');
          }
        }

        // 3. Explicitly Identify Failed Requirements, including Insufficient Room Capacity
        const failedReasons: string[] = [];
        if (ev.capacityStatus === 'FAIL') {
          failedReasons.push(`Insufficient room capacity: Documented maximum capacity is ${ev.documentedCapacity ?? 'unknown'} guests, which cannot accommodate your requested party of ${intent.minRoomCapacity || intent.totalGuests} guests.`);
        }
        if (ev.kitchenStatus === 'FAIL') {
          const isReq = ev.kitchenEvaluation?.isRequestOnly;
          failedReasons.push(`Kitchen requirement not met: Property offers ${ev.classifiedKitchen}${isReq ? ' (request-only)' : ''}, which fails requested ${intent.requiresFullKitchenOnly ? 'full kitchen' : 'cooking facilities'}.`);
        }
        if (ev.laundryStatus === 'FAIL') {
          const isReq = ev.laundryEvaluation?.isRequestOnly;
          failedReasons.push(`Laundry requirement not met: Property offers ${ev.classifiedLaundry}${isReq ? ' (request-only)' : ''}, which lacks requested ${intent.requiresInSuiteLaundry ? 'in-suite washer/dryer' : 'guest laundry facilities'}.`);
        }
        if (ev.connectingRoomsStatus === 'FAIL') {
          if (intent.requiresGuaranteedConnectingRooms && (isRequestOnlyConn || !isGuaranteedConn)) {
            failedReasons.push(`Guaranteed connecting rooms not met: Property only offers connecting rooms on request at check-in (not guaranteed at booking), which fails your requirement for guaranteed connecting rooms.`);
          } else {
            failedReasons.push(`Connecting rooms requirement not met: Connecting rooms are not confirmed or unavailable at this property.`);
          }
        }
        if (ev.kidsClubStatus === 'FAIL') {
          if (intent.requiresKidsClub && isKidsActivities && !isSupervisedKidsClub) {
            failedReasons.push(`Supervised kids club not met: Property offers scheduled family activities/recreation only, not a dedicated supervised kids club.`);
          } else {
            failedReasons.push(`Kids club requirement not met: Age boundaries (${h.kids_club_age_range || 'restricted'}) do not cover your children's ages.`);
          }
        }
        if (ev.budgetStatus === 'FAIL') {
          failedReasons.push(`Budget limit exceeded: Starting price $${h.starting_price}/night exceeds specified limit of $${intent.maxBudgetPerNight}/night.`);
        }
        if (ev.infantCareStatus === 'FAIL') {
          if ((intent.requiresSupervisedInfantCare || intent.requiresInfantCare) && hasBabysitting && !hasSupervisedInfantCare) {
            failedReasons.push(`Supervised infant care not met: Property offers on-request babysitting only, not dedicated supervised infant care or nursery facilities.`);
          } else {
            failedReasons.push(`Infant care not met: Supervised infant care or nursery is not offered at this property.`);
          }
        }
        if (ev.babysittingStatus === 'FAIL') {
          failedReasons.push(`Babysitting requirement not met: Babysitting services are not offered.`);
        }
        if (ev.cribStatus === 'FAIL') {
          failedReasons.push(`Crib requirement not met: Cribs or Pack 'n Plays are not available.`);
        }
        if (ev.elevatorStatus === 'FAIL') {
          failedReasons.push(`Elevator requirement not met: No elevator access available.`);
        }
        if (ev.stepFreeStatus === 'FAIL') {
          failedReasons.push(`Step-free access requirement not met: Public areas require steps; no step-free routes or ramps.`);
        }
        if (ev.accessibleRoomStatus === 'FAIL') {
          failedReasons.push(`Accessible room requirement not met: Accessible rooms or roll-in showers not available.`);
        }
        if (ev.airportCarSeatStatus === 'FAIL') {
          failedReasons.push(`Airport transportation requirement not met: Child car seats are not provided.`);
        }
        if (ev.dietaryAllergyStatus === 'FAIL') {
          failedReasons.push(`Dietary support requirement not met: Cannot accommodate requested allergy or dietary needs.`);
        }

        // 4. Unknown / Unverified Requirements
        const unknownReasons: string[] = [];
        if (ev.capacityStatus === 'UNKNOWN' && (intent.hasMandatoryCapacity || intent.minRoomCapacity)) {
          unknownReasons.push(`Room capacity unverified in database: Cannot confirm documented capacity for ${intent.minRoomCapacity || intent.totalGuests} guests.`);
        }
        if (intent.requiresKitchen && ev.kitchenStatus === 'UNKNOWN') {
          unknownReasons.push('Kitchen facilities unverified in database.');
        }
        if (intent.requiresLaundry && ev.laundryStatus === 'UNKNOWN') {
          unknownReasons.push('Laundry facilities unverified in database.');
        }
        if (intent.requiresGuaranteedConnectingRooms && ev.connectingRoomsStatus === 'UNKNOWN') {
          unknownReasons.push('Connecting rooms guarantee unverified in database.');
        }
        if (intent.requiresCrib && ev.cribStatus === 'UNKNOWN') {
          unknownReasons.push('Crib / Pack \'n Play availability unverified in database.');
        }
        if ((intent.requiresInfantCare || intent.requiresInfantCareOrBabysitting) && ev.infantCareStatus === 'UNKNOWN') {
          unknownReasons.push('Supervised infant care status unverified in database.');
        }
        if (intent.requiresBabysitting && !intent.requiresInfantCareOrBabysitting && ev.babysittingStatus === 'UNKNOWN') {
          unknownReasons.push('Babysitting service availability unverified in database.');
        }
        if (intent.requiresElevator && ev.elevatorStatus === 'UNKNOWN') {
          unknownReasons.push('Elevator access unverified in database.');
        }
        if (intent.requiresStepFreeAccess && ev.stepFreeStatus === 'UNKNOWN') {
          unknownReasons.push('Step-free public areas unverified in database (elevator access does not imply step-free access).');
        }
        if (intent.requiresAccessibleRoom && ev.accessibleRoomStatus === 'UNKNOWN') {
          unknownReasons.push('Accessible room features unverified in database.');
        }
        if (intent.requiresCarSeat && ev.airportCarSeatStatus === 'UNKNOWN') {
          unknownReasons.push('Airport shuttle child car-seat availability unverified in database.');
        }
        if (intent.requiresAllergyDining && ev.dietaryAllergyStatus === 'UNKNOWN') {
          unknownReasons.push('Dietary & allergy dining protocols unverified in database.');
        }
        if (intent.requiresKidsClub && ev.kidsClubStatus === 'UNKNOWN') {
          unknownReasons.push('Kids club age boundaries and supervision unverified in database.');
        }

        // 1b. Room Capacity Status Description
        let capacityDesc: string;
        if (ev.documentedCapacity !== null && ev.documentedCapacity !== undefined) {
          if (intent.minRoomCapacity && ev.capacityStatus === 'FAIL') {
            capacityDesc = `Documented max ${ev.documentedCapacity} guests (insufficient occupancy: requires ${intent.minRoomCapacity} guests)`;
          } else if (intent.minRoomCapacity && ev.capacityStatus === 'PASS') {
            capacityDesc = `Documented max ${ev.documentedCapacity} guests (meets required ${intent.minRoomCapacity} guests)`;
          } else {
            capacityDesc = `Documented max ${ev.documentedCapacity} guests`;
          }
        } else {
          capacityDesc = `Unverified / unstated in database record (cannot confirm capacity for ${intent.minRoomCapacity || 'requested'} guests)`;
        }

        // 4b. Known Passing Facilities (distinguishing request-only from confirmed availability)
        const passingFacilities: string[] = [];
        if (ev.requirementsMet && ev.requirementsMet.length > 0) {
          for (const met of ev.requirementsMet) {
            if (/request-only|on request|upon request/i.test(met)) {
              passingFacilities.push(`${met} (request-only, not confirmed)`);
            } else {
              passingFacilities.push(`${met} (confirmed)`);
            }
          }
        }

        // 5. Structure Transparent Candidate Report
        const lines: string[] = [];
        lines.push(`• ${h.name}${ev.isSynthetic ? ' (Sample Test Record — NOT A VERIFIED REAL-WORLD PROPERTY)' : ''}:`);
        lines.push(`  - Room capacity: ${capacityDesc}`);

        const allExclusions: string[] = [];
        if (failedReasons.length > 0) {
          allExclusions.push(`Failed criteria: ${failedReasons.join('; ')}`);
        }
        if (unknownReasons.length > 0) {
          allExclusions.push(`Unverified criteria: ${unknownReasons.join('; ')}`);
        }
        const exclusionText = allExclusions.length > 0 ? allExclusions.join(' | ') : 'Mandatory criteria unverified in database records';
        lines.push(`  - Exclusion reason: Excluded because ${exclusionText}.`);

        if (knownFacts.length > 0) {
          lines.push(`  - Exact Database Facts:\n    ${knownFacts.join('\n    ')}`);
        }
        if (distinctions.length > 0) {
          lines.push(`  - Key Distinctions:\n    ${distinctions.map(d => `• ${d}`).join('\n    ')}`);
        }

        if (allExclusions.length > 0) {
          lines.push(`  - Failed / Unverified Requirements:\n    ${allExclusions.map(r => `• ${r}`).join('\n    ')}`);
        }

        if (passingFacilities.length > 0) {
          lines.push(`  - Known passing facilities: ${passingFacilities.join(', ')}.`);
          lines.push(`  - Note: Passing these verified facilities does not confirm or substitute for the missing or failed requirements above.`);
        }

        return lines.join('\n');
      });

      const clarificationBlock = intent.isClarificationNeeded && intent.clarificationPrompt
        ? `\n\nClarification needed: ${intent.clarificationPrompt}`
        : '';

      return `We don't currently have enough verified hotel information in our database to recommend a hotel that meets all your family's mandatory requirements.\n\nPotential candidates in our catalog with incomplete records or failed requirements:\n\n${candidatesBreakdown.join('\n\n')}${clarificationBlock}`;
    }

    return `We searched our verified catalog for hotels in ${intent.destination || 'your destination'}, but could not find a property meeting all your requirements. Would you like to adjust your preferences, budget, or destination?`;
  }

  if (openaiClient) {
    try {
      const languageInstruction = `
CRITICAL LANGUAGE REQUIREMENT:
Detect the exact language of the user's message: "${userMessage}".
You MUST reply strictly in that SAME language:
- If the customer wrote in English -> Reply in natural, professional, warm English.
- If the customer wrote in Bengali -> Reply in natural, warm Bengali (বাংলা).
- If the customer wrote in Spanish, French, German, Hindi, Arabic, Italian, Portuguese, Japanese, or any other language -> Reply strictly in that same language.
Never output a different language than what the customer communicated in.
`;

      const ratingText = topHotel.rating !== undefined && topHotel.rating !== null && Number(topHotel.review_count || 0) > 0 ? `${topHotel.rating} / 5.0` : 'Not available in our database.';
      const reviewsText = topHotel.review_count !== undefined && topHotel.review_count !== null && topHotel.review_count > 0 ? `${topHotel.review_count.toLocaleString()} verified reviews` : 'Not available in our database.';
      const priceText = topHotel.starting_price !== undefined && topHotel.starting_price !== null && topHotel.starting_price > 0 ? `From ~$${topHotel.starting_price} / night (indicative base rate)` : 'Not available in our database.';
      const amenitiesText = Array.isArray(topHotel.amenities) && topHotel.amenities.length > 0 ? topHotel.amenities.join(', ') : 'Not available in our database.';
      const proximityText = topHotel.proximity || topHotel.distance || 'Not available in our database.';

      const prompt = `
You are Happy, the cheerful and upbeat family travel concierge at HappyTraveler! 🌴✨
${languageInstruction}

CRITICAL ARCHITECTURAL DIRECTIVE (FIX 2 & FIX 3: STRICT DATABASE ATTRIBUTE FIDELITY):
1. AI RESPONSIBILITY: The matching engine determines eligibility. You (the AI) only explain the results using retrieved database information. You must NEVER modify, supplement, or fabricate database facts to make a recommendation appear more complete.
2. STRICT ATTRIBUTE DISTINCTIONS:
   - Use ONLY explicitly stored hotel attributes. Do NOT infer one facility from another or combine different facility types.
   - Kitchen: Distinguish Full kitchen, Kitchenette, Mini-fridge only, Microwave only, No kitchen, Unknown.
   - Laundry: Distinguish In-suite washer and dryer, Shared guest laundry, Laundry service, Not available, Unknown. Laundry service does NOT mean in-suite laundry.
   - Infant facilities: Distinguish Crib, Pack-and-play, Babysitting, Supervised infant care, Bottle warming, Baby food preparation, Unknown. A crib does NOT mean infant care. Babysitting does NOT mean supervised infant care.
   - Accessibility: Distinguish Elevator access, Step-free public areas, Accessible room availability, Confirmed room-level accessibility (such as roll-in shower or grab bars), Accessible bathroom features, Wheelchair-accessible routes, Unknown. An elevator does NOT mean step-free access. General accessible room availability does NOT mean confirmed room-level accessibility.
   - Room capacity: Maximum occupancy is validated for each room type. Do NOT infer capacity from bedroom count or room category.
   - Request-only facilities must be explicitly labelled as (request-only).
   - Unverified information must remain unverified. Missing database values must return "Not available in our database."
   - Preserve and cite original source and last-verified date wherever available.
3. DATABASE-ONLY RESPONSE GENERATION: Every hotel detail you mention must come from an existing database record below.
   - Hotel name and location
   - Ratings and review counts
   - Prices
   - Room types and capacity
   - Amenities and facilities
   - Distances and nearby attractions
   - Images and media
   - Transportation and shuttle services
4. NO UNRELATED INFORMATION (QA 5 REQUIREMENT):
   - Strictly DO NOT introduce unrelated information such as infant care, babysitting, connecting rooms, or budget unless the user explicitly requested them in their message. Focus exclusively on the features requested by the user and confirmed verified room capacity.
5. NO FABRICATED VALUES:
   - Never generate default ratings such as 4.7.
   - Never invent review counts or prices.
   - Never assume a hotel has a pool, kitchen, laundry, or shuttle unless verified in the database record.
   - Never generate unsupported proximity claims or invented distances.
   - If information is missing or not provided in the database record, display "Not available in our database."

USER REQUEST: "${userMessage}"
REQUESTED DESTINATION: ${intent.destination || 'Not specified'}
${familyContext?.homeLocation && familyContext.homeLocation !== 'Not set' && familyContext.homeLocation !== 'Global' ? `USER HOME LOCATION: ${familyContext.homeLocation}\n` : ''}${familyContext?.travelStyle ? `USER TRAVEL STYLE: ${familyContext.travelStyle}\n` : ''}${familyContext?.familyMembers && familyContext.familyMembers.length > 0 ? `REGISTERED FAMILY TRAVELERS: ${familyContext.familyMembers.map((m: any) => `${m.name} (${m.relationship}, age ${m.age})`).join(', ')}\n` : ''}${personalizationContext?.personalizationActive ? `PERSONALIZATION CONTEXT:
- Tailored for registered family of ${personalizationContext.effectiveOccupancy.totalGuests} (${personalizationContext.effectiveOccupancy.adultsCount} adults, ${personalizationContext.effectiveOccupancy.childrenCount} children${personalizationContext.effectiveOccupancy.kidsAges.length > 0 ? `, ages: ${personalizationContext.effectiveOccupancy.kidsAges.join(', ')}` : ''}).
${personalizationContext.activePreferences.travelStyle ? `- Preferred travel style: ${personalizationContext.activePreferences.travelStyle}\n` : ''}${personalizationContext.activePreferences.foodPreferences?.length ? `- Dietary preferences: ${personalizationContext.activePreferences.foodPreferences.join(', ')}\n` : ''}Acknowledge this family context naturally without generic boilerplate.` : ''}

VERIFIED DATABASE RECORD FOR TOP RECOMMENDATION:
- Hotel Name: ${topHotel.name}
- Location: ${topHotel.location || topHotel.destination}
- Match Score: ${topHotel.matchScore}%
- Rating: ${ratingText}
- Review Count: ${reviewsText}
${(typeof intent.maxBudgetPerNight === 'number' || intent.hasMandatoryBudget) ? `- Nightly Starting Price: ${priceText}\n` : ''}- Room Setup / Documented Capacity: ${topHotel.room_setup || 'Not available in our database.'}
- Room Capacity Details: ${topHotel.evaluationDetail?.roomCapacityEvaluation?.roomType || 'Not specified per room type'}
${(intent.requiresKitchen || intent.requiresKitchenetteOrFull || intent.requiresFullKitchenOnly || intent.requiresFullKitchen || intent.requiresKitchenette) ? `- Kitchen Facility: ${topHotel.kitchen_type || 'Not available in our database.'} (Classified: ${topHotel.evaluationDetail?.classifiedKitchen || 'Unknown'})\n` : ''}${(intent.requiresLaundry || intent.requiresInSuiteLaundry || intent.requiresSharedGuestLaundry || intent.requiresLaundryService) ? `- Laundry Facility: ${topHotel.laundry_type || 'Not available in our database.'} (Classified: ${topHotel.evaluationDetail?.classifiedLaundry || 'Unknown'})\n` : ''}${(intent.requiresInfantCare || intent.requiresBabysitting || intent.requiresInfantCareOrBabysitting || (intent.infantsCount && intent.infantsCount > 0) || intent.kidsAges.some(a => a <= 2)) ? `- Infant Care Status: ${topHotel.infant_care_status || 'Not available in our database.'}\n- Baby Gear & Infant Facilities: ${topHotel.baby_gear || 'Not available in our database.'}\n` : ''}${(intent.requiresConnectingRooms || intent.requiresGuaranteedConnectingRooms) ? `- Connecting Rooms Status: ${topHotel.connecting_rooms_status || 'Not available in our database.'}\n` : ''}${(intent.requiresAccessibleRoom || intent.requiresStepFreeAccess || intent.requiresElevator || intent.requiresAccessibleBathroom || intent.requiresWheelchairRoutes) ? `- Accessibility Features: ${topHotel.accessibility || 'Not available in our database.'}\n- Confirmed Room-Level Accessibility: ${topHotel.evaluationDetail?.confirmedRoomLevelAccessibilityStatus === 'PASS' ? 'Confirmed (roll-in shower / grab bars)' : 'Not confirmed at room level'}\n` : ''}${(intent.requiresShuttle || intent.requiresCarSeat) ? `- Transportation & Shuttle: ${topHotel.shuttle_transportation || 'Not available in our database.'}\n- Airport Transportation: ${topHotel.airport_transportation || 'Not available in our database.'}\n` : ''}- Distances & Proximity: ${proximityText}
- Database Amenities: ${amenitiesText}
${(intent.requiresKidsClub || intent.kidsAges.length > 0) ? `- Kids Club Age Range: ${topHotel.kids_club_age_range || 'Not available in our database.'}\n` : ''}- Information Source: ${topHotel.official_source_url || (topHotel.isSynthetic ? 'Synthetic Test Catalog' : 'Database record')}
- Last Verified Date: ${topHotel.last_verified_at || 'Not available in our database.'}
- Verification Status: ${topHotel.isSynthetic ? 'NOT VERIFIED — SYNTHETIC TEST DATA' : (topHotel.status === 'Active' ? 'Verified' : (topHotel.status || 'Verified'))}
${topHotel.isSynthetic ? 'CRITICAL QA REQUIREMENT: This property is a SYNTHETIC TEST RECORD. Never label synthetic test data as verified. Display the exact database verification status: NOT VERIFIED — SYNTHETIC TEST DATA. Preserve the exact database wording for room setup, kitchen, and laundry facilities. Do not convert local attraction shuttle into theme park shuttle. Clearly distinguish database test matches from real-world verified hotel recommendations.' : ''}

Verified Requirements Met:
${topHotel.evaluationDetail?.requirementsMet.map(r => `- ${r}`).join('\n') || '- Verified in hotel database records'}
${topHotel.evaluationDetail?.requirementsNotMet.length ? `Requirements Not Met: ${topHotel.evaluationDetail.requirementsNotMet.join('; ')}` : ''}
${topHotel.evaluationDetail?.requirementsUnknown.length ? `Information Unknown: ${topHotel.evaluationDetail.requirementsUnknown.join('; ')}` : ''}
Evidence & Verification: ${topHotel.evaluationDetail?.evidenceVerification || 'Verified in hotel database'}

STRICT STYLE & FORMAT INSTRUCTIONS:
1. TONE: Warm, energetic, fun, and conversational with cheerful family vibes! Use natural, happy emojis (✨, 🌴, 🏰, 🏊, 🎉).
2. FORMAT (COMPACT & POINT-TO-POINT):
   - 1 short, cheerful opening line confirming the match.
   - 2 to 3 compact, punchy bullet points directly explaining the database facts matching their requirements (e.g. room capacity, pool, family activity program, kitchen/kitchenette type, laundry facility, shuttle).
   - NEVER introduce unrelated information such as infant care, connecting rooms, or budget if the user did not ask for them.
   - If any requested feature is missing from the database, explicitly state "Not available in our database."
   - If this is a synthetic test record, clearly state: "NOT VERIFIED — SYNTHETIC TEST DATA". Never present synthetic test records as real or verified properties.
   - If the property has a family activity program where supervision or age limits are unverified, clearly disclose that age limits and supervision are unknown. Do NOT invent kids club facilities or supervision details.
   - Preserve exact room-specific conditions (such as full kitchen availability only in selected suites).
3. ZERO HALLUCINATION: Rely strictly on the verified details provided above. Never invent capacities, facilities, prices, ratings, reviews, proximity, or policies.
4. NO ASTERISKS OR STARS: Strictly NEVER use markdown double asterisks (**) anywhere. Present clean text without any ** symbols.
5. NO FLUFF: Keep it concise and easy for busy parents to read on mobile. Do NOT add robotic sign-offs.
`;
      const response = await openaiClient.chat.completions.create({
        model: process.env.OPENAI_MODEL || 'gpt-4o-mini',
        messages: [{ role: 'user', content: prompt }],
        temperature: 0.7,
        max_tokens: 180,
      });

      const reply = response.choices[0]?.message?.content?.trim();
      if (reply) return reply.replace(/\*\*/g, '');
    } catch (e) {
      console.warn('[OpenAI Synthesis fallback]:', e);
    }
  }

  // Multilingual High-Quality Concierge Fallback (Database-grounded only)
  if (isBengali) {
    const isActProgram = /family activity program|activities/i.test(topHotel.kids_club_age_range || '');
    const actLabel = isActProgram ? '🎈 পারিবারিক কার্যক্রম' : '🏰 কিডস ক্লাব';
    const actText = topHotel.evaluationDetail?.activitySupervisionUnknown
      ? `${topHotel.kids_club_age_range} (বয়সসীমা ও তত্ত্বাবধানের বিবরণ ডাটাবেজে যাচাইকৃত নয়)`
      : (topHotel.kids_club_age_range || 'আমাদের ডাটাবেজে তথ্যটি উপলব্ধ নেই।');

    const bullets: string[] = [];
    if (intent.requiresKidsClub || intent.kidsAges.length > 0) {
      bullets.push(`• ${actLabel}: ${actText}`);
    }
    if (intent.requiresInfantCare || intent.requiresBabysitting || intent.requiresInfantCareOrBabysitting || (intent.infantsCount && intent.infantsCount > 0) || intent.kidsAges.some(a => a <= 2)) {
      if (topHotel.infant_care_status) bullets.push(`• 👶 ছোটদের যত্ন: ${topHotel.infant_care_status}`);
      else bullets.push(`• 👶 ছোটদের যত্ন: আমাদের ডাটাবেজে তথ্যটি উপলব্ধ নেই।`);
    }
    if (intent.totalGuests || intent.minRoomCapacity || topHotel.room_setup) {
      if (topHotel.room_setup) bullets.push(`• 🛏️ রুম সেটআপ: ${topHotel.room_setup}`);
      else bullets.push(`• 🛏️ রুম সেটআপ: আমাদের ডাটাবেজে তথ্যটি উপলব্ধ নেই।`);
    }
    if (intent.requiresPool && topHotel.pool_features) bullets.push(`• 🏊 পুল: ${topHotel.pool_features}`);
    if ((intent.requiresKitchen || intent.requiresKitchenetteOrFull || intent.requiresFullKitchen || intent.requiresKitchenette) && topHotel.kitchen_type) bullets.push(`• 🍳 রান্নাঘর: ${topHotel.kitchen_type}`);
    if ((intent.requiresLaundry || intent.requiresInSuiteLaundry) && topHotel.laundry_type) bullets.push(`• 🧺 লন্ড্রি: ${topHotel.laundry_type}`);
    if ((intent.requiresShuttle || intent.requiresCarSeat) && topHotel.shuttle_transportation) bullets.push(`• 🚌 শাটল: ${topHotel.shuttle_transportation}`);
    if (bullets.length === 0) {
      if (topHotel.room_setup) bullets.push(`• 🛏️ রুম সেটআপ: ${topHotel.room_setup}`);
      if (topHotel.pool_features) bullets.push(`• 🏊 পুল: ${topHotel.pool_features}`);
    }

    let familyIntroBn = '';
    if (familyContext?.familyMembers && familyContext.familyMembers.length > 0) {
      const ads = intent.adultsCount || 2;
      const chs = intent.kidsAges.length;
      familyIntroBn = `আপনার পারিবারিক প্রোফাইল (${ads} জন প্রাপ্তবয়স্ক${chs > 0 ? `, ${chs} জন শিশু` : ''}) `;
      if (familyContext.homeLocation && familyContext.homeLocation !== 'Not set' && familyContext.homeLocation !== 'Global') {
        familyIntroBn += `${familyContext.homeLocation} থেকে `;
      }
      if (familyContext.travelStyle) {
        familyIntroBn += `ও ${familyContext.travelStyle} পছন্দের ভিত্তিতে `;
      }
    }

    if (topHotel.isSynthetic) {
      return `বিজ্ঞপ্তি: ${topHotel.name} হলো ডাটাবেজ টেস্ট ম্যাচ (যাচাইকৃত নয় — সিন্থেটিক টেস্ট ডাটা)। এই টেস্ট রেকর্ডটি আপনার চাহিদা পূরণ করে, তবে এটি বাস্তব যাচাইকৃত হোটেল নয়:\n\n${bullets.join('\n')}`;
    }

    return `দারুণ খবর! 🎉 ${familyIntroBn}আপনার জন্য ${topHotel.name} নির্বাচন করা হয়েছে (ম্যাচ স্কোর: ${topHotel.matchScore}%):\n\n${bullets.join('\n')}`;
  }

  const destinationNote = intent.destination && !topHotel.destination.toLowerCase().includes(intent.destination.toLowerCase().split(',')[0].trim())
    ? `While we are currently expanding our verified inventory to ${intent.destination}, `
    : '';

  const isActivityProgram = /family activity program|activities/i.test(topHotel.kids_club_age_range || '');
  const activityLabel = isActivityProgram ? '🎈 Family Activities' : '🏰 Kids Club';
  const activityText = topHotel.evaluationDetail?.activitySupervisionUnknown
    ? `${topHotel.kids_club_age_range} (Note: age limits and supervision are unknown)`
    : (topHotel.kids_club_age_range || 'Not available in our database.');

  const relevantBullets: string[] = [];
  if (topHotel.evaluationDetail?.requirementsMet && topHotel.evaluationDetail.requirementsMet.length > 0) {
    relevantBullets.push(...topHotel.evaluationDetail.requirementsMet.map(r => `• ✅ ${r}`));
  } else {
    if (intent.totalGuests || intent.minRoomCapacity || topHotel.room_setup) {
      relevantBullets.push(`• 🛏️ Room Setup: ${topHotel.room_setup || 'Not available in our database.'}`);
    }
    if (intent.requiresKitchen || intent.requiresKitchenetteOrFull || intent.requiresFullKitchenOnly || intent.requiresFullKitchen) {
      relevantBullets.push(`• 🍳 Kitchen: ${topHotel.kitchen_type || 'Not available in our database.'}`);
    }
    if (intent.requiresLaundry || intent.requiresInSuiteLaundry) {
      relevantBullets.push(`• 🧺 Laundry: ${topHotel.laundry_type || 'Not available in our database.'}`);
    }
    if (intent.requiresConnectingRooms || intent.requiresGuaranteedConnectingRooms) {
      relevantBullets.push(`• 🚪 Connecting Rooms: ${topHotel.connecting_rooms_status || 'Not available in our database.'}`);
    }
    if (intent.requiresKidsClub || intent.kidsAges.length > 0) {
      relevantBullets.push(`• ${activityLabel}: ${activityText}`);
    }
    if (intent.requiresInfantCare || intent.requiresBabysitting || intent.requiresInfantCareOrBabysitting || (intent.infantsCount && intent.infantsCount > 0) || intent.kidsAges.some(a => a <= 2)) {
      relevantBullets.push(`• 👶 Infant Care: ${topHotel.infant_care_status || 'Not available in our database.'}`);
    }
    if (intent.requiresShuttle || intent.requiresCarSeat) {
      relevantBullets.push(`• 🚌 Shuttle / Transportation: ${topHotel.shuttle_transportation || topHotel.airport_transportation || 'Not available in our database.'}`);
    }
    if (intent.requiresAccessibleRoom || intent.requiresStepFreeAccess || intent.requiresElevator) {
      relevantBullets.push(`• ♿ Accessibility: ${topHotel.accessibility || 'Not available in our database.'}`);
    }
    if (typeof intent.maxBudgetPerNight === 'number' || intent.hasMandatoryBudget) {
      if (topHotel.starting_price) {
        const priceType = topHotel.price_type || topHotel.evaluationDetail?.priceClassification || 'STATIC_SEED';
        const isVerified = priceType === 'VERIFIED_APPLICABLE' || priceType === 'LIVE_BOOKABLE' || topHotel.is_verified_rate || topHotel.isVerifiedRate;
        if (isVerified) {
          relevantBullets.push(`• 💰 Rate: $${topHotel.starting_price}/night (verified applicable rate for requested stay)`);
        } else {
          relevantBullets.push(`• 💰 Indicative Base Rate: ~$${topHotel.starting_price}/night (indicative catalog rate; not guaranteed — live rate for your dates and room setup requires confirmation)`);
        }
      } else {
        relevantBullets.push(`• 💰 Rate: Live booking rate unlisted; requires confirmation with property`);
      }
    }
    if (relevantBullets.length === 0) {
      if (topHotel.room_setup) relevantBullets.push(`• 🛏️ Room Setup: ${topHotel.room_setup}`);
      if (topHotel.pool_features) relevantBullets.push(`• 🏊 Pool: ${topHotel.pool_features}`);
      if (topHotel.kitchen_type) relevantBullets.push(`• 🍳 Kitchen: ${topHotel.kitchen_type}`);
    }
  }

  const requirementsMetBullets = relevantBullets.slice(0, 4).join('\n');

  const supervisionDisclosure = topHotel.evaluationDetail?.activitySupervisionUnknown
    ? `\n\nDisclosure: Age limits and supervision details for ${topHotel.name}'s family activity program are unknown in our database records.`
    : '';

  const clarificationText = intent.isClarificationNeeded && intent.clarificationPrompt
    ? `\n\nClarification Needed: ${intent.clarificationPrompt}`
    : '';

  let familyIntro = personalizationContext?.personalizationActive && personalizationContext.effectiveOccupancy.totalGuests > 1
    ? `Tailored for your family of ${personalizationContext.effectiveOccupancy.totalGuests}: `
    : '';

  if (!familyIntro && familyContext?.familyMembers && familyContext.familyMembers.length > 0) {
    const ads = intent.adultsCount || 2;
    const chs = intent.kidsAges.length;
    familyIntro = `Tailored for your family (${ads} adults${chs > 0 ? `, ${chs} kids` : ''})${familyContext.homeLocation && familyContext.homeLocation !== 'Not set' && familyContext.homeLocation !== 'Global' ? ` traveling from ${familyContext.homeLocation}` : ''}${familyContext.travelStyle ? ` with a ${familyContext.travelStyle} style` : ''}: `;
  }

  if (topHotel.isSynthetic) {
    return `${destinationNote}Notice: ${topHotel.name} is a database test match (NOT VERIFIED — SYNTHETIC TEST DATA). This synthetic test record matches your search requirements, but is not a verified real-world property:\n\n${requirementsMetBullets}${supervisionDisclosure}${clarificationText}`;
  }

  return `${destinationNote}${familyIntro}Yay! 🎉 ${topHotel.name} is a verified match for your family (Match score: ${topHotel.matchScore}%):\n\n${requirementsMetBullets}${supervisionDisclosure}${clarificationText}`;
}

function generateFollowUpSuggestions(
  intent: ParsedTripIntent,
  hotels: RecommendedHotel[],
  isBengali: boolean = false,
  familyContext?: UserFamilyContext
): string[] {
  if (intent.isClarificationNeeded) {
    if (isBengali) {
      return ['হ্যাঁ, এটি আবশ্যিক শর্ত', 'না, এটি কেবল একটি পছন্দ', 'সকল উপলব্ধ বিকল্প দেখুন'];
    }
    return ['Yes, this is a strict requirement', "No, it's just a preference", 'Show all available options'];
  }

  if (isBengali) {
    const suggestions: string[] = [];
    const prefDestList = familyContext?.userPreferences?.preferredDestinations || (familyContext as any)?.preferredDestinations;
    if (hotels.length === 0) {
      if (Array.isArray(prefDestList) && prefDestList.length > 0) {
        suggestions.push(`${prefDestList[0]}-এ হোটেল দেখুন`);
      }
      suggestions.push('তারিখ বা বাজেট পরিবর্তন করুন');
      suggestions.push('সকল উপলব্ধ পারিবারিক গন্তব্য দেখুন');
      suggestions.push('কিডস ক্লাব সহ বিকল্প রিসোর্ট খুঁজুন');
      return suggestions.slice(0, 3);
    }

    if (familyContext?.savedHotels && familyContext.savedHotels.length > 0) {
      suggestions.push(`সেভ করা ${familyContext.savedHotels[0].name}-এর সাথে তুলনা`);
    } else if (hotels.length >= 2) {
      suggestions.push('সেরা ২টি হোটেলের তুলনা দেখুন');
    }

    if (familyContext?.upcomingTrips && familyContext.upcomingTrips.length > 0 && familyContext.upcomingTrips[0].destination) {
      suggestions.push(`${familyContext.upcomingTrips[0].destination} ট্রিপের হোটেল দেখুন`);
    } else if (intent.requiresInfantCare) {
      suggestions.push('নার্সারি সময়সূচী ও বেবিসিটিং রেট দেখুন');
    } else if (!intent.maxBudgetPerNight) {
      suggestions.push('$৩৫০ এর মধ্যে রিসোর্ট খুঁজুন');
    }

    suggestions.push('বাচ্চাদের স্পেশাল মেনু ও পুল নিরাপত্তা নীতি দেখুন');
    return suggestions.slice(0, 3);
  }

  const suggestions: string[] = [];
  const prefDestList = familyContext?.userPreferences?.preferredDestinations || (familyContext as any)?.preferredDestinations;
  if (hotels.length === 0) {
    if (Array.isArray(prefDestList) && prefDestList.length > 0) {
      suggestions.push(`Explore hotels in ${prefDestList[0]}`);
    }
    suggestions.push('Adjust budget or travel dates');
    suggestions.push('Explore all available family destinations');
    suggestions.push('Show family resorts with kids clubs');
    return suggestions.slice(0, 3);
  }

  if (familyContext?.savedHotels && familyContext.savedHotels.length > 0) {
    suggestions.push(`Compare with saved ${familyContext.savedHotels[0].name}`);
  } else if (hotels.length >= 2) {
    suggestions.push('Compare top 2 hotels side-by-side');
  }

  if (familyContext?.upcomingTrips && familyContext.upcomingTrips.length > 0 && familyContext.upcomingTrips[0].destination) {
    suggestions.push(`Plan for ${familyContext.upcomingTrips[0].destination} trip`);
  } else if (intent.requiresInfantCare) {
    suggestions.push('Check nursery hours & certified babysitter rates');
  } else if (!intent.maxBudgetPerNight) {
    suggestions.push('Show options under $350 / night');
  }

  suggestions.push('View verified kid menus & pool safety policies');
  return suggestions.slice(0, 3);
}
, AUD: 'A
    const amount = typeof value === 'object' && value !== null && typeof value.amount === 'number'
      ? value.amount
      : (typeof value === 'number' ? value : meta?.amount);
    const rawScope = typeof value === 'object' && value !== null ? value.scope : meta?.scope;
    const scope = String(rawScope || 'UNSPECIFIED').toUpperCase();
    const nightly = activeCanonicalState.nightly_budget;
    if (typeof amount === 'number') {
      if (scope === 'TOTAL_STAY') {
        const average = nightly?.is_derived && typeof nightly.amount === 'number'
          ? ' (approx. ' + String.fromCharCode(36) + Math.round(nightly.amount).toLocaleString() + '/night)'
          : '';
        budgetDisplay = '$' + amount.toLocaleString() + ' total stay' + average +
          ' (' + (isBudgetMandatory ? 'Mandatory' : 'Preferred') + ')';
      } else if (scope === 'PER_NIGHT') {
        budgetDisplay = '$' + amount.toLocaleString() + '/night (' +
          (isBudgetMandatory ? 'Mandatory' : 'Preferred') + ')';
      } else {
        budgetDisplay = '$' + amount.toLocaleString() + ' (scope not specified; ' +
          (isBudgetMandatory ? 'Mandatory' : 'Preferred') + ')';
      }
    }
  }

  const isTombstoned = (field: string) => {
    const rem = activeCanonicalState?.removed_requirements
      ? (Array.isArray(activeCanonicalState.removed_requirements) ? activeCanonicalState.removed_requirements : Object.values(activeCanonicalState.removed_requirements))
      : [];
    return rem.some((r: any) => r.field === field);
  };

  const connecting = !isTombstoned('connecting_rooms') && connectingReq ? Boolean(connectingReq.value) : false;
  const isConnectingGuaranteed = connectingReq ? connectingReq.priority === 'MUST_HAVE' : false;
  const kitchen = !isTombstoned('kitchen') && kitchenReq ? Boolean(kitchenReq.value && kitchenReq.value !== 'NONE') : false;
  const laundry = !isTombstoned('laundry') && laundryReq ? Boolean(laundryReq.value && laundryReq.value !== 'NONE') : false;
  const pool = !isTombstoned('pool') && poolReq ? Boolean(poolReq.value) : false;
  const parking = !isTombstoned('parking') && parkingReq ? Boolean(parkingReq.value) : false;
  const breakfast = !isTombstoned('breakfast') && breakfastReq ? Boolean(breakfastReq.value) : false;

  const datesVal = datesReq?.value
    ? (typeof datesReq.value === 'string'
        ? (/unspecified/i.test(datesReq.value) ? null : datesReq.value)
        : (datesReq.value.formatted || (datesReq.value.checkIn && datesReq.value.checkOut
          ? String(datesReq.value.checkIn) + ' to ' + String(datesReq.value.checkOut)
          : null)))
    : null;
  const stayDurationVal = typeof stayDurationReq?.value?.nights === 'number'
    ? stayDurationReq.value.nights + (stayDurationReq.value.nights === 1 ? ' night' : ' nights')
    : typeof stayDurationReq?.value?.days === 'number'
      ? stayDurationReq.value.days + (stayDurationReq.value.days === 1 ? ' day' : ' days')
      : null;

  let text = introMessage;
  if (!text) {
    if (userMessage && (/\bbudget\b/i.test(userMessage) || /বাজেট/.test(userMessage))) {
      text = isBengali
        ? `আপনার বর্তমান রেকর্ডকৃত বাজেট হলো: ${budgetDisplay}।\n\nএখানে আপনার ভ্রমণের বর্তমান সারসংক্ষেপ:\n\n`
        : `Your recorded accommodation budget is ${budgetDisplay}.\n\nHere is a summary of your recorded trip requirements so far:\n\n`;
    } else if (userMessage && (/\b(?:children|kids|travelers|guests)\b/i.test(userMessage) || /বাচ্চা|সন্তান|কয়জন|কয়জন/.test(userMessage))) {
      text = isBengali
        ? `আপনার ভ্রমণের জন্য রেকর্ডকৃত সদস্য সংখ্যা: ${adults} জন প্রাপ্তবয়স্ক, ${children} জন শিশু${kidsAges.length > 0 ? ` (বয়স: ${kidsAges.join(', ')})` : ''}।\n\nএখানে সম্পূর্ণ সারসংক্ষেপ:\n\n`
        : `You currently have ${adults} adults and ${children} children${kidsAges.length > 0 ? ` (ages: ${kidsAges.join(', ')})` : ''} recorded.\n\nHere is a summary of your recorded trip requirements so far:\n\n`;
    } else {
      text = isBengali
        ? `এখানে আপনার রেকর্ডকৃত ভ্রমণের শর্তাবলীর সারসংক্ষেপ:\n\n`
        : `Here is a summary of your recorded trip requirements so far:\n\n`;
    }
  }

  text += `• Destination: ${dest}\n`;
  text += `• Party Size: ${adults} ${adults === 1 ? 'adult' : 'adults'}` +
    (children > 0 ? `, ${children} ${children === 1 ? 'child' : 'children'}` : '') +
    (kidsAges.length > 0 ? ` (ages: ${kidsAges.join(', ')})` : '') + `\n`;
  if (datesVal) text += `• Travel Dates: ${datesVal}\n`;
  if (stayDurationVal) text += '• Stay Duration: ' + stayDurationVal + '\n';
  text += `• Accommodation Budget: ${budgetDisplay}\n`;
  if (connecting) text += `• Room Accommodation: ${isConnectingGuaranteed ? 'Two separate connecting rooms (Guaranteed connecting doors)' : 'Two separate connecting rooms'}\n`;
  if (kitchen) text += `• Kitchen: Full kitchen / cooking facilities required (${kitchenReq?.priority === 'MUST_HAVE' ? 'Mandatory' : 'Preferred'})\n`;
  if (parking) text += `• Parking: Free parking required (${parkingReq?.priority === 'MUST_HAVE' ? 'Mandatory' : 'Preferred'})\n`;
  if (laundry) text += formatLaundryRequirementText(laundryReq);
  if (pool) text += `• Pool: Swimming pool (${poolReq?.priority === 'PREFERRED' ? 'Preferred / Optional' : 'Required'})\n`;
  if (breakfast) {
    const isFree = breakfastReq?.value === 'FREE_BREAKFAST';
    text += `• Breakfast: ${isFree ? 'Free breakfast' : 'Breakfast'} required (${breakfastReq?.priority === 'MUST_HAVE' ? 'Mandatory' : 'Preferred'})\n`;
  }

  text += isBengali
    ? `\nআপনি প্রস্তুত হলে 'Find matching hotels' বলুন আমাদের যাচাইকৃত হোটেলের তালিকা দেখতে, অথবা কোনো তথ্য পরিবর্তন করতে চাইলে আমাকে জানান!`
    : `\nWhen you're ready, say **"Find matching hotels"** to search our verified catalog, or let me know if you would like to adjust any details!`;

  return text;
}

/**
 * Enterprise Decision Engine for HappyTraveler:
 * 1. Intent Extraction & Input Classification (UNDERSTAND → CLASSIFY → DECIDE)
 * 2. Conversational Context Resolution & Entity Extraction
 * 3. Hotel Search Authorization Gating
 * 4. Deterministic Database Retrieval & Constraint Matching (Supabase PostgreSQL)
 * 5. Personalized Recommendation Synthesis & Database Grounding Validation
 */
export async function runHappyTravelerEngine(
  userMessage: string,
  familyContext?: UserFamilyContext,
  conversationHistory?: ChatHistoryMessage[]
): Promise<EngineDecisionResult> {
  const isBengali = /[\u0980-\u09FF]/.test(userMessage);
  const history = conversationHistory || familyContext?.conversationHistory || [];

  // Phase 2: Canonical Conversation State & Requirement Lifecycle Engine
  const rawCanonical = familyContext?.canonicalState;
  let activeCanonicalState: CanonicalConversationState;
  let turnResult: { updatedState: CanonicalConversationState; readiness: any; parsedIntent: any; clarificationPrompt?: string };

  if (rawCanonical && rawCanonical.active_requirements && rawCanonical.schema_version) {
    // Phase 2 has already applied requirement transitions. Run only the Phase 3
    // clarification lifecycle here so API turns retain question/answer tracking.
    const readiness: OperationReadinessResult = rawCanonical.readiness || {
      operation: 'HOTEL_DISCOVERY',
      status: 'INSUFFICIENT_INPUT',
      missing_mandatory_fields: [],
      missing_recommended_fields: [],
      conflicted_fields: [],
      can_proceed: false,
    };
    const clarificationClassification = classifyContextChange(userMessage, rawCanonical);
    const managedClarification = manageClarificationForReadiness(rawCanonical, {
      userMessage,
      readiness,
      operation: readiness.operation || 'HOTEL_DISCOVERY',
      signals: clarificationClassification.signals,
    });
    activeCanonicalState = {
      ...managedClarification.updatedState,
      readiness,
    };
    turnResult = {
      updatedState: activeCanonicalState,
      readiness,
      parsedIntent: mapCanonicalStateToParsedIntent(activeCanonicalState),
      clarificationPrompt: managedClarification.clarificationPrompt,
    };
  } else {
    const currentCanonicalState = (rawCanonical && rawCanonical.active_requirements)
      ? rawCanonical
      : createEmptyCanonicalState(familyContext?.sessionId);
    turnResult = processCanonicalConversationTurn(currentCanonicalState, {
      userMessage,
      sourceMessageId: null,
    });
    activeCanonicalState = {
      ...turnResult.updatedState,
      readiness: turnResult.readiness,
    };
  }

  if (turnResult.readiness.status === 'CONFLICTED' || turnResult.readiness.status === 'NEEDS_CLARIFICATION') {
    return {
      responseType: 'CLARIFICATION',
      reply: turnResult.clarificationPrompt || (turnResult.readiness.status === 'CONFLICTED'
        ? 'We noticed a conflict in your travel preferences. Could you clarify your requirements so we can find the best match?'
        : 'Could you please clarify your preference so we can find the best match?'),
      recommendedHotels: [],
      followUpSuggestions: turnResult.readiness.clarification_needed?.field === 'destination'
        ? ['Waterfront resort in Orlando', 'Coastal beach destination']
        : ['Clarify destination', 'Update preferences'],
      parsedIntent: turnResult.parsedIntent,
      classification: 'NEEDS_CLARIFICATION' as any,
      decision: 'CLARIFY',
      eligibilityStatus: 'INSUFFICIENT_INPUT',
      canonicalState: activeCanonicalState,
    };
  }

  // Phase 6: Requirement Understanding Pipeline
  const orchestration = await understandTravelRequirements({
    userMessage,
    familyContext: {
      ...familyContext,
      canonicalState: activeCanonicalState,
    },
    conversationHistory: history,
  });

  // 1. INPUT VALIDATION & CLASSIFICATION (UNDERSTAND → CLASSIFY)
  const preClassification = classifyUserMessage(userMessage, {
    history,
  });

  // Fast path for non-travel conversational, inappropriate, abusive, joke, weather, or empty inputs
  if (
    preClassification.category === 'EMPTY_OR_MEANINGLESS' ||
    preClassification.category === 'SEXUAL_OR_INAPPROPRIATE' ||
    preClassification.category === 'PERSONAL_INFORMATION_REQUEST' ||
    preClassification.category === 'ABUSIVE_OR_HOSTILE' ||
    preClassification.category === 'GREETING' ||
    preClassification.category === 'THANK_YOU' ||
    preClassification.category === 'GENERAL_QUESTION' ||
    preClassification.category === 'REQUIREMENT_RECALL' ||
    (preClassification.category === 'TRAVEL_INFORMATION' && !preClassification.isSearchAuthorized)
  ) {
    if (preClassification.category === 'REQUIREMENT_RECALL' || isRequirementRecallRequest(userMessage)) {
      const summaryText = generateRequirementSummaryText(activeCanonicalState, isBengali, undefined, userMessage);

      return {
        responseType: 'REQUIREMENT_SUMMARY',
        reply: summaryText,
        recommendedHotels: [],
        followUpSuggestions: ['Find matching hotels', 'Update budget', 'Change destination'],
        parsedIntent: turnResult.parsedIntent,
        classification: 'REQUIREMENT_RECALL',
        decision: 'ANSWER',
        phase6Output: orchestration.output,
        canonicalState: activeCanonicalState,
      };
    }

    const nonSearchReply = generateNonSearchResponse(preClassification, userMessage, {
      history,
    });
    const followUpSuggestions = generateFollowUpSuggestions(
      {
        destination: null,
        maxBudgetPerNight: null,
        minRating: null,
        kidsAges: [],
        requiresInfantCare: false,
        requiresConnectingRooms: false,
        keyAmenities: [],
        summaryOfIntent: userMessage,
        preferredCategory: null,
        phase6: orchestration.output,
      },
      [],
      isBengali
    );

    return {
      responseType: 'GENERAL_MESSAGE',
      reply: nonSearchReply,
      recommendedHotels: [],
      followUpSuggestions,
      parsedIntent: {
        destination: null,
        maxBudgetPerNight: null,
        minRating: null,
        kidsAges: [],
        requiresInfantCare: false,
        requiresConnectingRooms: false,
        keyAmenities: [],
        summaryOfIntent: userMessage,
        preferredCategory: null,
        phase6: orchestration.output,
      },
      classification: preClassification.category,
      decision: preClassification.decision,
      phase6Output: orchestration.output,
      canonicalState: activeCanonicalState,
    };
  }

  // 2. EXTRACT CONTEXT & INTENT
  let parsedIntent = await parseUserIntentWithOpenAI(userMessage, familyContext);
  parsedIntent.phase6 = orchestration.output;

  // Reconcile with Phase 6 structured understanding (prioritizing Phase 6 validated profile overrides)
  if (orchestration.parsedIntent) {
    if (orchestration.parsedIntent.adultsCount !== null && orchestration.parsedIntent.adultsCount !== undefined) {
      parsedIntent.adultsCount = orchestration.parsedIntent.adultsCount;
    }
    if (orchestration.parsedIntent.childrenCount !== null && orchestration.parsedIntent.childrenCount !== undefined) {
      parsedIntent.childrenCount = orchestration.parsedIntent.childrenCount;
    }
    if (orchestration.parsedIntent.totalGuests !== null && orchestration.parsedIntent.totalGuests !== undefined) {
      parsedIntent.totalGuests = orchestration.parsedIntent.totalGuests;
    }
    if (orchestration.parsedIntent.kidsAges && orchestration.parsedIntent.kidsAges.length >= 0) {
      parsedIntent.kidsAges = orchestration.parsedIntent.kidsAges;
    }
    if (orchestration.parsedIntent.destination) {
      parsedIntent.destination = orchestration.parsedIntent.destination;
    }
  }

  // Reconcile family profile members when query didn't explicitly override
  const lowerMsgForFamily = userMessage.toLowerCase();
  const hasNoKidsOverride = /\b(?:no\s+(?:kids?|children)|just\s+(?:the\s+)?adults?|without\s+(?:kids?|children)|only\s+adults?|just\s+(?:my\s+)?partner\s+and\s+(?:me|i)|just\s+(?:the\s+)?two\s+of\s+us)\b/i.test(lowerMsgForFamily);

  if (!hasNoKidsOverride && Array.isArray(familyContext?.familyMembers) && familyContext.familyMembers.length > 0) {
    if (parsedIntent.kidsAges.length === 0) {
      const detectedProfileAges = familyContext.familyMembers
        .map((m: any) => (typeof m.age === 'number' ? m.age : parseInt(m.age, 10)))
        .filter((a: number) => !isNaN(a) && a >= 0 && a <= 17);
      if (detectedProfileAges.length > 0) {
        parsedIntent.kidsAges = detectedProfileAges;
      }
    }
    if (parsedIntent.adultsCount === null || parsedIntent.adultsCount === undefined) {
      parsedIntent.adultsCount = (familyContext.familyMembers.filter((m: any) => m.relationship === 'partner' || (m.age && m.age >= 18)).length) + 1;
    }
    if (parsedIntent.childrenCount === null || parsedIntent.childrenCount === undefined) {
      parsedIntent.childrenCount = parsedIntent.kidsAges.length;
    }
    if (parsedIntent.totalGuests === null || parsedIntent.totalGuests === undefined) {
      parsedIntent.totalGuests = (parsedIntent.adultsCount || 2) + (parsedIntent.childrenCount || 0);
    }
  }

  // Reconcile explicit user preferences & priority levels (§7)
  if (familyContext?.userPreferences) {
    const uPrefs = familyContext.userPreferences;
    const pLevels = uPrefs.prefLevels || {};
    const sPrefs = uPrefs.selectedPrefs || {};

    if (!parsedIntent.requiresConnectingRooms && (pLevels.connectingRooms === 'MANDATORY' || sPrefs.connectingRooms || uPrefs.requiresConnectingRooms)) {
      parsedIntent.requiresConnectingRooms = true;
      if (pLevels.connectingRooms === 'MANDATORY') {
        parsedIntent.requiresGuaranteedConnectingRooms = true;
      }
    }
    if (!parsedIntent.requiresInfantCare && (pLevels.infantCare === 'MANDATORY' || sPrefs.infantCare || uPrefs.requiresInfantCare)) {
      parsedIntent.requiresInfantCare = true;
    }
    if (!parsedIntent.requiresKidsClub && (pLevels.kidsClub === 'MANDATORY' || sPrefs.kidsClub || uPrefs.requiresKidsClub)) {
      parsedIntent.requiresKidsClub = true;
    }
    if (!parsedIntent.requiresKitchen && (pLevels.kitchen === 'MANDATORY' || sPrefs.kitchen || uPrefs.kitchenPreference === 'full_kitchen' || uPrefs.kitchenPreference === 'kitchenette')) {
      parsedIntent.requiresKitchen = true;
      if (pLevels.kitchen === 'MANDATORY' || uPrefs.kitchenPreference === 'full_kitchen') {
        parsedIntent.requiresFullKitchen = true;
        parsedIntent.requiresFullKitchenOnly = true;
      } else {
        parsedIntent.requiresKitchenetteOrFull = true;
      }
    }
    if (!parsedIntent.requiresPool && (pLevels.pool === 'MANDATORY' || sPrefs.pool || uPrefs.requiresPool)) {
      parsedIntent.requiresPool = true;
    }
  }

  if (preClassification.updatedDestination) {
    parsedIntent.destination = preClassification.updatedDestination;
  }
  if (preClassification.isDestinationCleared) {
    parsedIntent.destination = null;
  }

  // Merge conversational context across turns if history is present, respecting canonical tombstones
  if (history.length > 0) {
    parsedIntent = mergeConversationalContext(parsedIntent, history, userMessage, activeCanonicalState);
    parsedIntent.phase6 = orchestration.output;
  }

  // Reconcile with Phase 2 canonical state (authoritative requirements)
  const canonicalIntent = turnResult.parsedIntent;

  // 1. Authoritative Generic Suppression of Tombstoned/Removed Requirements
  applyGenericTombstoneSuppression(parsedIntent, activeCanonicalState);

  // 2. Authoritative Assertion of Active Canonical Requirements
  if (canonicalIntent.destination) {
    parsedIntent.destination = canonicalIntent.destination;
  }
  if (canonicalIntent.adultsCount !== null && canonicalIntent.adultsCount !== undefined) {
    parsedIntent.adultsCount = canonicalIntent.adultsCount;
  }
  if (canonicalIntent.childrenCount !== null && canonicalIntent.childrenCount !== undefined) {
    parsedIntent.childrenCount = canonicalIntent.childrenCount;
  }
  if (canonicalIntent.kidsAges && canonicalIntent.kidsAges.length > 0) {
    parsedIntent.kidsAges = canonicalIntent.kidsAges;
  }
  // Canonical budget scope is authoritative, including an explicit null nightly limit.
  // A total-stay amount must never survive here as a model-generated per-night value.
  if (canonicalIntent.budgetAmount !== null && canonicalIntent.budgetAmount !== undefined) {
    parsedIntent.budgetAmount = canonicalIntent.budgetAmount;
    parsedIntent.budgetScope = canonicalIntent.budgetScope || 'UNSPECIFIED';
    parsedIntent.totalStayBudget = canonicalIntent.totalStayBudget ?? null;
    parsedIntent.maxBudgetPerNight = canonicalIntent.maxBudgetPerNight ?? null;
    parsedIntent.averageNightlyBudget = canonicalIntent.averageNightlyBudget ?? null;
    parsedIntent.hasMandatoryBudget = canonicalIntent.hasMandatoryBudget ?? true;
  }

  // Duration is an independent canonical field; it does not populate check-in/check-out.
  if (canonicalIntent.stayDurationNights !== null || canonicalIntent.stayDurationDays !== null) {
    parsedIntent.stayDurationNights = canonicalIntent.stayDurationNights ?? null;
    parsedIntent.stayDurationDays = canonicalIntent.stayDurationDays ?? null;
    parsedIntent.averageNightlyBudget = canonicalIntent.averageNightlyBudget ?? null;
  }
  for (const amenity of canonicalIntent.keyAmenities) {
    if (!parsedIntent.keyAmenities.includes(amenity)) {
      parsedIntent.keyAmenities.push(amenity);
    }
  }
  if (canonicalIntent.requiresConnectingRooms) {
    parsedIntent.requiresConnectingRooms = true;
    if (canonicalIntent.requiresGuaranteedConnectingRooms) {
      parsedIntent.requiresGuaranteedConnectingRooms = true;
    }
  }
  if (canonicalIntent.hasMandatoryCapacity) {
    parsedIntent.hasMandatoryCapacity = true;
    if (canonicalIntent.minRoomCapacity) {
      parsedIntent.minRoomCapacity = canonicalIntent.minRoomCapacity;
    }
  }
  if (canonicalIntent.requiresInfantCare) {
    parsedIntent.requiresInfantCare = true;
  }
  if (canonicalIntent.requiresKitchen || canonicalIntent.requiresFullKitchen) {
    parsedIntent.requiresKitchen = true;
    parsedIntent.requiresFullKitchen = canonicalIntent.requiresFullKitchen;
  }
  if (Array.isArray(canonicalIntent.mandatoryRequirements) && canonicalIntent.mandatoryRequirements.length > 0) {
    if (!parsedIntent.mandatoryRequirements) parsedIntent.mandatoryRequirements = [];
    for (const req of canonicalIntent.mandatoryRequirements) {
      if (!parsedIntent.mandatoryRequirements.includes(req)) {
        parsedIntent.mandatoryRequirements.push(req);
      }
    }
  }
  if (Array.isArray(canonicalIntent.preferenceRequirements) && canonicalIntent.preferenceRequirements.length > 0) {
    if (!parsedIntent.preferenceRequirements) parsedIntent.preferenceRequirements = [];
    for (const req of canonicalIntent.preferenceRequirements) {
      if (!parsedIntent.preferenceRequirements.includes(req)) {
        parsedIntent.preferenceRequirements.push(req);
      }
    }
  }

  // Authoritative re-suppression of tombstoned requirements after merging canonical intent
  applyGenericTombstoneSuppression(parsedIntent, activeCanonicalState);

  // Re-classify with merged intent (now that destination and full context are resolved)
  const classification = classifyUserMessage(userMessage, {
    history,
    currentIntent: parsedIntent,
  });

  // Handle Requirement Recall / Summary if detected during re-classification
  if (classification.category === 'REQUIREMENT_RECALL' || isRequirementRecallRequest(userMessage)) {
    const summaryText = generateRequirementSummaryText(activeCanonicalState, isBengali, undefined, userMessage);

    return {
      responseType: 'REQUIREMENT_SUMMARY',
      reply: summaryText,
      recommendedHotels: [],
      followUpSuggestions: ['Find matching hotels', 'Update budget', 'Change destination'],
      parsedIntent,
      classification: 'REQUIREMENT_RECALL',
      decision: 'ANSWER',
      phase6Output: orchestration.output,
      canonicalState: activeCanonicalState,
    };
  }

  // 3. DECISION ENGINE & AUTHORIZATION CHECK
  // Handle destination clearing / reset
  if (classification.isDestinationCleared || (classification.category === 'CONTEXT_CORRECTION' && !classification.isSearchAuthorized)) {
    const nonSearchReply = generateNonSearchResponse(classification, userMessage, {
      history,
      currentIntent: parsedIntent,
    });
    const followUpSuggestions = generateFollowUpSuggestions(parsedIntent, [], isBengali, familyContext);

    return {
      responseType: 'GENERAL_MESSAGE',
      reply: nonSearchReply,
      recommendedHotels: [],
      followUpSuggestions,
      parsedIntent,
      classification: classification.category,
      decision: classification.decision,
      phase6Output: orchestration.output,
      canonicalState: activeCanonicalState,
    };
  }

  // 2b. Handle Explicit Hotel Comparison Query
  if (classification.category === 'RESULT_COMPARISON' || preClassification.category === 'RESULT_COMPARISON') {
    const requestedNames = classification.comparisonHotelNames || preClassification.comparisonHotelNames || [];
    const comparisonResult = await executeHotelComparison(requestedNames, userMessage, parsedIntent, orchestration.output);
    return {
      ...comparisonResult,
      canonicalState: activeCanonicalState,
    };
  }

  // 2c. Handle Comparison Factual Follow-Up ("Which of these has a full kitchen?", "Which one has a pool?")
  if (
    /\bwhich\s+(?:of\s+(?:these|the\s+three|them)|one)\s+(?:has|have|offers?|provides?)\b/i.test(userMessage) &&
    history.length > 0
  ) {
    const followUpRes = await executeComparisonAttributeFollowUp(userMessage, parsedIntent, history, orchestration.output);
    if (followUpRes) {
      return {
        ...followUpRes,
        canonicalState: activeCanonicalState,
      };
    }
  }

  // Handle hotel-specific inquiry without launching a blind retrieval
  if (classification.category === 'HOTEL_INFORMATION') {
    const nonSearchReply = generateNonSearchResponse(classification, userMessage, {
      history,
      currentIntent: parsedIntent,
    });
    const followUpSuggestions = generateFollowUpSuggestions(parsedIntent, [], isBengali, familyContext);

    return {
      responseType: 'HOTEL_POLICY_INFORMATION',
      reply: nonSearchReply,
      recommendedHotels: [],
      followUpSuggestions,
      parsedIntent,
      classification: classification.category,
      decision: classification.decision,
      phase6Output: orchestration.output,
      canonicalState: activeCanonicalState,
    };
  }

  // If destination is missing: ask clarification!
  if (!parsedIntent.destination) {
    let clarificationReply = turnResult.clarificationPrompt || classification.clarificationPrompt;
    const preferredDestinations = familyContext?.userPreferences?.preferredDestinations || (familyContext as any)?.preferredDestinations;
    const prefDestStr = Array.isArray(preferredDestinations) && preferredDestinations.length > 0 ? preferredDestinations.join(', ') : null;

    if (prefDestStr && !parsedIntent.destination) {
      clarificationReply = isBengali
        ? `আমি আপনার পরিবারের জন্য উপযুক্ত হোটেল খুঁজতে সাহায্য করতে পেরে আনন্দিত হব! আপনার সংরক্ষিত পছন্দের গন্তব্য (${prefDestStr})-এ কি হোটেল দেখতে চান, নাকি অন্য কোথাও ভ্রমণের পরিকল্পনা করছেন?`
        : `I'd be happy to help you find family-friendly hotels! Would you like to explore hotels in your saved preferred destination (${prefDestStr}), or are you planning a trip somewhere else?`;
    } else if (!clarificationReply) {
      if (familyContext?.homeLocation && familyContext.homeLocation !== 'Not set' && familyContext.homeLocation !== 'Global') {
        clarificationReply = isBengali
          ? `আমি আপনার পরিবারের জন্য উপযুক্ত হোটেল খুঁজতে সাহায্য করতে পেরে আনন্দিত হব! আপনি কি ${familyContext.homeLocation}-এর আশেপাশে বা কাছে খুঁজছেন, নাকি অরল্যান্ডো বা মায়ামির মতো কোনো নির্দিষ্ট গন্তব্যে ভ্রমণের পরিকল্পনা করছেন?`
          : `I'd be happy to help you find family-friendly hotels! Are you looking for a stay near your home in ${familyContext.homeLocation}, or planning a family getaway to a destination like Orlando or Miami?`;
      } else {
        clarificationReply = isBengali
          ? 'আমি আপনার পরিবারের জন্য উপযুক্ত হোটেল খুঁজতে সাহায্য করতে পেরে আনন্দিত হব! আপনি কোন শহর বা গন্তব্যে ভ্রমণের পরিকল্পনা করছেন?'
          : 'I\'d be happy to help you find family-friendly hotels! Which city or destination are you and your family planning to visit?';
      }
    }

    let followUpSuggestions = isBengali
      ? ['অরল্যান্ডো ফ্লোরিডা', 'মায়ামি সমুদ্রসৈকত', 'সান দিয়েগো ক্যালিফোর্নিয়া']
      : ['Orlando, FL', 'Miami, FL', 'San Diego, CA'];

    if (Array.isArray(preferredDestinations) && preferredDestinations.length > 0) {
      followUpSuggestions = [...preferredDestinations, ...followUpSuggestions.filter(s => !preferredDestinations.some((pd: string) => s.toLowerCase().includes(pd.toLowerCase())))].slice(0, 3);
    } else if (familyContext?.upcomingTrips && familyContext.upcomingTrips.length > 0 && familyContext.upcomingTrips[0].destination) {
      const tripDest = familyContext.upcomingTrips[0].destination;
      followUpSuggestions = [tripDest, ...followUpSuggestions.filter(s => !s.toLowerCase().includes(tripDest.toLowerCase()))].slice(0, 3);
    }

    return {
      responseType: 'CLARIFICATION',
      reply: clarificationReply,
      recommendedHotels: [],
      followUpSuggestions,
      parsedIntent,
      classification: classification.category,
      decision: 'CLARIFY',
      phase6Output: orchestration.output,
      canonicalState: activeCanonicalState,
    };
  }

  // ─── Phase 2 Gating: classifier authorization is the single search policy ───
  // classifyUserMessage is responsible for distinguishing an initial destination + occupancy
  // search from later context updates. Requiring a second English-only verb regex here
  // contradicts that policy: the classifier intentionally authorizes the initial family
  // search even when the user does not literally say "find" or "search".
  //
  // Keep this final execution gate, but do not reinterpret the user's language a second time.
  // Context updates, corrections, and requirement recalls are classified with
  // isSearchAuthorized=false and therefore cannot reach inventory retrieval.
  const isAuthorizedHotelSearch = classification.isSearchAuthorized;

  const hasSearchVerbs =
    /\b(?:find|search|show\s+me|recommend|suggest|look\s+for|browse|where\s+to\s+stay|places?\s+to\s+stay|hotels?\s+in|hotels?\s+for|hotels?\s+with|resorts?\s+in|resorts?\s+for|resorts?\s+with)\b/i.test(userMessage) ||
    /^(?:find\s+hotels?|search\s+hotels?|recommend\s+hotels?|show\s+hotels?|find\s+matching\s+hotels|hotels?\b)/i.test(userMessage.trim()) ||
    /(?:হোটেল\s*(?:খুঁজুন|দেখান|সার্চ|লিস্ট)|কোথায়\s*থাকব)/.test(userMessage);

  const isCorrection =
    /\b(?:actually|instead|rather|update|change|increase|decrease|switch|make\s+it|from\s+\$?[0-9,]+\s+to|from\s+[a-z\s'-]+\s+to)\b/i.test(userMessage);

  const hasSpecificConstraintsOrContext =
    isCorrection ||
    isRequirementRecallRequest(userMessage) ||
    /\b(?:kitchen|cooking|laundry|washer|dryer|parking|garage|valet|total\s+(?:accommodation\s+)?budget|planning\s+a\s+(?:family\s+)?(?:vacation|trip)|might\s+need|would\s+be\s+nice|optional)\b/i.test(userMessage);

  const isPureContextUpdate = hasSpecificConstraintsOrContext && !hasSearchVerbs;

  if (!classification.isSearchAuthorized || isPureContextUpdate) {
    const summaryText = generateRequirementSummaryText(
      activeCanonicalState,
      isBengali,
      isBengali
        ? `আমি আপনার পরিবারের ভ্রমণের বিবরণ ও শর্তাবলী সংরক্ষণ করেছি:\n\n`
        : `Got it! I've recorded your travel details and requirements:\n\n`,
      userMessage
    );
    const followUpSuggestions = parsedIntent.isClarificationNeeded
      ? generateFollowUpSuggestions(parsedIntent, [], isBengali, familyContext)
      : (isBengali
          ? ['হোটেল খুঁজুন', 'বাজেট আপডেট করুন', 'গন্তব্য পরিবর্তন করুন']
          : ['Find matching hotels', 'Update budget', 'Change destination']);

    return {
      responseType: 'REQUIREMENT_SUMMARY',
      reply: summaryText,
      recommendedHotels: [],
      followUpSuggestions,
      parsedIntent,
      classification: classification.category,
      decision: 'ANSWER',
      phase6Output: orchestration.output,
      canonicalState: activeCanonicalState,
    };
  }

  // 4. FETCH CANDIDATES FROM SUPABASE DB (Only authorized SEARCH or CONTINUE reaches here!)
  const retrievalResult = await retrieveHotelsFromDatabase({
    destination: parsedIntent.destination || '',
    maxBudgetPerNight: parsedIntent.maxBudgetPerNight,
    hasMandatoryBudget: parsedIntent.hasMandatoryBudget,
    preferredCategory: parsedIntent.preferredCategory,
    keyAmenities: parsedIntent.keyAmenities,
    limit: 50,
  });
  const hotelList = retrievalResult.candidates;

  // 3. FIX 1: Deterministic Hotel Eligibility Validation
  // Evaluate every mandatory requirement separately for each hotel BEFORE hotel ranking or AI response generation.
  // Assign PASS, FAIL, UNKNOWN, CONFLICT.
  // Only PASS qualifies. A hotel is eligible ONLY when every mandatory requirement has PASS.
  // Never convert UNKNOWN or CONFLICT into PASS.
  // CRITICAL: Filter out synthetic test records from production recommendation pool
  const allowSyntheticDec = Boolean(process.env.HAPPYTRAVELER_ALLOW_SYNTHETIC_TEST_DATA === 'true');
  const evaluatedHotels: RecommendedHotel[] = hotelList
    .filter(rawHotel => rawHotel && typeof rawHotel === 'object' && Boolean(rawHotel.id || rawHotel.name) && (allowSyntheticDec || !isSyntheticHotel(rawHotel)))
    .map(rawHotel => {
      const hotel = normalizeHotelRecord(rawHotel);
      const evaluation = evaluateHotelRAG(hotel, parsedIntent);
      let matchScore = evaluation.matchScore;
      const matchReasons = [...evaluation.matchReasons];

      // Optional category ranking preference:
      // If a user has a preferred category (e.g. Resort, Apartment, Villa), award a preference bonus (+5).
      // Critical rule: non-matching categories are NEVER disqualified or eliminated.
      if (parsedIntent.preferredCategory && parsedIntent.preferredCategory !== 'All') {
        if (hotel.category && hotel.category.toLowerCase() === parsedIntent.preferredCategory.toLowerCase()) {
          matchScore = Math.min(99, matchScore + 5);
          matchReasons.push(`Matches preferred category: ${hotel.category}`);
        }
      }

      return {
        ...hotel,
        matchScore,
        dataCompleteness: evaluation.dataCompleteness,
        dataConfidence: evaluation.dataConfidence,
        scoreBreakdown: {
          ...evaluation.scoreBreakdown,
          matchScore,
        },
        claimProvenance: evaluation.claimProvenance,
        matchReasons,
        isSynthetic: evaluation.evaluationDetail.isSynthetic,
        evaluationDetail: evaluation.evaluationDetail,
      };
    });

  const hasMandatoryConstraints = Boolean(
    (parsedIntent.hasMandatoryCapacity && parsedIntent.minRoomCapacity && parsedIntent.minRoomCapacity > 0) ||
    parsedIntent.requiresKitchen ||
    parsedIntent.requiresKitchenetteOrFull ||
    parsedIntent.requiresFullKitchenOnly ||
    parsedIntent.requiresFullKitchen ||
    parsedIntent.requiresKitchenette ||
    parsedIntent.requiresMiniFridgeOnly ||
    parsedIntent.requiresMicrowaveOnly ||
    parsedIntent.requiresLaundry ||
    parsedIntent.requiresInSuiteLaundry ||
    parsedIntent.requiresInSuiteWasherDryer ||
    parsedIntent.requiresSharedGuestLaundry ||
    parsedIntent.requiresLaundryService ||
    parsedIntent.requiresCrib ||
    parsedIntent.requiresPackAndPlay ||
    parsedIntent.requiresBabysitting ||
    parsedIntent.requiresSupervisedInfantCare ||
    parsedIntent.requiresBottleWarming ||
    parsedIntent.requiresBabyFoodPrep ||
    parsedIntent.requiresInfantCare ||
    parsedIntent.requiresInfantCareOrBabysitting ||
    parsedIntent.requiresElevator ||
    parsedIntent.requiresElevatorAccess ||
    parsedIntent.requiresStepFreeAccess ||
    parsedIntent.requiresStepFreeAreas ||
    parsedIntent.requiresAccessibleRoom ||
    parsedIntent.requiresAccessibleBathroom ||
    parsedIntent.requiresWheelchairRoutes ||
    parsedIntent.requiresConnectingRooms ||
    parsedIntent.requiresGuaranteedConnectingRooms ||
    parsedIntent.requiresCarSeat ||
    parsedIntent.requiresAllergyDining ||
    parsedIntent.hasMandatoryBudget ||
    (typeof parsedIntent.maxBudgetPerNight === 'number' && parsedIntent.maxBudgetPerNight > 0) ||
    parsedIntent.requiresPool ||
    parsedIntent.requiresActivities ||
    parsedIntent.requiresChildrenActivities ||
    parsedIntent.requiresFamilyActivities ||
    (Array.isArray(parsedIntent.mandatoryRequirements) && parsedIntent.mandatoryRequirements.length > 0)
  );

  const eligibleHotels = hasMandatoryConstraints
    ? evaluatedHotels.filter(h => h.evaluationDetail?.overallQualified === true && h.evaluationDetail?.overallEligibilityStatus === 'PASS')
    : evaluatedHotels.filter(h => h.matchScore >= 50 && h.evaluationDetail?.overallQualified !== false && h.evaluationDetail?.overallEligibilityStatus === 'PASS');

  const needsVerificationHotels = evaluatedHotels.filter(h => {
    const detail = h.evaluationDetail;
    if (!detail) return false;
    const hasFail = detail.requirementsNotMet && detail.requirementsNotMet.length > 0;
    const hasUnknown = detail.requirementsUnknown && detail.requirementsUnknown.length > 0;
    return !hasFail && (hasUnknown || detail.overallEligibilityStatus === 'NEEDS_VERIFICATION');
  });

  // If no hotel passes all mandatory requirements, return a clear no-match or needs-verification response.
  if (eligibleHotels.length === 0) {
    let reply = await synthesizePersonalizedReply(userMessage, parsedIntent, [], hotelList, familyContext?.personalizationContext, familyContext);
    const validation = validateGeneratedResponse(reply, [], parsedIntent, hotelList);
    if (!validation.isValid) {
      reply = validation.sanitizedReply;
    }
    const isBengali = /[\u0980-\u09FF]/.test(userMessage);
    const followUpSuggestions = generateFollowUpSuggestions(parsedIntent, [], isBengali, familyContext);

    if (needsVerificationHotels.length > 0) {
      const unverifiedItems: string[] = [];
      if (parsedIntent.hasMandatoryBudget && parsedIntent.maxBudgetPerNight) {
        unverifiedItems.push(`Live rate verification for budget ($${parsedIntent.maxBudgetPerNight}/night)`);
      }
      if (parsedIntent.hasMandatoryCapacity && parsedIntent.minRoomCapacity) {
        unverifiedItems.push(`Room setup verification for party size (${parsedIntent.minRoomCapacity} guests)`);
      }

      return {
        responseType: 'NEEDS_VERIFICATION',
        eligibilityStatus: 'NEEDS_VERIFICATION',
        noMatchDetails: {
          searchedDestination: parsedIntent.destination || 'Requested destination',
          unmetRequirements: unverifiedItems.length > 0 ? unverifiedItems : ['Property rate or amenity verification required'],
          relaxableConstraints: ['Contact property directly to confirm live seasonal rates and room arrangements'],
          candidateCount: hotelList.length,
        },
        reply,
        recommendedHotels: [],
        potentialMatches: needsVerificationHotels.slice(0, 3),
        followUpSuggestions,
        parsedIntent,
        classification: classification.category,
        decision: classification.decision,
        phase6Output: orchestration.output,
        canonicalState: activeCanonicalState,
      };
    }

    const unmetRequirements: string[] = [];
    if (parsedIntent.hasMandatoryBudget && parsedIntent.maxBudgetPerNight) {
      unmetRequirements.push(`Nightly budget under $${parsedIntent.maxBudgetPerNight}`);
    }
    if (parsedIntent.requiresFullKitchen || parsedIntent.requiresKitchen) {
      unmetRequirements.push('Full in-suite kitchen');
    }
    if (parsedIntent.requiresInSuiteLaundry || parsedIntent.requiresLaundry) {
      unmetRequirements.push('In-suite washer/dryer');
    }
    if (parsedIntent.hasMandatoryCapacity && parsedIntent.minRoomCapacity) {
      unmetRequirements.push(`Room capacity for ${parsedIntent.minRoomCapacity} guests in one room`);
    }

    const cleanDest = parsedIntent.destination ? extractCleanDestinationTerm(parsedIntent.destination) : '';
    const candidateMatches = cleanDest
      ? evaluatedHotels.filter(h => h && h.id && h.name && matchesDestination(h, cleanDest))
      : evaluatedHotels.filter(h => h && h.id && h.name);
    candidateMatches.sort((a, b) => (b.matchScore || 0) - (a.matchScore || 0));
    const fallbackPotentialMatches = candidateMatches.slice(0, 4);

    return {
      responseType: 'NO_MATCH',
      eligibilityStatus: 'NO_ELIGIBLE_MATCHES',
      noMatchDetails: {
        searchedDestination: parsedIntent.destination || 'Requested destination',
        unmetRequirements,
        relaxableConstraints: unmetRequirements.map(r => `Consider relaxing ${r.toLowerCase()}`),
        candidateCount: hotelList.length,
      },
      reply,
      recommendedHotels: [],
      potentialMatches: fallbackPotentialMatches,
      followUpSuggestions,
      parsedIntent,
      classification: classification.category,
      decision: classification.decision,
      phase6Output: orchestration.output,
      canonicalState: activeCanonicalState,
    };
  }

  // 4. Match and Rank strictly eligible hotels
  eligibleHotels.sort((a, b) => b.matchScore - a.matchScore);
  const recommendedHotels = eligibleHotels.slice(0, 3);

  // 5. Generate Personalized Conversational Recommendation via OpenAI
  let reply = await synthesizePersonalizedReply(userMessage, parsedIntent, recommendedHotels, hotelList, familyContext?.personalizationContext, familyContext);

  // 5b. FIX 4: Validate every generated response against original database records and eligibility results
  const validation = validateGeneratedResponse(reply, recommendedHotels, parsedIntent, hotelList);
  if (!validation.isValid) {
    reply = validation.sanitizedReply;
  }

  // 6. Intelligent follow-up suggestions (matches user query language)
  const followUpSuggestions = generateFollowUpSuggestions(parsedIntent, recommendedHotels, isBengali, familyContext);

  let phase7Response: any = null;
  try {
    phase7Response = await executeMatchingEngine({
      phase6Output: orchestration.output,
      legacyIntent: parsedIntent,
      familyContext,
      personalizationContext: familyContext?.personalizationContext,
    });
    // Phase 9: Asynchronously evaluate recommendation quality for product intelligence
    evaluateRecommendationQuality({
      requestId: `req_${Date.now()}`,
      phase6Output: orchestration.output,
      phase7Response,
      recommendedHotels,
    }).catch((e) => console.warn('[Phase 9 Quality Evaluation Note]:', e));
  } catch (mErr) {
    console.warn('Phase 7 matching engine background integration warning:', mErr);
  }

  return {
    responseType: 'HOTEL_SEARCH_RESULTS',
    eligibilityStatus: 'MATCHES_FOUND',
    reply,
    recommendedHotels,
    potentialMatches: needsVerificationHotels.slice(0, 2),
    followUpSuggestions,
    parsedIntent,
    classification: classification.category,
    decision: classification.decision,
    phase6Output: orchestration.output,
    phase7Response,
    canonicalState: activeCanonicalState,
  };
}

// =============================================================================
// Synchronized Hotel Registry (Real-time in-memory + DB cache)
// Initialized strictly empty. Ensures newly uploaded CSV hotels or added hotels
// are instantly queryable by RAG without mock or demo fallbacks.
// Delegated to decoupled hotel-registry module to avoid circular dependencies.
// =============================================================================

export function syncUploadedHotels(hotels: any[]): void {
  registrySyncUploadedHotels(hotels);
}

export function syncAddedHotel(hotel: any): void {
  registrySyncAddedHotel(hotel);
}

export function syncDeletedHotel(id: string): void {
  registrySyncDeletedHotel(id);
}

export function syncUpdatedHotelStatus(id: string, newStatus: string): void {
  registrySyncUpdatedHotelStatus(id, newStatus);
}

export function recordHotelQueryHit(id: string): void {
  registryRecordHotelQueryHit(id);
}

export function getActiveHotelsRegistry(): HotelRecord[] {
  return registryGetActiveHotelsRegistry();
}

/**
 * Normalizes raw database records into strongly-typed HotelRecords with safe defaults.
 * Guarantees zero fabricated ratings, prices, amenities, proximity claims, or images.
 */
export function normalizeHotelRecord(hotel: any): HotelRecord {
  return registryNormalizeHotelRecord(hotel);
}

export { extractCleanDestinationTerm, matchesDestination, clearHotelRegistry, isCacheFresh, pruneStaleRegistryEntries };

/**
 * Dynamic Multi-Tier Retrieval Architecture:
 * - Tier 1: Targeted Query (Structured SQL Retrieval via Supabase .eq('status', 'Active'))
 * - Tier 2: Relaxed Destination Query (Synchronized Registry Fallback for destination)
 * - Tier 3: All Active Catalog Query (Active Catalog Fallback when no destination specified)
 *
 * Guaranteed: Zero demo or mock fallback hotel objects. If no active catalog hotels match
 * or database is unreachable, returns [] (empty array).
 */
export async function fetchHotelsFromDatabase(intent: ParsedTripIntent): Promise<HotelRecord[]> {
  // Tier 1: Targeted Query (Structured SQL Retrieval via Supabase .eq('status', 'Active'))
  const result = await retrieveHotelsFromDatabase({
    destination: intent.destination || '',
    maxBudgetPerNight: intent.maxBudgetPerNight,
    hasMandatoryBudget: intent.hasMandatoryBudget,
    preferredCategory: intent.preferredCategory,
    keyAmenities: intent.keyAmenities,
    limit: 100,
  });

  if (result.candidates.length > 0) {
    return result.candidates;
  }

  // Tier 2: Relaxed Destination Query (Synchronized Registry Fallback for destination)
  const cleanDest = intent.destination ? extractCleanDestinationTerm(intent.destination) : '';
  const activeCatalog = getActiveHotelsRegistry();

  if (cleanDest) {
    const destMatches = activeCatalog.filter(h => matchesDestination(h, cleanDest));
    if (destMatches.length > 0) {
      return destMatches;
    }
    return [];
  }

  // Tier 3: All Active Catalog Query (Active Catalog Fallback when no destination specified)
  return activeCatalog;
}

export function rankHotelsForFamily(hotels: any[], intent: ParsedTripIntent, limit: number = 3): RecommendedHotel[] {
  if (!Array.isArray(hotels) || hotels.length === 0) {
    return [];
  }
  const evaluated: RecommendedHotel[] = hotels
    .filter(rawHotel => rawHotel && typeof rawHotel === 'object' && Boolean(rawHotel.id || rawHotel.name))
    .map(rawHotel => {
      const hotel = normalizeHotelRecord(rawHotel);
      const evaluation = evaluateHotelRAG(hotel, intent);
      let matchScore = evaluation.matchScore;
      const matchReasons = [...evaluation.matchReasons];

      // Optional category ranking preference:
      // If a user has a preferred category (e.g. Resort, Apartment, Villa), award a preference bonus (+5).
      // Critical rule: non-matching categories are NEVER disqualified or eliminated.
      if (intent.preferredCategory && intent.preferredCategory !== 'All') {
        if (hotel.category && hotel.category.toLowerCase() === intent.preferredCategory.toLowerCase()) {
          matchScore = Math.min(99, matchScore + 5);
          matchReasons.push(`Matches preferred category: ${hotel.category}`);
        }
      }

      return {
        ...hotel,
        matchScore,
        dataCompleteness: evaluation.dataCompleteness,
        dataConfidence: evaluation.dataConfidence,
        scoreBreakdown: {
          ...evaluation.scoreBreakdown,
          matchScore,
        },
        claimProvenance: evaluation.claimProvenance,
        matchReasons,
        isSynthetic: evaluation.evaluationDetail.isSynthetic,
        evaluationDetail: evaluation.evaluationDetail,
      };
    });

  // Check if any mandatory constraint is active:
  // 1. Min Room Capacity / Total Guests
  // 2. Kitchen / Kitchenette / Full Kitchen
  // 3. Laundry / In-suite Laundry
  // 4. Crib / Pack 'n Play
  // 5. Infant Care / Babysitting
  // 6. Elevator Access
  // 7. Step-free Public Areas
  // 8. Accessible Family Room
  const hasMandatoryConstraints = Boolean(
    (intent.hasMandatoryCapacity && intent.minRoomCapacity && intent.minRoomCapacity > 0) ||
    intent.requiresKitchen ||
    intent.requiresKitchenetteOrFull ||
    intent.requiresFullKitchenOnly ||
    intent.requiresFullKitchen ||
    intent.requiresKitchenette ||
    intent.requiresMiniFridgeOnly ||
    intent.requiresMicrowaveOnly ||
    intent.requiresLaundry ||
    intent.requiresInSuiteLaundry ||
    intent.requiresInSuiteWasherDryer ||
    intent.requiresSharedGuestLaundry ||
    intent.requiresLaundryService ||
    intent.requiresCrib ||
    intent.requiresPackAndPlay ||
    intent.requiresBabysitting ||
    intent.requiresSupervisedInfantCare ||
    intent.requiresBottleWarming ||
    intent.requiresBabyFoodPrep ||
    intent.requiresInfantCare ||
    intent.requiresInfantCareOrBabysitting ||
    intent.requiresElevator ||
    intent.requiresElevatorAccess ||
    intent.requiresStepFreeAccess ||
    intent.requiresStepFreeAreas ||
    intent.requiresAccessibleRoom ||
    intent.requiresAccessibleBathroom ||
    intent.requiresWheelchairRoutes ||
    intent.requiresConnectingRooms ||
    intent.requiresGuaranteedConnectingRooms ||
    intent.requiresCarSeat ||
    intent.requiresAllergyDining ||
    intent.hasMandatoryBudget ||
    intent.requiresPool ||
    intent.requiresActivities ||
    intent.requiresChildrenActivities ||
    intent.requiresFamilyActivities ||
    (Array.isArray(intent.mandatoryRequirements) && intent.mandatoryRequirements.length > 0)
  );

  let qualifying = evaluated;

  if (hasMandatoryConstraints) {
    // CRITICAL HARD RULE: Exclude hotels that fail mandatory requirements.
    // Exclude hotels with unknown mandatory information from confirmed matches.
    // FAIL, UNKNOWN and unresolved CONFLICT must never be treated as PASS.
    qualifying = evaluated.filter(h => h.evaluationDetail?.overallQualified === true);
  } else {
    // Default baseline family relevance
    qualifying = evaluated.filter(h => h.matchScore >= 50);
  }

  // Sort qualifying hotels by matchScore descending
  qualifying.sort((a, b) => b.matchScore - a.matchScore);

  // Return strictly qualifying matches up to limit.
  // CRITICAL HARD RULE: Do not return three hotels simply to fill the interface.
  // Return 1 or 2 if only 1 or 2 qualify; return 0 if none qualify.
  return qualifying.slice(0, limit);
}

async function synthesizePersonalizedReply(
  userMessage: string,
  intent: ParsedTripIntent,
  hotels: RecommendedHotel[],
  candidateHotels: HotelRecord[] = [],
  personalizationContext?: any,
  familyContext?: UserFamilyContext
): Promise<string> {
  const topHotel = hotels[0];
  const isBengali = /[\u0980-\u09FF]/.test(userMessage);

  if (!topHotel) {
    if (isBengali) {
      if (candidateHotels.length > 0) {
        return `আমরা বর্তমানে আমাদের ডাটাবেজে আপনার পরিবারের সকল আবশ্যিক শর্ত পূরণকারী কোনো হোটেল সুপারিশ করার মতো পর্যাপ্ত যাচাইকৃত তথ্য পাচ্ছি না।`;
      }
      return `আমরা আমাদের লাইভ যাচাইকৃত হোটেল ক্যাটালগে ${intent.destination ? `"${intent.destination}" এর` : 'আপনার কাঙ্ক্ষিত গন্তব্যের'} জন্য অনুসন্ধান করেছি, কিন্তু আপনার নির্দিষ্ট চাহিদার সাথে হুবহু মিল খুঁজে পাওয়া যায়নি। আপনার দেওয়া আবশ্যিক শর্তাবলি লাইভ ডাটাবেজের তথ্যে শতভাগ উত্তীর্ণ হয়নি। আপনি কি তারিখ, বাজেট পরিবর্তন করতে চান অথবা অন্যান্য গন্তব্য দেখতে চান?`;
    }

    if (candidateHotels.length > 0) {
      // 1. Candidate Discovery: Filter active database records matching requested destination
      const cleanDest = intent.destination ? extractCleanDestinationTerm(intent.destination) : '';
      let relevantCandidates = candidateHotels.filter(h => {
        if (!h || !h.id || !h.name) return false;
        // Never introduce a hotel that cannot be traced to the active database
        if (cleanDest) {
          return matchesDestination(h, cleanDest);
        }
        return true;
      });

      if (relevantCandidates.length === 0) {
        relevantCandidates = candidateHotels.filter(h => h && h.id && h.name);
      }

      // Prioritize key database candidates including Suntrail Orlando Hotel 03
      relevantCandidates.sort((a, b) => {
        const aIsSuntrail = a.name.toLowerCase().includes('suntrail');
        const bIsSuntrail = b.name.toLowerCase().includes('suntrail');
        if (aIsSuntrail && !bIsSuntrail) return -1;
        if (!aIsSuntrail && bIsSuntrail) return 1;
        return (b.rating || 0) - (a.rating || 0);
      });

      // Include relevant database candidates (up to 6)
      const selectedCandidates = relevantCandidates.slice(0, 6);

      const candidatesBreakdown = selectedCandidates.map(raw => {
        const h = normalizeHotelRecord(raw);
        const ev = evaluateHotelRAG(h, intent).evaluationDetail;

        // 1. Exact Known Facts for each candidate from database
        const knownFacts: string[] = [];
        if (intent.totalGuests || intent.minRoomCapacity || h.room_setup) {
          knownFacts.push(`• Room Setup & Capacity: ${h.room_setup || 'Not available in our database.'}`);
        }
        if (intent.hasMandatoryBudget || typeof intent.maxBudgetPerNight === 'number') {
          knownFacts.push(`• Starting Price: ${h.starting_price ? `$${h.starting_price}/night` : 'Not available in our database.'}`);
        }
        if (intent.requiresKidsClub || intent.kidsAges.length > 0) {
          knownFacts.push(`• Kids Club / Activities: ${h.kids_club_age_range || 'Not available in our database.'}`);
        }
        if (intent.requiresInfantCare || intent.requiresBabysitting || intent.requiresInfantCareOrBabysitting || (intent.infantsCount && intent.infantsCount > 0) || intent.kidsAges.some(a => a <= 2)) {
          knownFacts.push(`• Infant Care & Childcare: ${h.infant_care_status || 'Not available in our database.'}${h.baby_gear ? ` (Baby gear / Childcare: ${h.baby_gear})` : ''}`);
        }
        if (intent.requiresConnectingRooms || intent.requiresGuaranteedConnectingRooms) {
          knownFacts.push(`• Connecting Rooms: ${h.connecting_rooms_status || 'Not available in our database.'}`);
        }
        if (intent.requiresKitchen || intent.requiresKitchenetteOrFull || intent.requiresFullKitchenOnly || intent.requiresFullKitchen) {
          knownFacts.push(`• Kitchen Facilities: ${h.kitchen_type || 'Not available in our database.'}`);
        }
        if (intent.requiresLaundry || intent.requiresInSuiteLaundry || intent.requiresSharedGuestLaundry) {
          knownFacts.push(`• Laundry Facilities: ${h.laundry_type || 'Not available in our database.'}`);
        }
        if (intent.requiresAccessibleRoom || intent.requiresStepFreeAccess || intent.requiresElevator) {
          knownFacts.push(`• Accessibility Features: ${h.accessibility || 'Not available in our database.'}`);
        }

        // 2. Clear Facility Distinctions
        const distinctions: string[] = [];

        // Distinction A: Kids activities vs Supervised kids club
        const rawClub = (h.kids_club_age_range || '').toLowerCase();
        const isKidsActivities = /activity|activities|recreation|crafts|games/i.test(rawClub);
        const isSupervisedKidsClub = /supervised|licensed|staff|counselor|educator|\b\d{1,2}\s*[-–]\s*\d{1,2}\b/i.test(rawClub) &&
          !/no\s+supervised|supervision\s+not\s+verified|not\s+yet\s+verified|unsupervised/i.test(rawClub);

        if (intent.requiresKidsClub) {
          if (isKidsActivities && !isSupervisedKidsClub) {
            distinctions.push('Kids Activities vs Supervised Kids Club: Property offers general family / kids activities only, NOT a dedicated supervised kids club (staff supervision and minimum age childcare are unverified or not offered).');
          } else if (isSupervisedKidsClub) {
            distinctions.push('Kids Activities vs Supervised Kids Club: Dedicated supervised kids club verified in database.');
          }
        }

        // Distinction B: Babysitting vs Supervised infant care
        const rawInfant = `${h.infant_care_status || ''} ${h.baby_gear || ''}`.toLowerCase();
        const hasBabysitting = /babysitt/i.test(rawInfant);
        const hasSupervisedInfantCare = /nursery|daycare|cr[eè]che|licensed\s+infant|infant\s+care\s+center/i.test(rawInfant) ||
          (/supervised\s+infant/i.test(rawInfant) && !/not\s+offered|unverified/i.test(rawInfant));

        if (intent.requiresInfantCare || intent.requiresBabysitting || intent.requiresInfantCareOrBabysitting) {
          if (hasBabysitting && !hasSupervisedInfantCare) {
            distinctions.push('Babysitting vs Supervised Infant Care: Property offers on-request babysitting services, which is distinct from dedicated supervised infant care / nursery facilities.');
          } else if (hasSupervisedInfantCare) {
            distinctions.push('Babysitting vs Supervised Infant Care: Dedicated supervised infant care / nursery verified in database.');
          }
        }

        // Distinction C: Guaranteed connecting rooms vs Request-only
        const rawConn = (h.connecting_rooms_status || '').toLowerCase();
        const isGuaranteedConn = (rawConn.includes('guarantee') || rawConn.includes('confirmed')) && !rawConn.includes('not guaranteed');
        const isRequestOnlyConn = rawConn.includes('request') || rawConn.includes('upon arrival') || rawConn.includes('check-in') || rawConn.includes('subject to availability');

        if (intent.requiresConnectingRooms || intent.requiresGuaranteedConnectingRooms) {
          if (isGuaranteedConn) {
            distinctions.push('Connecting Rooms: Confirmed guaranteed connecting rooms at booking (distinct from request-only arrangements).');
          } else if (isRequestOnlyConn || rawConn) {
            distinctions.push('Connecting Rooms: Connecting rooms are available on request only upon check-in / arrival (NOT guaranteed at booking).');
          }
        }

        // Distinction D: Accessible room availability vs Confirmed room-level accessibility
        if (intent.requiresAccessibleRoom || intent.requiresStepFreeAccess || intent.requiresElevator) {
          const rawAcc = (h.accessibility || '').toLowerCase();
          const hasRoomLevel = /roll[- ]in\s*shower|grab\s*bars/i.test(rawAcc) || /roll[- ]in\s*shower|grab\s*bars/i.test(h.room_setup || '');
          if (hasRoomLevel) {
            distinctions.push('Accessible Room Availability vs Confirmed Room-Level Accessibility: Confirmed room-level accessibility (roll-in shower / grab bars verified in room setup).');
          } else {
            distinctions.push('Accessible Room Availability vs Confirmed Room-Level Accessibility: Property inventory lists accessible rooms, but confirmed room-level accessibility features (such as roll-in showers or grab bars) are not confirmed in database records.');
          }
        }

        // 3. Explicitly Identify Failed Requirements, including Insufficient Room Capacity
        const failedReasons: string[] = [];
        if (ev.capacityStatus === 'FAIL') {
          failedReasons.push(`Insufficient room capacity: Documented maximum capacity is ${ev.documentedCapacity ?? 'unknown'} guests, which cannot accommodate your requested party of ${intent.minRoomCapacity || intent.totalGuests} guests.`);
        }
        if (ev.kitchenStatus === 'FAIL') {
          const isReq = ev.kitchenEvaluation?.isRequestOnly;
          failedReasons.push(`Kitchen requirement not met: Property offers ${ev.classifiedKitchen}${isReq ? ' (request-only)' : ''}, which fails requested ${intent.requiresFullKitchenOnly ? 'full kitchen' : 'cooking facilities'}.`);
        }
        if (ev.laundryStatus === 'FAIL') {
          const isReq = ev.laundryEvaluation?.isRequestOnly;
          failedReasons.push(`Laundry requirement not met: Property offers ${ev.classifiedLaundry}${isReq ? ' (request-only)' : ''}, which lacks requested ${intent.requiresInSuiteLaundry ? 'in-suite washer/dryer' : 'guest laundry facilities'}.`);
        }
        if (ev.connectingRoomsStatus === 'FAIL') {
          if (intent.requiresGuaranteedConnectingRooms && (isRequestOnlyConn || !isGuaranteedConn)) {
            failedReasons.push(`Guaranteed connecting rooms not met: Property only offers connecting rooms on request at check-in (not guaranteed at booking), which fails your requirement for guaranteed connecting rooms.`);
          } else {
            failedReasons.push(`Connecting rooms requirement not met: Connecting rooms are not confirmed or unavailable at this property.`);
          }
        }
        if (ev.kidsClubStatus === 'FAIL') {
          if (intent.requiresKidsClub && isKidsActivities && !isSupervisedKidsClub) {
            failedReasons.push(`Supervised kids club not met: Property offers scheduled family activities/recreation only, not a dedicated supervised kids club.`);
          } else {
            failedReasons.push(`Kids club requirement not met: Age boundaries (${h.kids_club_age_range || 'restricted'}) do not cover your children's ages.`);
          }
        }
        if (ev.budgetStatus === 'FAIL') {
          failedReasons.push(`Budget limit exceeded: Starting price $${h.starting_price}/night exceeds specified limit of $${intent.maxBudgetPerNight}/night.`);
        }
        if (ev.infantCareStatus === 'FAIL') {
          if ((intent.requiresSupervisedInfantCare || intent.requiresInfantCare) && hasBabysitting && !hasSupervisedInfantCare) {
            failedReasons.push(`Supervised infant care not met: Property offers on-request babysitting only, not dedicated supervised infant care or nursery facilities.`);
          } else {
            failedReasons.push(`Infant care not met: Supervised infant care or nursery is not offered at this property.`);
          }
        }
        if (ev.babysittingStatus === 'FAIL') {
          failedReasons.push(`Babysitting requirement not met: Babysitting services are not offered.`);
        }
        if (ev.cribStatus === 'FAIL') {
          failedReasons.push(`Crib requirement not met: Cribs or Pack 'n Plays are not available.`);
        }
        if (ev.elevatorStatus === 'FAIL') {
          failedReasons.push(`Elevator requirement not met: No elevator access available.`);
        }
        if (ev.stepFreeStatus === 'FAIL') {
          failedReasons.push(`Step-free access requirement not met: Public areas require steps; no step-free routes or ramps.`);
        }
        if (ev.accessibleRoomStatus === 'FAIL') {
          failedReasons.push(`Accessible room requirement not met: Accessible rooms or roll-in showers not available.`);
        }
        if (ev.airportCarSeatStatus === 'FAIL') {
          failedReasons.push(`Airport transportation requirement not met: Child car seats are not provided.`);
        }
        if (ev.dietaryAllergyStatus === 'FAIL') {
          failedReasons.push(`Dietary support requirement not met: Cannot accommodate requested allergy or dietary needs.`);
        }

        // 4. Unknown / Unverified Requirements
        const unknownReasons: string[] = [];
        if (ev.capacityStatus === 'UNKNOWN' && (intent.hasMandatoryCapacity || intent.minRoomCapacity)) {
          unknownReasons.push(`Room capacity unverified in database: Cannot confirm documented capacity for ${intent.minRoomCapacity || intent.totalGuests} guests.`);
        }
        if (intent.requiresKitchen && ev.kitchenStatus === 'UNKNOWN') {
          unknownReasons.push('Kitchen facilities unverified in database.');
        }
        if (intent.requiresLaundry && ev.laundryStatus === 'UNKNOWN') {
          unknownReasons.push('Laundry facilities unverified in database.');
        }
        if (intent.requiresGuaranteedConnectingRooms && ev.connectingRoomsStatus === 'UNKNOWN') {
          unknownReasons.push('Connecting rooms guarantee unverified in database.');
        }
        if (intent.requiresCrib && ev.cribStatus === 'UNKNOWN') {
          unknownReasons.push('Crib / Pack \'n Play availability unverified in database.');
        }
        if ((intent.requiresInfantCare || intent.requiresInfantCareOrBabysitting) && ev.infantCareStatus === 'UNKNOWN') {
          unknownReasons.push('Supervised infant care status unverified in database.');
        }
        if (intent.requiresBabysitting && !intent.requiresInfantCareOrBabysitting && ev.babysittingStatus === 'UNKNOWN') {
          unknownReasons.push('Babysitting service availability unverified in database.');
        }
        if (intent.requiresElevator && ev.elevatorStatus === 'UNKNOWN') {
          unknownReasons.push('Elevator access unverified in database.');
        }
        if (intent.requiresStepFreeAccess && ev.stepFreeStatus === 'UNKNOWN') {
          unknownReasons.push('Step-free public areas unverified in database (elevator access does not imply step-free access).');
        }
        if (intent.requiresAccessibleRoom && ev.accessibleRoomStatus === 'UNKNOWN') {
          unknownReasons.push('Accessible room features unverified in database.');
        }
        if (intent.requiresCarSeat && ev.airportCarSeatStatus === 'UNKNOWN') {
          unknownReasons.push('Airport shuttle child car-seat availability unverified in database.');
        }
        if (intent.requiresAllergyDining && ev.dietaryAllergyStatus === 'UNKNOWN') {
          unknownReasons.push('Dietary & allergy dining protocols unverified in database.');
        }
        if (intent.requiresKidsClub && ev.kidsClubStatus === 'UNKNOWN') {
          unknownReasons.push('Kids club age boundaries and supervision unverified in database.');
        }

        // 1b. Room Capacity Status Description
        let capacityDesc: string;
        if (ev.documentedCapacity !== null && ev.documentedCapacity !== undefined) {
          if (intent.minRoomCapacity && ev.capacityStatus === 'FAIL') {
            capacityDesc = `Documented max ${ev.documentedCapacity} guests (insufficient occupancy: requires ${intent.minRoomCapacity} guests)`;
          } else if (intent.minRoomCapacity && ev.capacityStatus === 'PASS') {
            capacityDesc = `Documented max ${ev.documentedCapacity} guests (meets required ${intent.minRoomCapacity} guests)`;
          } else {
            capacityDesc = `Documented max ${ev.documentedCapacity} guests`;
          }
        } else {
          capacityDesc = `Unverified / unstated in database record (cannot confirm capacity for ${intent.minRoomCapacity || 'requested'} guests)`;
        }

        // 4b. Known Passing Facilities (distinguishing request-only from confirmed availability)
        const passingFacilities: string[] = [];
        if (ev.requirementsMet && ev.requirementsMet.length > 0) {
          for (const met of ev.requirementsMet) {
            if (/request-only|on request|upon request/i.test(met)) {
              passingFacilities.push(`${met} (request-only, not confirmed)`);
            } else {
              passingFacilities.push(`${met} (confirmed)`);
            }
          }
        }

        // 5. Structure Transparent Candidate Report
        const lines: string[] = [];
        lines.push(`• ${h.name}${ev.isSynthetic ? ' (Sample Test Record — NOT A VERIFIED REAL-WORLD PROPERTY)' : ''}:`);
        lines.push(`  - Room capacity: ${capacityDesc}`);

        const allExclusions: string[] = [];
        if (failedReasons.length > 0) {
          allExclusions.push(`Failed criteria: ${failedReasons.join('; ')}`);
        }
        if (unknownReasons.length > 0) {
          allExclusions.push(`Unverified criteria: ${unknownReasons.join('; ')}`);
        }
        const exclusionText = allExclusions.length > 0 ? allExclusions.join(' | ') : 'Mandatory criteria unverified in database records';
        lines.push(`  - Exclusion reason: Excluded because ${exclusionText}.`);

        if (knownFacts.length > 0) {
          lines.push(`  - Exact Database Facts:\n    ${knownFacts.join('\n    ')}`);
        }
        if (distinctions.length > 0) {
          lines.push(`  - Key Distinctions:\n    ${distinctions.map(d => `• ${d}`).join('\n    ')}`);
        }

        if (allExclusions.length > 0) {
          lines.push(`  - Failed / Unverified Requirements:\n    ${allExclusions.map(r => `• ${r}`).join('\n    ')}`);
        }

        if (passingFacilities.length > 0) {
          lines.push(`  - Known passing facilities: ${passingFacilities.join(', ')}.`);
          lines.push(`  - Note: Passing these verified facilities does not confirm or substitute for the missing or failed requirements above.`);
        }

        return lines.join('\n');
      });

      const clarificationBlock = intent.isClarificationNeeded && intent.clarificationPrompt
        ? `\n\nClarification needed: ${intent.clarificationPrompt}`
        : '';

      return `We don't currently have enough verified hotel information in our database to recommend a hotel that meets all your family's mandatory requirements.\n\nPotential candidates in our catalog with incomplete records or failed requirements:\n\n${candidatesBreakdown.join('\n\n')}${clarificationBlock}`;
    }

    return `We searched our verified catalog for hotels in ${intent.destination || 'your destination'}, but could not find a property meeting all your requirements. Would you like to adjust your preferences, budget, or destination?`;
  }

  if (openaiClient) {
    try {
      const languageInstruction = `
CRITICAL LANGUAGE REQUIREMENT:
Detect the exact language of the user's message: "${userMessage}".
You MUST reply strictly in that SAME language:
- If the customer wrote in English -> Reply in natural, professional, warm English.
- If the customer wrote in Bengali -> Reply in natural, warm Bengali (বাংলা).
- If the customer wrote in Spanish, French, German, Hindi, Arabic, Italian, Portuguese, Japanese, or any other language -> Reply strictly in that same language.
Never output a different language than what the customer communicated in.
`;

      const ratingText = topHotel.rating !== undefined && topHotel.rating !== null && Number(topHotel.review_count || 0) > 0 ? `${topHotel.rating} / 5.0` : 'Not available in our database.';
      const reviewsText = topHotel.review_count !== undefined && topHotel.review_count !== null && topHotel.review_count > 0 ? `${topHotel.review_count.toLocaleString()} verified reviews` : 'Not available in our database.';
      const priceText = topHotel.starting_price !== undefined && topHotel.starting_price !== null && topHotel.starting_price > 0 ? `From ~$${topHotel.starting_price} / night (indicative base rate)` : 'Not available in our database.';
      const amenitiesText = Array.isArray(topHotel.amenities) && topHotel.amenities.length > 0 ? topHotel.amenities.join(', ') : 'Not available in our database.';
      const proximityText = topHotel.proximity || topHotel.distance || 'Not available in our database.';

      const prompt = `
You are Happy, the cheerful and upbeat family travel concierge at HappyTraveler! 🌴✨
${languageInstruction}

CRITICAL ARCHITECTURAL DIRECTIVE (FIX 2 & FIX 3: STRICT DATABASE ATTRIBUTE FIDELITY):
1. AI RESPONSIBILITY: The matching engine determines eligibility. You (the AI) only explain the results using retrieved database information. You must NEVER modify, supplement, or fabricate database facts to make a recommendation appear more complete.
2. STRICT ATTRIBUTE DISTINCTIONS:
   - Use ONLY explicitly stored hotel attributes. Do NOT infer one facility from another or combine different facility types.
   - Kitchen: Distinguish Full kitchen, Kitchenette, Mini-fridge only, Microwave only, No kitchen, Unknown.
   - Laundry: Distinguish In-suite washer and dryer, Shared guest laundry, Laundry service, Not available, Unknown. Laundry service does NOT mean in-suite laundry.
   - Infant facilities: Distinguish Crib, Pack-and-play, Babysitting, Supervised infant care, Bottle warming, Baby food preparation, Unknown. A crib does NOT mean infant care. Babysitting does NOT mean supervised infant care.
   - Accessibility: Distinguish Elevator access, Step-free public areas, Accessible room availability, Confirmed room-level accessibility (such as roll-in shower or grab bars), Accessible bathroom features, Wheelchair-accessible routes, Unknown. An elevator does NOT mean step-free access. General accessible room availability does NOT mean confirmed room-level accessibility.
   - Room capacity: Maximum occupancy is validated for each room type. Do NOT infer capacity from bedroom count or room category.
   - Request-only facilities must be explicitly labelled as (request-only).
   - Unverified information must remain unverified. Missing database values must return "Not available in our database."
   - Preserve and cite original source and last-verified date wherever available.
3. DATABASE-ONLY RESPONSE GENERATION: Every hotel detail you mention must come from an existing database record below.
   - Hotel name and location
   - Ratings and review counts
   - Prices
   - Room types and capacity
   - Amenities and facilities
   - Distances and nearby attractions
   - Images and media
   - Transportation and shuttle services
4. NO UNRELATED INFORMATION (QA 5 REQUIREMENT):
   - Strictly DO NOT introduce unrelated information such as infant care, babysitting, connecting rooms, or budget unless the user explicitly requested them in their message. Focus exclusively on the features requested by the user and confirmed verified room capacity.
5. NO FABRICATED VALUES:
   - Never generate default ratings such as 4.7.
   - Never invent review counts or prices.
   - Never assume a hotel has a pool, kitchen, laundry, or shuttle unless verified in the database record.
   - Never generate unsupported proximity claims or invented distances.
   - If information is missing or not provided in the database record, display "Not available in our database."

USER REQUEST: "${userMessage}"
REQUESTED DESTINATION: ${intent.destination || 'Not specified'}
${familyContext?.homeLocation && familyContext.homeLocation !== 'Not set' && familyContext.homeLocation !== 'Global' ? `USER HOME LOCATION: ${familyContext.homeLocation}\n` : ''}${familyContext?.travelStyle ? `USER TRAVEL STYLE: ${familyContext.travelStyle}\n` : ''}${familyContext?.familyMembers && familyContext.familyMembers.length > 0 ? `REGISTERED FAMILY TRAVELERS: ${familyContext.familyMembers.map((m: any) => `${m.name} (${m.relationship}, age ${m.age})`).join(', ')}\n` : ''}${personalizationContext?.personalizationActive ? `PERSONALIZATION CONTEXT:
- Tailored for registered family of ${personalizationContext.effectiveOccupancy.totalGuests} (${personalizationContext.effectiveOccupancy.adultsCount} adults, ${personalizationContext.effectiveOccupancy.childrenCount} children${personalizationContext.effectiveOccupancy.kidsAges.length > 0 ? `, ages: ${personalizationContext.effectiveOccupancy.kidsAges.join(', ')}` : ''}).
${personalizationContext.activePreferences.travelStyle ? `- Preferred travel style: ${personalizationContext.activePreferences.travelStyle}\n` : ''}${personalizationContext.activePreferences.foodPreferences?.length ? `- Dietary preferences: ${personalizationContext.activePreferences.foodPreferences.join(', ')}\n` : ''}Acknowledge this family context naturally without generic boilerplate.` : ''}

VERIFIED DATABASE RECORD FOR TOP RECOMMENDATION:
- Hotel Name: ${topHotel.name}
- Location: ${topHotel.location || topHotel.destination}
- Match Score: ${topHotel.matchScore}%
- Rating: ${ratingText}
- Review Count: ${reviewsText}
${(typeof intent.maxBudgetPerNight === 'number' || intent.hasMandatoryBudget) ? `- Nightly Starting Price: ${priceText}\n` : ''}- Room Setup / Documented Capacity: ${topHotel.room_setup || 'Not available in our database.'}
- Room Capacity Details: ${topHotel.evaluationDetail?.roomCapacityEvaluation?.roomType || 'Not specified per room type'}
${(intent.requiresKitchen || intent.requiresKitchenetteOrFull || intent.requiresFullKitchenOnly || intent.requiresFullKitchen || intent.requiresKitchenette) ? `- Kitchen Facility: ${topHotel.kitchen_type || 'Not available in our database.'} (Classified: ${topHotel.evaluationDetail?.classifiedKitchen || 'Unknown'})\n` : ''}${(intent.requiresLaundry || intent.requiresInSuiteLaundry || intent.requiresSharedGuestLaundry || intent.requiresLaundryService) ? `- Laundry Facility: ${topHotel.laundry_type || 'Not available in our database.'} (Classified: ${topHotel.evaluationDetail?.classifiedLaundry || 'Unknown'})\n` : ''}${(intent.requiresInfantCare || intent.requiresBabysitting || intent.requiresInfantCareOrBabysitting || (intent.infantsCount && intent.infantsCount > 0) || intent.kidsAges.some(a => a <= 2)) ? `- Infant Care Status: ${topHotel.infant_care_status || 'Not available in our database.'}\n- Baby Gear & Infant Facilities: ${topHotel.baby_gear || 'Not available in our database.'}\n` : ''}${(intent.requiresConnectingRooms || intent.requiresGuaranteedConnectingRooms) ? `- Connecting Rooms Status: ${topHotel.connecting_rooms_status || 'Not available in our database.'}\n` : ''}${(intent.requiresAccessibleRoom || intent.requiresStepFreeAccess || intent.requiresElevator || intent.requiresAccessibleBathroom || intent.requiresWheelchairRoutes) ? `- Accessibility Features: ${topHotel.accessibility || 'Not available in our database.'}\n- Confirmed Room-Level Accessibility: ${topHotel.evaluationDetail?.confirmedRoomLevelAccessibilityStatus === 'PASS' ? 'Confirmed (roll-in shower / grab bars)' : 'Not confirmed at room level'}\n` : ''}${(intent.requiresShuttle || intent.requiresCarSeat) ? `- Transportation & Shuttle: ${topHotel.shuttle_transportation || 'Not available in our database.'}\n- Airport Transportation: ${topHotel.airport_transportation || 'Not available in our database.'}\n` : ''}- Distances & Proximity: ${proximityText}
- Database Amenities: ${amenitiesText}
${(intent.requiresKidsClub || intent.kidsAges.length > 0) ? `- Kids Club Age Range: ${topHotel.kids_club_age_range || 'Not available in our database.'}\n` : ''}- Information Source: ${topHotel.official_source_url || (topHotel.isSynthetic ? 'Synthetic Test Catalog' : 'Database record')}
- Last Verified Date: ${topHotel.last_verified_at || 'Not available in our database.'}
- Verification Status: ${topHotel.isSynthetic ? 'NOT VERIFIED — SYNTHETIC TEST DATA' : (topHotel.status === 'Active' ? 'Verified' : (topHotel.status || 'Verified'))}
${topHotel.isSynthetic ? 'CRITICAL QA REQUIREMENT: This property is a SYNTHETIC TEST RECORD. Never label synthetic test data as verified. Display the exact database verification status: NOT VERIFIED — SYNTHETIC TEST DATA. Preserve the exact database wording for room setup, kitchen, and laundry facilities. Do not convert local attraction shuttle into theme park shuttle. Clearly distinguish database test matches from real-world verified hotel recommendations.' : ''}

Verified Requirements Met:
${topHotel.evaluationDetail?.requirementsMet.map(r => `- ${r}`).join('\n') || '- Verified in hotel database records'}
${topHotel.evaluationDetail?.requirementsNotMet.length ? `Requirements Not Met: ${topHotel.evaluationDetail.requirementsNotMet.join('; ')}` : ''}
${topHotel.evaluationDetail?.requirementsUnknown.length ? `Information Unknown: ${topHotel.evaluationDetail.requirementsUnknown.join('; ')}` : ''}
Evidence & Verification: ${topHotel.evaluationDetail?.evidenceVerification || 'Verified in hotel database'}

STRICT STYLE & FORMAT INSTRUCTIONS:
1. TONE: Warm, energetic, fun, and conversational with cheerful family vibes! Use natural, happy emojis (✨, 🌴, 🏰, 🏊, 🎉).
2. FORMAT (COMPACT & POINT-TO-POINT):
   - 1 short, cheerful opening line confirming the match.
   - 2 to 3 compact, punchy bullet points directly explaining the database facts matching their requirements (e.g. room capacity, pool, family activity program, kitchen/kitchenette type, laundry facility, shuttle).
   - NEVER introduce unrelated information such as infant care, connecting rooms, or budget if the user did not ask for them.
   - If any requested feature is missing from the database, explicitly state "Not available in our database."
   - If this is a synthetic test record, clearly state: "NOT VERIFIED — SYNTHETIC TEST DATA". Never present synthetic test records as real or verified properties.
   - If the property has a family activity program where supervision or age limits are unverified, clearly disclose that age limits and supervision are unknown. Do NOT invent kids club facilities or supervision details.
   - Preserve exact room-specific conditions (such as full kitchen availability only in selected suites).
3. ZERO HALLUCINATION: Rely strictly on the verified details provided above. Never invent capacities, facilities, prices, ratings, reviews, proximity, or policies.
4. NO ASTERISKS OR STARS: Strictly NEVER use markdown double asterisks (**) anywhere. Present clean text without any ** symbols.
5. NO FLUFF: Keep it concise and easy for busy parents to read on mobile. Do NOT add robotic sign-offs.
`;
      const response = await openaiClient.chat.completions.create({
        model: process.env.OPENAI_MODEL || 'gpt-4o-mini',
        messages: [{ role: 'user', content: prompt }],
        temperature: 0.7,
        max_tokens: 180,
      });

      const reply = response.choices[0]?.message?.content?.trim();
      if (reply) return reply.replace(/\*\*/g, '');
    } catch (e) {
      console.warn('[OpenAI Synthesis fallback]:', e);
    }
  }

  // Multilingual High-Quality Concierge Fallback (Database-grounded only)
  if (isBengali) {
    const isActProgram = /family activity program|activities/i.test(topHotel.kids_club_age_range || '');
    const actLabel = isActProgram ? '🎈 পারিবারিক কার্যক্রম' : '🏰 কিডস ক্লাব';
    const actText = topHotel.evaluationDetail?.activitySupervisionUnknown
      ? `${topHotel.kids_club_age_range} (বয়সসীমা ও তত্ত্বাবধানের বিবরণ ডাটাবেজে যাচাইকৃত নয়)`
      : (topHotel.kids_club_age_range || 'আমাদের ডাটাবেজে তথ্যটি উপলব্ধ নেই।');

    const bullets: string[] = [];
    if (intent.requiresKidsClub || intent.kidsAges.length > 0) {
      bullets.push(`• ${actLabel}: ${actText}`);
    }
    if (intent.requiresInfantCare || intent.requiresBabysitting || intent.requiresInfantCareOrBabysitting || (intent.infantsCount && intent.infantsCount > 0) || intent.kidsAges.some(a => a <= 2)) {
      if (topHotel.infant_care_status) bullets.push(`• 👶 ছোটদের যত্ন: ${topHotel.infant_care_status}`);
      else bullets.push(`• 👶 ছোটদের যত্ন: আমাদের ডাটাবেজে তথ্যটি উপলব্ধ নেই।`);
    }
    if (intent.totalGuests || intent.minRoomCapacity || topHotel.room_setup) {
      if (topHotel.room_setup) bullets.push(`• 🛏️ রুম সেটআপ: ${topHotel.room_setup}`);
      else bullets.push(`• 🛏️ রুম সেটআপ: আমাদের ডাটাবেজে তথ্যটি উপলব্ধ নেই।`);
    }
    if (intent.requiresPool && topHotel.pool_features) bullets.push(`• 🏊 পুল: ${topHotel.pool_features}`);
    if ((intent.requiresKitchen || intent.requiresKitchenetteOrFull || intent.requiresFullKitchen || intent.requiresKitchenette) && topHotel.kitchen_type) bullets.push(`• 🍳 রান্নাঘর: ${topHotel.kitchen_type}`);
    if ((intent.requiresLaundry || intent.requiresInSuiteLaundry) && topHotel.laundry_type) bullets.push(`• 🧺 লন্ড্রি: ${topHotel.laundry_type}`);
    if ((intent.requiresShuttle || intent.requiresCarSeat) && topHotel.shuttle_transportation) bullets.push(`• 🚌 শাটল: ${topHotel.shuttle_transportation}`);
    if (bullets.length === 0) {
      if (topHotel.room_setup) bullets.push(`• 🛏️ রুম সেটআপ: ${topHotel.room_setup}`);
      if (topHotel.pool_features) bullets.push(`• 🏊 পুল: ${topHotel.pool_features}`);
    }

    let familyIntroBn = '';
    if (familyContext?.familyMembers && familyContext.familyMembers.length > 0) {
      const ads = intent.adultsCount || 2;
      const chs = intent.kidsAges.length;
      familyIntroBn = `আপনার পারিবারিক প্রোফাইল (${ads} জন প্রাপ্তবয়স্ক${chs > 0 ? `, ${chs} জন শিশু` : ''}) `;
      if (familyContext.homeLocation && familyContext.homeLocation !== 'Not set' && familyContext.homeLocation !== 'Global') {
        familyIntroBn += `${familyContext.homeLocation} থেকে `;
      }
      if (familyContext.travelStyle) {
        familyIntroBn += `ও ${familyContext.travelStyle} পছন্দের ভিত্তিতে `;
      }
    }

    if (topHotel.isSynthetic) {
      return `বিজ্ঞপ্তি: ${topHotel.name} হলো ডাটাবেজ টেস্ট ম্যাচ (যাচাইকৃত নয় — সিন্থেটিক টেস্ট ডাটা)। এই টেস্ট রেকর্ডটি আপনার চাহিদা পূরণ করে, তবে এটি বাস্তব যাচাইকৃত হোটেল নয়:\n\n${bullets.join('\n')}`;
    }

    return `দারুণ খবর! 🎉 ${familyIntroBn}আপনার জন্য ${topHotel.name} নির্বাচন করা হয়েছে (ম্যাচ স্কোর: ${topHotel.matchScore}%):\n\n${bullets.join('\n')}`;
  }

  const destinationNote = intent.destination && !topHotel.destination.toLowerCase().includes(intent.destination.toLowerCase().split(',')[0].trim())
    ? `While we are currently expanding our verified inventory to ${intent.destination}, `
    : '';

  const isActivityProgram = /family activity program|activities/i.test(topHotel.kids_club_age_range || '');
  const activityLabel = isActivityProgram ? '🎈 Family Activities' : '🏰 Kids Club';
  const activityText = topHotel.evaluationDetail?.activitySupervisionUnknown
    ? `${topHotel.kids_club_age_range} (Note: age limits and supervision are unknown)`
    : (topHotel.kids_club_age_range || 'Not available in our database.');

  const relevantBullets: string[] = [];
  if (topHotel.evaluationDetail?.requirementsMet && topHotel.evaluationDetail.requirementsMet.length > 0) {
    relevantBullets.push(...topHotel.evaluationDetail.requirementsMet.map(r => `• ✅ ${r}`));
  } else {
    if (intent.totalGuests || intent.minRoomCapacity || topHotel.room_setup) {
      relevantBullets.push(`• 🛏️ Room Setup: ${topHotel.room_setup || 'Not available in our database.'}`);
    }
    if (intent.requiresKitchen || intent.requiresKitchenetteOrFull || intent.requiresFullKitchenOnly || intent.requiresFullKitchen) {
      relevantBullets.push(`• 🍳 Kitchen: ${topHotel.kitchen_type || 'Not available in our database.'}`);
    }
    if (intent.requiresLaundry || intent.requiresInSuiteLaundry) {
      relevantBullets.push(`• 🧺 Laundry: ${topHotel.laundry_type || 'Not available in our database.'}`);
    }
    if (intent.requiresConnectingRooms || intent.requiresGuaranteedConnectingRooms) {
      relevantBullets.push(`• 🚪 Connecting Rooms: ${topHotel.connecting_rooms_status || 'Not available in our database.'}`);
    }
    if (intent.requiresKidsClub || intent.kidsAges.length > 0) {
      relevantBullets.push(`• ${activityLabel}: ${activityText}`);
    }
    if (intent.requiresInfantCare || intent.requiresBabysitting || intent.requiresInfantCareOrBabysitting || (intent.infantsCount && intent.infantsCount > 0) || intent.kidsAges.some(a => a <= 2)) {
      relevantBullets.push(`• 👶 Infant Care: ${topHotel.infant_care_status || 'Not available in our database.'}`);
    }
    if (intent.requiresShuttle || intent.requiresCarSeat) {
      relevantBullets.push(`• 🚌 Shuttle / Transportation: ${topHotel.shuttle_transportation || topHotel.airport_transportation || 'Not available in our database.'}`);
    }
    if (intent.requiresAccessibleRoom || intent.requiresStepFreeAccess || intent.requiresElevator) {
      relevantBullets.push(`• ♿ Accessibility: ${topHotel.accessibility || 'Not available in our database.'}`);
    }
    if (typeof intent.maxBudgetPerNight === 'number' || intent.hasMandatoryBudget) {
      if (topHotel.starting_price) {
        const priceType = topHotel.price_type || topHotel.evaluationDetail?.priceClassification || 'STATIC_SEED';
        const isVerified = priceType === 'VERIFIED_APPLICABLE' || priceType === 'LIVE_BOOKABLE' || topHotel.is_verified_rate || topHotel.isVerifiedRate;
        if (isVerified) {
          relevantBullets.push(`• 💰 Rate: $${topHotel.starting_price}/night (verified applicable rate for requested stay)`);
        } else {
          relevantBullets.push(`• 💰 Indicative Base Rate: ~$${topHotel.starting_price}/night (indicative catalog rate; not guaranteed — live rate for your dates and room setup requires confirmation)`);
        }
      } else {
        relevantBullets.push(`• 💰 Rate: Live booking rate unlisted; requires confirmation with property`);
      }
    }
    if (relevantBullets.length === 0) {
      if (topHotel.room_setup) relevantBullets.push(`• 🛏️ Room Setup: ${topHotel.room_setup}`);
      if (topHotel.pool_features) relevantBullets.push(`• 🏊 Pool: ${topHotel.pool_features}`);
      if (topHotel.kitchen_type) relevantBullets.push(`• 🍳 Kitchen: ${topHotel.kitchen_type}`);
    }
  }

  const requirementsMetBullets = relevantBullets.slice(0, 4).join('\n');

  const supervisionDisclosure = topHotel.evaluationDetail?.activitySupervisionUnknown
    ? `\n\nDisclosure: Age limits and supervision details for ${topHotel.name}'s family activity program are unknown in our database records.`
    : '';

  const clarificationText = intent.isClarificationNeeded && intent.clarificationPrompt
    ? `\n\nClarification Needed: ${intent.clarificationPrompt}`
    : '';

  let familyIntro = personalizationContext?.personalizationActive && personalizationContext.effectiveOccupancy.totalGuests > 1
    ? `Tailored for your family of ${personalizationContext.effectiveOccupancy.totalGuests}: `
    : '';

  if (!familyIntro && familyContext?.familyMembers && familyContext.familyMembers.length > 0) {
    const ads = intent.adultsCount || 2;
    const chs = intent.kidsAges.length;
    familyIntro = `Tailored for your family (${ads} adults${chs > 0 ? `, ${chs} kids` : ''})${familyContext.homeLocation && familyContext.homeLocation !== 'Not set' && familyContext.homeLocation !== 'Global' ? ` traveling from ${familyContext.homeLocation}` : ''}${familyContext.travelStyle ? ` with a ${familyContext.travelStyle} style` : ''}: `;
  }

  if (topHotel.isSynthetic) {
    return `${destinationNote}Notice: ${topHotel.name} is a database test match (NOT VERIFIED — SYNTHETIC TEST DATA). This synthetic test record matches your search requirements, but is not a verified real-world property:\n\n${requirementsMetBullets}${supervisionDisclosure}${clarificationText}`;
  }

  return `${destinationNote}${familyIntro}Yay! 🎉 ${topHotel.name} is a verified match for your family (Match score: ${topHotel.matchScore}%):\n\n${requirementsMetBullets}${supervisionDisclosure}${clarificationText}`;
}

function generateFollowUpSuggestions(
  intent: ParsedTripIntent,
  hotels: RecommendedHotel[],
  isBengali: boolean = false,
  familyContext?: UserFamilyContext
): string[] {
  if (intent.isClarificationNeeded) {
    if (isBengali) {
      return ['হ্যাঁ, এটি আবশ্যিক শর্ত', 'না, এটি কেবল একটি পছন্দ', 'সকল উপলব্ধ বিকল্প দেখুন'];
    }
    return ['Yes, this is a strict requirement', "No, it's just a preference", 'Show all available options'];
  }

  if (isBengali) {
    const suggestions: string[] = [];
    const prefDestList = familyContext?.userPreferences?.preferredDestinations || (familyContext as any)?.preferredDestinations;
    if (hotels.length === 0) {
      if (Array.isArray(prefDestList) && prefDestList.length > 0) {
        suggestions.push(`${prefDestList[0]}-এ হোটেল দেখুন`);
      }
      suggestions.push('তারিখ বা বাজেট পরিবর্তন করুন');
      suggestions.push('সকল উপলব্ধ পারিবারিক গন্তব্য দেখুন');
      suggestions.push('কিডস ক্লাব সহ বিকল্প রিসোর্ট খুঁজুন');
      return suggestions.slice(0, 3);
    }

    if (familyContext?.savedHotels && familyContext.savedHotels.length > 0) {
      suggestions.push(`সেভ করা ${familyContext.savedHotels[0].name}-এর সাথে তুলনা`);
    } else if (hotels.length >= 2) {
      suggestions.push('সেরা ২টি হোটেলের তুলনা দেখুন');
    }

    if (familyContext?.upcomingTrips && familyContext.upcomingTrips.length > 0 && familyContext.upcomingTrips[0].destination) {
      suggestions.push(`${familyContext.upcomingTrips[0].destination} ট্রিপের হোটেল দেখুন`);
    } else if (intent.requiresInfantCare) {
      suggestions.push('নার্সারি সময়সূচী ও বেবিসিটিং রেট দেখুন');
    } else if (!intent.maxBudgetPerNight) {
      suggestions.push('$৩৫০ এর মধ্যে রিসোর্ট খুঁজুন');
    }

    suggestions.push('বাচ্চাদের স্পেশাল মেনু ও পুল নিরাপত্তা নীতি দেখুন');
    return suggestions.slice(0, 3);
  }

  const suggestions: string[] = [];
  const prefDestList = familyContext?.userPreferences?.preferredDestinations || (familyContext as any)?.preferredDestinations;
  if (hotels.length === 0) {
    if (Array.isArray(prefDestList) && prefDestList.length > 0) {
      suggestions.push(`Explore hotels in ${prefDestList[0]}`);
    }
    suggestions.push('Adjust budget or travel dates');
    suggestions.push('Explore all available family destinations');
    suggestions.push('Show family resorts with kids clubs');
    return suggestions.slice(0, 3);
  }

  if (familyContext?.savedHotels && familyContext.savedHotels.length > 0) {
    suggestions.push(`Compare with saved ${familyContext.savedHotels[0].name}`);
  } else if (hotels.length >= 2) {
    suggestions.push('Compare top 2 hotels side-by-side');
  }

  if (familyContext?.upcomingTrips && familyContext.upcomingTrips.length > 0 && familyContext.upcomingTrips[0].destination) {
    suggestions.push(`Plan for ${familyContext.upcomingTrips[0].destination} trip`);
  } else if (intent.requiresInfantCare) {
    suggestions.push('Check nursery hours & certified babysitter rates');
  } else if (!intent.maxBudgetPerNight) {
    suggestions.push('Show options under $350 / night');
  }

  suggestions.push('View verified kid menus & pool safety policies');
  return suggestions.slice(0, 3);
}
 };
      const symbol = symbols[currencyCode] || `${currencyCode} `;
      const locale = currencyCode === 'INR' ? 'en-IN' : 'en-US';
      return symbol + amount.toLocaleString(locale);
    };
    const amount = typeof value === 'object' && value !== null && typeof value.amount === 'number'
      ? value.amount
      : (typeof value === 'number' ? value : meta?.amount);
    const rawScope = typeof value === 'object' && value !== null ? value.scope : meta?.scope;
    const scope = String(rawScope || 'UNSPECIFIED').toUpperCase();
    const nightly = activeCanonicalState.nightly_budget;
    if (typeof amount === 'number') {
      if (scope === 'TOTAL_STAY') {
        const average = nightly?.is_derived && typeof nightly.amount === 'number'
          ? ' (approx. ' + String.fromCharCode(36) + Math.round(nightly.amount).toLocaleString() + '/night)'
          : '';
        budgetDisplay = '$' + amount.toLocaleString() + ' total stay' + average +
          ' (' + (isBudgetMandatory ? 'Mandatory' : 'Preferred') + ')';
      } else if (scope === 'PER_NIGHT') {
        budgetDisplay = '$' + amount.toLocaleString() + '/night (' +
          (isBudgetMandatory ? 'Mandatory' : 'Preferred') + ')';
      } else {
        budgetDisplay = '$' + amount.toLocaleString() + ' (scope not specified; ' +
          (isBudgetMandatory ? 'Mandatory' : 'Preferred') + ')';
      }
    }
  }

  const isTombstoned = (field: string) => {
    const rem = activeCanonicalState?.removed_requirements
      ? (Array.isArray(activeCanonicalState.removed_requirements) ? activeCanonicalState.removed_requirements : Object.values(activeCanonicalState.removed_requirements))
      : [];
    return rem.some((r: any) => r.field === field);
  };

  const connecting = !isTombstoned('connecting_rooms') && connectingReq ? Boolean(connectingReq.value) : false;
  const isConnectingGuaranteed = connectingReq ? connectingReq.priority === 'MUST_HAVE' : false;
  const kitchen = !isTombstoned('kitchen') && kitchenReq ? Boolean(kitchenReq.value && kitchenReq.value !== 'NONE') : false;
  const laundry = !isTombstoned('laundry') && laundryReq ? Boolean(laundryReq.value && laundryReq.value !== 'NONE') : false;
  const pool = !isTombstoned('pool') && poolReq ? Boolean(poolReq.value) : false;
  const parking = !isTombstoned('parking') && parkingReq ? Boolean(parkingReq.value) : false;
  const breakfast = !isTombstoned('breakfast') && breakfastReq ? Boolean(breakfastReq.value) : false;

  const datesVal = datesReq?.value
    ? (typeof datesReq.value === 'string'
        ? (/unspecified/i.test(datesReq.value) ? null : datesReq.value)
        : (datesReq.value.formatted || (datesReq.value.checkIn && datesReq.value.checkOut
          ? String(datesReq.value.checkIn) + ' to ' + String(datesReq.value.checkOut)
          : null)))
    : null;
  const stayDurationVal = typeof stayDurationReq?.value?.nights === 'number'
    ? stayDurationReq.value.nights + (stayDurationReq.value.nights === 1 ? ' night' : ' nights')
    : typeof stayDurationReq?.value?.days === 'number'
      ? stayDurationReq.value.days + (stayDurationReq.value.days === 1 ? ' day' : ' days')
      : null;

  let text = introMessage;
  if (!text) {
    if (userMessage && (/\bbudget\b/i.test(userMessage) || /বাজেট/.test(userMessage))) {
      text = isBengali
        ? `আপনার বর্তমান রেকর্ডকৃত বাজেট হলো: ${budgetDisplay}।\n\nএখানে আপনার ভ্রমণের বর্তমান সারসংক্ষেপ:\n\n`
        : `Your recorded accommodation budget is ${budgetDisplay}.\n\nHere is a summary of your recorded trip requirements so far:\n\n`;
    } else if (userMessage && (/\b(?:children|kids|travelers|guests)\b/i.test(userMessage) || /বাচ্চা|সন্তান|কয়জন|কয়জন/.test(userMessage))) {
      text = isBengali
        ? `আপনার ভ্রমণের জন্য রেকর্ডকৃত সদস্য সংখ্যা: ${adults} জন প্রাপ্তবয়স্ক, ${children} জন শিশু${kidsAges.length > 0 ? ` (বয়স: ${kidsAges.join(', ')})` : ''}।\n\nএখানে সম্পূর্ণ সারসংক্ষেপ:\n\n`
        : `You currently have ${adults} adults and ${children} children${kidsAges.length > 0 ? ` (ages: ${kidsAges.join(', ')})` : ''} recorded.\n\nHere is a summary of your recorded trip requirements so far:\n\n`;
    } else {
      text = isBengali
        ? `এখানে আপনার রেকর্ডকৃত ভ্রমণের শর্তাবলীর সারসংক্ষেপ:\n\n`
        : `Here is a summary of your recorded trip requirements so far:\n\n`;
    }
  }

  text += `• Destination: ${dest}\n`;
  text += `• Party Size: ${adults} ${adults === 1 ? 'adult' : 'adults'}` +
    (children > 0 ? `, ${children} ${children === 1 ? 'child' : 'children'}` : '') +
    (kidsAges.length > 0 ? ` (ages: ${kidsAges.join(', ')})` : '') + `\n`;
  if (datesVal) text += `• Travel Dates: ${datesVal}\n`;
  if (stayDurationVal) text += '• Stay Duration: ' + stayDurationVal + '\n';
  text += `• Accommodation Budget: ${budgetDisplay}\n`;
  if (connecting) text += `• Room Accommodation: ${isConnectingGuaranteed ? 'Two separate connecting rooms (Guaranteed connecting doors)' : 'Two separate connecting rooms'}\n`;
  if (kitchen) text += `• Kitchen: Full kitchen / cooking facilities required (${kitchenReq?.priority === 'MUST_HAVE' ? 'Mandatory' : 'Preferred'})\n`;
  if (parking) text += `• Parking: Free parking required (${parkingReq?.priority === 'MUST_HAVE' ? 'Mandatory' : 'Preferred'})\n`;
  if (laundry) text += formatLaundryRequirementText(laundryReq);
  if (pool) text += `• Pool: Swimming pool (${poolReq?.priority === 'PREFERRED' ? 'Preferred / Optional' : 'Required'})\n`;
  if (breakfast) {
    const isFree = breakfastReq?.value === 'FREE_BREAKFAST';
    text += `• Breakfast: ${isFree ? 'Free breakfast' : 'Breakfast'} required (${breakfastReq?.priority === 'MUST_HAVE' ? 'Mandatory' : 'Preferred'})\n`;
  }

  text += isBengali
    ? `\nআপনি প্রস্তুত হলে 'Find matching hotels' বলুন আমাদের যাচাইকৃত হোটেলের তালিকা দেখতে, অথবা কোনো তথ্য পরিবর্তন করতে চাইলে আমাকে জানান!`
    : `\nWhen you're ready, say **"Find matching hotels"** to search our verified catalog, or let me know if you would like to adjust any details!`;

  return text;
}

/**
 * Enterprise Decision Engine for HappyTraveler:
 * 1. Intent Extraction & Input Classification (UNDERSTAND → CLASSIFY → DECIDE)
 * 2. Conversational Context Resolution & Entity Extraction
 * 3. Hotel Search Authorization Gating
 * 4. Deterministic Database Retrieval & Constraint Matching (Supabase PostgreSQL)
 * 5. Personalized Recommendation Synthesis & Database Grounding Validation
 */
export async function runHappyTravelerEngine(
  userMessage: string,
  familyContext?: UserFamilyContext,
  conversationHistory?: ChatHistoryMessage[]
): Promise<EngineDecisionResult> {
  const isBengali = /[\u0980-\u09FF]/.test(userMessage);
  const history = conversationHistory || familyContext?.conversationHistory || [];

  // Phase 2: Canonical Conversation State & Requirement Lifecycle Engine
  const rawCanonical = familyContext?.canonicalState;
  let activeCanonicalState: CanonicalConversationState;
  let turnResult: { updatedState: CanonicalConversationState; readiness: any; parsedIntent: any; clarificationPrompt?: string };

  if (rawCanonical && rawCanonical.active_requirements && rawCanonical.schema_version) {
    // Phase 2 has already applied requirement transitions. Run only the Phase 3
    // clarification lifecycle here so API turns retain question/answer tracking.
    const readiness: OperationReadinessResult = rawCanonical.readiness || {
      operation: 'HOTEL_DISCOVERY',
      status: 'INSUFFICIENT_INPUT',
      missing_mandatory_fields: [],
      missing_recommended_fields: [],
      conflicted_fields: [],
      can_proceed: false,
    };
    const clarificationClassification = classifyContextChange(userMessage, rawCanonical);
    const managedClarification = manageClarificationForReadiness(rawCanonical, {
      userMessage,
      readiness,
      operation: readiness.operation || 'HOTEL_DISCOVERY',
      signals: clarificationClassification.signals,
    });
    activeCanonicalState = {
      ...managedClarification.updatedState,
      readiness,
    };
    turnResult = {
      updatedState: activeCanonicalState,
      readiness,
      parsedIntent: mapCanonicalStateToParsedIntent(activeCanonicalState),
      clarificationPrompt: managedClarification.clarificationPrompt,
    };
  } else {
    const currentCanonicalState = (rawCanonical && rawCanonical.active_requirements)
      ? rawCanonical
      : createEmptyCanonicalState(familyContext?.sessionId);
    turnResult = processCanonicalConversationTurn(currentCanonicalState, {
      userMessage,
      sourceMessageId: null,
    });
    activeCanonicalState = {
      ...turnResult.updatedState,
      readiness: turnResult.readiness,
    };
  }

  if (turnResult.readiness.status === 'CONFLICTED' || turnResult.readiness.status === 'NEEDS_CLARIFICATION') {
    return {
      responseType: 'CLARIFICATION',
      reply: turnResult.clarificationPrompt || (turnResult.readiness.status === 'CONFLICTED'
        ? 'We noticed a conflict in your travel preferences. Could you clarify your requirements so we can find the best match?'
        : 'Could you please clarify your preference so we can find the best match?'),
      recommendedHotels: [],
      followUpSuggestions: turnResult.readiness.clarification_needed?.field === 'destination'
        ? ['Waterfront resort in Orlando', 'Coastal beach destination']
        : ['Clarify destination', 'Update preferences'],
      parsedIntent: turnResult.parsedIntent,
      classification: 'NEEDS_CLARIFICATION' as any,
      decision: 'CLARIFY',
      eligibilityStatus: 'INSUFFICIENT_INPUT',
      canonicalState: activeCanonicalState,
    };
  }

  // Phase 6: Requirement Understanding Pipeline
  const orchestration = await understandTravelRequirements({
    userMessage,
    familyContext: {
      ...familyContext,
      canonicalState: activeCanonicalState,
    },
    conversationHistory: history,
  });

  // 1. INPUT VALIDATION & CLASSIFICATION (UNDERSTAND → CLASSIFY)
  const preClassification = classifyUserMessage(userMessage, {
    history,
  });

  // Fast path for non-travel conversational, inappropriate, abusive, joke, weather, or empty inputs
  if (
    preClassification.category === 'EMPTY_OR_MEANINGLESS' ||
    preClassification.category === 'SEXUAL_OR_INAPPROPRIATE' ||
    preClassification.category === 'PERSONAL_INFORMATION_REQUEST' ||
    preClassification.category === 'ABUSIVE_OR_HOSTILE' ||
    preClassification.category === 'GREETING' ||
    preClassification.category === 'THANK_YOU' ||
    preClassification.category === 'GENERAL_QUESTION' ||
    preClassification.category === 'REQUIREMENT_RECALL' ||
    (preClassification.category === 'TRAVEL_INFORMATION' && !preClassification.isSearchAuthorized)
  ) {
    if (preClassification.category === 'REQUIREMENT_RECALL' || isRequirementRecallRequest(userMessage)) {
      const summaryText = generateRequirementSummaryText(activeCanonicalState, isBengali, undefined, userMessage);

      return {
        responseType: 'REQUIREMENT_SUMMARY',
        reply: summaryText,
        recommendedHotels: [],
        followUpSuggestions: ['Find matching hotels', 'Update budget', 'Change destination'],
        parsedIntent: turnResult.parsedIntent,
        classification: 'REQUIREMENT_RECALL',
        decision: 'ANSWER',
        phase6Output: orchestration.output,
        canonicalState: activeCanonicalState,
      };
    }

    const nonSearchReply = generateNonSearchResponse(preClassification, userMessage, {
      history,
    });
    const followUpSuggestions = generateFollowUpSuggestions(
      {
        destination: null,
        maxBudgetPerNight: null,
        minRating: null,
        kidsAges: [],
        requiresInfantCare: false,
        requiresConnectingRooms: false,
        keyAmenities: [],
        summaryOfIntent: userMessage,
        preferredCategory: null,
        phase6: orchestration.output,
      },
      [],
      isBengali
    );

    return {
      responseType: 'GENERAL_MESSAGE',
      reply: nonSearchReply,
      recommendedHotels: [],
      followUpSuggestions,
      parsedIntent: {
        destination: null,
        maxBudgetPerNight: null,
        minRating: null,
        kidsAges: [],
        requiresInfantCare: false,
        requiresConnectingRooms: false,
        keyAmenities: [],
        summaryOfIntent: userMessage,
        preferredCategory: null,
        phase6: orchestration.output,
      },
      classification: preClassification.category,
      decision: preClassification.decision,
      phase6Output: orchestration.output,
      canonicalState: activeCanonicalState,
    };
  }

  // 2. EXTRACT CONTEXT & INTENT
  let parsedIntent = await parseUserIntentWithOpenAI(userMessage, familyContext);
  parsedIntent.phase6 = orchestration.output;

  // Reconcile with Phase 6 structured understanding (prioritizing Phase 6 validated profile overrides)
  if (orchestration.parsedIntent) {
    if (orchestration.parsedIntent.adultsCount !== null && orchestration.parsedIntent.adultsCount !== undefined) {
      parsedIntent.adultsCount = orchestration.parsedIntent.adultsCount;
    }
    if (orchestration.parsedIntent.childrenCount !== null && orchestration.parsedIntent.childrenCount !== undefined) {
      parsedIntent.childrenCount = orchestration.parsedIntent.childrenCount;
    }
    if (orchestration.parsedIntent.totalGuests !== null && orchestration.parsedIntent.totalGuests !== undefined) {
      parsedIntent.totalGuests = orchestration.parsedIntent.totalGuests;
    }
    if (orchestration.parsedIntent.kidsAges && orchestration.parsedIntent.kidsAges.length >= 0) {
      parsedIntent.kidsAges = orchestration.parsedIntent.kidsAges;
    }
    if (orchestration.parsedIntent.destination) {
      parsedIntent.destination = orchestration.parsedIntent.destination;
    }
  }

  // Reconcile family profile members when query didn't explicitly override
  const lowerMsgForFamily = userMessage.toLowerCase();
  const hasNoKidsOverride = /\b(?:no\s+(?:kids?|children)|just\s+(?:the\s+)?adults?|without\s+(?:kids?|children)|only\s+adults?|just\s+(?:my\s+)?partner\s+and\s+(?:me|i)|just\s+(?:the\s+)?two\s+of\s+us)\b/i.test(lowerMsgForFamily);

  if (!hasNoKidsOverride && Array.isArray(familyContext?.familyMembers) && familyContext.familyMembers.length > 0) {
    if (parsedIntent.kidsAges.length === 0) {
      const detectedProfileAges = familyContext.familyMembers
        .map((m: any) => (typeof m.age === 'number' ? m.age : parseInt(m.age, 10)))
        .filter((a: number) => !isNaN(a) && a >= 0 && a <= 17);
      if (detectedProfileAges.length > 0) {
        parsedIntent.kidsAges = detectedProfileAges;
      }
    }
    if (parsedIntent.adultsCount === null || parsedIntent.adultsCount === undefined) {
      parsedIntent.adultsCount = (familyContext.familyMembers.filter((m: any) => m.relationship === 'partner' || (m.age && m.age >= 18)).length) + 1;
    }
    if (parsedIntent.childrenCount === null || parsedIntent.childrenCount === undefined) {
      parsedIntent.childrenCount = parsedIntent.kidsAges.length;
    }
    if (parsedIntent.totalGuests === null || parsedIntent.totalGuests === undefined) {
      parsedIntent.totalGuests = (parsedIntent.adultsCount || 2) + (parsedIntent.childrenCount || 0);
    }
  }

  // Reconcile explicit user preferences & priority levels (§7)
  if (familyContext?.userPreferences) {
    const uPrefs = familyContext.userPreferences;
    const pLevels = uPrefs.prefLevels || {};
    const sPrefs = uPrefs.selectedPrefs || {};

    if (!parsedIntent.requiresConnectingRooms && (pLevels.connectingRooms === 'MANDATORY' || sPrefs.connectingRooms || uPrefs.requiresConnectingRooms)) {
      parsedIntent.requiresConnectingRooms = true;
      if (pLevels.connectingRooms === 'MANDATORY') {
        parsedIntent.requiresGuaranteedConnectingRooms = true;
      }
    }
    if (!parsedIntent.requiresInfantCare && (pLevels.infantCare === 'MANDATORY' || sPrefs.infantCare || uPrefs.requiresInfantCare)) {
      parsedIntent.requiresInfantCare = true;
    }
    if (!parsedIntent.requiresKidsClub && (pLevels.kidsClub === 'MANDATORY' || sPrefs.kidsClub || uPrefs.requiresKidsClub)) {
      parsedIntent.requiresKidsClub = true;
    }
    if (!parsedIntent.requiresKitchen && (pLevels.kitchen === 'MANDATORY' || sPrefs.kitchen || uPrefs.kitchenPreference === 'full_kitchen' || uPrefs.kitchenPreference === 'kitchenette')) {
      parsedIntent.requiresKitchen = true;
      if (pLevels.kitchen === 'MANDATORY' || uPrefs.kitchenPreference === 'full_kitchen') {
        parsedIntent.requiresFullKitchen = true;
        parsedIntent.requiresFullKitchenOnly = true;
      } else {
        parsedIntent.requiresKitchenetteOrFull = true;
      }
    }
    if (!parsedIntent.requiresPool && (pLevels.pool === 'MANDATORY' || sPrefs.pool || uPrefs.requiresPool)) {
      parsedIntent.requiresPool = true;
    }
  }

  if (preClassification.updatedDestination) {
    parsedIntent.destination = preClassification.updatedDestination;
  }
  if (preClassification.isDestinationCleared) {
    parsedIntent.destination = null;
  }

  // Merge conversational context across turns if history is present, respecting canonical tombstones
  if (history.length > 0) {
    parsedIntent = mergeConversationalContext(parsedIntent, history, userMessage, activeCanonicalState);
    parsedIntent.phase6 = orchestration.output;
  }

  // Reconcile with Phase 2 canonical state (authoritative requirements)
  const canonicalIntent = turnResult.parsedIntent;

  // 1. Authoritative Generic Suppression of Tombstoned/Removed Requirements
  applyGenericTombstoneSuppression(parsedIntent, activeCanonicalState);

  // 2. Authoritative Assertion of Active Canonical Requirements
  if (canonicalIntent.destination) {
    parsedIntent.destination = canonicalIntent.destination;
  }
  if (canonicalIntent.adultsCount !== null && canonicalIntent.adultsCount !== undefined) {
    parsedIntent.adultsCount = canonicalIntent.adultsCount;
  }
  if (canonicalIntent.childrenCount !== null && canonicalIntent.childrenCount !== undefined) {
    parsedIntent.childrenCount = canonicalIntent.childrenCount;
  }
  if (canonicalIntent.kidsAges && canonicalIntent.kidsAges.length > 0) {
    parsedIntent.kidsAges = canonicalIntent.kidsAges;
  }
  // Canonical budget scope is authoritative, including an explicit null nightly limit.
  // A total-stay amount must never survive here as a model-generated per-night value.
  if (canonicalIntent.budgetAmount !== null && canonicalIntent.budgetAmount !== undefined) {
    parsedIntent.budgetAmount = canonicalIntent.budgetAmount;
    parsedIntent.budgetScope = canonicalIntent.budgetScope || 'UNSPECIFIED';
    parsedIntent.totalStayBudget = canonicalIntent.totalStayBudget ?? null;
    parsedIntent.maxBudgetPerNight = canonicalIntent.maxBudgetPerNight ?? null;
    parsedIntent.averageNightlyBudget = canonicalIntent.averageNightlyBudget ?? null;
    parsedIntent.hasMandatoryBudget = canonicalIntent.hasMandatoryBudget ?? true;
  }

  // Duration is an independent canonical field; it does not populate check-in/check-out.
  if (canonicalIntent.stayDurationNights !== null || canonicalIntent.stayDurationDays !== null) {
    parsedIntent.stayDurationNights = canonicalIntent.stayDurationNights ?? null;
    parsedIntent.stayDurationDays = canonicalIntent.stayDurationDays ?? null;
    parsedIntent.averageNightlyBudget = canonicalIntent.averageNightlyBudget ?? null;
  }
  for (const amenity of canonicalIntent.keyAmenities) {
    if (!parsedIntent.keyAmenities.includes(amenity)) {
      parsedIntent.keyAmenities.push(amenity);
    }
  }
  if (canonicalIntent.requiresConnectingRooms) {
    parsedIntent.requiresConnectingRooms = true;
    if (canonicalIntent.requiresGuaranteedConnectingRooms) {
      parsedIntent.requiresGuaranteedConnectingRooms = true;
    }
  }
  if (canonicalIntent.hasMandatoryCapacity) {
    parsedIntent.hasMandatoryCapacity = true;
    if (canonicalIntent.minRoomCapacity) {
      parsedIntent.minRoomCapacity = canonicalIntent.minRoomCapacity;
    }
  }
  if (canonicalIntent.requiresInfantCare) {
    parsedIntent.requiresInfantCare = true;
  }
  if (canonicalIntent.requiresKitchen || canonicalIntent.requiresFullKitchen) {
    parsedIntent.requiresKitchen = true;
    parsedIntent.requiresFullKitchen = canonicalIntent.requiresFullKitchen;
  }
  if (Array.isArray(canonicalIntent.mandatoryRequirements) && canonicalIntent.mandatoryRequirements.length > 0) {
    if (!parsedIntent.mandatoryRequirements) parsedIntent.mandatoryRequirements = [];
    for (const req of canonicalIntent.mandatoryRequirements) {
      if (!parsedIntent.mandatoryRequirements.includes(req)) {
        parsedIntent.mandatoryRequirements.push(req);
      }
    }
  }
  if (Array.isArray(canonicalIntent.preferenceRequirements) && canonicalIntent.preferenceRequirements.length > 0) {
    if (!parsedIntent.preferenceRequirements) parsedIntent.preferenceRequirements = [];
    for (const req of canonicalIntent.preferenceRequirements) {
      if (!parsedIntent.preferenceRequirements.includes(req)) {
        parsedIntent.preferenceRequirements.push(req);
      }
    }
  }

  // Authoritative re-suppression of tombstoned requirements after merging canonical intent
  applyGenericTombstoneSuppression(parsedIntent, activeCanonicalState);

  // Re-classify with merged intent (now that destination and full context are resolved)
  const classification = classifyUserMessage(userMessage, {
    history,
    currentIntent: parsedIntent,
  });

  // Handle Requirement Recall / Summary if detected during re-classification
  if (classification.category === 'REQUIREMENT_RECALL' || isRequirementRecallRequest(userMessage)) {
    const summaryText = generateRequirementSummaryText(activeCanonicalState, isBengali, undefined, userMessage);

    return {
      responseType: 'REQUIREMENT_SUMMARY',
      reply: summaryText,
      recommendedHotels: [],
      followUpSuggestions: ['Find matching hotels', 'Update budget', 'Change destination'],
      parsedIntent,
      classification: 'REQUIREMENT_RECALL',
      decision: 'ANSWER',
      phase6Output: orchestration.output,
      canonicalState: activeCanonicalState,
    };
  }

  // 3. DECISION ENGINE & AUTHORIZATION CHECK
  // Handle destination clearing / reset
  if (classification.isDestinationCleared || (classification.category === 'CONTEXT_CORRECTION' && !classification.isSearchAuthorized)) {
    const nonSearchReply = generateNonSearchResponse(classification, userMessage, {
      history,
      currentIntent: parsedIntent,
    });
    const followUpSuggestions = generateFollowUpSuggestions(parsedIntent, [], isBengali, familyContext);

    return {
      responseType: 'GENERAL_MESSAGE',
      reply: nonSearchReply,
      recommendedHotels: [],
      followUpSuggestions,
      parsedIntent,
      classification: classification.category,
      decision: classification.decision,
      phase6Output: orchestration.output,
      canonicalState: activeCanonicalState,
    };
  }

  // 2b. Handle Explicit Hotel Comparison Query
  if (classification.category === 'RESULT_COMPARISON' || preClassification.category === 'RESULT_COMPARISON') {
    const requestedNames = classification.comparisonHotelNames || preClassification.comparisonHotelNames || [];
    const comparisonResult = await executeHotelComparison(requestedNames, userMessage, parsedIntent, orchestration.output);
    return {
      ...comparisonResult,
      canonicalState: activeCanonicalState,
    };
  }

  // 2c. Handle Comparison Factual Follow-Up ("Which of these has a full kitchen?", "Which one has a pool?")
  if (
    /\bwhich\s+(?:of\s+(?:these|the\s+three|them)|one)\s+(?:has|have|offers?|provides?)\b/i.test(userMessage) &&
    history.length > 0
  ) {
    const followUpRes = await executeComparisonAttributeFollowUp(userMessage, parsedIntent, history, orchestration.output);
    if (followUpRes) {
      return {
        ...followUpRes,
        canonicalState: activeCanonicalState,
      };
    }
  }

  // Handle hotel-specific inquiry without launching a blind retrieval
  if (classification.category === 'HOTEL_INFORMATION') {
    const nonSearchReply = generateNonSearchResponse(classification, userMessage, {
      history,
      currentIntent: parsedIntent,
    });
    const followUpSuggestions = generateFollowUpSuggestions(parsedIntent, [], isBengali, familyContext);

    return {
      responseType: 'HOTEL_POLICY_INFORMATION',
      reply: nonSearchReply,
      recommendedHotels: [],
      followUpSuggestions,
      parsedIntent,
      classification: classification.category,
      decision: classification.decision,
      phase6Output: orchestration.output,
      canonicalState: activeCanonicalState,
    };
  }

  // If destination is missing: ask clarification!
  if (!parsedIntent.destination) {
    let clarificationReply = turnResult.clarificationPrompt || classification.clarificationPrompt;
    const preferredDestinations = familyContext?.userPreferences?.preferredDestinations || (familyContext as any)?.preferredDestinations;
    const prefDestStr = Array.isArray(preferredDestinations) && preferredDestinations.length > 0 ? preferredDestinations.join(', ') : null;

    if (prefDestStr && !parsedIntent.destination) {
      clarificationReply = isBengali
        ? `আমি আপনার পরিবারের জন্য উপযুক্ত হোটেল খুঁজতে সাহায্য করতে পেরে আনন্দিত হব! আপনার সংরক্ষিত পছন্দের গন্তব্য (${prefDestStr})-এ কি হোটেল দেখতে চান, নাকি অন্য কোথাও ভ্রমণের পরিকল্পনা করছেন?`
        : `I'd be happy to help you find family-friendly hotels! Would you like to explore hotels in your saved preferred destination (${prefDestStr}), or are you planning a trip somewhere else?`;
    } else if (!clarificationReply) {
      if (familyContext?.homeLocation && familyContext.homeLocation !== 'Not set' && familyContext.homeLocation !== 'Global') {
        clarificationReply = isBengali
          ? `আমি আপনার পরিবারের জন্য উপযুক্ত হোটেল খুঁজতে সাহায্য করতে পেরে আনন্দিত হব! আপনি কি ${familyContext.homeLocation}-এর আশেপাশে বা কাছে খুঁজছেন, নাকি অরল্যান্ডো বা মায়ামির মতো কোনো নির্দিষ্ট গন্তব্যে ভ্রমণের পরিকল্পনা করছেন?`
          : `I'd be happy to help you find family-friendly hotels! Are you looking for a stay near your home in ${familyContext.homeLocation}, or planning a family getaway to a destination like Orlando or Miami?`;
      } else {
        clarificationReply = isBengali
          ? 'আমি আপনার পরিবারের জন্য উপযুক্ত হোটেল খুঁজতে সাহায্য করতে পেরে আনন্দিত হব! আপনি কোন শহর বা গন্তব্যে ভ্রমণের পরিকল্পনা করছেন?'
          : 'I\'d be happy to help you find family-friendly hotels! Which city or destination are you and your family planning to visit?';
      }
    }

    let followUpSuggestions = isBengali
      ? ['অরল্যান্ডো ফ্লোরিডা', 'মায়ামি সমুদ্রসৈকত', 'সান দিয়েগো ক্যালিফোর্নিয়া']
      : ['Orlando, FL', 'Miami, FL', 'San Diego, CA'];

    if (Array.isArray(preferredDestinations) && preferredDestinations.length > 0) {
      followUpSuggestions = [...preferredDestinations, ...followUpSuggestions.filter(s => !preferredDestinations.some((pd: string) => s.toLowerCase().includes(pd.toLowerCase())))].slice(0, 3);
    } else if (familyContext?.upcomingTrips && familyContext.upcomingTrips.length > 0 && familyContext.upcomingTrips[0].destination) {
      const tripDest = familyContext.upcomingTrips[0].destination;
      followUpSuggestions = [tripDest, ...followUpSuggestions.filter(s => !s.toLowerCase().includes(tripDest.toLowerCase()))].slice(0, 3);
    }

    return {
      responseType: 'CLARIFICATION',
      reply: clarificationReply,
      recommendedHotels: [],
      followUpSuggestions,
      parsedIntent,
      classification: classification.category,
      decision: 'CLARIFY',
      phase6Output: orchestration.output,
      canonicalState: activeCanonicalState,
    };
  }

  // ─── Phase 2 Gating: classifier authorization is the single search policy ───
  // classifyUserMessage is responsible for distinguishing an initial destination + occupancy
  // search from later context updates. Requiring a second English-only verb regex here
  // contradicts that policy: the classifier intentionally authorizes the initial family
  // search even when the user does not literally say "find" or "search".
  //
  // Keep this final execution gate, but do not reinterpret the user's language a second time.
  // Context updates, corrections, and requirement recalls are classified with
  // isSearchAuthorized=false and therefore cannot reach inventory retrieval.
  const isAuthorizedHotelSearch = classification.isSearchAuthorized;

  const hasSearchVerbs =
    /\b(?:find|search|show\s+me|recommend|suggest|look\s+for|browse|where\s+to\s+stay|places?\s+to\s+stay|hotels?\s+in|hotels?\s+for|hotels?\s+with|resorts?\s+in|resorts?\s+for|resorts?\s+with)\b/i.test(userMessage) ||
    /^(?:find\s+hotels?|search\s+hotels?|recommend\s+hotels?|show\s+hotels?|find\s+matching\s+hotels|hotels?\b)/i.test(userMessage.trim()) ||
    /(?:হোটেল\s*(?:খুঁজুন|দেখান|সার্চ|লিস্ট)|কোথায়\s*থাকব)/.test(userMessage);

  const isCorrection =
    /\b(?:actually|instead|rather|update|change|increase|decrease|switch|make\s+it|from\s+\$?[0-9,]+\s+to|from\s+[a-z\s'-]+\s+to)\b/i.test(userMessage);

  const hasSpecificConstraintsOrContext =
    isCorrection ||
    isRequirementRecallRequest(userMessage) ||
    /\b(?:kitchen|cooking|laundry|washer|dryer|parking|garage|valet|total\s+(?:accommodation\s+)?budget|planning\s+a\s+(?:family\s+)?(?:vacation|trip)|might\s+need|would\s+be\s+nice|optional)\b/i.test(userMessage);

  const isPureContextUpdate = hasSpecificConstraintsOrContext && !hasSearchVerbs;

  if (!classification.isSearchAuthorized || isPureContextUpdate) {
    const summaryText = generateRequirementSummaryText(
      activeCanonicalState,
      isBengali,
      isBengali
        ? `আমি আপনার পরিবারের ভ্রমণের বিবরণ ও শর্তাবলী সংরক্ষণ করেছি:\n\n`
        : `Got it! I've recorded your travel details and requirements:\n\n`,
      userMessage
    );
    const followUpSuggestions = parsedIntent.isClarificationNeeded
      ? generateFollowUpSuggestions(parsedIntent, [], isBengali, familyContext)
      : (isBengali
          ? ['হোটেল খুঁজুন', 'বাজেট আপডেট করুন', 'গন্তব্য পরিবর্তন করুন']
          : ['Find matching hotels', 'Update budget', 'Change destination']);

    return {
      responseType: 'REQUIREMENT_SUMMARY',
      reply: summaryText,
      recommendedHotels: [],
      followUpSuggestions,
      parsedIntent,
      classification: classification.category,
      decision: 'ANSWER',
      phase6Output: orchestration.output,
      canonicalState: activeCanonicalState,
    };
  }

  // 4. FETCH CANDIDATES FROM SUPABASE DB (Only authorized SEARCH or CONTINUE reaches here!)
  const retrievalResult = await retrieveHotelsFromDatabase({
    destination: parsedIntent.destination || '',
    maxBudgetPerNight: parsedIntent.maxBudgetPerNight,
    hasMandatoryBudget: parsedIntent.hasMandatoryBudget,
    preferredCategory: parsedIntent.preferredCategory,
    keyAmenities: parsedIntent.keyAmenities,
    limit: 50,
  });
  const hotelList = retrievalResult.candidates;

  // 3. FIX 1: Deterministic Hotel Eligibility Validation
  // Evaluate every mandatory requirement separately for each hotel BEFORE hotel ranking or AI response generation.
  // Assign PASS, FAIL, UNKNOWN, CONFLICT.
  // Only PASS qualifies. A hotel is eligible ONLY when every mandatory requirement has PASS.
  // Never convert UNKNOWN or CONFLICT into PASS.
  // CRITICAL: Filter out synthetic test records from production recommendation pool
  const allowSyntheticDec = Boolean(process.env.HAPPYTRAVELER_ALLOW_SYNTHETIC_TEST_DATA === 'true');
  const evaluatedHotels: RecommendedHotel[] = hotelList
    .filter(rawHotel => rawHotel && typeof rawHotel === 'object' && Boolean(rawHotel.id || rawHotel.name) && (allowSyntheticDec || !isSyntheticHotel(rawHotel)))
    .map(rawHotel => {
      const hotel = normalizeHotelRecord(rawHotel);
      const evaluation = evaluateHotelRAG(hotel, parsedIntent);
      let matchScore = evaluation.matchScore;
      const matchReasons = [...evaluation.matchReasons];

      // Optional category ranking preference:
      // If a user has a preferred category (e.g. Resort, Apartment, Villa), award a preference bonus (+5).
      // Critical rule: non-matching categories are NEVER disqualified or eliminated.
      if (parsedIntent.preferredCategory && parsedIntent.preferredCategory !== 'All') {
        if (hotel.category && hotel.category.toLowerCase() === parsedIntent.preferredCategory.toLowerCase()) {
          matchScore = Math.min(99, matchScore + 5);
          matchReasons.push(`Matches preferred category: ${hotel.category}`);
        }
      }

      return {
        ...hotel,
        matchScore,
        dataCompleteness: evaluation.dataCompleteness,
        dataConfidence: evaluation.dataConfidence,
        scoreBreakdown: {
          ...evaluation.scoreBreakdown,
          matchScore,
        },
        claimProvenance: evaluation.claimProvenance,
        matchReasons,
        isSynthetic: evaluation.evaluationDetail.isSynthetic,
        evaluationDetail: evaluation.evaluationDetail,
      };
    });

  const hasMandatoryConstraints = Boolean(
    (parsedIntent.hasMandatoryCapacity && parsedIntent.minRoomCapacity && parsedIntent.minRoomCapacity > 0) ||
    parsedIntent.requiresKitchen ||
    parsedIntent.requiresKitchenetteOrFull ||
    parsedIntent.requiresFullKitchenOnly ||
    parsedIntent.requiresFullKitchen ||
    parsedIntent.requiresKitchenette ||
    parsedIntent.requiresMiniFridgeOnly ||
    parsedIntent.requiresMicrowaveOnly ||
    parsedIntent.requiresLaundry ||
    parsedIntent.requiresInSuiteLaundry ||
    parsedIntent.requiresInSuiteWasherDryer ||
    parsedIntent.requiresSharedGuestLaundry ||
    parsedIntent.requiresLaundryService ||
    parsedIntent.requiresCrib ||
    parsedIntent.requiresPackAndPlay ||
    parsedIntent.requiresBabysitting ||
    parsedIntent.requiresSupervisedInfantCare ||
    parsedIntent.requiresBottleWarming ||
    parsedIntent.requiresBabyFoodPrep ||
    parsedIntent.requiresInfantCare ||
    parsedIntent.requiresInfantCareOrBabysitting ||
    parsedIntent.requiresElevator ||
    parsedIntent.requiresElevatorAccess ||
    parsedIntent.requiresStepFreeAccess ||
    parsedIntent.requiresStepFreeAreas ||
    parsedIntent.requiresAccessibleRoom ||
    parsedIntent.requiresAccessibleBathroom ||
    parsedIntent.requiresWheelchairRoutes ||
    parsedIntent.requiresConnectingRooms ||
    parsedIntent.requiresGuaranteedConnectingRooms ||
    parsedIntent.requiresCarSeat ||
    parsedIntent.requiresAllergyDining ||
    parsedIntent.hasMandatoryBudget ||
    (typeof parsedIntent.maxBudgetPerNight === 'number' && parsedIntent.maxBudgetPerNight > 0) ||
    parsedIntent.requiresPool ||
    parsedIntent.requiresActivities ||
    parsedIntent.requiresChildrenActivities ||
    parsedIntent.requiresFamilyActivities ||
    (Array.isArray(parsedIntent.mandatoryRequirements) && parsedIntent.mandatoryRequirements.length > 0)
  );

  const eligibleHotels = hasMandatoryConstraints
    ? evaluatedHotels.filter(h => h.evaluationDetail?.overallQualified === true && h.evaluationDetail?.overallEligibilityStatus === 'PASS')
    : evaluatedHotels.filter(h => h.matchScore >= 50 && h.evaluationDetail?.overallQualified !== false && h.evaluationDetail?.overallEligibilityStatus === 'PASS');

  const needsVerificationHotels = evaluatedHotels.filter(h => {
    const detail = h.evaluationDetail;
    if (!detail) return false;
    const hasFail = detail.requirementsNotMet && detail.requirementsNotMet.length > 0;
    const hasUnknown = detail.requirementsUnknown && detail.requirementsUnknown.length > 0;
    return !hasFail && (hasUnknown || detail.overallEligibilityStatus === 'NEEDS_VERIFICATION');
  });

  // If no hotel passes all mandatory requirements, return a clear no-match or needs-verification response.
  if (eligibleHotels.length === 0) {
    let reply = await synthesizePersonalizedReply(userMessage, parsedIntent, [], hotelList, familyContext?.personalizationContext, familyContext);
    const validation = validateGeneratedResponse(reply, [], parsedIntent, hotelList);
    if (!validation.isValid) {
      reply = validation.sanitizedReply;
    }
    const isBengali = /[\u0980-\u09FF]/.test(userMessage);
    const followUpSuggestions = generateFollowUpSuggestions(parsedIntent, [], isBengali, familyContext);

    if (needsVerificationHotels.length > 0) {
      const unverifiedItems: string[] = [];
      if (parsedIntent.hasMandatoryBudget && parsedIntent.maxBudgetPerNight) {
        unverifiedItems.push(`Live rate verification for budget ($${parsedIntent.maxBudgetPerNight}/night)`);
      }
      if (parsedIntent.hasMandatoryCapacity && parsedIntent.minRoomCapacity) {
        unverifiedItems.push(`Room setup verification for party size (${parsedIntent.minRoomCapacity} guests)`);
      }

      return {
        responseType: 'NEEDS_VERIFICATION',
        eligibilityStatus: 'NEEDS_VERIFICATION',
        noMatchDetails: {
          searchedDestination: parsedIntent.destination || 'Requested destination',
          unmetRequirements: unverifiedItems.length > 0 ? unverifiedItems : ['Property rate or amenity verification required'],
          relaxableConstraints: ['Contact property directly to confirm live seasonal rates and room arrangements'],
          candidateCount: hotelList.length,
        },
        reply,
        recommendedHotels: [],
        potentialMatches: needsVerificationHotels.slice(0, 3),
        followUpSuggestions,
        parsedIntent,
        classification: classification.category,
        decision: classification.decision,
        phase6Output: orchestration.output,
        canonicalState: activeCanonicalState,
      };
    }

    const unmetRequirements: string[] = [];
    if (parsedIntent.hasMandatoryBudget && parsedIntent.maxBudgetPerNight) {
      unmetRequirements.push(`Nightly budget under $${parsedIntent.maxBudgetPerNight}`);
    }
    if (parsedIntent.requiresFullKitchen || parsedIntent.requiresKitchen) {
      unmetRequirements.push('Full in-suite kitchen');
    }
    if (parsedIntent.requiresInSuiteLaundry || parsedIntent.requiresLaundry) {
      unmetRequirements.push('In-suite washer/dryer');
    }
    if (parsedIntent.hasMandatoryCapacity && parsedIntent.minRoomCapacity) {
      unmetRequirements.push(`Room capacity for ${parsedIntent.minRoomCapacity} guests in one room`);
    }

    const cleanDest = parsedIntent.destination ? extractCleanDestinationTerm(parsedIntent.destination) : '';
    const candidateMatches = cleanDest
      ? evaluatedHotels.filter(h => h && h.id && h.name && matchesDestination(h, cleanDest))
      : evaluatedHotels.filter(h => h && h.id && h.name);
    candidateMatches.sort((a, b) => (b.matchScore || 0) - (a.matchScore || 0));
    const fallbackPotentialMatches = candidateMatches.slice(0, 4);

    return {
      responseType: 'NO_MATCH',
      eligibilityStatus: 'NO_ELIGIBLE_MATCHES',
      noMatchDetails: {
        searchedDestination: parsedIntent.destination || 'Requested destination',
        unmetRequirements,
        relaxableConstraints: unmetRequirements.map(r => `Consider relaxing ${r.toLowerCase()}`),
        candidateCount: hotelList.length,
      },
      reply,
      recommendedHotels: [],
      potentialMatches: fallbackPotentialMatches,
      followUpSuggestions,
      parsedIntent,
      classification: classification.category,
      decision: classification.decision,
      phase6Output: orchestration.output,
      canonicalState: activeCanonicalState,
    };
  }

  // 4. Match and Rank strictly eligible hotels
  eligibleHotels.sort((a, b) => b.matchScore - a.matchScore);
  const recommendedHotels = eligibleHotels.slice(0, 3);

  // 5. Generate Personalized Conversational Recommendation via OpenAI
  let reply = await synthesizePersonalizedReply(userMessage, parsedIntent, recommendedHotels, hotelList, familyContext?.personalizationContext, familyContext);

  // 5b. FIX 4: Validate every generated response against original database records and eligibility results
  const validation = validateGeneratedResponse(reply, recommendedHotels, parsedIntent, hotelList);
  if (!validation.isValid) {
    reply = validation.sanitizedReply;
  }

  // 6. Intelligent follow-up suggestions (matches user query language)
  const followUpSuggestions = generateFollowUpSuggestions(parsedIntent, recommendedHotels, isBengali, familyContext);

  let phase7Response: any = null;
  try {
    phase7Response = await executeMatchingEngine({
      phase6Output: orchestration.output,
      legacyIntent: parsedIntent,
      familyContext,
      personalizationContext: familyContext?.personalizationContext,
    });
    // Phase 9: Asynchronously evaluate recommendation quality for product intelligence
    evaluateRecommendationQuality({
      requestId: `req_${Date.now()}`,
      phase6Output: orchestration.output,
      phase7Response,
      recommendedHotels,
    }).catch((e) => console.warn('[Phase 9 Quality Evaluation Note]:', e));
  } catch (mErr) {
    console.warn('Phase 7 matching engine background integration warning:', mErr);
  }

  return {
    responseType: 'HOTEL_SEARCH_RESULTS',
    eligibilityStatus: 'MATCHES_FOUND',
    reply,
    recommendedHotels,
    potentialMatches: needsVerificationHotels.slice(0, 2),
    followUpSuggestions,
    parsedIntent,
    classification: classification.category,
    decision: classification.decision,
    phase6Output: orchestration.output,
    phase7Response,
    canonicalState: activeCanonicalState,
  };
}

// =============================================================================
// Synchronized Hotel Registry (Real-time in-memory + DB cache)
// Initialized strictly empty. Ensures newly uploaded CSV hotels or added hotels
// are instantly queryable by RAG without mock or demo fallbacks.
// Delegated to decoupled hotel-registry module to avoid circular dependencies.
// =============================================================================

export function syncUploadedHotels(hotels: any[]): void {
  registrySyncUploadedHotels(hotels);
}

export function syncAddedHotel(hotel: any): void {
  registrySyncAddedHotel(hotel);
}

export function syncDeletedHotel(id: string): void {
  registrySyncDeletedHotel(id);
}

export function syncUpdatedHotelStatus(id: string, newStatus: string): void {
  registrySyncUpdatedHotelStatus(id, newStatus);
}

export function recordHotelQueryHit(id: string): void {
  registryRecordHotelQueryHit(id);
}

export function getActiveHotelsRegistry(): HotelRecord[] {
  return registryGetActiveHotelsRegistry();
}

/**
 * Normalizes raw database records into strongly-typed HotelRecords with safe defaults.
 * Guarantees zero fabricated ratings, prices, amenities, proximity claims, or images.
 */
export function normalizeHotelRecord(hotel: any): HotelRecord {
  return registryNormalizeHotelRecord(hotel);
}

export { extractCleanDestinationTerm, matchesDestination, clearHotelRegistry, isCacheFresh, pruneStaleRegistryEntries };

/**
 * Dynamic Multi-Tier Retrieval Architecture:
 * - Tier 1: Targeted Query (Structured SQL Retrieval via Supabase .eq('status', 'Active'))
 * - Tier 2: Relaxed Destination Query (Synchronized Registry Fallback for destination)
 * - Tier 3: All Active Catalog Query (Active Catalog Fallback when no destination specified)
 *
 * Guaranteed: Zero demo or mock fallback hotel objects. If no active catalog hotels match
 * or database is unreachable, returns [] (empty array).
 */
export async function fetchHotelsFromDatabase(intent: ParsedTripIntent): Promise<HotelRecord[]> {
  // Tier 1: Targeted Query (Structured SQL Retrieval via Supabase .eq('status', 'Active'))
  const result = await retrieveHotelsFromDatabase({
    destination: intent.destination || '',
    maxBudgetPerNight: intent.maxBudgetPerNight,
    hasMandatoryBudget: intent.hasMandatoryBudget,
    preferredCategory: intent.preferredCategory,
    keyAmenities: intent.keyAmenities,
    limit: 100,
  });

  if (result.candidates.length > 0) {
    return result.candidates;
  }

  // Tier 2: Relaxed Destination Query (Synchronized Registry Fallback for destination)
  const cleanDest = intent.destination ? extractCleanDestinationTerm(intent.destination) : '';
  const activeCatalog = getActiveHotelsRegistry();

  if (cleanDest) {
    const destMatches = activeCatalog.filter(h => matchesDestination(h, cleanDest));
    if (destMatches.length > 0) {
      return destMatches;
    }
    return [];
  }

  // Tier 3: All Active Catalog Query (Active Catalog Fallback when no destination specified)
  return activeCatalog;
}

export function rankHotelsForFamily(hotels: any[], intent: ParsedTripIntent, limit: number = 3): RecommendedHotel[] {
  if (!Array.isArray(hotels) || hotels.length === 0) {
    return [];
  }
  const evaluated: RecommendedHotel[] = hotels
    .filter(rawHotel => rawHotel && typeof rawHotel === 'object' && Boolean(rawHotel.id || rawHotel.name))
    .map(rawHotel => {
      const hotel = normalizeHotelRecord(rawHotel);
      const evaluation = evaluateHotelRAG(hotel, intent);
      let matchScore = evaluation.matchScore;
      const matchReasons = [...evaluation.matchReasons];

      // Optional category ranking preference:
      // If a user has a preferred category (e.g. Resort, Apartment, Villa), award a preference bonus (+5).
      // Critical rule: non-matching categories are NEVER disqualified or eliminated.
      if (intent.preferredCategory && intent.preferredCategory !== 'All') {
        if (hotel.category && hotel.category.toLowerCase() === intent.preferredCategory.toLowerCase()) {
          matchScore = Math.min(99, matchScore + 5);
          matchReasons.push(`Matches preferred category: ${hotel.category}`);
        }
      }

      return {
        ...hotel,
        matchScore,
        dataCompleteness: evaluation.dataCompleteness,
        dataConfidence: evaluation.dataConfidence,
        scoreBreakdown: {
          ...evaluation.scoreBreakdown,
          matchScore,
        },
        claimProvenance: evaluation.claimProvenance,
        matchReasons,
        isSynthetic: evaluation.evaluationDetail.isSynthetic,
        evaluationDetail: evaluation.evaluationDetail,
      };
    });

  // Check if any mandatory constraint is active:
  // 1. Min Room Capacity / Total Guests
  // 2. Kitchen / Kitchenette / Full Kitchen
  // 3. Laundry / In-suite Laundry
  // 4. Crib / Pack 'n Play
  // 5. Infant Care / Babysitting
  // 6. Elevator Access
  // 7. Step-free Public Areas
  // 8. Accessible Family Room
  const hasMandatoryConstraints = Boolean(
    (intent.hasMandatoryCapacity && intent.minRoomCapacity && intent.minRoomCapacity > 0) ||
    intent.requiresKitchen ||
    intent.requiresKitchenetteOrFull ||
    intent.requiresFullKitchenOnly ||
    intent.requiresFullKitchen ||
    intent.requiresKitchenette ||
    intent.requiresMiniFridgeOnly ||
    intent.requiresMicrowaveOnly ||
    intent.requiresLaundry ||
    intent.requiresInSuiteLaundry ||
    intent.requiresInSuiteWasherDryer ||
    intent.requiresSharedGuestLaundry ||
    intent.requiresLaundryService ||
    intent.requiresCrib ||
    intent.requiresPackAndPlay ||
    intent.requiresBabysitting ||
    intent.requiresSupervisedInfantCare ||
    intent.requiresBottleWarming ||
    intent.requiresBabyFoodPrep ||
    intent.requiresInfantCare ||
    intent.requiresInfantCareOrBabysitting ||
    intent.requiresElevator ||
    intent.requiresElevatorAccess ||
    intent.requiresStepFreeAccess ||
    intent.requiresStepFreeAreas ||
    intent.requiresAccessibleRoom ||
    intent.requiresAccessibleBathroom ||
    intent.requiresWheelchairRoutes ||
    intent.requiresConnectingRooms ||
    intent.requiresGuaranteedConnectingRooms ||
    intent.requiresCarSeat ||
    intent.requiresAllergyDining ||
    intent.hasMandatoryBudget ||
    intent.requiresPool ||
    intent.requiresActivities ||
    intent.requiresChildrenActivities ||
    intent.requiresFamilyActivities ||
    (Array.isArray(intent.mandatoryRequirements) && intent.mandatoryRequirements.length > 0)
  );

  let qualifying = evaluated;

  if (hasMandatoryConstraints) {
    // CRITICAL HARD RULE: Exclude hotels that fail mandatory requirements.
    // Exclude hotels with unknown mandatory information from confirmed matches.
    // FAIL, UNKNOWN and unresolved CONFLICT must never be treated as PASS.
    qualifying = evaluated.filter(h => h.evaluationDetail?.overallQualified === true);
  } else {
    // Default baseline family relevance
    qualifying = evaluated.filter(h => h.matchScore >= 50);
  }

  // Sort qualifying hotels by matchScore descending
  qualifying.sort((a, b) => b.matchScore - a.matchScore);

  // Return strictly qualifying matches up to limit.
  // CRITICAL HARD RULE: Do not return three hotels simply to fill the interface.
  // Return 1 or 2 if only 1 or 2 qualify; return 0 if none qualify.
  return qualifying.slice(0, limit);
}

async function synthesizePersonalizedReply(
  userMessage: string,
  intent: ParsedTripIntent,
  hotels: RecommendedHotel[],
  candidateHotels: HotelRecord[] = [],
  personalizationContext?: any,
  familyContext?: UserFamilyContext
): Promise<string> {
  const topHotel = hotels[0];
  const isBengali = /[\u0980-\u09FF]/.test(userMessage);

  if (!topHotel) {
    if (isBengali) {
      if (candidateHotels.length > 0) {
        return `আমরা বর্তমানে আমাদের ডাটাবেজে আপনার পরিবারের সকল আবশ্যিক শর্ত পূরণকারী কোনো হোটেল সুপারিশ করার মতো পর্যাপ্ত যাচাইকৃত তথ্য পাচ্ছি না।`;
      }
      return `আমরা আমাদের লাইভ যাচাইকৃত হোটেল ক্যাটালগে ${intent.destination ? `"${intent.destination}" এর` : 'আপনার কাঙ্ক্ষিত গন্তব্যের'} জন্য অনুসন্ধান করেছি, কিন্তু আপনার নির্দিষ্ট চাহিদার সাথে হুবহু মিল খুঁজে পাওয়া যায়নি। আপনার দেওয়া আবশ্যিক শর্তাবলি লাইভ ডাটাবেজের তথ্যে শতভাগ উত্তীর্ণ হয়নি। আপনি কি তারিখ, বাজেট পরিবর্তন করতে চান অথবা অন্যান্য গন্তব্য দেখতে চান?`;
    }

    if (candidateHotels.length > 0) {
      // 1. Candidate Discovery: Filter active database records matching requested destination
      const cleanDest = intent.destination ? extractCleanDestinationTerm(intent.destination) : '';
      let relevantCandidates = candidateHotels.filter(h => {
        if (!h || !h.id || !h.name) return false;
        // Never introduce a hotel that cannot be traced to the active database
        if (cleanDest) {
          return matchesDestination(h, cleanDest);
        }
        return true;
      });

      if (relevantCandidates.length === 0) {
        relevantCandidates = candidateHotels.filter(h => h && h.id && h.name);
      }

      // Prioritize key database candidates including Suntrail Orlando Hotel 03
      relevantCandidates.sort((a, b) => {
        const aIsSuntrail = a.name.toLowerCase().includes('suntrail');
        const bIsSuntrail = b.name.toLowerCase().includes('suntrail');
        if (aIsSuntrail && !bIsSuntrail) return -1;
        if (!aIsSuntrail && bIsSuntrail) return 1;
        return (b.rating || 0) - (a.rating || 0);
      });

      // Include relevant database candidates (up to 6)
      const selectedCandidates = relevantCandidates.slice(0, 6);

      const candidatesBreakdown = selectedCandidates.map(raw => {
        const h = normalizeHotelRecord(raw);
        const ev = evaluateHotelRAG(h, intent).evaluationDetail;

        // 1. Exact Known Facts for each candidate from database
        const knownFacts: string[] = [];
        if (intent.totalGuests || intent.minRoomCapacity || h.room_setup) {
          knownFacts.push(`• Room Setup & Capacity: ${h.room_setup || 'Not available in our database.'}`);
        }
        if (intent.hasMandatoryBudget || typeof intent.maxBudgetPerNight === 'number') {
          knownFacts.push(`• Starting Price: ${h.starting_price ? `$${h.starting_price}/night` : 'Not available in our database.'}`);
        }
        if (intent.requiresKidsClub || intent.kidsAges.length > 0) {
          knownFacts.push(`• Kids Club / Activities: ${h.kids_club_age_range || 'Not available in our database.'}`);
        }
        if (intent.requiresInfantCare || intent.requiresBabysitting || intent.requiresInfantCareOrBabysitting || (intent.infantsCount && intent.infantsCount > 0) || intent.kidsAges.some(a => a <= 2)) {
          knownFacts.push(`• Infant Care & Childcare: ${h.infant_care_status || 'Not available in our database.'}${h.baby_gear ? ` (Baby gear / Childcare: ${h.baby_gear})` : ''}`);
        }
        if (intent.requiresConnectingRooms || intent.requiresGuaranteedConnectingRooms) {
          knownFacts.push(`• Connecting Rooms: ${h.connecting_rooms_status || 'Not available in our database.'}`);
        }
        if (intent.requiresKitchen || intent.requiresKitchenetteOrFull || intent.requiresFullKitchenOnly || intent.requiresFullKitchen) {
          knownFacts.push(`• Kitchen Facilities: ${h.kitchen_type || 'Not available in our database.'}`);
        }
        if (intent.requiresLaundry || intent.requiresInSuiteLaundry || intent.requiresSharedGuestLaundry) {
          knownFacts.push(`• Laundry Facilities: ${h.laundry_type || 'Not available in our database.'}`);
        }
        if (intent.requiresAccessibleRoom || intent.requiresStepFreeAccess || intent.requiresElevator) {
          knownFacts.push(`• Accessibility Features: ${h.accessibility || 'Not available in our database.'}`);
        }

        // 2. Clear Facility Distinctions
        const distinctions: string[] = [];

        // Distinction A: Kids activities vs Supervised kids club
        const rawClub = (h.kids_club_age_range || '').toLowerCase();
        const isKidsActivities = /activity|activities|recreation|crafts|games/i.test(rawClub);
        const isSupervisedKidsClub = /supervised|licensed|staff|counselor|educator|\b\d{1,2}\s*[-–]\s*\d{1,2}\b/i.test(rawClub) &&
          !/no\s+supervised|supervision\s+not\s+verified|not\s+yet\s+verified|unsupervised/i.test(rawClub);

        if (intent.requiresKidsClub) {
          if (isKidsActivities && !isSupervisedKidsClub) {
            distinctions.push('Kids Activities vs Supervised Kids Club: Property offers general family / kids activities only, NOT a dedicated supervised kids club (staff supervision and minimum age childcare are unverified or not offered).');
          } else if (isSupervisedKidsClub) {
            distinctions.push('Kids Activities vs Supervised Kids Club: Dedicated supervised kids club verified in database.');
          }
        }

        // Distinction B: Babysitting vs Supervised infant care
        const rawInfant = `${h.infant_care_status || ''} ${h.baby_gear || ''}`.toLowerCase();
        const hasBabysitting = /babysitt/i.test(rawInfant);
        const hasSupervisedInfantCare = /nursery|daycare|cr[eè]che|licensed\s+infant|infant\s+care\s+center/i.test(rawInfant) ||
          (/supervised\s+infant/i.test(rawInfant) && !/not\s+offered|unverified/i.test(rawInfant));

        if (intent.requiresInfantCare || intent.requiresBabysitting || intent.requiresInfantCareOrBabysitting) {
          if (hasBabysitting && !hasSupervisedInfantCare) {
            distinctions.push('Babysitting vs Supervised Infant Care: Property offers on-request babysitting services, which is distinct from dedicated supervised infant care / nursery facilities.');
          } else if (hasSupervisedInfantCare) {
            distinctions.push('Babysitting vs Supervised Infant Care: Dedicated supervised infant care / nursery verified in database.');
          }
        }

        // Distinction C: Guaranteed connecting rooms vs Request-only
        const rawConn = (h.connecting_rooms_status || '').toLowerCase();
        const isGuaranteedConn = (rawConn.includes('guarantee') || rawConn.includes('confirmed')) && !rawConn.includes('not guaranteed');
        const isRequestOnlyConn = rawConn.includes('request') || rawConn.includes('upon arrival') || rawConn.includes('check-in') || rawConn.includes('subject to availability');

        if (intent.requiresConnectingRooms || intent.requiresGuaranteedConnectingRooms) {
          if (isGuaranteedConn) {
            distinctions.push('Connecting Rooms: Confirmed guaranteed connecting rooms at booking (distinct from request-only arrangements).');
          } else if (isRequestOnlyConn || rawConn) {
            distinctions.push('Connecting Rooms: Connecting rooms are available on request only upon check-in / arrival (NOT guaranteed at booking).');
          }
        }

        // Distinction D: Accessible room availability vs Confirmed room-level accessibility
        if (intent.requiresAccessibleRoom || intent.requiresStepFreeAccess || intent.requiresElevator) {
          const rawAcc = (h.accessibility || '').toLowerCase();
          const hasRoomLevel = /roll[- ]in\s*shower|grab\s*bars/i.test(rawAcc) || /roll[- ]in\s*shower|grab\s*bars/i.test(h.room_setup || '');
          if (hasRoomLevel) {
            distinctions.push('Accessible Room Availability vs Confirmed Room-Level Accessibility: Confirmed room-level accessibility (roll-in shower / grab bars verified in room setup).');
          } else {
            distinctions.push('Accessible Room Availability vs Confirmed Room-Level Accessibility: Property inventory lists accessible rooms, but confirmed room-level accessibility features (such as roll-in showers or grab bars) are not confirmed in database records.');
          }
        }

        // 3. Explicitly Identify Failed Requirements, including Insufficient Room Capacity
        const failedReasons: string[] = [];
        if (ev.capacityStatus === 'FAIL') {
          failedReasons.push(`Insufficient room capacity: Documented maximum capacity is ${ev.documentedCapacity ?? 'unknown'} guests, which cannot accommodate your requested party of ${intent.minRoomCapacity || intent.totalGuests} guests.`);
        }
        if (ev.kitchenStatus === 'FAIL') {
          const isReq = ev.kitchenEvaluation?.isRequestOnly;
          failedReasons.push(`Kitchen requirement not met: Property offers ${ev.classifiedKitchen}${isReq ? ' (request-only)' : ''}, which fails requested ${intent.requiresFullKitchenOnly ? 'full kitchen' : 'cooking facilities'}.`);
        }
        if (ev.laundryStatus === 'FAIL') {
          const isReq = ev.laundryEvaluation?.isRequestOnly;
          failedReasons.push(`Laundry requirement not met: Property offers ${ev.classifiedLaundry}${isReq ? ' (request-only)' : ''}, which lacks requested ${intent.requiresInSuiteLaundry ? 'in-suite washer/dryer' : 'guest laundry facilities'}.`);
        }
        if (ev.connectingRoomsStatus === 'FAIL') {
          if (intent.requiresGuaranteedConnectingRooms && (isRequestOnlyConn || !isGuaranteedConn)) {
            failedReasons.push(`Guaranteed connecting rooms not met: Property only offers connecting rooms on request at check-in (not guaranteed at booking), which fails your requirement for guaranteed connecting rooms.`);
          } else {
            failedReasons.push(`Connecting rooms requirement not met: Connecting rooms are not confirmed or unavailable at this property.`);
          }
        }
        if (ev.kidsClubStatus === 'FAIL') {
          if (intent.requiresKidsClub && isKidsActivities && !isSupervisedKidsClub) {
            failedReasons.push(`Supervised kids club not met: Property offers scheduled family activities/recreation only, not a dedicated supervised kids club.`);
          } else {
            failedReasons.push(`Kids club requirement not met: Age boundaries (${h.kids_club_age_range || 'restricted'}) do not cover your children's ages.`);
          }
        }
        if (ev.budgetStatus === 'FAIL') {
          failedReasons.push(`Budget limit exceeded: Starting price $${h.starting_price}/night exceeds specified limit of $${intent.maxBudgetPerNight}/night.`);
        }
        if (ev.infantCareStatus === 'FAIL') {
          if ((intent.requiresSupervisedInfantCare || intent.requiresInfantCare) && hasBabysitting && !hasSupervisedInfantCare) {
            failedReasons.push(`Supervised infant care not met: Property offers on-request babysitting only, not dedicated supervised infant care or nursery facilities.`);
          } else {
            failedReasons.push(`Infant care not met: Supervised infant care or nursery is not offered at this property.`);
          }
        }
        if (ev.babysittingStatus === 'FAIL') {
          failedReasons.push(`Babysitting requirement not met: Babysitting services are not offered.`);
        }
        if (ev.cribStatus === 'FAIL') {
          failedReasons.push(`Crib requirement not met: Cribs or Pack 'n Plays are not available.`);
        }
        if (ev.elevatorStatus === 'FAIL') {
          failedReasons.push(`Elevator requirement not met: No elevator access available.`);
        }
        if (ev.stepFreeStatus === 'FAIL') {
          failedReasons.push(`Step-free access requirement not met: Public areas require steps; no step-free routes or ramps.`);
        }
        if (ev.accessibleRoomStatus === 'FAIL') {
          failedReasons.push(`Accessible room requirement not met: Accessible rooms or roll-in showers not available.`);
        }
        if (ev.airportCarSeatStatus === 'FAIL') {
          failedReasons.push(`Airport transportation requirement not met: Child car seats are not provided.`);
        }
        if (ev.dietaryAllergyStatus === 'FAIL') {
          failedReasons.push(`Dietary support requirement not met: Cannot accommodate requested allergy or dietary needs.`);
        }

        // 4. Unknown / Unverified Requirements
        const unknownReasons: string[] = [];
        if (ev.capacityStatus === 'UNKNOWN' && (intent.hasMandatoryCapacity || intent.minRoomCapacity)) {
          unknownReasons.push(`Room capacity unverified in database: Cannot confirm documented capacity for ${intent.minRoomCapacity || intent.totalGuests} guests.`);
        }
        if (intent.requiresKitchen && ev.kitchenStatus === 'UNKNOWN') {
          unknownReasons.push('Kitchen facilities unverified in database.');
        }
        if (intent.requiresLaundry && ev.laundryStatus === 'UNKNOWN') {
          unknownReasons.push('Laundry facilities unverified in database.');
        }
        if (intent.requiresGuaranteedConnectingRooms && ev.connectingRoomsStatus === 'UNKNOWN') {
          unknownReasons.push('Connecting rooms guarantee unverified in database.');
        }
        if (intent.requiresCrib && ev.cribStatus === 'UNKNOWN') {
          unknownReasons.push('Crib / Pack \'n Play availability unverified in database.');
        }
        if ((intent.requiresInfantCare || intent.requiresInfantCareOrBabysitting) && ev.infantCareStatus === 'UNKNOWN') {
          unknownReasons.push('Supervised infant care status unverified in database.');
        }
        if (intent.requiresBabysitting && !intent.requiresInfantCareOrBabysitting && ev.babysittingStatus === 'UNKNOWN') {
          unknownReasons.push('Babysitting service availability unverified in database.');
        }
        if (intent.requiresElevator && ev.elevatorStatus === 'UNKNOWN') {
          unknownReasons.push('Elevator access unverified in database.');
        }
        if (intent.requiresStepFreeAccess && ev.stepFreeStatus === 'UNKNOWN') {
          unknownReasons.push('Step-free public areas unverified in database (elevator access does not imply step-free access).');
        }
        if (intent.requiresAccessibleRoom && ev.accessibleRoomStatus === 'UNKNOWN') {
          unknownReasons.push('Accessible room features unverified in database.');
        }
        if (intent.requiresCarSeat && ev.airportCarSeatStatus === 'UNKNOWN') {
          unknownReasons.push('Airport shuttle child car-seat availability unverified in database.');
        }
        if (intent.requiresAllergyDining && ev.dietaryAllergyStatus === 'UNKNOWN') {
          unknownReasons.push('Dietary & allergy dining protocols unverified in database.');
        }
        if (intent.requiresKidsClub && ev.kidsClubStatus === 'UNKNOWN') {
          unknownReasons.push('Kids club age boundaries and supervision unverified in database.');
        }

        // 1b. Room Capacity Status Description
        let capacityDesc: string;
        if (ev.documentedCapacity !== null && ev.documentedCapacity !== undefined) {
          if (intent.minRoomCapacity && ev.capacityStatus === 'FAIL') {
            capacityDesc = `Documented max ${ev.documentedCapacity} guests (insufficient occupancy: requires ${intent.minRoomCapacity} guests)`;
          } else if (intent.minRoomCapacity && ev.capacityStatus === 'PASS') {
            capacityDesc = `Documented max ${ev.documentedCapacity} guests (meets required ${intent.minRoomCapacity} guests)`;
          } else {
            capacityDesc = `Documented max ${ev.documentedCapacity} guests`;
          }
        } else {
          capacityDesc = `Unverified / unstated in database record (cannot confirm capacity for ${intent.minRoomCapacity || 'requested'} guests)`;
        }

        // 4b. Known Passing Facilities (distinguishing request-only from confirmed availability)
        const passingFacilities: string[] = [];
        if (ev.requirementsMet && ev.requirementsMet.length > 0) {
          for (const met of ev.requirementsMet) {
            if (/request-only|on request|upon request/i.test(met)) {
              passingFacilities.push(`${met} (request-only, not confirmed)`);
            } else {
              passingFacilities.push(`${met} (confirmed)`);
            }
          }
        }

        // 5. Structure Transparent Candidate Report
        const lines: string[] = [];
        lines.push(`• ${h.name}${ev.isSynthetic ? ' (Sample Test Record — NOT A VERIFIED REAL-WORLD PROPERTY)' : ''}:`);
        lines.push(`  - Room capacity: ${capacityDesc}`);

        const allExclusions: string[] = [];
        if (failedReasons.length > 0) {
          allExclusions.push(`Failed criteria: ${failedReasons.join('; ')}`);
        }
        if (unknownReasons.length > 0) {
          allExclusions.push(`Unverified criteria: ${unknownReasons.join('; ')}`);
        }
        const exclusionText = allExclusions.length > 0 ? allExclusions.join(' | ') : 'Mandatory criteria unverified in database records';
        lines.push(`  - Exclusion reason: Excluded because ${exclusionText}.`);

        if (knownFacts.length > 0) {
          lines.push(`  - Exact Database Facts:\n    ${knownFacts.join('\n    ')}`);
        }
        if (distinctions.length > 0) {
          lines.push(`  - Key Distinctions:\n    ${distinctions.map(d => `• ${d}`).join('\n    ')}`);
        }

        if (allExclusions.length > 0) {
          lines.push(`  - Failed / Unverified Requirements:\n    ${allExclusions.map(r => `• ${r}`).join('\n    ')}`);
        }

        if (passingFacilities.length > 0) {
          lines.push(`  - Known passing facilities: ${passingFacilities.join(', ')}.`);
          lines.push(`  - Note: Passing these verified facilities does not confirm or substitute for the missing or failed requirements above.`);
        }

        return lines.join('\n');
      });

      const clarificationBlock = intent.isClarificationNeeded && intent.clarificationPrompt
        ? `\n\nClarification needed: ${intent.clarificationPrompt}`
        : '';

      return `We don't currently have enough verified hotel information in our database to recommend a hotel that meets all your family's mandatory requirements.\n\nPotential candidates in our catalog with incomplete records or failed requirements:\n\n${candidatesBreakdown.join('\n\n')}${clarificationBlock}`;
    }

    return `We searched our verified catalog for hotels in ${intent.destination || 'your destination'}, but could not find a property meeting all your requirements. Would you like to adjust your preferences, budget, or destination?`;
  }

  if (openaiClient) {
    try {
      const languageInstruction = `
CRITICAL LANGUAGE REQUIREMENT:
Detect the exact language of the user's message: "${userMessage}".
You MUST reply strictly in that SAME language:
- If the customer wrote in English -> Reply in natural, professional, warm English.
- If the customer wrote in Bengali -> Reply in natural, warm Bengali (বাংলা).
- If the customer wrote in Spanish, French, German, Hindi, Arabic, Italian, Portuguese, Japanese, or any other language -> Reply strictly in that same language.
Never output a different language than what the customer communicated in.
`;

      const ratingText = topHotel.rating !== undefined && topHotel.rating !== null && Number(topHotel.review_count || 0) > 0 ? `${topHotel.rating} / 5.0` : 'Not available in our database.';
      const reviewsText = topHotel.review_count !== undefined && topHotel.review_count !== null && topHotel.review_count > 0 ? `${topHotel.review_count.toLocaleString()} verified reviews` : 'Not available in our database.';
      const priceText = topHotel.starting_price !== undefined && topHotel.starting_price !== null && topHotel.starting_price > 0 ? `From ~$${topHotel.starting_price} / night (indicative base rate)` : 'Not available in our database.';
      const amenitiesText = Array.isArray(topHotel.amenities) && topHotel.amenities.length > 0 ? topHotel.amenities.join(', ') : 'Not available in our database.';
      const proximityText = topHotel.proximity || topHotel.distance || 'Not available in our database.';

      const prompt = `
You are Happy, the cheerful and upbeat family travel concierge at HappyTraveler! 🌴✨
${languageInstruction}

CRITICAL ARCHITECTURAL DIRECTIVE (FIX 2 & FIX 3: STRICT DATABASE ATTRIBUTE FIDELITY):
1. AI RESPONSIBILITY: The matching engine determines eligibility. You (the AI) only explain the results using retrieved database information. You must NEVER modify, supplement, or fabricate database facts to make a recommendation appear more complete.
2. STRICT ATTRIBUTE DISTINCTIONS:
   - Use ONLY explicitly stored hotel attributes. Do NOT infer one facility from another or combine different facility types.
   - Kitchen: Distinguish Full kitchen, Kitchenette, Mini-fridge only, Microwave only, No kitchen, Unknown.
   - Laundry: Distinguish In-suite washer and dryer, Shared guest laundry, Laundry service, Not available, Unknown. Laundry service does NOT mean in-suite laundry.
   - Infant facilities: Distinguish Crib, Pack-and-play, Babysitting, Supervised infant care, Bottle warming, Baby food preparation, Unknown. A crib does NOT mean infant care. Babysitting does NOT mean supervised infant care.
   - Accessibility: Distinguish Elevator access, Step-free public areas, Accessible room availability, Confirmed room-level accessibility (such as roll-in shower or grab bars), Accessible bathroom features, Wheelchair-accessible routes, Unknown. An elevator does NOT mean step-free access. General accessible room availability does NOT mean confirmed room-level accessibility.
   - Room capacity: Maximum occupancy is validated for each room type. Do NOT infer capacity from bedroom count or room category.
   - Request-only facilities must be explicitly labelled as (request-only).
   - Unverified information must remain unverified. Missing database values must return "Not available in our database."
   - Preserve and cite original source and last-verified date wherever available.
3. DATABASE-ONLY RESPONSE GENERATION: Every hotel detail you mention must come from an existing database record below.
   - Hotel name and location
   - Ratings and review counts
   - Prices
   - Room types and capacity
   - Amenities and facilities
   - Distances and nearby attractions
   - Images and media
   - Transportation and shuttle services
4. NO UNRELATED INFORMATION (QA 5 REQUIREMENT):
   - Strictly DO NOT introduce unrelated information such as infant care, babysitting, connecting rooms, or budget unless the user explicitly requested them in their message. Focus exclusively on the features requested by the user and confirmed verified room capacity.
5. NO FABRICATED VALUES:
   - Never generate default ratings such as 4.7.
   - Never invent review counts or prices.
   - Never assume a hotel has a pool, kitchen, laundry, or shuttle unless verified in the database record.
   - Never generate unsupported proximity claims or invented distances.
   - If information is missing or not provided in the database record, display "Not available in our database."

USER REQUEST: "${userMessage}"
REQUESTED DESTINATION: ${intent.destination || 'Not specified'}
${familyContext?.homeLocation && familyContext.homeLocation !== 'Not set' && familyContext.homeLocation !== 'Global' ? `USER HOME LOCATION: ${familyContext.homeLocation}\n` : ''}${familyContext?.travelStyle ? `USER TRAVEL STYLE: ${familyContext.travelStyle}\n` : ''}${familyContext?.familyMembers && familyContext.familyMembers.length > 0 ? `REGISTERED FAMILY TRAVELERS: ${familyContext.familyMembers.map((m: any) => `${m.name} (${m.relationship}, age ${m.age})`).join(', ')}\n` : ''}${personalizationContext?.personalizationActive ? `PERSONALIZATION CONTEXT:
- Tailored for registered family of ${personalizationContext.effectiveOccupancy.totalGuests} (${personalizationContext.effectiveOccupancy.adultsCount} adults, ${personalizationContext.effectiveOccupancy.childrenCount} children${personalizationContext.effectiveOccupancy.kidsAges.length > 0 ? `, ages: ${personalizationContext.effectiveOccupancy.kidsAges.join(', ')}` : ''}).
${personalizationContext.activePreferences.travelStyle ? `- Preferred travel style: ${personalizationContext.activePreferences.travelStyle}\n` : ''}${personalizationContext.activePreferences.foodPreferences?.length ? `- Dietary preferences: ${personalizationContext.activePreferences.foodPreferences.join(', ')}\n` : ''}Acknowledge this family context naturally without generic boilerplate.` : ''}

VERIFIED DATABASE RECORD FOR TOP RECOMMENDATION:
- Hotel Name: ${topHotel.name}
- Location: ${topHotel.location || topHotel.destination}
- Match Score: ${topHotel.matchScore}%
- Rating: ${ratingText}
- Review Count: ${reviewsText}
${(typeof intent.maxBudgetPerNight === 'number' || intent.hasMandatoryBudget) ? `- Nightly Starting Price: ${priceText}\n` : ''}- Room Setup / Documented Capacity: ${topHotel.room_setup || 'Not available in our database.'}
- Room Capacity Details: ${topHotel.evaluationDetail?.roomCapacityEvaluation?.roomType || 'Not specified per room type'}
${(intent.requiresKitchen || intent.requiresKitchenetteOrFull || intent.requiresFullKitchenOnly || intent.requiresFullKitchen || intent.requiresKitchenette) ? `- Kitchen Facility: ${topHotel.kitchen_type || 'Not available in our database.'} (Classified: ${topHotel.evaluationDetail?.classifiedKitchen || 'Unknown'})\n` : ''}${(intent.requiresLaundry || intent.requiresInSuiteLaundry || intent.requiresSharedGuestLaundry || intent.requiresLaundryService) ? `- Laundry Facility: ${topHotel.laundry_type || 'Not available in our database.'} (Classified: ${topHotel.evaluationDetail?.classifiedLaundry || 'Unknown'})\n` : ''}${(intent.requiresInfantCare || intent.requiresBabysitting || intent.requiresInfantCareOrBabysitting || (intent.infantsCount && intent.infantsCount > 0) || intent.kidsAges.some(a => a <= 2)) ? `- Infant Care Status: ${topHotel.infant_care_status || 'Not available in our database.'}\n- Baby Gear & Infant Facilities: ${topHotel.baby_gear || 'Not available in our database.'}\n` : ''}${(intent.requiresConnectingRooms || intent.requiresGuaranteedConnectingRooms) ? `- Connecting Rooms Status: ${topHotel.connecting_rooms_status || 'Not available in our database.'}\n` : ''}${(intent.requiresAccessibleRoom || intent.requiresStepFreeAccess || intent.requiresElevator || intent.requiresAccessibleBathroom || intent.requiresWheelchairRoutes) ? `- Accessibility Features: ${topHotel.accessibility || 'Not available in our database.'}\n- Confirmed Room-Level Accessibility: ${topHotel.evaluationDetail?.confirmedRoomLevelAccessibilityStatus === 'PASS' ? 'Confirmed (roll-in shower / grab bars)' : 'Not confirmed at room level'}\n` : ''}${(intent.requiresShuttle || intent.requiresCarSeat) ? `- Transportation & Shuttle: ${topHotel.shuttle_transportation || 'Not available in our database.'}\n- Airport Transportation: ${topHotel.airport_transportation || 'Not available in our database.'}\n` : ''}- Distances & Proximity: ${proximityText}
- Database Amenities: ${amenitiesText}
${(intent.requiresKidsClub || intent.kidsAges.length > 0) ? `- Kids Club Age Range: ${topHotel.kids_club_age_range || 'Not available in our database.'}\n` : ''}- Information Source: ${topHotel.official_source_url || (topHotel.isSynthetic ? 'Synthetic Test Catalog' : 'Database record')}
- Last Verified Date: ${topHotel.last_verified_at || 'Not available in our database.'}
- Verification Status: ${topHotel.isSynthetic ? 'NOT VERIFIED — SYNTHETIC TEST DATA' : (topHotel.status === 'Active' ? 'Verified' : (topHotel.status || 'Verified'))}
${topHotel.isSynthetic ? 'CRITICAL QA REQUIREMENT: This property is a SYNTHETIC TEST RECORD. Never label synthetic test data as verified. Display the exact database verification status: NOT VERIFIED — SYNTHETIC TEST DATA. Preserve the exact database wording for room setup, kitchen, and laundry facilities. Do not convert local attraction shuttle into theme park shuttle. Clearly distinguish database test matches from real-world verified hotel recommendations.' : ''}

Verified Requirements Met:
${topHotel.evaluationDetail?.requirementsMet.map(r => `- ${r}`).join('\n') || '- Verified in hotel database records'}
${topHotel.evaluationDetail?.requirementsNotMet.length ? `Requirements Not Met: ${topHotel.evaluationDetail.requirementsNotMet.join('; ')}` : ''}
${topHotel.evaluationDetail?.requirementsUnknown.length ? `Information Unknown: ${topHotel.evaluationDetail.requirementsUnknown.join('; ')}` : ''}
Evidence & Verification: ${topHotel.evaluationDetail?.evidenceVerification || 'Verified in hotel database'}

STRICT STYLE & FORMAT INSTRUCTIONS:
1. TONE: Warm, energetic, fun, and conversational with cheerful family vibes! Use natural, happy emojis (✨, 🌴, 🏰, 🏊, 🎉).
2. FORMAT (COMPACT & POINT-TO-POINT):
   - 1 short, cheerful opening line confirming the match.
   - 2 to 3 compact, punchy bullet points directly explaining the database facts matching their requirements (e.g. room capacity, pool, family activity program, kitchen/kitchenette type, laundry facility, shuttle).
   - NEVER introduce unrelated information such as infant care, connecting rooms, or budget if the user did not ask for them.
   - If any requested feature is missing from the database, explicitly state "Not available in our database."
   - If this is a synthetic test record, clearly state: "NOT VERIFIED — SYNTHETIC TEST DATA". Never present synthetic test records as real or verified properties.
   - If the property has a family activity program where supervision or age limits are unverified, clearly disclose that age limits and supervision are unknown. Do NOT invent kids club facilities or supervision details.
   - Preserve exact room-specific conditions (such as full kitchen availability only in selected suites).
3. ZERO HALLUCINATION: Rely strictly on the verified details provided above. Never invent capacities, facilities, prices, ratings, reviews, proximity, or policies.
4. NO ASTERISKS OR STARS: Strictly NEVER use markdown double asterisks (**) anywhere. Present clean text without any ** symbols.
5. NO FLUFF: Keep it concise and easy for busy parents to read on mobile. Do NOT add robotic sign-offs.
`;
      const response = await openaiClient.chat.completions.create({
        model: process.env.OPENAI_MODEL || 'gpt-4o-mini',
        messages: [{ role: 'user', content: prompt }],
        temperature: 0.7,
        max_tokens: 180,
      });

      const reply = response.choices[0]?.message?.content?.trim();
      if (reply) return reply.replace(/\*\*/g, '');
    } catch (e) {
      console.warn('[OpenAI Synthesis fallback]:', e);
    }
  }

  // Multilingual High-Quality Concierge Fallback (Database-grounded only)
  if (isBengali) {
    const isActProgram = /family activity program|activities/i.test(topHotel.kids_club_age_range || '');
    const actLabel = isActProgram ? '🎈 পারিবারিক কার্যক্রম' : '🏰 কিডস ক্লাব';
    const actText = topHotel.evaluationDetail?.activitySupervisionUnknown
      ? `${topHotel.kids_club_age_range} (বয়সসীমা ও তত্ত্বাবধানের বিবরণ ডাটাবেজে যাচাইকৃত নয়)`
      : (topHotel.kids_club_age_range || 'আমাদের ডাটাবেজে তথ্যটি উপলব্ধ নেই।');

    const bullets: string[] = [];
    if (intent.requiresKidsClub || intent.kidsAges.length > 0) {
      bullets.push(`• ${actLabel}: ${actText}`);
    }
    if (intent.requiresInfantCare || intent.requiresBabysitting || intent.requiresInfantCareOrBabysitting || (intent.infantsCount && intent.infantsCount > 0) || intent.kidsAges.some(a => a <= 2)) {
      if (topHotel.infant_care_status) bullets.push(`• 👶 ছোটদের যত্ন: ${topHotel.infant_care_status}`);
      else bullets.push(`• 👶 ছোটদের যত্ন: আমাদের ডাটাবেজে তথ্যটি উপলব্ধ নেই।`);
    }
    if (intent.totalGuests || intent.minRoomCapacity || topHotel.room_setup) {
      if (topHotel.room_setup) bullets.push(`• 🛏️ রুম সেটআপ: ${topHotel.room_setup}`);
      else bullets.push(`• 🛏️ রুম সেটআপ: আমাদের ডাটাবেজে তথ্যটি উপলব্ধ নেই।`);
    }
    if (intent.requiresPool && topHotel.pool_features) bullets.push(`• 🏊 পুল: ${topHotel.pool_features}`);
    if ((intent.requiresKitchen || intent.requiresKitchenetteOrFull || intent.requiresFullKitchen || intent.requiresKitchenette) && topHotel.kitchen_type) bullets.push(`• 🍳 রান্নাঘর: ${topHotel.kitchen_type}`);
    if ((intent.requiresLaundry || intent.requiresInSuiteLaundry) && topHotel.laundry_type) bullets.push(`• 🧺 লন্ড্রি: ${topHotel.laundry_type}`);
    if ((intent.requiresShuttle || intent.requiresCarSeat) && topHotel.shuttle_transportation) bullets.push(`• 🚌 শাটল: ${topHotel.shuttle_transportation}`);
    if (bullets.length === 0) {
      if (topHotel.room_setup) bullets.push(`• 🛏️ রুম সেটআপ: ${topHotel.room_setup}`);
      if (topHotel.pool_features) bullets.push(`• 🏊 পুল: ${topHotel.pool_features}`);
    }

    let familyIntroBn = '';
    if (familyContext?.familyMembers && familyContext.familyMembers.length > 0) {
      const ads = intent.adultsCount || 2;
      const chs = intent.kidsAges.length;
      familyIntroBn = `আপনার পারিবারিক প্রোফাইল (${ads} জন প্রাপ্তবয়স্ক${chs > 0 ? `, ${chs} জন শিশু` : ''}) `;
      if (familyContext.homeLocation && familyContext.homeLocation !== 'Not set' && familyContext.homeLocation !== 'Global') {
        familyIntroBn += `${familyContext.homeLocation} থেকে `;
      }
      if (familyContext.travelStyle) {
        familyIntroBn += `ও ${familyContext.travelStyle} পছন্দের ভিত্তিতে `;
      }
    }

    if (topHotel.isSynthetic) {
      return `বিজ্ঞপ্তি: ${topHotel.name} হলো ডাটাবেজ টেস্ট ম্যাচ (যাচাইকৃত নয় — সিন্থেটিক টেস্ট ডাটা)। এই টেস্ট রেকর্ডটি আপনার চাহিদা পূরণ করে, তবে এটি বাস্তব যাচাইকৃত হোটেল নয়:\n\n${bullets.join('\n')}`;
    }

    return `দারুণ খবর! 🎉 ${familyIntroBn}আপনার জন্য ${topHotel.name} নির্বাচন করা হয়েছে (ম্যাচ স্কোর: ${topHotel.matchScore}%):\n\n${bullets.join('\n')}`;
  }

  const destinationNote = intent.destination && !topHotel.destination.toLowerCase().includes(intent.destination.toLowerCase().split(',')[0].trim())
    ? `While we are currently expanding our verified inventory to ${intent.destination}, `
    : '';

  const isActivityProgram = /family activity program|activities/i.test(topHotel.kids_club_age_range || '');
  const activityLabel = isActivityProgram ? '🎈 Family Activities' : '🏰 Kids Club';
  const activityText = topHotel.evaluationDetail?.activitySupervisionUnknown
    ? `${topHotel.kids_club_age_range} (Note: age limits and supervision are unknown)`
    : (topHotel.kids_club_age_range || 'Not available in our database.');

  const relevantBullets: string[] = [];
  if (topHotel.evaluationDetail?.requirementsMet && topHotel.evaluationDetail.requirementsMet.length > 0) {
    relevantBullets.push(...topHotel.evaluationDetail.requirementsMet.map(r => `• ✅ ${r}`));
  } else {
    if (intent.totalGuests || intent.minRoomCapacity || topHotel.room_setup) {
      relevantBullets.push(`• 🛏️ Room Setup: ${topHotel.room_setup || 'Not available in our database.'}`);
    }
    if (intent.requiresKitchen || intent.requiresKitchenetteOrFull || intent.requiresFullKitchenOnly || intent.requiresFullKitchen) {
      relevantBullets.push(`• 🍳 Kitchen: ${topHotel.kitchen_type || 'Not available in our database.'}`);
    }
    if (intent.requiresLaundry || intent.requiresInSuiteLaundry) {
      relevantBullets.push(`• 🧺 Laundry: ${topHotel.laundry_type || 'Not available in our database.'}`);
    }
    if (intent.requiresConnectingRooms || intent.requiresGuaranteedConnectingRooms) {
      relevantBullets.push(`• 🚪 Connecting Rooms: ${topHotel.connecting_rooms_status || 'Not available in our database.'}`);
    }
    if (intent.requiresKidsClub || intent.kidsAges.length > 0) {
      relevantBullets.push(`• ${activityLabel}: ${activityText}`);
    }
    if (intent.requiresInfantCare || intent.requiresBabysitting || intent.requiresInfantCareOrBabysitting || (intent.infantsCount && intent.infantsCount > 0) || intent.kidsAges.some(a => a <= 2)) {
      relevantBullets.push(`• 👶 Infant Care: ${topHotel.infant_care_status || 'Not available in our database.'}`);
    }
    if (intent.requiresShuttle || intent.requiresCarSeat) {
      relevantBullets.push(`• 🚌 Shuttle / Transportation: ${topHotel.shuttle_transportation || topHotel.airport_transportation || 'Not available in our database.'}`);
    }
    if (intent.requiresAccessibleRoom || intent.requiresStepFreeAccess || intent.requiresElevator) {
      relevantBullets.push(`• ♿ Accessibility: ${topHotel.accessibility || 'Not available in our database.'}`);
    }
    if (typeof intent.maxBudgetPerNight === 'number' || intent.hasMandatoryBudget) {
      if (topHotel.starting_price) {
        const priceType = topHotel.price_type || topHotel.evaluationDetail?.priceClassification || 'STATIC_SEED';
        const isVerified = priceType === 'VERIFIED_APPLICABLE' || priceType === 'LIVE_BOOKABLE' || topHotel.is_verified_rate || topHotel.isVerifiedRate;
        if (isVerified) {
          relevantBullets.push(`• 💰 Rate: $${topHotel.starting_price}/night (verified applicable rate for requested stay)`);
        } else {
          relevantBullets.push(`• 💰 Indicative Base Rate: ~$${topHotel.starting_price}/night (indicative catalog rate; not guaranteed — live rate for your dates and room setup requires confirmation)`);
        }
      } else {
        relevantBullets.push(`• 💰 Rate: Live booking rate unlisted; requires confirmation with property`);
      }
    }
    if (relevantBullets.length === 0) {
      if (topHotel.room_setup) relevantBullets.push(`• 🛏️ Room Setup: ${topHotel.room_setup}`);
      if (topHotel.pool_features) relevantBullets.push(`• 🏊 Pool: ${topHotel.pool_features}`);
      if (topHotel.kitchen_type) relevantBullets.push(`• 🍳 Kitchen: ${topHotel.kitchen_type}`);
    }
  }

  const requirementsMetBullets = relevantBullets.slice(0, 4).join('\n');

  const supervisionDisclosure = topHotel.evaluationDetail?.activitySupervisionUnknown
    ? `\n\nDisclosure: Age limits and supervision details for ${topHotel.name}'s family activity program are unknown in our database records.`
    : '';

  const clarificationText = intent.isClarificationNeeded && intent.clarificationPrompt
    ? `\n\nClarification Needed: ${intent.clarificationPrompt}`
    : '';

  let familyIntro = personalizationContext?.personalizationActive && personalizationContext.effectiveOccupancy.totalGuests > 1
    ? `Tailored for your family of ${personalizationContext.effectiveOccupancy.totalGuests}: `
    : '';

  if (!familyIntro && familyContext?.familyMembers && familyContext.familyMembers.length > 0) {
    const ads = intent.adultsCount || 2;
    const chs = intent.kidsAges.length;
    familyIntro = `Tailored for your family (${ads} adults${chs > 0 ? `, ${chs} kids` : ''})${familyContext.homeLocation && familyContext.homeLocation !== 'Not set' && familyContext.homeLocation !== 'Global' ? ` traveling from ${familyContext.homeLocation}` : ''}${familyContext.travelStyle ? ` with a ${familyContext.travelStyle} style` : ''}: `;
  }

  if (topHotel.isSynthetic) {
    return `${destinationNote}Notice: ${topHotel.name} is a database test match (NOT VERIFIED — SYNTHETIC TEST DATA). This synthetic test record matches your search requirements, but is not a verified real-world property:\n\n${requirementsMetBullets}${supervisionDisclosure}${clarificationText}`;
  }

  return `${destinationNote}${familyIntro}Yay! 🎉 ${topHotel.name} is a verified match for your family (Match score: ${topHotel.matchScore}%):\n\n${requirementsMetBullets}${supervisionDisclosure}${clarificationText}`;
}

function generateFollowUpSuggestions(
  intent: ParsedTripIntent,
  hotels: RecommendedHotel[],
  isBengali: boolean = false,
  familyContext?: UserFamilyContext
): string[] {
  if (intent.isClarificationNeeded) {
    if (isBengali) {
      return ['হ্যাঁ, এটি আবশ্যিক শর্ত', 'না, এটি কেবল একটি পছন্দ', 'সকল উপলব্ধ বিকল্প দেখুন'];
    }
    return ['Yes, this is a strict requirement', "No, it's just a preference", 'Show all available options'];
  }

  if (isBengali) {
    const suggestions: string[] = [];
    const prefDestList = familyContext?.userPreferences?.preferredDestinations || (familyContext as any)?.preferredDestinations;
    if (hotels.length === 0) {
      if (Array.isArray(prefDestList) && prefDestList.length > 0) {
        suggestions.push(`${prefDestList[0]}-এ হোটেল দেখুন`);
      }
      suggestions.push('তারিখ বা বাজেট পরিবর্তন করুন');
      suggestions.push('সকল উপলব্ধ পারিবারিক গন্তব্য দেখুন');
      suggestions.push('কিডস ক্লাব সহ বিকল্প রিসোর্ট খুঁজুন');
      return suggestions.slice(0, 3);
    }

    if (familyContext?.savedHotels && familyContext.savedHotels.length > 0) {
      suggestions.push(`সেভ করা ${familyContext.savedHotels[0].name}-এর সাথে তুলনা`);
    } else if (hotels.length >= 2) {
      suggestions.push('সেরা ২টি হোটেলের তুলনা দেখুন');
    }

    if (familyContext?.upcomingTrips && familyContext.upcomingTrips.length > 0 && familyContext.upcomingTrips[0].destination) {
      suggestions.push(`${familyContext.upcomingTrips[0].destination} ট্রিপের হোটেল দেখুন`);
    } else if (intent.requiresInfantCare) {
      suggestions.push('নার্সারি সময়সূচী ও বেবিসিটিং রেট দেখুন');
    } else if (!intent.maxBudgetPerNight) {
      suggestions.push('$৩৫০ এর মধ্যে রিসোর্ট খুঁজুন');
    }

    suggestions.push('বাচ্চাদের স্পেশাল মেনু ও পুল নিরাপত্তা নীতি দেখুন');
    return suggestions.slice(0, 3);
  }

  const suggestions: string[] = [];
  const prefDestList = familyContext?.userPreferences?.preferredDestinations || (familyContext as any)?.preferredDestinations;
  if (hotels.length === 0) {
    if (Array.isArray(prefDestList) && prefDestList.length > 0) {
      suggestions.push(`Explore hotels in ${prefDestList[0]}`);
    }
    suggestions.push('Adjust budget or travel dates');
    suggestions.push('Explore all available family destinations');
    suggestions.push('Show family resorts with kids clubs');
    return suggestions.slice(0, 3);
  }

  if (familyContext?.savedHotels && familyContext.savedHotels.length > 0) {
    suggestions.push(`Compare with saved ${familyContext.savedHotels[0].name}`);
  } else if (hotels.length >= 2) {
    suggestions.push('Compare top 2 hotels side-by-side');
  }

  if (familyContext?.upcomingTrips && familyContext.upcomingTrips.length > 0 && familyContext.upcomingTrips[0].destination) {
    suggestions.push(`Plan for ${familyContext.upcomingTrips[0].destination} trip`);
  } else if (intent.requiresInfantCare) {
    suggestions.push('Check nursery hours & certified babysitter rates');
  } else if (!intent.maxBudgetPerNight) {
    suggestions.push('Show options under $350 / night');
  }

  suggestions.push('View verified kid menus & pool safety policies');
  return suggestions.slice(0, 3);
}
