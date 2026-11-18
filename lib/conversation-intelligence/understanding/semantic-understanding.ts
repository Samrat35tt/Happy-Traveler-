/**
 * HappyTraveler — Phase 2: Understanding & Context Layer
 * Module 01: Semantic Understanding Engine
 *
 * Translates conversational language, informal phrasing, spelling variants,
 * and contextual expressions into clean semantic signals without guessing or hallucinating facts.
 */

export interface SemanticUnderstandingResult {
  detectedLanguage: string; // 'en', 'bn', 'es', etc.
  isBengali: boolean;
  normalizedText: string;
  inferredConcepts: Array<{
    concept: string;
    description: string;
    confidence: number;
  }>;
  spellingCorrections: Record<string, string>;
  sentiment: 'positive' | 'neutral' | 'frustrated' | 'demanding';
  temporalExpressions: string[];
}

const COMMON_CITY_TYPOS: Record<string, string> = {
  orlandoo: 'Orlando',
  orlnado: 'Orlando',
  orland: 'Orlando',
  orlando: 'Orlando',
  miamy: 'Miami',
  maimi: 'Miami',
  miami: 'Miami',
  'san deigo': 'San Diego',
  sandiego: 'San Diego',
  'san diego': 'San Diego',
  honololu: 'Honolulu',
  honolulu: 'Honolulu',
  tampa: 'Tampa',
  cancun: 'Cancun',
  'new york': 'New York',
  'cox bazar': "Cox's Bazar",
  'coxs bazar': "Cox's Bazar",
  'কক্সবাজার': "Cox's Bazar",
  'অরল্যান্ডো': 'Orlando',
  'মায়ামি': 'Miami',
  'স্যান ডিয়েগো': 'San Diego',
};

export function analyzeSemanticUnderstanding(
  userMessage: string,
  _conversationHistory: Array<{ role: string; content: string }> = []
): SemanticUnderstandingResult {
  const raw = (userMessage || '').trim();
  const lower = raw.toLowerCase();
  const isBengali = /[\u0980-\u09FF]/.test(raw);

  const spellingCorrections: Record<string, string> = {};
  for (const [typo, clean] of Object.entries(COMMON_CITY_TYPOS)) {
    const regex = new RegExp(`\\b${typo}\\b`, 'i');
    if (regex.test(lower)) {
      spellingCorrections[typo] = clean;
    }
  }

  const inferredConcepts: Array<{ concept: string; description: string; confidence: number }> = [];

  // 1. Family / Kids Sensitivity
  if (
    /somewhere\s+nice\s+for\s+(?:the\s+)?kids|kid[- ]friendly|child[- ]friendly|fun\s+for\s+children|বাচ্চাদের\s+জন্য/i.test(lower)
  ) {
    inferredConcepts.push({
      concept: 'FAMILY_FRIENDLY_ORIENTATION',
      description: 'Customer strongly desires child-friendly environment and amenities.',
      confidence: 0.95,
    });
  }

  // 2. Budget Sensitivity
  if (
    /not\s+too\s+expensive|budget[- ]friendly|affordable|cheap|economic|cost[- ]effective|অল্প\s+খরচে|কম\s+বাজেট/i.test(lower) &&
    !/\$[0-9]+|[0-9]+\s*(?:dollars?|bucks?)/i.test(lower)
  ) {
    inferredConcepts.push({
      concept: 'BUDGET_SENSITIVITY',
      description: 'Customer indicates budget sensitivity, but exact monetary ceiling is unstated.',
      confidence: 0.90,
    });
  }

  // 3. Cooking / Kitchen need
  if (
    /need\s+to\s+cook|want\s+to\s+make\s+(?:our\s+own\s+)?food|cooking\s+facilities|রান্না\s+করার/i.test(lower)
  ) {
    inferredConcepts.push({
      concept: 'COOKING_FACILITY_NEED',
      description: 'Cooking facility needed; specific kitchen tier (full kitchen vs kitchenette) requires validation.',
      confidence: 0.92,
    });
  }

  // 4. Temporal expressions
  const temporalExpressions: string[] = [];
  const dateRangeMatches = raw.match(
    /\b(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+\d{1,2}(?:\s*(?:to|-|–|through)\s*(?:(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+)?\d{1,2})?\b/gi
  );
  if (dateRangeMatches) {
    temporalExpressions.push(...dateRangeMatches);
  }

  const durationMatch = raw.match(/\b([0-9]+)\s*(?:nights?|days?|weeks?)\b/i);
  if (durationMatch) {
    temporalExpressions.push(durationMatch[0]);
  }

  // 5. Sentiment
  let sentiment: 'positive' | 'neutral' | 'frustrated' | 'demanding' = 'neutral';
  if (/please|thank|great|wonderful|excited|sounds\s+good|love|ধন্যবাদ|ভালো/i.test(lower)) {
    sentiment = 'positive';
  } else if (/terrible|awful|frustrated|wrong|incorrect|not\s+what\s+i\s+asked/i.test(lower)) {
    sentiment = 'frustrated';
  } else if (/must|absolutely|strictly|demand|only/i.test(lower)) {
    sentiment = 'demanding';
  }

  return {
    detectedLanguage: isBengali ? 'bn' : 'en',
    isBengali,
    normalizedText: raw,
    inferredConcepts,
    spellingCorrections,
    sentiment,
    temporalExpressions,
  };
}
