import OpenAI from 'openai';
import { ParsedTripIntent, UserFamilyContext } from './types';

const apiKey = process.env.OPENAI_API_KEY;

export const openaiClient = apiKey
  ? new OpenAI({ apiKey })
  : null;

// Helper: Convert Bengali numerals (০-৯) to Western digits (0-9)
function normalizeBengaliNumerals(text: string): string {
  const bengaliDigits = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
  let normalized = text;
  bengaliDigits.forEach((digit, i) => {
    normalized = normalized.replace(new RegExp(digit, 'g'), String(i));
  });
  return normalized;
}

const DESTINATION_SYNONYMS: Record<string, string> = {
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
  'সান দিয়েগো': 'San Diego, CA',
  'san francisco': 'San Francisco, CA',
  'সান ফ্রান্সিসকো': 'San Francisco, CA',
  'los angeles': 'Los Angeles, CA',
  'লস অ্যাঞ্জেলেস': 'Los Angeles, CA',
  'cox\'s bazar': 'Cox\'s Bazar',
  'coxs bazar': 'Cox\'s Bazar',
  'কক্সবাজার': 'Cox\'s Bazar',
  'কক্স বাজার': 'Cox\'s Bazar',
  'goa': 'Goa, India',
  'গোয়া': 'Goa, India',
  'গোয়া': 'Goa, India',
  'maldives': 'Maldives',
  'মালদ্বীপ': 'Maldives',
  'dubai': 'Dubai, UAE',
  'দুবাই': 'Dubai, UAE',
  'bali': 'Bali, Indonesia',
  'বালি': 'Bali, Indonesia',
};

const GENERIC_DESTINATION_STOP_WORDS = new Set([
  'a resort', 'resort', 'a hotel', 'hotel', 'villa', 'vacation', 'family resort',
  'trip', 'place', 'room', 'stay', 'holiday', 'family vacation', 'luxury resort',
  'a budget', 'budget', 'the beach', 'beach', 'request', 'site', 'arrival', 'booking',
  'flight', 'flights'
]);

const NON_DESTINATION_QUERY_WORDS = new Set([
  'hi', 'hello', 'hey', 'help', 'what', 'how', 'why', 'when', 'who', 'where',
  'hotels', 'hotel', 'resorts', 'resort', 'trip', 'trips', 'vacation', 'vacations',
  'travel', 'yes', 'no', 'ok', 'okay', 'thanks', 'thank you', 'test', 'all',
  'options', 'recommendations', 'recommend', 'family', 'kids'
]);

/**
 * Enterprise Prompt: Natural Language Intent Extraction
 * Extracts structured constraints and family preferences from casual user language (multilingual: English, Bengali).
 */
