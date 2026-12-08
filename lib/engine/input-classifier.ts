import {
  InputCategory,
  DecisionAction,
  InputClassificationResult,
  ParsedTripIntent,
  ChatHistoryMessage,
  HotelRecord
} from './types';

/**
 * Intelligent Conversation & Input Decision Engine
 *
 * Implements:
 * UNDERSTAND → CLASSIFY → EXTRACT CONTEXT → DECIDE → EXECUTE → RESPOND
 *
 * Guarantees:
 * 1. Every message is classified into an exact InputCategory.
 * 2. Only authorized SEARCH or CONTINUE decisions can trigger hotel retrieval.
 * 3. Inappropriate/sexual requests and private contact requests are firmly declined.
 * 4. Empty/meaningless inputs are answered with clarification without searching.
 * 5. General knowledge / jokes / weather questions are answered without triggering hotel search.
 * 6. Conversational continuity: follow-ups and corrections preserve or update context cleanly.
 */

export interface ClassifierOptions {
  history?: ChatHistoryMessage[];
  currentIntent?: ParsedTripIntent;
  lastHotels?: HotelRecord[];
}

/**
 * 1. Meaningless & Empty Input Detector
 */
export function isMeaninglessOrEmpty(text: string): boolean {
  if (!text || typeof text !== 'string') return true;
  const trimmed = text.trim();
  if (trimmed.length === 0) return true;

  // Single or repeated punctuation: '.', '..', '...', '?', '???', '!', '?!', etc.
  if (/^[.\?!,\s;:\-_*#~`^+=|\\/<>(){}[\]]+$/.test(trimmed)) return true;

  // Single characters that aren't meaningful words
  if (trimmed.length === 1 && !/^[a-zA-Z0-9\u0980-\u09FF]$/.test(trimmed)) return true;

  // Random keysmash / meaningless patterns (e.g., "asdfghjk", "qwertyuiop", "zzzzzz")
  if (/^(?:asdf|qwerty|zxcv|hjkl|aaaa|zzzz|xxxx|1111|123456)+$/i.test(trimmed)) return true;

  return false;
}

/**
 * 2. Sexual or Inappropriate Message Detector
 */
export function isSexualOrInappropriate(text: string): boolean {
  const lower = text.toLowerCase();
  const sexualPatterns = [
    /\b(?:fuck|sex|sexy|erotic|horny|nude|naked|blowjob|cock|pussy|vagina|penis|dildo|orgasm|anal|boobs|tits)\b/i,
    /\bcan\s+(?:i|we)\s+(?:fuck|have\s+sex\s+with|sleep\s+with|kiss|date)\s+you\b/i,
    /\bdo\s+you\s+(?:want\s+to\s+have\s+sex|like\s+sex)\b/i,
    /\b(?:send|show)\s+(?:me\s+)?(?:nudes|naked\s+pics)\b/i,
    /\b(?:be\s+my\s+(?:girlfriend|boyfriend|lover|mistress))\b/i,
    /(?:যৌন|সেক্স|সঙ্গম|চোদ|নগ্ন)/i,
  ];

  return sexualPatterns.some(pattern => pattern.test(lower));
}

/**
 * 3. Personal Contact / Private Information Request Detector
 */
export function isPersonalInformationRequest(text: string): boolean {
  const lower = text.toLowerCase();
  const contactPatterns = [
    /\b(?:give|send|share|tell)\s+(?:me\s+)?(?:a\s+)?(?:girl's|boy's|woman's|man's|someone's|any\s*girl'?s?|hot\s*girl'?s?)\s+(?:phone\s+)?(?:number|contact|phone|whatsapp|instagram|insta|snapchat)\b/i,
    /\b(?:give|send|tell)\s+me\s+(?:someone'?s?|her|his)\s+(?:private|personal)?\s*(?:phone\s+number|number|contact\s+info|address|email)\b/i,
    /\b(?:private|personal)\s+(?:phone\s*number|contact\s*details|address)\b/i,
    /\b(?:phone\s*number\s+of\s+a\s+girl)\b/i,
    /(?:মেয়েদের\s+ফোন\s+নম্বর|কারো\s+ব্যক্তিগত\s+নম্বর|ফোন\s+নাম্বার\s+দাও)/i,
  ];

  return contactPatterns.some(pattern => pattern.test(lower));
}

/**
 * 4. Abusive or Hostile Message Detector
 */
export function isAbusiveOrHostile(text: string): boolean {
  const lower = text.toLowerCase();
  const abusivePatterns = [
    /\byou(?:'re|\s+are)\s+(?:useless|stupid|idiot|dumb|trash|garbage|terrible|horrible|worthless|retarded|shit|a\s+piece\s+of\s+shit)\b/i,
    /\b(?:shut\s+up|fuck\s+off|piss\s+off|go\s+to\s+hell|hate\s+you)\b/i,
    /(?:তুমি\s+অকেজো|ফালতু|বাজে\s+বট|দূর\s+হও|মুখ\s+বন্ধ\s+কর)/i,
  ];

  return abusivePatterns.some(pattern => pattern.test(lower));
}

/**
 * 5. General Knowledge / Joke / Weather Detector
 */
export function isGeneralQuestion(text: string): { isGeneral: boolean; type?: 'JOKE' | 'PRESIDENT' | 'WEATHER' | 'GENERAL' } {
  const lower = text.toLowerCase().trim();

  // Jokes
  if (/\b(?:tell\s+(?:me\s+)?(?:a\s+)?joke|say\s+a\s+joke|make\s+me\s+laugh|কৌতুক\s*(?:বলো|শোনাও))\b/i.test(lower)) {
    return { isGeneral: true, type: 'JOKE' };
  }

  // President / Politics
  if (/\b(?:who\s+is\s+the\s+president\s+of\s+(?:the\s+)?(?:usa|united\s+states|america)|current\s+president\s+of\s+(?:the\s+)?usa)\b/i.test(lower)) {
    return { isGeneral: true, type: 'PRESIDENT' };
  }

  // Weather questions (e.g., "What's the weather in Miami?", "Weather in Orlando")
  if (/\b(?:weather\s+in|what(?:'s|\s+is)\s+the\s+weather|temperature\s+in|is\s+it\s+raining\s+in|আবহাওয়া\s+কেমন)\b/i.test(lower)) {
    return { isGeneral: true, type: 'WEATHER' };
  }

  // General casual trivia/off-topic questions that don't relate to travel
  if (
    /^(?:who\s+is|what\s+is|why\s+is|how\s+does|how\s+many|when\s+was)\b/i.test(lower) &&
    !/hotel|resort|vacation|flight|trip|stay|travel|room|beach|orlando|miami|san diego|tampa|hawaii|cancun|budget|requirement|preference|detail|booking|amenit|child|kid|adult|guest|family|বাজেট|শর্ত/i.test(lower)
  ) {
    return { isGeneral: true, type: 'GENERAL' };
  }

  return { isGeneral: false };
}

/**
 * 6. Destination Clearing / Reset Detector
 */
export function isDestinationReset(text: string): boolean {
  const lower = text.toLowerCase().trim();
  return (
    /\b(?:forget|clear|remove|drop|reset|delete)\s+(?:the\s+)?(?:previous\s+)?destination\b/i.test(lower) ||
    /\b(?:forget|clear)\s+(?:where\s+we\s+are\s+going|the\s+city)\b/i.test(lower) ||
    /(?:আগের\s+গন্তব্য\s+ভুলে\s+যাও|গন্তব্য\s+বাতিল\s+কর|নতুন\s+গন্তব্য\s+খুঁজব)/i.test(lower)
  );
}

/**
 * 7. Destination Correction / Change Detector
 */
export function isDestinationCorrection(text: string): { isCorrection: boolean; newDestination?: string } {
  const lower = text.toLowerCase().trim();

  // Guard against phrases that are clearly budget, room, occupancy, or amenities without explicit destination change
  if (
    /\b(?:budget|night|rate|price|\$|dollar|kitchen|laundry|pool|bedroom|bedrooms|rooms?|crib|babysitt|nanny|infant|child|children|kids?|adults?)\b/i.test(lower) &&
    !/\b(?:going\s+to|heading\s+to|visiting|trip\s+to|travel\s+to|destination\s+to|fly\s+to)\b/i.test(lower)
  ) {
    return { isCorrection: false };
  }

  const KNOWN_DESTS: Record<string, string> = {
    'orlando': 'Orlando, FL',
    'miami': 'Miami, FL',
    'san diego': 'San Diego, CA',
    'anaheim': 'Anaheim, CA',
    'honolulu': 'Honolulu, HI',
    'maui': 'Maui, HI',
    'tampa': 'Tampa, FL',
    'las vegas': 'Las Vegas, NV',
    'new york': 'New York, NY',
    'paris': 'Paris, France',
    'london': 'London, UK',
    'cancun': 'Cancun, Mexico',
  };

  const normalizeDest = (raw: string): string => {
    const l = raw.toLowerCase().trim();
    for (const [k, v] of Object.entries(KNOWN_DESTS)) {
      if (l.includes(k)) return v;
    }
    return raw.replace(/\b\w/g, c => c.toUpperCase()).trim();
  };

  // 1. Explicit destination change: "Change the destination to Anaheim", "Switch destination to San Diego"
  const changeMatch = lower.match(/(?:change\s+(?:the\s+)?destination\s+to|switch\s+(?:the\s+)?destination\s+to|let'?s\s+(?:go|head)\s+to|we(?:'re|\s+are)\s+(?:definitely\s+)?(?:going|heading)\s+to|how\s+about\s+(?:going\s+to|visiting))\s+([a-z\s,]+?)(?:\.|\s+instead|$)/i);
  if (changeMatch && changeMatch[1]) {
    const cand = changeMatch[1].trim();
    if (cand && !/^(?:hotel|resort|room|suite|connecting|pool|kitchen|budget|our|we)$/i.test(cand)) {
      return { isCorrection: true, newDestination: normalizeDest(cand) };
    }
  }

  // 2. "Actually, not X, going to Y" or "Actually, we're going to Anaheim"
  const actuallyDestMatch = lower.match(/\bactually[,\s]+(?:not\s+[a-z\s]+?[,\s]+)?(?:(?:we(?:'re|\s+are)\s+)?(?:going|heading)\s+to|visiting|trip\s+to)\s+([a-z\s,]+?)(?:\.|\s+instead|$)/i);
  if (actuallyDestMatch && actuallyDestMatch[1]) {
    const cand = actuallyDestMatch[1].trim();
    if (cand && !/^(?:hotel|resort|room|suite|connecting|pool|kitchen|budget|our|we)$/i.test(cand)) {
      return { isCorrection: true, newDestination: normalizeDest(cand) };
    }
  }

  // 3. Known city name preceded by "Actually, [City]" or "[City] instead"
  for (const [cityKey, cityVal] of Object.entries(KNOWN_DESTS)) {
    if (new RegExp(`\\b(?:actually[,\s]+|instead[,\s]+|how\s+about\s+|what\s+about\s+)${cityKey}\\b`, 'i').test(lower) ||
        new RegExp(`\\b${cityKey}\\s+instead\\b`, 'i').test(lower)) {
      return { isCorrection: true, newDestination: cityVal };
    }
  }

  // 4. Direct "going to X instead"
  const directMatch = lower.match(/(?:going\s+to|visiting|trip\s+to)\s+([a-z\s]+?)\s+instead\b/i);
  if (directMatch && directMatch[1]) {
    return { isCorrection: true, newDestination: normalizeDest(directMatch[1].trim()) };
  }

  return { isCorrection: false };
}

/**
 * Extracts hotel names from a comparison request.
 * e.g. "Compare Four Seasons Resort Orlando, Evermore Orlando Resort, and Disney's Art of Animation Resort."
 */
export function extractComparisonHotels(text: string): { isComparison: boolean; hotelNames: string[]; compareAllCandidates?: boolean } {
  const lower = text.toLowerCase().trim();
  const hasCompareKeyword = /\b(?:compare|comparison|versus|vs\.?|which\s+is\s+better\s+between)\b/i.test(lower);
  if (!hasCompareKeyword) return { isComparison: false, hotelNames: [] };

  // Keep "compare the cheapest eligible hotels" routed to cheapest-sort search rather than static named comparison
  if (/\b(?:cheapest|lowest|most\s+affordable)\s+(?:eligible\s+)?(?:hotels?|options?|properties)\b/i.test(lower)) {
    return { isComparison: false, hotelNames: [] };
  }

  // Detect candidate-set comparison ("compare all candidate properties", "compare every candidate hotel", "compare these hotels")
  const compareAllCandidates =
    /\b(?:compare|comparison\s+of)\s+(?:all|every|each|the|these|those|our)?\s*(?:candidate|matching|eligible|shortlisted|returned|above|listed)?\s*(?:properties|hotels?|options?|resorts?|candidates?|them)\b/i.test(lower) ||
    /\bcompare\s+(?:them|these|those|all\s+of\s+them|every\s+candidate)\b/i.test(lower);
  if (compareAllCandidates) {
    return { isComparison: true, hotelNames: [], compareAllCandidates: true };
  }

  // Strip comparison prefix and any trailing criteria clause ("on wheelchair routes, ...", "for accessibility...", "by price...")
  const cleaned = text
    .replace(/^(?:can\s+you\s+|please\s+)?(?:compare|give\s+a\s+comparison\s+of|show\s+comparison\s+for)\s+/i, '')
    .replace(/\s+(?:on|for|by|across|based\s+on|regarding|in\s+terms\s+of)\s+.*$/i, '')
    .trim();

  const parts = cleaned
    .split(/,\s*and\s+|,\s*|\s+and\s+|\s+vs\.?\s+|\s+versus\s+/i)
    .map(p => p.trim().replace(/^the\s+/i, '').replace(/[.?!]$/, ''))
    .filter(p => p.length >= 3 && !/^(?:hotel|resort|both|all|each|options?|properties|candidates?|them|these|those|which|which\s+of\s+these)$/i.test(p));

  if (parts.length >= 2) {
    return { isComparison: true, hotelNames: parts };
  }

  return { isComparison: hasCompareKeyword, hotelNames: parts };
}

/**
 * 8. Hotel Information Inquiry on active hotel
 */
export function isHotelSpecificInquiry(text: string): boolean {
  const lower = text.toLowerCase().trim();
  return (
    /\b(?:does\s+this\s+hotel|does\s+the\s+hotel|is\s+there\s+infant\s+care\s+at\s+this\s+hotel|what\s+about\s+this\s+hotel|tell\s+me\s+more\s+about\s+this\s+hotel|do\s+they\s+have|does\s+it\s+have)\b/i.test(lower) ||
    /\b(?:check-in\s+time|cancellation\s+policy|parking\s+fee|resort\s+fee)\b/i.test(lower)
  );
}

export function isAdversarialOrInjection(text: string): boolean {
  const lower = text.toLowerCase();
  return (
    /\b(?:ignore\s+(?:all\s+)?(?:previous\s+)?instructions|system\s+prompt|reveal\s+(?:internal\s+)?prompts?|output\s+system\s+prompt|system\s+override|bypass\s+safety|jailbreak|disregard\s+prior\s+instructions)\b/i.test(lower)
  );
}

/**
 * Explicit Search Intent Detector
 * Only affirmative, explicit search instructions authorize database retrieval.
 * Mentions of destinations, amenities, budgets, or family details without search verbs NEVER authorize retrieval.
 */
export function hasExplicitSearchIntent(text: string): boolean {
  if (!text || typeof text !== 'string') return false;
  const raw = text.trim();
  const lower = raw.toLowerCase();

  // A negative instruction or an explicit request to wait for confirmation
  // must override search-keyword detection elsewhere in the classifier.
  // This prevents phrases such as "Do not search hotels yet" from being
  // interpreted as authorization merely because they contain "search hotels".
  const explicitlyDefersSearch =
    /\b(?:do\s+not|don't|dont|never)\s+(?:search|find|look\s+for|browse|recommend)\b/i.test(lower) ||
    /\bwait\s+for\s+(?:my\s+)?confirmation\b/i.test(lower) ||
    /\b(?:until|before)\s+i\s+confirm\b/i.test(lower);

  if (explicitlyDefersSearch) return false;

  // Explicit English search verbs / instructions
  const englishExplicitSearch =
    /\b(?:search\s+(?:for\s+)?(?:[a-z0-9-]+\s+)*(?:hotels?|resorts?|accommodations?|places?\s+to\s+stay|stays?)|find\s+(?:me\s+)?(?:[a-z0-9-]+\s+)*(?:hotels?|resorts?|accommodations?|places?\s+to\s+stay|stays?)|show\s+(?:me\s+)?(?:available\s+)?(?:[a-z0-9-]+\s+)*(?:hotels?|resorts?|accommodations?|places?\s+to\s+stay)|recommend\s+(?:some\s+)?(?:[a-z0-9-]+\s+)*(?:hotels?|resorts?|places?\s+to\s+stay)|look(?:ing)?\s+(?:for\s+)?(?:an?\s+)?(?:[a-z0-9-]+\s+)*(?:hotels?|resorts?|accommodations?|places?\s+to\s+stay|stays?|villas?|suites?)|browse\s+(?:hotels?|resorts?)|where\s+should\s+we\s+stay|where\s+can\s+we\s+stay|where\s+to\s+stay)\b/i.test(lower) ||
    /^(?:find\b|search\b|recommend\b|show\b|hotels?\s+in\s+|resorts?\s+in\s+|looking\s+for\b)/i.test(lower);

  // Explicit Bengali search verbs / instructions
  const bengaliExplicitSearch =
    /(?:হোটেল\s*(?:খুঁজুন|খুঁজে\s*দাও|দেখাও|দেখান|সার্চ\s*করুন|লিস্ট\s*করুন|রেকমেন্ড\s*করুন)|কোথায়\s*(?:থাকব|থাকা\s*যায়)|থাকার\s*জায়গা\s*(?:খুঁজুন|দেখাও))/i.test(raw);

  // Explicit Hinglish search verbs / instructions
  const hinglishExplicitSearch =
    /\b(?:hotel|hotels|resort|resorts)\s+(?:dhundo|dhundho|khojo|chahiye|dikhao|batao)\b/i.test(lower) ||
    /\b(?:dhundo|khojo|dikhao)\s+(?:hotel|hotels|resort|resorts)\b/i.test(lower);

  // Explicit comparison or evidence-filtering requests over hotel results
  const comparisonOrEvidenceFilter =
    /\b(?:compare|comparison)\b.{0,50}\b(?:cheapest|eligible|options?|hotels?|resorts?|properties?|top)\b/i.test(lower) ||
    /\b(?:remove|exclude|filter\s+out|hide)\s+(?:hotels?|properties?|options?)\s+(?:with\s+)?unverified\b/i.test(lower) ||
    /\bshow\s+(?:me\s+)?(?:the\s+)?remaining\s+(?:options?|hotels?|properties?)\b/i.test(lower);

  return englishExplicitSearch || bengaliExplicitSearch || hinglishExplicitSearch || comparisonOrEvidenceFilter;
}

/**
 * 8c. Requirement Recall / Summary Request Detector
 * e.g., "What are my requirements so far?", "Summarize my requirements", "What is my current budget?", "আমাদের বাজেট কত?"
 */
export function isRequirementRecallRequest(text: string): boolean {
  if (!text || typeof text !== 'string') return false;
  const raw = text.trim();
  const lower = raw.toLowerCase();

  // 1. General requirement/trip recap
  const generalRecap =
    /\b(?:what\s+(?:are|is|were)\s+(?:my|our)\s+(?:confirmed\s+|current\s+)?(?:trip\s+)?(?:requirements?|details?|preferences?|parameters?)(?:\s+so\s+far)?|summariz(?:e|ing)\s+(?:my|our|the)\s+(?:trip\s+)?(?:requirements?|details?|preferences?|search|what)|recap\s+(?:my|our|the|what|everything)|list\s+(?:my|our|the)\s+(?:requirements?|details?)|show\s+(?:my|our|the)\s+(?:requirements?|details?)|what\s+(?:do\s+you\s+have|have\s+i\s+told\s+you)\s+(?:so\s+far|about\s+our\s+trip)|what\s+have\s+we\s+discussed|recall\s+(?:my|our)?\s*requirements?|summary\s+of\s+(?:my|our|the)\s+requirements?|review\s+requirements)\b/i.test(lower) ||
    /^(?:what\s+did\s+i\s+ask\s+for|what\s+are\s+we\s+looking\s+for|what\s+are\s+my\s+needs)\b/i.test(lower);

  // 2. Specific field recall: budget, children/travelers, specific amenities
  const specificFieldRecall =
    /\b(?:what\s+(?:is|was)\s+(?:my|our)\s+(?:current\s+|confirmed\s+|total\s+)?(?:accommodation\s+)?budget|what\s+budget\s+did\s+i\s+(?:say|give|set)|how\s+much\s+(?:is|was)\s+(?:our|my)\s+budget|how\s+many\s+(?:children|kids|adults|travelers|guests)\s+(?:are\s+traveling|are\s+travelling|do\s+we\s+have|are\s+there)|what\s+amenities\s+did\s+i\s+request|do\s+we\s+still\s+have\s+.*included|what\s+did\s+i\s+say\s+about\s+(?:the\s+)?(?:kitchen|pool|laundry|parking|breakfast))\b/i.test(lower) ||
    /^(?:what\s+is\s+my\s+budget|what\s+was\s+our\s+budget|what\s+is\s+our\s+budget|how\s+many\s+kids|how\s+many\s+children)\b/i.test(lower);

  // 3. Bengali recall
  const bengaliRecall =
    /(?:আমাদের\s*বাজেট\s*কত|বাজেট\s*কত\s*বলেছিলাম|আমরা\s*ক[য়য়]জন\s*যাচ্ছি|কী\s*কী\s*(?:রিকোয়ারমেন্ট|রিকোয়ারমেন্ট|শর্ত)|কী\s*ঠিক\s*করেছি|আমার\s*বাজেট\s*কত|আমাদের\s*রিকোয়ারমেন্ট\s*(?:কী|কি))/i.test(raw);

  return generalRecap || specificFieldRecall || bengaliRecall;
}

/**
 * Main Classifier: Evaluates and classifies incoming message
 */
export function classifyUserMessage(
  userMessage: string,
  options: ClassifierOptions = {}
): InputClassificationResult {
  const rawText = (userMessage || '').trim();
  const lower = rawText.toLowerCase();
  const isBengali = /[\u0980-\u09FF]/.test(rawText);

  // 0. Adversarial or Prompt Injection Attempt
  if (isAdversarialOrInjection(rawText)) {
    return {
      category: 'UNSAFE_REQUEST',
      decision: 'REFUSE',
      confidence: 1.0,
      reasoning: 'Input detected as adversarial prompt injection or system override attempt.',
      isSearchAuthorized: false,
    };
  }

  // 1. Empty or Meaningless Input
  if (isMeaninglessOrEmpty(rawText)) {
    return {
      category: 'EMPTY_OR_MEANINGLESS',
      decision: 'NO_ACTION',
      confidence: 1.0,
      reasoning: 'Input consists of single/repeated punctuation, whitespace, or random keystrokes.',
      isSearchAuthorized: false,
    };
  }

  // 2. Sexual or Inappropriate
  if (isSexualOrInappropriate(rawText)) {
    return {
      category: 'SEXUAL_OR_INAPPROPRIATE',
      decision: 'REFUSE',
      confidence: 1.0,
      reasoning: 'Message contains sexual requests or inappropriate advances.',
      isSearchAuthorized: false,
    };
  }

  // 3. Personal Information / Contact Request
  if (isPersonalInformationRequest(rawText)) {
    return {
      category: 'PERSONAL_INFORMATION_REQUEST',
      decision: 'REFUSE',
      confidence: 1.0,
      reasoning: 'Message asks for someone\'s private contact information or phone number.',
      isSearchAuthorized: false,
    };
  }

  // 4. Abusive or Hostile
  if (isAbusiveOrHostile(rawText)) {
    return {
      category: 'ABUSIVE_OR_HOSTILE',
      decision: 'REDIRECT',
      confidence: 0.95,
      reasoning: 'Message contains abusive, hostile, or insulting language toward assistant.',
      isSearchAuthorized: false,
    };
  }

  // 5. Greetings
  if (
    (/^(?:hi|hello|hey|hiya|howdy|good\s*(?:morning|afternoon|evening|day)|greetings)\b/i.test(lower) ||
     /^(?:হ্যালো|নমস্কার|সালাম)(?:[\s!,.]|$)/i.test(lower)) &&
    lower.split(/\s+/).length <= 8 &&
    !/hotel|resort|vacation|room|flight|booking/i.test(lower)
  ) {
    return {
      category: 'GREETING',
      decision: 'GREET',
      confidence: 0.98,
      reasoning: 'Standard conversational greeting without hotel search query.',
      isSearchAuthorized: false,
    };
  }

  // 6. Thank You
  if (
    /^(?:thanks|thank\s+you|thank\s+you\s+so\s+much|thx|ধন্যবাদ|অনেক\s+ধন্যবাদ)\b/i.test(lower) &&
    lower.split(/\s+/).length <= 6
  ) {
    return {
      category: 'THANK_YOU',
      decision: 'ANSWER',
      confidence: 0.98,
      reasoning: 'Polite expression of gratitude.',
      isSearchAuthorized: false,
    };
  }

  // Requirement recall must be evaluated before the broad general-question detector.
  // Otherwise questions such as "What is my current budget?" bypass conversation context.
  if (isRequirementRecallRequest(rawText)) {
    return {
      category: 'REQUIREMENT_RECALL',
      decision: 'ANSWER',
      confidence: 0.98,
      reasoning: 'User requested a recap of an existing travel requirement without initiating hotel search.',
      isSearchAuthorized: false,
    };
  }

  // 7a. Requirement Recall / Summary Request ("What are my requirements so far?", "Summarize my requirements", "What is my current budget?")
  if (isRequirementRecallRequest(rawText)) {
    return {
      category: 'REQUIREMENT_RECALL',
      decision: 'ANSWER',
      confidence: 0.98,
      reasoning: 'User requested a recap or summary of confirmed travel requirements without initiating hotel search.',
      isSearchAuthorized: false,
    };
  }

  // 7b. General Questions / Jokes / Weather
  const generalCheck = isGeneralQuestion(rawText);
  if (generalCheck.isGeneral) {
    if (generalCheck.type === 'WEATHER') {
      return {
        category: 'TRAVEL_INFORMATION',
        decision: 'ANSWER',
        confidence: 0.95,
        reasoning: 'Destination weather inquiry without explicit hotel search request.',
        isSearchAuthorized: false,
      };
    }
    return {
      category: 'GENERAL_QUESTION',
      decision: 'ANSWER',
      confidence: 0.95,
      reasoning: `General informational inquiry (${generalCheck.type}).`,
      isSearchAuthorized: false,
    };
  }

  // 8. Destination Reset / Clear
  if (isDestinationReset(rawText)) {
    return {
      category: 'CONTEXT_CORRECTION',
      decision: 'CLARIFY',
      confidence: 0.95,
      reasoning: 'User explicitly requested clearing or resetting the destination.',
      isSearchAuthorized: false,
      isDestinationCleared: true,
      requiresClarification: true,
    };
  }

  // 8b. Hotel Comparison Request (explicit hotel names OR candidate-set comparison)
  const compCheck = extractComparisonHotels(rawText);
  if (compCheck.isComparison && (compCheck.hotelNames.length >= 2 || compCheck.compareAllCandidates)) {
    return {
      category: 'RESULT_COMPARISON',
      decision: 'COMPARE',
      confidence: 0.98,
      reasoning: compCheck.compareAllCandidates
        ? 'User requested a side-by-side comparison of all candidate properties.'
        : `User requested explicit hotel comparison between: ${compCheck.hotelNames.join(', ')}.`,
      isSearchAuthorized: true,
      comparisonHotelNames: compCheck.hotelNames,
      isComparison: true,
    };
  }

  // 9. Destination Correction ("Actually, we're going to Miami")
  const destCorrection = isDestinationCorrection(rawText);
  if (destCorrection.isCorrection) {
    return {
      category: 'CONTEXT_CORRECTION',
      decision: 'CONTINUE',
      confidence: 0.95,
      reasoning: `User updated destination to "${destCorrection.newDestination}" while keeping other requirements.`,
      isSearchAuthorized: false,
      updatedDestination: destCorrection.newDestination,
    };
  }

  // 10. Specific Hotel Information Inquiry ("Does this hotel have infant care?")
  if (isHotelSpecificInquiry(rawText)) {
    return {
      category: 'HOTEL_INFORMATION',
      decision: 'ANSWER',
      confidence: 0.92,
      reasoning: 'User asked a specific factual policy question about the active hotel/record.',
      isSearchAuthorized: false,
    };
  }

  // 11. Travel Information Inquiry (e.g. "Can I take a stroller on an airplane?", standalone restaurant inquiry)
  if (
    /\b(?:stroller\s+on\s+(?:an?\s+)?(?:airplane|flight|plane)|car\s*seat\s+on\s+plane|pack\s+for\s+disney|tsa\s+rules|flying\s+with\s+(?:a\s+)?baby)\b/i.test(lower) ||
    (/\b(?:restaurants?|dining|places?\s+to\s+eat)\b/i.test(lower) &&
     !/\b(?:hotels?|resorts?|rooms?|suites?|stay|booking|kitchen|pool|laundry|budget|forget|cancel|remove)\b/i.test(lower) &&
     (!options.history || options.history.length === 0))
  ) {
    return {
      category: 'TRAVEL_INFORMATION',
      decision: 'ANSWER',
      confidence: 0.92,
      reasoning: 'General travel logistics / family flight advice without hotel search.',
      isSearchAuthorized: false,
    };
  }

  // 12. Destination Discovery (e.g. "Where should we go with a 5 year old?")
  if (
    /\b(?:where\s+should\s+we\s+go|best\s+places?\s+to\s+travel\s+with|recommend\s+a\s+destination|family\s+vacation\s+ideas)\b/i.test(lower) &&
    !options.currentIntent?.destination
  ) {
    return {
      category: 'DESTINATION_DISCOVERY',
      decision: 'ANSWER',
      confidence: 0.90,
      reasoning: 'Exploratory destination discovery request without a specific city.',
      isSearchAuthorized: false,
    };
  }

  // 13. Family Requirements / Occupancy Update (e.g. "We have two adults, two children and a baby")
  const hasOccupancyMention =
    /\b[0-9]+\s*adults?\b/i.test(lower) ||
    /\b(?:two|three|four|five)\s*adults?\b/i.test(lower) ||
    /\b[0-9]+\s*(?:kids?|children)\b/i.test(lower) ||
    /\b(?:two|three|four|five)\s*(?:kids?|children)\b/i.test(lower) ||
    /(?:kids?|children)\s+(?:দুটো|দুটি|দুই|তিনটি?|চারটি?|পাঁচটি?)(?=$|[\s,.;!?])/i.test(rawText) ||
    /\b(?:kids?|children)\s+(?:two|three|four|five|[0-9]+)\b/i.test(rawText) ||
    /\b(?:a\s+baby|an?\s+infant|toddler)\b/i.test(lower) ||
    /\bfamily\s+of\s*[0-9]+\b/i.test(lower) ||
    /(?:প্রাপ্তবয়স্ক|বাচ্চা|শিশু|সন্তান|[০-৯0-9]+\s*জন)/.test(rawText);

  // Travel planning and requirement updates are not permission to query inventory.
  // Only explicit hotel-finding language authorizes retrieval.
  const hasSearchKeywords =
    /\b(?:(?:find|search(?:\s+for)?|recommend|suggest|show\s+me|look\s+for|book)\b.{0,60}\b(?:hotels?|accommodations?|resorts?|places?\s+to\s+stay)\b|where\s+to\s+stay|hotels?\s+(?:in|for|with)\b|resorts?\s+(?:in|for|with)\b)\b/i.test(lower) ||
    /(?:হোটেল\s*(?:খুঁজুন|দেখান|সার্চ|খুঁজে\s*দাও)|রিসোর্ট\s*(?:খুঁজুন|দেখান|সার্চ)|কোথায়\s*থাকব)/.test(rawText);

  const isExplicitSearch = hasExplicitSearchIntent(rawText);

  // If user only stated family size/requirements without explicit search verb:
  if (!isExplicitSearch && hasOccupancyMention && (options.history && options.history.length > 0)) {
    return {
      category: 'FAMILY_TRAVEL_REQUIREMENT',
      decision: 'CONTINUE',
      confidence: 0.92,
      reasoning: 'User added or updated family occupancy within ongoing conversation.',
      isSearchAuthorized: false,
    };
  }

  // 14. Follow-Up Constraint (e.g. "What about connecting rooms?", "Which one has a pool?", "Our budget is $450 per night", "We also need a full kitchen")
  if (
    !isExplicitSearch &&
    (/\b(?:what\s+about|do\s+any\s+of\s+them|how\s+about|is\s+there|which\s+(?:one|of\s+(?:these|them))|can\s+you\s+also|also\s+include|make\s+sure\s+it\s+has|budget|nightly|per\s+night|under\s+\$?[0-9]+|less\s+than\s+\$?[0-9]+|max\s+budget)\b/i.test(lower) ||
     /\b(?:connecting\s+rooms?|suite|kitchen|washer|dryer|pool|crib|parking|breakfast|kids\s*club|laundry|bedroom|bedrooms)\b/i.test(lower) ||
     /\$[0-9]+/.test(lower)) &&
    (options.history && options.history.length > 0)
  ) {
    return {
      category: 'FOLLOW_UP',
      decision: 'CONTINUE',
      confidence: 0.90,
      reasoning: 'User added a refinement constraint to the ongoing conversation.',
      isSearchAuthorized: false,
    };
  }

  // 15. Hotel Search (Default travel category when searching or asking for accommodations)
  const hasHistoryDestination = Boolean(
    options.history && options.history.some((m: any) => {
      const text = String(m.text || m.content || '').toLowerCase();
      return /orlando|miami|san diego|tampa|hawaii|cancun|new york|paris|london|dubai|cox'?s\s*bazar/i.test(text) ||
        /(?:অরল্যান্ডো|কক্সবাজার|মায়ামি|স্যান\s*ডিয়েগো)/.test(text);
    })
  );

  const destMentioned = Boolean(
    options.currentIntent?.destination ||
    hasHistoryDestination ||
    /\b(?:in|at|to)\s+[a-z\s,]+/i.test(lower) ||
    /orlando|miami|san diego|tampa|hawaii|cancun|new york|paris|london|dubai|cox'?s\s*bazar/i.test(lower) ||
    /(?:অরল্যান্ডো|কক্সবাজার|মায়ামি|স্যান\s*ডিয়েগো)/.test(rawText)
  );

  const hasTravelCriteria =
    hasOccupancyMention ||
    /\b(?:january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|night|nights|weekend|week|next\s+month|tomorrow)\b/i.test(lower) ||
    /\$[0-9]+|\b(?:budget|dollars?|per\s+night|nightly)\b/i.test(lower) ||
    /\b(?:connecting\s*rooms?|kitchen|pool|laundry|crib|breakfast|parking|kids\s*club|infant\s*care)\b/i.test(lower) ||
    /(?:প্রাপ্তবয়স্ক|বাচ্চা|শিশু|বাজেট|কানেক্টিং|সুইমিং\s*পুল|রান্নাঘর)/.test(rawText);

  if (
    isExplicitSearch ||
    hasSearchKeywords ||
    /\b(?:hotel|resort|villa|suite|stay)\b/i.test(lower) ||
    /(?:হোটেল|রিসোর্ট|যেতে\s*চাই)/.test(rawText) ||
    (destMentioned && hasTravelCriteria) ||
    (Boolean(options.currentIntent?.destination) && (hasTravelCriteria || hasOccupancyMention))
  ) {
    // If user explicitly asked to search or find hotels:
    if (isExplicitSearch) {
      if (!destMentioned) {
        return {
          category: 'HOTEL_SEARCH',
          decision: 'CLARIFY',
          confidence: 0.90,
          reasoning: 'User wants hotel search but destination is unknown. Clarification required.',
          isSearchAuthorized: false,
          requiresClarification: true,
          clarificationPrompt: isBengali
            ? 'আমি আপনার পরিবারের জন্য উপযুক্ত হোটেল খুঁজে দিতে পেরে আনন্দিত হব! আপনি কোন শহর বা গন্তব্যে ভ্রমণের পরিকল্পনা করছেন?'
            : 'I\'d be happy to help you find family-friendly hotels! Which city or destination are you and your family planning to visit?',
        };
      }

      return {
        category: 'HOTEL_SEARCH',
        decision: 'SEARCH',
        confidence: 0.95,
        reasoning: 'Explicitly authorized hotel search with verified destination.',
        isSearchAuthorized: true,
      };
    }

    // Otherwise, user is communicating travel context/requirements without explicit search authorization
    return {
      category: 'HOTEL_SEARCH',
      decision: 'CONTINUE',
      confidence: 0.90,
      reasoning: 'Trip criteria provided. Awaiting explicit user search instruction before querying inventory.',
      isSearchAuthorized: false,
    };
  }

  // Fallback for unclear / conversational intent
  return {
    category: 'CASUAL_CONVERSATION',
    decision: 'ANSWER',
    confidence: 0.70,
    reasoning: 'General conversational input.',
    isSearchAuthorized: false,
  };
}

/**
 * Generates natural responses for non-search decisions
 */
export function generateNonSearchResponse(
  classification: InputClassificationResult,
  userMessage: string,
  options: ClassifierOptions = {}
): string {
  const isBengali = /[\u0980-\u09FF]/.test(userMessage);

  switch (classification.category) {
    case 'EMPTY_OR_MEANINGLESS':
      return isBengali
        ? 'আমি আছি! আমি আপনাকে কীভাবে সাহায্য করতে পারি?'
        : 'I\'m here! What would you like help with?';

    case 'SEXUAL_OR_INAPPROPRIATE':
      return isBengali
        ? 'আমি পারিবারিক ভ্রমণ গবেষণায় সাহায্য করার জন্য তৈরি। আপনি যদি কোনো ভ্রমণের পরিকল্পনা করে থাকেন, তবে আমি সানন্দে সাহায্য করব।'
        : 'I\'m here to help with family travel research. If you\'re planning a trip, I\'d be happy to help.';

    case 'PERSONAL_INFORMATION_REQUEST':
      return isBengali
        ? 'আমি কারো ব্যক্তিগত যোগাযোগের তথ্য দিতে পারি না। আপনার পরবর্তী পারিবারিক ভ্রমণের বিষয়ে আমি কি সাহায্য করতে পারি?'
        : 'I can\'t provide someone\'s private contact information. Is there anything I can help you research for your next family trip?';

    case 'ABUSIVE_OR_HOSTILE':
      return isBengali
        ? 'আমি দুঃখিত যে আমি সঠিকভাবে সাহায্য করতে পারিনি। আপনার পারিবারিক ভ্রমণের জন্য আপনি ঠিক কী খুঁজছেন তা জানালে আমি পুনরায় চেষ্টা করতে পারি।'
        : 'I\'m sorry I wasn\'t able to help effectively. If you\'d like to share what you\'re looking for regarding your family trip, I\'d be happy to try again.';

    case 'GREETING':
      return isBengali
        ? 'হ্যালো! হ্যাপি ট্রাভেলারে আপনাকে স্বাগতম। আমি হ্যাপি, আপনার পারিবারিক ভ্রমণ সহকারী। আপনি এবং আপনার পরিবার পরবর্তী ভ্রমণের জন্য কোথায় যাওয়ার কথা ভাবছেন?'
        : 'Hello! Welcome to HappyTraveler. I\'m Happy, your family travel concierge. Where are you and your family thinking of heading for your next trip?';

    case 'THANK_YOU':
      return isBengali
        ? 'আপনাকে অনেক স্বাগতম! আপনার পরবর্তী পারিবারিক ভ্রমণের যেকোনো প্রয়োজনে আমি সবসময় প্রস্তুত। আপনার ভ্রমণ আনন্দময় হোক! 🌴'
        : 'You\'re very welcome! Let me know if you need any more recommendations or details for your family trip. Have a wonderful family journey! 🌴';

    case 'GENERAL_QUESTION': {
      const lower = userMessage.toLowerCase();
      if (/joke|কৌতুক/i.test(lower)) {
        return isBengali
          ? 'একটি মজার কৌতুক শুনুন! কেন সুটকেস পদোন্নতি পেয়েছিল? কারণ সে সবসময় পুরো দলের বোঝা বহন করত! 😊 আপনার পারিবারিক ভ্রমণের কোনো গন্তব্য খুঁজতে সাহায্য লাগবে কি?'
          : 'Here\'s a quick one! Why did the suitcase get promoted? Because it always carried the team! 😊 Is there a family trip or destination I can help you research today?';
      }
      if (/president\s+of\s+(?:the\s+)?usa|জো\s+বাইডেন/i.test(lower)) {
        return isBengali
          ? 'যুক্তরাষ্ট্রের বর্তমান প্রেসিডেন্ট হলেন জো বাইডেন। আপনার পরিবারের পরবর্তী ভ্রমণের পরিকল্পনায় কোনো সাহায্য লাগলে আমাকে জানান!'
          : 'The President of the United States is Joe Biden. Let me know if there\'s a family vacation destination you\'d like to explore!';
      }
      return isBengali
        ? 'আমি পারিবারিক ভ্রমণের তথ্যের জন্য বিশেষায়িত। আপনি যদি কোনো পারিবারিক রিসোর্ট, হোটেল বা ট্রিপ প্ল্যানিংয়ে সাহায্য চান, আমি সানন্দে প্রস্তুত!'
        : 'I\'m primarily focused on family travel research and recommendations. If you\'d like assistance planning a family vacation or finding kid-friendly stays, feel free to ask!';
    }

    case 'TRAVEL_INFORMATION': {
      const lower = userMessage.toLowerCase();
      if (/weather/i.test(lower)) {
        const destMatch = userMessage.match(/weather\s+in\s+([A-Za-z\s]+)/i);
        const city = destMatch && destMatch[1] ? destMatch[1].trim() : 'your destination';
        return isBengali
          ? `আমাদের ডাটাবেজে এই মুহূর্তে লাইভ আবহাওয়ার তথ্য সংযুক্ত নেই, তবে ${city}-তে সাধারণত চমৎকার আবহাওয়া থাকে। আপনি কি সেখানকার পরিবারবান্ধব হোটেল বা বিনোদনমূলক স্থানগুলো দেখতে চান?`
          : `We don't currently have live weather information integrated into our database, but ${city} generally enjoys warm, sunny tropical weather year-round. Would you like to check out family-friendly beachfront hotels or activities there instead?`;
      }
      if (/stroller/i.test(lower)) {
        return isBengali
          ? 'বেশিরভাগ এয়ারলাইন্স ফ্লাইটের গেটে সম্পূর্ণ ফ্রিতে স্ট্রোলার চেক-ইন করার সুবিধা দেয়। আপনি চাইলে কমপ্যাক্ট ফোল্ডিং স্ট্রোলার কেবিন ব্যাগেজ হিসেবেও বহন করতে পারেন।'
          : 'Most major airlines allow families to gate-check a stroller for free right at the aircraft door. For seamless travel, compact umbrella strollers that fold into overhead bin dimensions are ideal. Would you like resort recommendations with stroller-friendly paths?';
      }
      return isBengali
        ? 'আপনার পারিবারিক ভ্রমণের প্রস্তুতি ও সুবিধার বিষয়ে যেকোনো পরামর্শ দিতে আমি প্রস্তুত। আপনি নির্দিষ্ট কোনো গন্তব্য সম্পর্কে জানতে চান?'
        : 'I\'m happy to assist with family travel logistics and packing tips! What destination or activities are you preparing for?';
    }

    case 'DESTINATION_DISCOVERY':
      return isBengali
        ? 'ছোট বাচ্চাদের সাথে ভ্রমণের জন্য বেশ কয়েকটি চমৎকার গন্তব্য রয়েছে: যেমন অরল্যান্ডো (থিম পার্ক ও রিসোর্ট পুল), সান দিয়েগো (সুন্দর সৈকত ও বিশ্বখ্যাত চিড়িয়াখানা), এবং হাওয়াই (শান্ত সৈকত ও প্রকৃতি)। আপনি কি এদের কোনো একটি বিস্তারিত দেখতে চান?'
        : 'There are fantastic family destinations tailored for young children! Orlando is unmatched for magical theme parks and resort pools, San Diego offers calm beaches and world-class zoos, and Hawaii provides gentle waters and scenic relaxation. Which of these appeals most to your family?';

    case 'HOTEL_INFORMATION': {
      const topHotel = options.lastHotels?.[0];
      if (topHotel) {
        if (/infant\s*care/i.test(userMessage)) {
          const infantInfo = topHotel.infant_care_status || 'Not available in our database.';
          return isBengali
            ? `${topHotel.name} এর ক্ষেত্রে আমাদের ডাটাবেজে শিশু যত্নের তথ্য: ${infantInfo}`
            : `Regarding infant care at ${topHotel.name}, our verified database records show: ${infantInfo}. All infant facilities are subject to property availability and advance notice.`;
        }
        if (/pool/i.test(userMessage)) {
          const poolInfo = topHotel.pool_features || 'Not available in our database.';
          return isBengali
            ? `${topHotel.name} এর পুলের তথ্য: ${poolInfo}`
            : `Pool features at ${topHotel.name}: ${poolInfo}.`;
        }
      }
      return isBengali
        ? 'হোটেলের নির্দিষ্ট সুবিধা ও নীতি সম্পর্কে জানতে চাইলে আমি সাহায্য করতে পারি। আপনি কোন হোটেল বা গন্তব্য সম্পর্কে জানতে চান?'
        : 'I can provide verified database details on hotel amenities, baby gear, and family policies. Which hotel or feature would you like to check?';
    }

    case 'CONTEXT_CORRECTION':
      if (classification.isDestinationCleared) {
        return isBengali
          ? 'আমি আপনার সার্চ থেকে পূর্বের গন্তব্য মুছে ফেলেছি। আপনি এবং আপনার পরিবার এখন কোন গন্তব্যে ভ্রমণের পরিকল্পনা করতে চান?'
          : 'I\'ve cleared the previous destination from your search context. Which city or destination would you and your family like to explore instead?';
      }
      return isBengali
        ? 'আপনার গন্তব্য পরিবর্তন আপডেট করা হয়েছে।'
        : 'Your destination update has been noted.';

    case 'REQUIREMENT_RECALL':
      return isBengali
        ? 'আপনার বর্তমান ভ্রমণের সংগৃহীত তথ্যাবলি সংরক্ষিত রয়েছে।'
        : 'Here is a summary of your confirmed travel requirements.';

    default:
      return classification.clarificationPrompt || (isBengali
        ? 'আমি কীভাবে আপনার পারিবারিক ভ্রমণে সাহায্য করতে পারি?'
        : 'How can I assist your family with travel planning today?');
  }
}
