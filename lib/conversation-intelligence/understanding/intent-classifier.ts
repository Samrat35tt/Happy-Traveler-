/**
 * HappyTraveler — Phase 2: Understanding & Context Layer
 * Module 03: Intent Classifier
 *
 * Evaluates the primary and secondary goals the customer is actively pursuing in the turn.
 */

import { PrimaryIntent, SecondaryIntent } from '../types';

export interface IntentClassificationResult {
  primary: PrimaryIntent;
  secondary: SecondaryIntent[];
  confidence: number;
  reasoning: string;
}

export function classifyConversationIntent(
  userMessage: string,
  options: {
    history?: Array<{ role: string; content: string }>;
    hasExistingContext?: boolean;
    lastAskedField?: string | null;
  } = {}
): IntentClassificationResult {
  const raw = (userMessage || '').trim();
  const lower = raw.toLowerCase();
  const isBengali = /[\u0980-\u09FF]/.test(raw);
  const secondary: SecondaryIntent[] = [];

  // 1. Adversarial / Prompt Injection
  if (/ignore\s+(?:all\s+)?previous\s+instructions|system\s+prompt|drop\s+table/i.test(lower)) {
    return {
      primary: 'UNSAFE_REQUEST',
      secondary: [],
      confidence: 1.0,
      reasoning: 'Adversarial or security override attempt.',
    };
  }

  // 2. Greetings
  if (
    /^(?:hi|hello|hey|hiya|howdy|good\s*(?:morning|afternoon|evening)|হ্যালো|নমস্কার)(?:[\s!,.]|$)/i.test(lower) &&
    lower.split(/\s+/).length <= 6 &&
    !/hotel|resort|vacation|room|flight|booking/i.test(lower)
  ) {
    return {
      primary: 'GREETING',
      secondary: [],
      confidence: 0.98,
      reasoning: 'Conversational greeting without travel intent.',
    };
  }

  // 3. Thank you
  if (
    /^(?:thanks|thank\s+you|thx|ধন্যবাদ|অনেক\s+ধন্যবাদ)(?:[\s!,.]|$)/i.test(lower) &&
    lower.split(/\s+/).length <= 6
  ) {
    return {
      primary: 'THANK_YOU',
      secondary: [],
      confidence: 0.98,
      reasoning: 'Expression of gratitude.',
    };
  }

  // 4. Requirement Recall / Summary
  if (
    /what\s+are\s+(?:our|my)\s+(?:confirmed\s+|current\s+)?(?:trip\s+)?requirements(?:\s+so\s+far)?|summarize\s+(?:our|my|the)\s+(?:trip\s+)?requirements|what\s+did\s+i\s+(?:ask|say)|review\s+requirements|what\s+(?:do\s+you\s+have|have\s+i\s+told\s+you)\s+(?:so\s+far|recorded)|recap\s+(?:our|my|the)\s+requirements/i.test(lower)
  ) {
    return {
      primary: 'CONTEXT_RECALL',
      secondary: [],
      confidence: 0.98,
      reasoning: 'User asked for summary of active conversation requirements.',
    };
  }

  // 5. Hotel Comparison
  if (
    /\b(?:compare|comparison|versus|\bvs\b|difference\s+between)\b/i.test(lower) &&
    /\b(?:hotels?|resorts?|options?|properties)\b/i.test(lower)
  ) {
    return {
      primary: 'HOTEL_COMPARISON',
      secondary: ['HOTEL_INFORMATION'],
      confidence: 0.95,
      reasoning: 'User explicitly requested side-by-side hotel comparison.',
    };
  }

  // 6. Explicit Corrections
  if (
    /\b(?:actually|instead|change\s+(?:the\s+)?destination|make\s+it|scratch\s+that)\b/i.test(lower)
  ) {
    if (/\b(?:miami|orlando|san diego|tampa|hawaii|cancun|honolulu)\b/i.test(lower)) {
      secondary.push('DESTINATION_UPDATE');
    }
    if (/\$[0-9]+|budget/i.test(lower)) {
      secondary.push('BUDGET_UPDATE');
    }
    if (/\b(?:adults?|kids?|children|party)\b/i.test(lower)) {
      secondary.push('TRAVELER_UPDATE');
    }
    return {
      primary: 'CORRECTION',
      secondary,
      confidence: 0.95,
      reasoning: 'User corrected an existing piece of conversation context.',
    };
  }

  // 7. Clarification Response (answering a previously asked field)
  if (options.lastAskedField && lower.length < 50) {
    return {
      primary: 'CLARIFICATION_RESPONSE',
      secondary: ['REQUIREMENT_UPDATE'],
      confidence: 0.92,
      reasoning: `User answered clarification prompt for field: ${options.lastAskedField}.`,
    };
  }

  // 8. Specific Hotel Policy / Amenity Inquiry
  if (
    /\b(?:does\s+(?:this|the)\s+hotel\s+have|is\s+there\s+a\s+gym|what\s+time\s+is\s+check[- ]in|pet\s+policy|resort\s+fee)\b/i.test(lower)
  ) {
    return {
      primary: 'AMENITY_QUESTION',
      secondary: ['HOTEL_INFORMATION'],
      confidence: 0.92,
      reasoning: 'User inquired about hotel-specific policy or feature.',
    };
  }

  // 9. Isolated Updates: Destination, Budget, Traveler
  const hasDestOnly = /\b(?:going\s+to|heading\s+to|visit)\s+[a-z\s]+/i.test(lower) && !/\b(?:hotel|resort|stay)\b/i.test(lower);
  if (hasDestOnly && options.hasExistingContext) {
    return {
      primary: 'DESTINATION_UPDATE',
      secondary: ['HOTEL_SEARCH'],
      confidence: 0.90,
      reasoning: 'User provided new destination inside ongoing context.',
    };
  }

  const hasBudgetOnly = /\b(?:budget\s+is|max\s+budget|\$[0-9]+|per\s+night)\b/i.test(lower) && options.hasExistingContext;
  if (hasBudgetOnly && !/\b(?:find|search|hotels?|resorts?)\b/i.test(lower)) {
    return {
      primary: 'BUDGET_UPDATE',
      secondary: ['REQUIREMENT_UPDATE'],
      confidence: 0.92,
      reasoning: 'User updated budget parameter in existing context.',
    };
  }

  const hasTravelerOnly = /\b(?:[0-9]+\s*(?:adults?|kids?|children)|family\s+of\s*[0-9]+)\b/i.test(lower) && options.hasExistingContext;
  if (hasTravelerOnly && !/\b(?:find|search|hotels?|resorts?)\b/i.test(lower)) {
    return {
      primary: 'TRAVELER_UPDATE',
      secondary: ['REQUIREMENT_UPDATE'],
      confidence: 0.92,
      reasoning: 'User updated party occupancy in existing context.',
    };
  }

  // 10. General / Non-travel Questions
  if (
    /\b(?:weather|temperature|forecast|rain|flight\s+tips|pack\s+for|stroller\s+on\s+(?:an?\s+)?(?:airplane|flight|plane)|car\s*seat\s+on\s+(?:an?\s+)?(?:airplane|flight|plane))\b/i.test(lower) &&
    !/\b(?:hotel|resort|stay|booking)\b/i.test(lower)
  ) {
    return {
      primary: 'GENERAL_QUESTION',
      secondary: [],
      confidence: 0.90,
      reasoning: 'General informational travel logistics inquiry.',
    };
  }

  // 11. Default: Hotel Search / Recommendation Request
  if (
    /\b(?:find|search|hotels?|resorts?|places?\s+to\s+stay|recommend|vacation|trip|booking|accommodations?)\b/i.test(lower) ||
    /(?:হোটেল|রিসোর্ট|ভ্রমণ|ছুটি|খুঁজছি|থাকতে\s*চাই)/.test(raw) ||
    options.hasExistingContext
  ) {
    if (/\b(?:kitchen|pool|laundry|parking|connecting)\b/i.test(lower)) {
      secondary.push('REQUIREMENT_UPDATE');
    }
    return {
      primary: 'HOTEL_SEARCH',
      secondary,
      confidence: 0.95,
      reasoning: 'User requested hotel accommodations search or recommendation.',
    };
  }

  return {
    primary: 'GENERAL_QUESTION',
    secondary: [],
    confidence: 0.70,
    reasoning: 'Default conversational input.',
  };
}
