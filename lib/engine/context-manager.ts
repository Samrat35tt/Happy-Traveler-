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

const KNOWN_DESTINATION_MAP: Record<string, string> = {
  'orlando': 'Orlando, FL',
  'অরল্যান্ডো': 'Orlando, FL',
  'miami': 'Miami, FL',
  'মায়ামি': 'Miami, FL',
  'মায়ামি': 'Miami, FL',
  'tampa': 'Tampa, FL',
  'ট্যাম্পা': 'Tampa, FL',
  'new york': 'New York, NY',
  'নিউ ইয়র্ক': 'New York, NY',
  'নিউইয়র্ক': 'New York, NY',
  'hawaii': 'Hawaii',
  'হাওয়াই': 'Hawaii',
  'হাওয়াই': 'Hawaii',
  'cancun': 'Cancun, Mexico',
  'কানকুন': 'Cancun, Mexico',
  'ক্যানকুন': 'Cancun, Mexico',
  'paris': 'Paris, France',
  'প্যারিস': 'Paris, France',
  'london': 'London, UK',
  'লন্ডন': 'London, UK',
  'anaheim': 'Anaheim, CA',
  'অ্যানাহেইম': 'Anaheim, CA',
  'san diego': 'San Diego, CA',
  'সান দিয়েগো': 'San Diego, CA',
  'san francisco': 'San Francisco, CA',
  'cox\'s bazar': 'Cox\'s Bazar',
  'কক্সবাজার': 'Cox\'s Bazar',
  'maldives': 'Maldives',
  'মালদ্বীপ': 'Maldives',
  'dubai': 'Dubai, UAE',
  'দুবাই': 'Dubai, UAE',
  'bali': 'Bali, Indonesia',
  'বালি': 'Bali, Indonesia',
};

const STOP_WORDS = new Set(['a resort', 'resort', 'a hotel', 'hotel', 'villa', 'vacation', 'family resort', 'trip', 'place', 'room', 'stay']);