export async function parseUserIntentWithOpenAI(
  userMessage: string,
  familyContext?: UserFamilyContext
): Promise<ParsedTripIntent> {
  const contextAges = familyContext?.familyMembers
    ?.map(m => m.age)
    ?.filter(a => typeof a === 'number') || [];

  if (!openaiClient) {
    return fallbackRuleBasedParser(userMessage, contextAges, familyContext?.destination);
  }

  try {
    const prompt = `
You are the Chief Intelligence Parser for HappyTraveler, an enterprise family travel platform.
A user has sent the following travel request in natural human language.
The query may be in English, Bengali (বাংলা), or a mixture of both.
Extract their exact constraints, family requirements, and preferences into a clean JSON object.

User Message: "${userMessage}"
Known Family Members Ages in Profile: ${JSON.stringify(contextAges)}
Explicit Context Destination: ${familyContext?.destination || 'None'}

JSON schema required:
{
  "destination": string | null,
  "maxBudgetPerNight": number | null,
  "minRating": number | null,
  "kidsAges": number[],
  "requiresInfantCare": boolean,
  "requiresConnectingRooms": boolean,
  "requiresKitchen": boolean,
  "requiresLaundry": boolean,
  "hasTeens": boolean,
  "requiresShuttle": boolean,
  "preferredCategory": "Resort" | "Hotel" | "Villa" | "Boutique" | "All" | null,
  "keyAmenities": string[],
  "summaryOfIntent": string
}

Extraction Rules:
- Destination: Detect any mentioned city or region (e.g. Orlando, Miami, Hawaii, New York, অরল্যান্ডো, মায়ামি). If not in message, check Explicit Context Destination.
- Kids Ages: Look for ages mentioned in digits or words (e.g., "4 and 8 years old", "toddler", "6 months", "৪ বছর ও ৭ বছর"). Convert month-old infants to age 0 or 1. If child ages <= 2 are present, set requiresInfantCare to true. If ages 13-17 are present or teenager mentioned, set hasTeens to true.
- Infant Care: If they ask for baby care, nanny, babysitter, crib, nursery, or have children <= 2, set requiresInfantCare to true.
- Connecting Rooms: If they mention connecting doors, adjoining rooms, family suites, 2 bedrooms, or large family, set requiresConnectingRooms to true.
- Kitchen / Laundry: If they mention kitchen, kitchenette, in-room cooking, set requiresKitchen to true. If washer, dryer, or laundry mentioned, set requiresLaundry to true.
- Shuttle / Theme Parks: If they ask for theme park shuttles, park transportation, Disney or Universal shuttles, set requiresShuttle to true.
- Budget: Extract any max price mentioned per night (e.g. "under $500", "budget 300", "৪০০ ডলারের মধ্যে") into maxBudgetPerNight (numeric integer).
- Amenities: Extract any amenities like Pool, Kids Club, Water Park, Beach, Breakfast, Spa, Kitchen, Laundry, Shuttle.
- Summary: Provide a 1-sentence summary of the parent's core intent.
- Return ONLY valid JSON.
`;

    const response = await openaiClient.chat.completions.create({
      model: process.env.OPENAI_MODEL || 'gpt-4o-mini',
      messages: [
        { role: 'system', content: 'You are an expert NLP parser extracting structured JSON for hotel filtering. Support multilingual English and Bengali.' },
        { role: 'user', content: prompt }
      ],
      response_format: { type: 'json_object' },
      temperature: 0.1,
    });

    const parsed = JSON.parse(response.choices[0]?.message?.content || '{}');
    const finalKidsAges = Array.isArray(parsed.kidsAges) && parsed.kidsAges.length > 0 ? parsed.kidsAges : contextAges;

    return {
      destination: parsed.destination || familyContext?.destination || null,
      maxBudgetPerNight: typeof parsed.maxBudgetPerNight === 'number' ? parsed.maxBudgetPerNight : null,
      minRating: typeof parsed.minRating === 'number' ? parsed.minRating : null,
      kidsAges: finalKidsAges,
      requiresInfantCare: Boolean(parsed.requiresInfantCare) || finalKidsAges.some((a: number) => a <= 2),
      requiresConnectingRooms: Boolean(parsed.requiresConnectingRooms),
      requiresKitchen: Boolean(parsed.requiresKitchen),
      requiresLaundry: Boolean(parsed.requiresLaundry),
      hasTeens: Boolean(parsed.hasTeens) || finalKidsAges.some((a: number) => a >= 13 && a <= 17),
      requiresShuttle: Boolean(parsed.requiresShuttle),
      preferredCategory: parsed.preferredCategory || null,
      keyAmenities: Array.isArray(parsed.keyAmenities) ? parsed.keyAmenities : [],
      summaryOfIntent: parsed.summaryOfIntent || userMessage.slice(0, 100),
    };
  } catch (error) {
    console.error('[OpenAI Intent Parsing Error]:', error);
    return fallbackRuleBasedParser(userMessage, contextAges, familyContext?.destination);
  }
}

/**
 * Enterprise Production Fallback Parser:
 * Full NLP regex engine supporting English, Bengali numerals, month-old infants, connecting rooms, and budget limits.
 */
