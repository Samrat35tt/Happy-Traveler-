import {
  MissingInfoItem,
  MissingInformationCategory,
  StructuredTravelRequirementOutput,
  UserFamilyContext,
} from './types';

export interface ClarificationEvaluationResult {
  items: MissingInfoItem[];
  hasCriticalMissing: boolean;
  clarificationRequired: boolean;
  clarificationPrompt?: string;
  clarificationOptions?: string[];
  reason?: string;
}

/**
 * Deterministic missing-information evaluator and clarification generator.
 * Strictly prevents blocking users with rigid questionnaires while ensuring required search keys exist.
 */
export function evaluateMissingInformation(
  intent: StructuredTravelRequirementOutput['travelIntent'],
  options: {
    messageType?: string;
    isBengali?: boolean;
    familyContext?: UserFamilyContext;
    isAmbiguousHedging?: boolean;
    hedgedFacility?: string;
  } = {}
): ClarificationEvaluationResult {
  const items: MissingInfoItem[] = [];
  const isBengali = Boolean(options.isBengali);

  // 1. Destination Check
  if (!intent.destination.resolvedDestination) {
    items.push({
      field: 'destination',
      category: 'REQUIRED_FOR_NEXT_ACTION',
      reason: 'A specific destination city is required to search hotels in verified records.',
      impactOnSearch: 'BLOCKS_SEARCH',
      suggestedPrompt: isBengali
        ? 'আপনি কোন শহর বা গন্তব্যে ভ্রমণের পরিকল্পনা করছেন?'
        : 'Which city or destination are you and your family planning to visit?',
    });
  }

  // 2. Family Composition Check
  if (!intent.familyComposition.totalGuests || intent.familyComposition.totalGuests <= 0) {
    items.push({
      field: 'family_composition',
      category: 'USEFUL_BUT_OPTIONAL',
      reason: 'Knowing how many adults and children are traveling helps ensure correct room capacity.',
      impactOnSearch: 'DEGRADES_QUALITY',
      suggestedPrompt: isBengali
        ? 'আপনার সাথে কতজন প্রাপ্তবয়স্ক ও শিশু ভ্রমণ করবেন?'
        : 'How many adults and children will be traveling with you?',
    });
  }

  // 3. Travel Dates Check
  if (!intent.dates.checkInDate || !intent.dates.checkOutDate) {
    items.push({
      field: 'travel_dates',
      category: 'USEFUL_BUT_OPTIONAL',
      reason: 'Travel dates are optional for broad search and can be finalized later.',
      impactOnSearch: 'NO_IMPACT',
    });
  }

  // 4. Budget Check
  if (!intent.budget.maxBudget) {
    items.push({
      field: 'budget',
      category: 'USEFUL_BUT_OPTIONAL',
      reason: 'Budget is optional; hotels of all verified price ranges can be displayed.',
      impactOnSearch: 'NO_IMPACT',
    });
  }

  // 5. Ambiguous Hedging Check (e.g. "thinking of a full kitchen", "maybe a pool")
  if (options.isAmbiguousHedging && options.hedgedFacility) {
    const fac = options.hedgedFacility;
    items.push({
      field: `facility_priority_${fac.replace(/\s+/g, '_')}`,
      category: 'CONTRADICTORY',
      reason: `Ambiguous distinction between mandatory requirement and flexible preference for ${fac}.`,
      impactOnSearch: 'DEGRADES_QUALITY',
      suggestedPrompt: isBengali
        ? `আপনার পরিবারের সুবিধার জন্য: ${fac} কি একটি আবশ্যক শর্ত নাকি কেবল পছন্দ?`
        : `To make sure we find the best match for your family: Is having a ${fac} a strict mandatory requirement (must-have) or a flexible preference (nice-to-have)?`,
    });
  }

  // Determine critical missing items
  const criticalItems = items.filter(it => it.category === 'REQUIRED_FOR_NEXT_ACTION');
  const contradictoryItems = items.filter(it => it.category === 'CONTRADICTORY');

  const hasCriticalMissing = criticalItems.length > 0;
  const clarificationRequired = hasCriticalMissing || contradictoryItems.length > 0;

  let clarificationPrompt: string | undefined = undefined;
  let clarificationOptions: string[] | undefined = undefined;

  if (contradictoryItems.length > 0) {
    clarificationPrompt = contradictoryItems[0].suggestedPrompt;
    clarificationOptions = isBengali
      ? ['হ্যাঁ, এটি আবশ্যিক শর্ত', 'না, এটি কেবল একটি পছন্দ', 'সকল উপলব্ধ বিকল্প দেখুন']
      : ['Yes, this is a strict requirement', "No, it's just a preference", 'Show all available options'];
  } else if (criticalItems.length > 0) {
    clarificationPrompt = criticalItems[0].suggestedPrompt;
    clarificationOptions = isBengali
      ? ['অরল্যান্ডো ফ্লোরিডা', 'মায়ামি সমুদ্রসৈকত', 'সান দিয়েগো ক্যালিফোর্নিয়া']
      : ['Orlando, FL', 'Miami, FL', 'San Diego, CA'];
  }

  return {
    items,
    hasCriticalMissing,
    clarificationRequired,
    clarificationPrompt,
    clarificationOptions,
    reason: hasCriticalMissing
      ? `Cannot search hotels without ${criticalItems.map(c => c.field).join(', ')}.`
      : (contradictoryItems.length > 0 ? 'Clarification required to resolve ambiguous constraint priority.' : undefined),
  };
}
