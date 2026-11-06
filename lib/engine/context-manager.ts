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
  history: ChatHistoryMessage[] = []
): ParsedTripIntent {
  if (history.length === 0) {
    return newIntent;
  }

  const merged: ParsedTripIntent = {
    ...newIntent,
    kidsAges: [...(newIntent.kidsAges || [])],
    keyAmenities: [...(newIntent.keyAmenities || [])],
  };

  // Traverse history from most recent to oldest
  for (let i = history.length - 1; i >= 0; i--) {
    const msg = history[i] || {};
    const rawText = String(msg.text || (msg as any).content || '').trim();
    const text = rawText.toLowerCase();

    // 1. Preserve Destination if not present in new turn
    if (!merged.destination) {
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

    // 3. Preserve Infant Care requirement (strictly babies, not general kids)
    if (!merged.requiresInfantCare) {
      if (/infant|baby|nanny|babysit|nursery|daycare|crib|stroller|নবজাতক|শিশু|বেবিসিটিং|ন্যানি|কোলের\s*বাচ্চা/i.test(text)) {
        merged.requiresInfantCare = true;
      }
    }

    // 4. Preserve Connecting Rooms requirement
    if (!merged.requiresConnectingRooms) {
      if (/connecting|adjoining|2\s*bedroom|two\s*bedroom|interconnected|family\s*suite|side-by-side|কানেক্টিং/i.test(text)) {
        merged.requiresConnectingRooms = true;
      }
    }

    // 5. Preserve Kids Ages if not specified in new turn
    if (merged.kidsAges.length === 0) {
      const extractedAges: number[] = [];
      const ageMatches = text.match(/\b([0-9]{1,2})\s*(?:year|yr|old|yo|মাস|বছর)/gi);
      if (ageMatches) {
        ageMatches.forEach(m => {
          const n = parseInt(m, 10);
          if (!isNaN(n) && n >= 0 && n <= 18 && !extractedAges.includes(n)) extractedAges.push(n);
        });
      }

      // Check "aged 9 and 12" or "ages 4, 8" or "kids are 3, 7, 11"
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

      // Bengali age prefix: "বয়স ৫ ও ৯"
      const bAgeMatch = text.match(/(?:বয়স|বয়েস)\s*([0-9]{1,2})(?:\s*(?:and|&|,|ও|এবং)\s*([0-9]{1,2}))?/i);
      if (bAgeMatch) {
        if (bAgeMatch[1]) {
          const a1 = parseInt(bAgeMatch[1], 10);
          if (!isNaN(a1) && !extractedAges.includes(a1)) extractedAges.push(a1);
        }
        if (bAgeMatch[2]) {
          const a2 = parseInt(bAgeMatch[2], 10);
          if (!isNaN(a2) && !extractedAges.includes(a2)) extractedAges.push(a2);
        }
      }

      if (extractedAges.length > 0) {
        merged.kidsAges = extractedAges;
      }
    }

    // 6. Preserve Preferred Category
    if (!merged.preferredCategory) {
      if (text.includes('resort') || text.includes('রিসোর্ট')) merged.preferredCategory = 'Resort';
      else if (text.includes('villa') || text.includes('ভিল্লা')) merged.preferredCategory = 'Villa';
      else if (text.includes('hotel') || text.includes('হোটেল')) merged.preferredCategory = 'Hotel';
      else if (text.includes('boutique')) merged.preferredCategory = 'Boutique';
    }

    // 7. Accumulate Key Amenities (e.g. pool, water park)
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

  // If any child is infant age (<= 2), enforce infant care requirement
  if (merged.kidsAges.some(age => age <= 2)) {
    merged.requiresInfantCare = true;
  }

  return merged;
}