export function fallbackRuleBasedParser(message: string, profileAges: number[], fallbackDest?: string): ParsedTripIntent {
  const normalizedMessage = normalizeBengaliNumerals(message || '');
  const lower = normalizedMessage.toLowerCase();
  
  // 1. Destination Detection (Synonym map + Bengali SOV + English prepositions)
  let destination: string | null = null;
  for (const [key, dest] of Object.entries(DESTINATION_SYNONYMS)) {
    if (lower.includes(key)) {
      destination = dest;
      break;
    }
  }

  // Bengali SOV destination pattern: e.g. "কক্সবাজারে যাব", "মালদ্বীপে যেতে চাই", "বালি ভ্রমণ"
  if (!destination) {
    const bengaliDestMatch = normalizedMessage.match(/([\u0980-\u09FFA-Za-z\s]+?)(?:ে|তে|র)?\s*(?:যাব|যেতে চাই|ভ্রমণ|ট্যুর|ঘুরতে)/i);
    if (bengaliDestMatch && bengaliDestMatch[1]) {
      const candidate = bengaliDestMatch[1].trim();
      if (candidate.length >= 2 && !GENERIC_DESTINATION_STOP_WORDS.has(candidate.toLowerCase())) {
        for (const [key, dest] of Object.entries(DESTINATION_SYNONYMS)) {
          if (candidate.toLowerCase().includes(key)) {
            destination = dest;
            break;
          }
        }
        if (!destination) {
          destination = candidate;
        }
      }
    }
  }

  // English prepositional destination pattern: e.g. "in Orlando, FL", "in Reykjavik, Iceland", "to Paris", "on the Moon"
  if (!destination) {
    const destMatch = normalizedMessage.match(/\b(?:in|to|at|on|visiting|trip to)\s+(?:the\s+)?([A-Za-z\s,]+?)(?:\s+(?:with|for|under|below|budget|around|this|next|\.|$)|$)/i);
    if (destMatch && destMatch[1]) {
      const candidate = destMatch[1].trim().replace(/,\s*$/, '');
      if (candidate.length > 1 && !GENERIC_DESTINATION_STOP_WORDS.has(candidate.toLowerCase())) {
        destination = candidate;
      }
    }
  }

  // Short phrase or single word destination candidate (e.g. "Antarctica", "Atlantis", "Moon", "Reykjavik")
  if (!destination) {
    const trimmed = normalizedMessage.trim();
    const cleanQuery = trimmed.replace(/^["'`\s]+|["'`\s]+$/g, '');
    const words = cleanQuery.split(/\s+/).filter(Boolean);
    if (words.length >= 1 && words.length <= 3 && !/[0-9;'"=]/.test(cleanQuery)) {
      const lowerQuery = cleanQuery.toLowerCase();
      if (
        cleanQuery.length >= 2 &&
        !GENERIC_DESTINATION_STOP_WORDS.has(lowerQuery) &&
        !NON_DESTINATION_QUERY_WORDS.has(lowerQuery)
      ) {
        destination = cleanQuery.replace(/^the\s+/i, '').trim();
      }
    }
  }

  if (!destination && fallbackDest) {
    destination = fallbackDest;
  }

  // 2. Kids Age Detection (years, months, toddlers, infants, Bengali)
  const detectedAges: number[] = Array.isArray(profileAges) ? [...profileAges] : [];

  // Pattern A: "4 and 8 years old", "age 6", "4yo", "5 yr", "৪ বছর"
  const ageWithUnitRegex = /\b([0-9]{1,2})\s*(?:year|yr|yo|old|বয়েস|বয়স|বছর)/gi;
  let match: RegExpExecArray | null;
  while ((match = ageWithUnitRegex.exec(lower)) !== null) {
    const age = parseInt(match[1], 10);
    if (!isNaN(age) && age >= 0 && age <= 18 && !detectedAges.includes(age)) {
      detectedAges.push(age);
    }
  }

  // Pattern B: Bengali "বয়স ৫ ও ৯" or "বয়স ৫ এবং ৯" (age prefix before digits)
  const bengaliAgePrefixRegex = /(?:বয়স|বয়েস)\s*([0-9]{1,2})(?:\s*(?:and|&|,|ও|এবং)\s*([0-9]{1,2}))?(?:\s*(?:and|&|,|ও|এবং)\s*([0-9]{1,2}))?/gi;
  while ((match = bengaliAgePrefixRegex.exec(lower)) !== null) {
    for (let i = 1; i <= 3; i++) {
      if (match[i]) {
        const age = parseInt(match[i], 10);
        if (!isNaN(age) && age >= 0 && age <= 18 && !detectedAges.includes(age)) {
          detectedAges.push(age);
        }
      }
    }
  }

  // Pattern C: English & Bengali multi-age clauses e.g. "kids are 3, 7, and 11", "children aged 9 and 12", "ages: 4, 8"
  const kidsClauseMatch = lower.match(/(?:ages?|aged|kids?|children|বাচ্চা(?:দের)?|ছেলেমেয়ে(?:দের)?)\s*(?:of|are|aged|age|:)?\s*([0-9\s,& এবং ও and]+)/i);
  if (kidsClauseMatch && kidsClauseMatch[1]) {
    const numbers = kidsClauseMatch[1].match(/\b([0-9]{1,2})\b/g);
    if (numbers) {
      numbers.forEach(numStr => {
        const n = parseInt(numStr, 10);
        if (!isNaN(n) && n >= 0 && n <= 18 && !detectedAges.includes(n)) {
          detectedAges.push(n);
        }
      });
    }
  }

  // Month-old infants (e.g. "6 months", "8 mths", "৬ মাস") -> Age 1
  const monthMatch = lower.match(/([0-9]{1,2})\s*(?:month|mth|মাস)/i);
  if (monthMatch) {
    if (!detectedAges.includes(1)) detectedAges.push(1);
  }

  // Toddler keyword detection (only if not already qualified by explicit age)
  const hasExplicitAgeToddler = /[0-9]{1,2}\s*(?:yo|year|yr|month|mth|-)*\s*(?:toddler|টডলার)/i.test(lower);
  if (!hasExplicitAgeToddler && (lower.includes('toddler') || lower.includes('টডলার')) && !detectedAges.includes(2)) {
    detectedAges.push(2);
  }

  // Explicit Infant keyword detection (strictly baby/infant, not generic child "বাচ্চা")
  const hasExplicitAgeInfant = /[0-9]{1,2}\s*(?:yo|year|yr|month|mth|-)*\s*(?:baby|infant|শিশু|নবজাতক)/i.test(lower);
  const isExplicitBaby = /infant|baby|নবজাতক|কোলের\s*বাচ্চা|শিশু|দুগ্ধপোষ্য/i.test(lower);
  if (!hasExplicitAgeInfant && isExplicitBaby && !detectedAges.some(a => a <= 2)) {
    detectedAges.push(1);
  }

  // 3. Infant Care Requirement (Strictly based on baby keywords or infant age <= 2)
  const hasInfantKeyword = /infant|baby|nanny|babysit|nursery|daycare|crib|stroller|নবজাতক|শিশু|বেবিসিটিং|ন্যানি|কোলের\s*বাচ্চা/i.test(lower);
  const hasInfantAge = detectedAges.some(a => a <= 2);
  const requiresInfantCare = hasInfantKeyword || hasInfantAge;

  // 4. Connecting Rooms Requirement
  const requiresConnectingRooms = /connecting|adjoining|2\s*bedroom|two\s*bedroom|interconnected|family\s*suite|side-by-side|কানেক্টিং/i.test(lower);

  // 4b. Kitchen & Laundry Requirements
  const requiresKitchen = /kitchen|kitchenette|cook|microwave|stove|রান্নাঘর/i.test(lower);
  const requiresLaundry = /laundry|washer|dryer|washing\s*machine|লন্ড্রি/i.test(lower);

  // 4c. Teens & Theme Park Shuttles
  const hasTeens = detectedAges.some(a => a >= 13 && a <= 17) || /teen|teenager|older\s*kids|কিশোর/i.test(lower);
  const requiresShuttle = /shuttle|transportation|disney\s*transport|universal\s*transport|park\s*access|skyliner|শাটল/i.test(lower);

  // 5. Price Budget per Night (supports $0, negative budgets, and positive limits)
  let maxBudget: number | null = null;
  const budgetMatch = lower.match(/(?:under|below|budget|max|less than|up to|বাজেট)\s*(?:is|of|:)?\s*(-?\s*\$|\$?\s*-?)\s*([0-9]+)/i);
  const directPriceMatch = lower.match(/(?:^|\s)(?:-\$|\$-|\$)\s*([0-9]+)(?:\s*(?:\/|\s*a\s*|\s*per\s*)night)?/i);
  const currencyMatch = lower.match(/(-?\s*[0-9]+)\s*(?:dollar|dollars|usd|ডলার)/i);

  if (budgetMatch && budgetMatch[2]) {
    const isNeg = budgetMatch[1].includes('-');
    const val = parseInt(budgetMatch[2], 10);
    maxBudget = isNeg || val <= 0 ? 0 : val;
  } else if (directPriceMatch && directPriceMatch[1]) {
    const isNeg = directPriceMatch[0].includes('-');
    const val = parseInt(directPriceMatch[1], 10);
    maxBudget = isNeg || val <= 0 ? 0 : val;
  } else if (currencyMatch && currencyMatch[1]) {
    const isNeg = currencyMatch[1].includes('-');
    const val = parseInt(currencyMatch[1].replace(/[^0-9]/g, ''), 10);
    maxBudget = isNeg || val <= 0 ? 0 : val;
  }

  // 6. Preferred Category
  let preferredCategory: ParsedTripIntent['preferredCategory'] = null;
  if (lower.includes('resort') || lower.includes('রিসোর্ট')) preferredCategory = 'Resort';
  else if (lower.includes('villa') || lower.includes('ভিল্লা')) preferredCategory = 'Villa';
  else if (lower.includes('boutique')) preferredCategory = 'Boutique';
  else if (lower.includes('hotel') || lower.includes('হোটেল')) preferredCategory = 'Hotel';

  // 7. Desired Key Amenities
  const keyAmenities: string[] = [];
  if (lower.includes('pool') || lower.includes('সুইমিং पूल') || lower.includes('সুইমিং পুল')) keyAmenities.push('Pool');
  if (lower.includes('water park') || lower.includes('waterpark') || lower.includes('পানি পার্ক')) keyAmenities.push('Water Park');
  if (lower.includes('beach') || lower.includes('সৈকত')) keyAmenities.push('Beach');
  if (lower.includes('breakfast') || lower.includes('নাস্তা')) keyAmenities.push('Breakfast');
  if (lower.includes('shuttle') || lower.includes('শাটল')) keyAmenities.push('Shuttle');
  if (lower.includes('kitchen') || lower.includes('রান্নাঘর')) keyAmenities.push('Kitchen');
  if (keyAmenities.length === 0) {
    keyAmenities.push('Pool', 'Kids Club');
  }

  return {
    destination,
    maxBudgetPerNight: typeof maxBudget === 'number' ? maxBudget : null,
    minRating: lower.includes('luxury') || lower.includes('5 star') || lower.includes('সেরা') ? 4.6 : null,
    kidsAges: detectedAges,
    requiresInfantCare,
    requiresConnectingRooms,
    requiresKitchen,
    requiresLaundry,
    hasTeens,
    requiresShuttle,
    preferredCategory,
    keyAmenities,
    summaryOfIntent: 'Family vacation request with verified kid policies',
  };
}
