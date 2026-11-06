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
  'hawaii': 'Hawaii',
  'হাওয়াই': 'Hawaii',
  'cancun': 'Cancun, Mexico',
  'কানকুন': 'Cancun, Mexico',
  'paris': 'Paris, France',
  'প্যারিস': 'Paris, France',
  'london': 'London, UK',
  'লন্ডন': 'London, UK',
  'anaheim': 'Anaheim, CA',
  'san diego': 'San Diego, CA',
};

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
  "preferredCategory": "Resort" | "Hotel" | "Villa" | "Boutique" | "All" | null,
  "keyAmenities": string[],
  "summaryOfIntent": string
}

Extraction Rules:
- Destination: Detect any mentioned city or region (e.g. Orlando, Miami, Hawaii, New York, অরল্যান্ডো, মায়ামি). If not in message, check Explicit Context Destination.
- Kids Ages: Look for ages mentioned in digits or words (e.g., "4 and 8 years old", "toddler", "6 months", "৪ বছর ও ৭ বছর"). Convert month-old infants to age 0 or 1. If child ages <= 2 are present, set requiresInfantCare to true.
- Infant Care: If they ask for baby care, nanny, babysitter, crib, nursery, or have children <= 2, set requiresInfantCare to true.
- Connecting Rooms: If they mention connecting doors, adjoining rooms, family suites, 2 bedrooms, or large family, set requiresConnectingRooms to true.
- Budget: Extract any max price mentioned per night (e.g. "under $500", "budget 300", "৪০০ ডলারের মধ্যে") into maxBudgetPerNight (numeric integer).
- Amenities: Extract any amenities like Pool, Kids Club, Water Park, Beach, Breakfast, Spa, Kitchen.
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
  
  // 1. Destination Detection (Synonym map + Regex)
  let destination: string | null = null;
  for (const [key, dest] of Object.entries(DESTINATION_SYNONYMS)) {
    if (lower.includes(key)) {
      destination = dest;
      break;
    }
  }

  if (!destination) {
    const destMatch = normalizedMessage.match(/\b(?:in|to|for|at|visiting|trip to|যাব|যেতে চাই)\s+([A-Za-z\s]+?)(?:\s+(?:with|for|under|around|this|next|\.|,|$)|$)/i);
    if (destMatch && destMatch[1] && destMatch[1].trim().length > 2) {
      destination = destMatch[1].trim().replace(/^(?:a\s+)?(?:hotel|stay|resort|vacation|trip)\s+(?:in|at|to)\s+/i, '');
    } else if (fallbackDest) {
      destination = fallbackDest;
    }
  }

  // 2. Kids Age Detection (years, months, toddlers, infants, Bengali)
  const detectedAges: number[] = Array.isArray(profileAges) ? [...profileAges] : [];

  // Specific age patterns: e.g. "4 and 8 years old", "age 6", "4yo", "5 yr", "৪ বছর"
  const ageWithUnitRegex = /\b([0-9]{1,2})\s*(?:year|yr|yo|old|বয়েস|বয়স|বছর)/gi;
  let match: RegExpExecArray | null;
  while ((match = ageWithUnitRegex.exec(lower)) !== null) {
    const age = parseInt(match[1], 10);
    if (!isNaN(age) && age >= 0 && age <= 18 && !detectedAges.includes(age)) {
      detectedAges.push(age);
    }
  }

  // "ages 4, 7" or "kids 5 and 9"
  const multiAgeMatch = lower.match(/(?:ages?|kids?|children)\s*([0-9]{1,2})(?:\s*(?:and|&|,|ও|এবং)\s*([0-9]{1,2}))?/i);
  if (multiAgeMatch) {
    if (multiAgeMatch[1]) {
      const a1 = parseInt(multiAgeMatch[1], 10);
      if (!isNaN(a1) && !detectedAges.includes(a1)) detectedAges.push(a1);
    }
    if (multiAgeMatch[2]) {
      const a2 = parseInt(multiAgeMatch[2], 10);
      if (!isNaN(a2) && !detectedAges.includes(a2)) detectedAges.push(a2);
    }
  }

  // Month-old infants (e.g. "6 months", "8 mths", "৬ মাস") -> Age 1
  const monthMatch = lower.match(/([0-9]{1,2})\s*(?:month|mth|মাস)/i);
  if (monthMatch) {
    if (!detectedAges.includes(1)) detectedAges.push(1);
  }

  // Toddler / Infant keyword detection (only if not already qualified by an explicit age like '4yo toddler')
  const hasExplicitAgeToddler = /[0-9]{1,2}\s*(?:yo|year|yr|month|mth|-)*\s*(?:toddler|টডলার)/i.test(lower);
  if (!hasExplicitAgeToddler && (lower.includes('toddler') || lower.includes('টডলার')) && !detectedAges.includes(2)) {
    detectedAges.push(2);
  }
  const hasExplicitAgeInfant = /[0-9]{1,2}\s*(?:yo|year|yr|month|mth|-)*\s*(?:baby|infant|শিশু)/i.test(lower);
  if (!hasExplicitAgeInfant && (lower.includes('infant') || lower.includes('baby') || lower.includes('শিশু') || lower.includes('বাচ্চা')) && !detectedAges.some(a => a <= 2)) {
    detectedAges.push(1);
  }

  // 3. Infant Care Requirement
  const hasInfantKeyword = /infant|baby|nanny|babysit|nursery|daycare|crib|stroller|বাচ্চা|শিশু|বেবিসিটিং|ন্যানি/i.test(lower);
  const hasInfantAge = detectedAges.some(a => a <= 2);
  const requiresInfantCare = hasInfantKeyword || hasInfantAge;

  // 4. Connecting Rooms Requirement
  const requiresConnectingRooms = /connecting|adjoining|2\s*bedroom|two\s*bedroom|interconnected|family\s*suite|side-by-side|কানেক্টিং/i.test(lower);

  // 5. Price Budget per Night
  let maxBudget: number | null = null;
  const budgetMatch = lower.match(/(?:under|below|budget|max|less than|up to|বাজেট)\s*\$?([0-9]+)/i);
  const directPriceMatch = lower.match(/\$([0-9]+)(?:\s*(?:\/|\s*a\s*|\s*per\s*)night)?/i);
  const currencyMatch = lower.match(/([0-9]+)\s*(?:dollar|dollars|usd|ডলার)/i);

  if (budgetMatch && budgetMatch[1]) {
    maxBudget = parseInt(budgetMatch[1], 10);
  } else if (directPriceMatch && directPriceMatch[1]) {
    maxBudget = parseInt(directPriceMatch[1], 10);
  } else if (currencyMatch && currencyMatch[1]) {
    maxBudget = parseInt(currencyMatch[1], 10);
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
    maxBudgetPerNight: maxBudget && maxBudget >= 50 ? maxBudget : null,
    minRating: lower.includes('luxury') || lower.includes('5 star') || lower.includes('সেরা') ? 4.6 : null,
    kidsAges: detectedAges.length > 0 ? detectedAges : [4, 8],
    requiresInfantCare,
    requiresConnectingRooms,
    preferredCategory,
    keyAmenities,
    summaryOfIntent: 'Family vacation request with verified kid policies',
  };
}
