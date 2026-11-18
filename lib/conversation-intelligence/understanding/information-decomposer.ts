/**
 * HappyTraveler — Phase 2: Understanding & Context Layer
 * Module 02: Information Decomposer
 *
 * Decomposes complex multi-clause messages into distinct communicative acts:
 * facts, questions, requirements, preferences, corrections, rejections, and references.
 */

import { DecomposedInformation, RequirementClassification } from '../types';

export function decomposeUserMessage(userMessage: string): DecomposedInformation {
  const raw = (userMessage || '').trim();
  const lower = raw.toLowerCase();

  const facts: string[] = [];
  const questions: string[] = [];
  const requirements: Array<{ field: string; rawText: string; classification: RequirementClassification }> = [];
  const preferences: string[] = [];
  const corrections: Array<{ field: string; previousValue?: any; newValue: any; reason?: string }> = [];
  const rejections: string[] = [];
  const references: string[] = [];

  // Split into sentence-like clauses
  const clauses = raw
    .split(/(?<=[.!?])\s+|\s*,\s*(?=(?:we|there|actually|our|and|a pool|kitchen|parking))\s*/i)
    .map(c => c.trim())
    .filter(Boolean);

  for (const clause of clauses) {
    const cLower = clause.toLowerCase();

    // 1. Questions
    if (clause.endsWith('?') || /^(?:does|is|can|do|what|how|where|which|are|will)\b/i.test(cLower)) {
      questions.push(clause);
      continue;
    }

    // 2. Corrections
    if (/\b(?:actually|instead|change|make\s+it|scratch\s+that|correction|rather)\b/i.test(cLower)) {
      if (/miami|orlando|san diego|tampa|hawaii|cancun|honolulu/i.test(cLower)) {
        const destMatch = cLower.match(/\b(miami|orlando|san diego|tampa|hawaii|cancun|honolulu)\b/i);
        corrections.push({
          field: 'destination',
          newValue: destMatch ? destMatch[1] : clause,
          reason: clause,
        });
      } else if (/\$[0-9]+|[0-9]+\s*(?:dollars?|bucks?)/i.test(cLower)) {
        const bMatch = cLower.match(/\$?([0-9,]+)/);
        corrections.push({
          field: 'budget',
          newValue: bMatch ? Number(bMatch[1].replace(/,/g, '')) : clause,
          reason: clause,
        });
      } else {
        corrections.push({
          field: 'general',
          newValue: clause,
          reason: clause,
        });
      }
      continue;
    }

    // 3. Rejections
    if (/\b(?:no|don'?t\s+want|exclude|without|not\s+interested|skip|never)\b/i.test(cLower)) {
      rejections.push(clause);
      continue;
    }

    // 4. References to previous messages / recommendations
    if (/\b(?:that|this|the\s+(?:first|second|third|last)|option\s+[123]|those)\s+(?:sounds?|looks?|one|hotel)\b/i.test(cLower)) {
      references.push(clause);
      continue;
    }

    // 5. Requirements & Preferences
    const isMustHave = /\b(?:need|must\s+have|required|vital|mandatory|essential|only|have\s+to\s+have|definitely|absolutely)\b/i.test(cLower);
    const isPreferred = /\b(?:would\s+be\s+nice|preferred|prefer|if\s+possible|bonus|ideally|optional|like\s+to\s+have)\b/i.test(cLower);

    // Kitchen
    if (/\b(?:kitchen|kitchenette|cook|stove|oven)\b/i.test(cLower)) {
      const classification: RequirementClassification = isMustHave ? 'MUST_HAVE' : isPreferred ? 'PREFERRED' : 'MUST_HAVE';
      requirements.push({ field: 'kitchen', rawText: clause, classification });
      if (isPreferred) preferences.push(clause);
      continue;
    }

    // Parking
    if (/\b(?:parking|park\s+our\s+car|garage)\b/i.test(cLower)) {
      const classification: RequirementClassification = isMustHave ? 'MUST_HAVE' : isPreferred ? 'PREFERRED' : 'MUST_HAVE';
      requirements.push({ field: 'free_parking', rawText: clause, classification });
      if (isPreferred) preferences.push(clause);
      continue;
    }

    // Laundry
    if (/\b(?:laundry|washer|dryer|washing\s+machine)\b/i.test(cLower)) {
      const classification: RequirementClassification = isMustHave ? 'MUST_HAVE' : isPreferred ? 'PREFERRED' : 'MUST_HAVE';
      requirements.push({ field: 'laundry', rawText: clause, classification });
      if (isPreferred) preferences.push(clause);
      continue;
    }

    // Pool
    if (/\b(?:pool|swimming|water\s*park)\b/i.test(cLower)) {
      const classification: RequirementClassification = isMustHave ? 'MUST_HAVE' : isPreferred ? 'PREFERRED' : 'PREFERRED';
      requirements.push({ field: 'swimming_pool', rawText: clause, classification });
      if (isPreferred) preferences.push(clause);
      continue;
    }

    // Connecting Rooms
    if (/\b(?:connecting\s*rooms?|adjoining\s*rooms?)\b/i.test(cLower)) {
      const classification: RequirementClassification = isMustHave ? 'MUST_HAVE' : isPreferred ? 'PREFERRED' : 'MUST_HAVE';
      requirements.push({ field: 'connecting_rooms', rawText: clause, classification });
      if (isPreferred) preferences.push(clause);
      continue;
    }

    // 6. Facts (Travelers, Dates, Destinations)
    if (
      /\b(?:adults?|kids?|children|infants?|baby|babies|family\s+of)\b/i.test(cLower) ||
      /\b(?:december|january|february|march|april|may|june|july|august|september|october|november|dec|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov)\b/i.test(cLower) ||
      /\b(?:orlando|miami|san diego|tampa|hawaii|cancun|honolulu|new york)\b/i.test(cLower) ||
      /\b(?:budget|dollars?|\$)\b/i.test(cLower)
    ) {
      facts.push(clause);
    } else {
      facts.push(clause);
    }
  }

  return {
    facts,
    questions,
    requirements,
    preferences,
    corrections,
    rejections,
    references,
  };
}
