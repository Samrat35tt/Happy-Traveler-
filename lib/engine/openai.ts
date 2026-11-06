import OpenAI from 'openai';
import { ParsedTripIntent, UserFamilyContext } from './types';

const apiKey = process.env.OPENAI_API_KEY;

export const openaiClient = apiKey
  ? new OpenAI({ apiKey })
  : null;

/**
 * Enterprise Prompt: Natural Language Intent Extraction
 * Extracts structured constraints and family preferences from casual user language.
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
A user has sent the following travel request in natural language.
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

Rules:
- If destination is mentioned (e.g. Orlando, Miami, Paris, Hawaii), extract city/state. If not in message, check Explicit Context Destination.
- If kids, baby, toddler, infant, or specific ages are mentioned, extract them into "kidsAges". If not mentioned in text, include known ages from the profile.
- If they ask for baby care, nanny, babysitter, or have children <= 2, set requiresInfantCare to true.
- If they mention connecting doors, adjoining rooms, or large family, set requiresConnectingRooms to true.
- Extract any max price mentioned (e.g. "under $500", "budget 300") into maxBudgetPerNight.
- Return ONLY valid JSON.
`;

    const response = await openaiClient.chat.completions.create({
      model: process.env.OPENAI_MODEL || 'gpt-4o-mini',
      messages: [
        { role: 'system', content: 'You are an expert NLP parser extracting structured JSON for hotel filtering.' },
        { role: 'user', content: prompt }
      ],
      response_format: { type: 'json_object' },
      temperature: 0.1,
    });

    const parsed = JSON.parse(response.choices[0]?.message?.content || '{}');

    return {
      destination: parsed.destination || familyContext?.destination || null,
      maxBudgetPerNight: parsed.maxBudgetPerNight || null,
      minRating: parsed.minRating || null,
      kidsAges: Array.isArray(parsed.kidsAges) && parsed.kidsAges.length > 0 ? parsed.kidsAges : contextAges,
      requiresInfantCare: Boolean(parsed.requiresInfantCare),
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
 * Fallback Parser when OpenAI API key is not yet set
 */
function fallbackRuleBasedParser(message: string, profileAges: number[], fallbackDest?: string): ParsedTripIntent {
  const lower = message.toLowerCase();
  
  // Destination detection
  let destination: string | null = null;
  if (lower.includes('orlando')) destination = 'Orlando, FL';
  else if (lower.includes('miami')) destination = 'Miami, FL';
  else if (lower.includes('tampa')) destination = 'Tampa, FL';

  if (!destination) {
    const destMatch = message.match(/\b(?:in|to|for|at|visiting|trip to)\s+([A-Za-z\s]+?)(?:\s+(?:with|for|under|around|this|next|\.|,|$)|$)/i);
    if (destMatch && destMatch[1] && destMatch[1].trim().length > 2) {
      destination = destMatch[1].trim();
    } else if (fallbackDest) {
      destination = fallbackDest;
    }
  }

  // Kids age detection
  const detectedAges: number[] = [...profileAges];
  const ageMatches = lower.match(/\b([0-9]{1,2})\s*(?:year|yr|month|m\b|old)/gi);
  if (ageMatches) {
    ageMatches.forEach(m => {
      const num = parseInt(m);
      if (!isNaN(num) && !detectedAges.includes(num)) detectedAges.push(num);
    });
  }
  if (lower.includes('toddler') && !detectedAges.includes(2)) detectedAges.push(2);
  if (lower.includes('infant') || lower.includes('baby') && !detectedAges.includes(1)) detectedAges.push(1);

  // Price budget
  let maxBudget: number | null = null;
  const budgetMatch = lower.match(/(?:under|below|budget|max|less than)\s*\$?([0-9]+)/i);
  if (budgetMatch && budgetMatch[1]) {
    maxBudget = parseInt(budgetMatch[1], 10);
  }

  return {
    destination,
    maxBudgetPerNight: maxBudget,
    minRating: lower.includes('luxury') || lower.includes('5 star') ? 4.6 : null,
    kidsAges: detectedAges.length > 0 ? detectedAges : [4, 8],
    requiresInfantCare: lower.includes('infant') || lower.includes('baby') || lower.includes('nanny') || lower.includes('babysit'),
    requiresConnectingRooms: lower.includes('connecting') || lower.includes('adjoining') || lower.includes('2 bedroom'),
    preferredCategory: lower.includes('resort') ? 'Resort' : lower.includes('villa') ? 'Villa' : null,
    keyAmenities: ['Pool', 'Kids Club'],
    summaryOfIntent: 'Family vacation request with verified kid policies',
  };
}
