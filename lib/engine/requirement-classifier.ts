import {
  RequirementPriority,
  RequirementCertainty,
  RequirementMetadataItem,
} from './types';

export interface PriorityClassificationResult {
  priority: RequirementPriority;
  certainty: RequirementCertainty;
  reason: string;
  matchedKeywords: string[];
}

/**
 * Classifies the priority and certainty of a requirement based on linguistic context.
 * Strictly prevents LLM inference from silently elevating a preference to a mandatory constraint.
 */
export function classifyRequirementPriority(
  text: string,
  facilityPattern: RegExp,
  options: {
    isUserExplicit?: boolean;
    isInferredFromProfile?: boolean;
    isNegated?: boolean;
  } = {}
): PriorityClassificationResult {
  const lower = text.toLowerCase();
  const match = lower.match(facilityPattern);

  if (!match || match.index === undefined) {
    if (options.isInferredFromProfile) {
      return {
        priority: 'PREFERRED',
        certainty: 'INFERRED',
        reason: 'Inferred from user family profile context.',
        matchedKeywords: [],
      };
    }
    return {
      priority: 'NOT_SPECIFIED',
      certainty: 'UNKNOWN',
      reason: 'Not mentioned in text.',
      matchedKeywords: [],
    };
  }

  // Extract window around the facility mention (-70 to +70 chars)
  const start = Math.max(0, match.index - 70);
  const end = Math.min(lower.length, match.index + match[0].length + 70);
  const windowText = lower.slice(start, end);

  // 1. Check for explicit negation / removal ("don't need", "no longer need", "no longer strictly require", "ignore", "don't care")
  const negationPattern = /\b(?:no\s+longer\s+(?:strictly\s+)?(?:need|require)|don'?t\s+(?:strictly\s+)?(?:need|require)|don'?t\s+care\s+about|not\s+(?:strictly\s+)?(?:needed|required)|remove|without|skip|no\s+need\s+for)\b|(?:দরকার\s+নেই|প্রয়োজন\s+নেই|জরूरत\s+नहीं)/iu;
  if (options.isNegated || negationPattern.test(windowText)) {
    return {
      priority: 'OPTIONAL',
      certainty: 'CONFIRMED',
      reason: 'Explicitly negated or removed by user.',
      matchedKeywords: ['negated'],
    };
  }

  // 2. Check for explicit Mandatory keywords
  const mandatoryPattern = /\b(?:must(?:\s+have)?|strictly|required|mandatory|dealbreaker|need\s+to\s+have|have\s+to\s+have|essential|only|guaranteed|non[- ]negotiable)\b|(?:অবশ্যই|দরকার|বাধ্যতামূলক|अनिवार्य|जरूरी|आवश्यक)/iu;
  const mandMatch = windowText.match(mandatoryPattern);

  // 3. Check for Preference keywords
  const preferencePattern = /\b(?:ideally|preferably|prefer|preference|would\s+be\s+nice|nice\s+to\s+have|if\s+possible|bonus\s+if|would\s+love|great\s+to\s+have|optional|if\s+available|open\s+to|flexible\s+on)\b|(?:পছন্দ|হলে\s+ভালো\s+হয়|हो\s+तो\s+अच्छा)/iu;
  const prefMatch = windowText.match(preferencePattern);

  if (mandMatch && (!prefMatch || mandMatch.index! < prefMatch.index!)) {
    return {
      priority: 'MANDATORY',
      certainty: 'CONFIRMED',
      reason: `Explicit mandatory phrasing detected: "${mandMatch[1]}"`,
      matchedKeywords: [mandMatch[1]],
    };
  }

  if (prefMatch) {
    return {
      priority: 'PREFERRED',
      certainty: 'CONFIRMED',
      reason: `Explicit preference phrasing detected: "${prefMatch[1]}"`,
      matchedKeywords: [prefMatch[1]],
    };
  }

  // If mentioned with standard need/want verbs e.g. "we need a kitchen", "we want a pool"
  if (/\b(?:need|want|require|looking\s+for|must|চাইতেছি|খুঁজছি)\b/i.test(windowText)) {
    // If user says "we need a full kitchen" without soft qualifiers, it is a confirmed requirement
    return {
      priority: 'MANDATORY',
      certainty: 'CONFIRMED',
      reason: 'Standard direct requirement statement without hedging.',
      matchedKeywords: ['direct_statement'],
    };
  }

  // Fallback if mentioned casually:
  return {
    priority: 'PREFERRED',
    certainty: 'CONFIRMED',
    reason: 'Mentioned without explicit mandatory or preference qualifier.',
    matchedKeywords: [match[0]],
  };
}

/**
 * Creates a unique structured RequirementMetadataItem.
 */
export function buildRequirementItem(
  attributeKey: string,
  value: any,
  dataType: RequirementMetadataItem['dataType'],
  priority: RequirementPriority,
  certainty: RequirementCertainty,
  sourceMessageReference?: string,
  sourceContext?: string
): RequirementMetadataItem {
  const timestamp = new Date().toISOString();
  const requirementId = `REQ-${attributeKey.toUpperCase()}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

  return {
    requirementId,
    attributeKey,
    value,
    dataType,
    priority,
    certainty,
    sourceMessageReference,
    sourceContext,
    extractionTimestamp: timestamp,
    lastUpdatedTimestamp: timestamp,
  };
}
