import { ParsedTripIntent, ChatHistoryMessage, RecommendedHotel } from './types';

/**
 * Enterprise Conversational Context Manager
 * Merges progressive multi-turn user constraints across conversational dialogue.
 * E.g., Turn 1 specifies destination & kids ages. Turn 2 narrows down price. Turn 3 asks for comparison.
 */

export interface ConversationContextState {
  currentIntent: ParsedTripIntent;
  lastRecommendedHotels: RecommendedHotel[];
  turnCount: number;
}

export function mergeConversationalContext(
  newIntent: ParsedTripIntent,
  history: ChatHistoryMessage[] = []
): ParsedTripIntent {
  if (history.length === 0) {
    return newIntent;
  }

  const merged: ParsedTripIntent = { ...newIntent };

  // Look through history from newest to oldest to preserve context
  for (let i = history.length - 1; i >= 0; i--) {
    const msg = history[i];
    const text = msg.text.toLowerCase();

    // Preserve destination if not explicitly overridden in latest turn
    if (!merged.destination) {
      if (text.includes('orlando')) merged.destination = 'Orlando, FL';
      else if (text.includes('miami')) merged.destination = 'Miami, FL';
      else if (text.includes('tampa')) merged.destination = 'Tampa, FL';
    }

    // Preserve infant care requirement if previously stated
    if (!merged.requiresInfantCare && (text.includes('infant') || text.includes('baby') || text.includes('nanny'))) {
      merged.requiresInfantCare = true;
    }

    // Preserve connecting rooms requirement
    if (!merged.requiresConnectingRooms && (text.includes('connecting') || text.includes('adjoining'))) {
      merged.requiresConnectingRooms = true;
    }

    // Preserve kids ages if not mentioned in latest turn
    if ((!merged.kidsAges || merged.kidsAges.length === 0)) {
      const ageMatches = text.match(/\b([0-9]{1,2})\s*(?:year|yr|old)/gi);
      if (ageMatches) {
        merged.kidsAges = ageMatches.map(m => parseInt(m)).filter(n => !isNaN(n));
      }
    }
  }

  return merged;
}