export function mergeConversationalContext(
  newIntent: ParsedTripIntent,
  history: ChatHistoryMessage[] = [],
  userMessage?: string
): ParsedTripIntent {
  if (history.length === 0) {
    return newIntent;
  }

  const merged: ParsedTripIntent = {
    ...newIntent,
    kidsAges: [...(newIntent.kidsAges || [])],
    keyAmenities: [...(newIntent.keyAmenities || [])],
    mandatoryRequirements: [...(newIntent.mandatoryRequirements || [])],
  };

  // Check if destination was explicitly cleared in current intent/message
  const textToCheck = ((userMessage || '') + ' ' + (newIntent.summaryOfIntent || '')).toLowerCase();
  const isDestReset = /\b(?:forget|clear|remove|drop|reset|delete)\s+(?:the\s+)?(?:previous\s+)?destination\b/i.test(textToCheck) ||
                      /\b(?:forget|clear)\s+(?:where\s+we\s+are\s+going|the\s+city)\b/i.test(textToCheck) ||
                      /(?:আগের\s+গন্তব্য\s+ভুলে\s+যাও|গন্তব্য\s+বাতিল\s+কর)/i.test(textToCheck);

  if (isDestReset) {
    merged.destination = null;
  }

  // Traverse history from most recent to oldest
  for (let i = history.length - 1; i >= 0; i--) {
    const msg = history[i] || {};
    const rawText = String(msg.text || (msg as any).content || '').trim();
    const text = rawText.toLowerCase();

    // 1. Preserve Destination if not present in new turn and not explicitly reset
    if (!merged.destination && !isDestReset) {
      for (const [key, dest] of Object.entries(KNOWN_DESTINATION_MAP)) {
        if (text.includes(key)) {
          merged.destination = dest;
          break;
        }
      }

      // Bengali SOV check in history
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

    // 2. Preserve Budget if not specified in new turn
    if (!merged.maxBudgetPerNight) {
      const budgetMatch = text.match(/(?:under|below|budget|max|less than|\$)\s*\$?([0-9]+)/i);
      if (budgetMatch && budgetMatch[1]) {
        const parsedBudget = parseInt(budgetMatch[1], 10);
        if (!isNaN(parsedBudget) && parsedBudget > 50) {
          merged.maxBudgetPerNight = parsedBudget;
        }
      }
    }

    // 3. Preserve Family Occupancy (Adults, Children, Infants, Total Guests)
    if (!merged.adultsCount) {
      const aMatch = text.match(/\b([0-9]{1,2}|one|two|three|four|five|six)\s*adults?\b/i);
      if (aMatch && aMatch[1]) {
        const words: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };
        merged.adultsCount = words[aMatch[1].toLowerCase()] || parseInt(aMatch[1], 10);
      }
    }

    if (!merged.childrenCount) {
      const cMatch = text.match(/\b([0-9]{1,2}|one|two|three|four|five|six)\s*(?:kids?|children)\b/i);
      if (cMatch && cMatch[1]) {
        const words: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };
        merged.childrenCount = words[cMatch[1].toLowerCase()] || parseInt(cMatch[1], 10);
      }
    }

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

    // 4. Preserve Infant Care & Babysitting Requirements
    if (!merged.requiresInfantCare) {
      if (/infant|baby|nanny|babysit|nursery|daycare|crib|stroller|নবজাতক|শিশু|বেবিসিটিং|ন্যানি|কোলের\s*বাচ্চা/i.test(text)) {
        merged.requiresInfantCare = true;
      }
    }
    if (!merged.requiresCrib && /crib|pack\s*['’n\s-]*play|pack-and-play|pack\s*and\s*play|bassinet/i.test(text)) {
      merged.requiresCrib = true;
    }
    if (!merged.requiresBabysitting && /babysitt|babysit|বেবিসিটিং/i.test(text)) {
      merged.requiresBabysitting = true;
    }
    if (!merged.requiresInfantCareOrBabysitting && (/infant\s*care\s*or\s*babysitt|babysitt\s*or\s*infant\s*care/i.test(text) || (merged.requiresInfantCare && merged.requiresBabysitting))) {
      merged.requiresInfantCareOrBabysitting = true;
    }

    // 5. Preserve Accessibility Requirements
    if (!merged.requiresElevator && /elevator|lift\s*access|lift\b/i.test(text)) {
      merged.requiresElevator = true;
    }
    if (!merged.requiresStepFreeAccess && /step-free|step\s*free|wheelchair\s*accessible\s*public|ramp\s*access/i.test(text)) {
      merged.requiresStepFreeAccess = true;
    }
    if (!merged.requiresAccessibleRoom && /accessible\s*(?:family\s*)?room|accessible\s*suite|roll-in\s*shower/i.test(text)) {
      merged.requiresAccessibleRoom = true;
    }

    // 6. Preserve Connecting Rooms requirement
    if (!merged.requiresConnectingRooms) {
      if (/connecting|adjoining|2\s*bedroom|two\s*bedroom|interconnected|family\s*suite|side-by-side|কানেক্টিং/i.test(text)) {
        merged.requiresConnectingRooms = true;
      }
    }

    // 7. Preserve Kitchen & Laundry
    if (!merged.requiresKitchen && /kitchen|kitchenette|in-room\s*cooking/i.test(text)) {
      merged.requiresKitchen = true;
      merged.requiresKitchenetteOrFull = true;
    }
    if (!merged.requiresFullKitchenOnly && /full\s*kitchen\s*only|strictly\s*full\s*kitchen/i.test(text)) {
      merged.requiresFullKitchenOnly = true;
    }
    if (!merged.requiresLaundry && /laundry|washer|dryer|washing\s*machine/i.test(text)) {
      merged.requiresLaundry = true;
    }
    if (!merged.requiresInSuiteLaundry && /in-suite\s*(?:washer|laundry)|in-unit\s*washer/i.test(text)) {
      merged.requiresInSuiteLaundry = true;
    }

    // 8. Preserve Kids Ages if not specified in new turn
    if (merged.kidsAges.length === 0) {
      const extractedAges: number[] = [];
      const ageMatches = text.match(/\b([0-9]{1,2})\s*(?:year|yr|old|yo|মাস|বছর)/gi);
      if (ageMatches) {
        ageMatches.forEach(m => {
          const n = parseInt(m, 10);
          if (!isNaN(n) && n >= 0 && n <= 18 && !extractedAges.includes(n)) extractedAges.push(n);
        });
      }

      const multiAgeMatch = text.match(/(?:ages?|aged|kids?|children)\s*(?:of|are|:)?\s*([0-9]{1,2})(?:\s*(?:and|&|,|ও|এবং)\s*([0-9]{1,2}))?(?:\s*(?:and|&|,|ও|এবং)\s*([0-9]{1,2}))?/i);
      if (multiAgeMatch) {
        for (let j = 1; j <= 3; j++) {
          if (multiAgeMatch[j]) {
            const a = parseInt(multiAgeMatch[j], 10);
            if (!isNaN(a) && a >= 0 && a <= 18 && !extractedAges.includes(a)) {
              extractedAges.push(a);
            }
          }
        }
      }

      if (extractedAges.length > 0) {
        merged.kidsAges = extractedAges;
      }
    }

    // 9. Preserve Preferred Category
    if (!merged.preferredCategory) {
      if (text.includes('resort') || text.includes('রিসোর্ট')) merged.preferredCategory = 'Resort';
      else if (text.includes('villa') || text.includes('ভিল্লা')) merged.preferredCategory = 'Villa';
      else if (text.includes('hotel') || text.includes('হোটেল')) merged.preferredCategory = 'Hotel';
      else if (text.includes('boutique')) merged.preferredCategory = 'Boutique';
    }

    // 10. Accumulate Key Amenities
    const amenityCheckers: [RegExp, string][] = [
      [/pool|সুইমিং\s*পুল/i, 'Pool'],
      [/water\s*park|পানি\s*পার্ক/i, 'Water Park'],
      [/beach|সৈকত/i, 'Beach'],
      [/breakfast|নাস্তা/i, 'Breakfast'],
      [/shuttle|শাটল/i, 'Shuttle'],
      [/kitchen|রান্নাঘর/i, 'Kitchen'],
    ];

    for (const [re, name] of amenityCheckers) {
      if (re.test(text) && !merged.keyAmenities.includes(name)) {
        merged.keyAmenities.push(name);
      }
    }
  }

  // If any child is infant age (<= 2) or infant count > 0, enforce infant care requirement
  if ((merged.infantsCount && merged.infantsCount > 0) || merged.kidsAges.some(age => age <= 2)) {
    merged.requiresInfantCare = true;
  }

  // Re-sync mandatory requirements list
  const mandatories = new Set(merged.mandatoryRequirements || []);
  if (merged.minRoomCapacity && merged.minRoomCapacity > 0) mandatories.add('occupancy');
  if (merged.requiresCrib) mandatories.add('crib');
  if (merged.requiresInfantCareOrBabysitting) mandatories.add('infant_care_or_babysitting');
  else {
    if (merged.requiresInfantCare) mandatories.add('infant_care');
    if (merged.requiresBabysitting) mandatories.add('babysitting');
  }
  if (merged.requiresElevator) mandatories.add('elevator');
  if (merged.requiresStepFreeAccess) mandatories.add('step_free');
  if (merged.requiresAccessibleRoom) mandatories.add('accessible_room');
  if (merged.requiresFullKitchenOnly) mandatories.add('full_kitchen');
  else if (merged.requiresKitchen) mandatories.add('kitchen');
  if (merged.requiresInSuiteLaundry) mandatories.add('in_suite_laundry');
  else if (merged.requiresLaundry) mandatories.add('laundry');

  merged.mandatoryRequirements = Array.from(mandatories);

  return merged;
}
