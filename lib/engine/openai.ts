import { parseMoneyAmount, resolveCurrencyCode } from '../utils/currency';
import OpenAI from 'openai';
import { ParsedTripIntent, UserFamilyContext } from './types';

const rawKey = process.env.OPENAI_API_KEY;
const apiKey = rawKey && !rawKey.includes('placeholder') && !rawKey.includes('your-openai-api-key') ? rawKey : '';

export const openaiClient = apiKey
  ? new OpenAI({
      apiKey,
      timeout: 8000,
      maxRetries: 2,
    })
  : null;

// Helper: Convert Bengali numerals (০-৯) and number words to Western digits (0-9)
function normalizeBengaliNumerals(text: string): string {
  if (!text) return '';
  const bengaliDigits = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
  let normalized = text;
  bengaliDigits.forEach((digit, i) => {
    normalized = normalized.replace(new RegExp(digit, 'g'), String(i));
  });
  // Bengali number words
  normalized = normalized.replace(/(?:দুটো|দুটি|দুই)/gi, '2');
  normalized = normalized.replace(/(?:তিনটি|তিনটে|তিন)/gi, '3');
  normalized = normalized.replace(/(?:চারটি|চারটে|চার)/gi, '4');
  normalized = normalized.replace(/(?:পাঁচটি|পাঁচটে|পাঁচ)/gi, '5');
  normalized = normalized.replace(/(?:একটি|এক)/gi, '1');
  // Bengali conjunctions
  normalized = normalized.replace(/\s+(?:আর|এবং|ও)\s+/g, ' and ');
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
  "budgetAmount": number | null,
  "budgetCurrency": string | null,
  "budgetScope": "TOTAL_STAY" | "PER_NIGHT" | "UNSPECIFIED",
  "totalStayBudget": number | null,
  "stayDurationNights": number | null,
  "stayDurationDays": number | null,
  "minRating": number | null,
  "kidsAges": number[],
  "adultsCount": number | null,
  "childrenCount": number | null,
  "totalGuests": number | null,
  "minRoomCapacity": number | null,
  "requiresInfantCare": boolean,
  "requiresBabysitting": boolean,
  "requiresInfantCareOrBabysitting": boolean,
  "requiresCrib": boolean,
  "requiresElevator": boolean,
  "requiresStepFreeAccess": boolean,
  "requiresAccessibleRoom": boolean,
  "requiresAccessibleBathroom": boolean,
  "requiresWheelchairRoutes": boolean,
  "requiresConnectingRooms": boolean,
  "requiresKitchen": boolean,
  "requiresKitchenetteOrFull": boolean,
  "requiresFullKitchenOnly": boolean,
  "requiresLaundry": boolean,
  "requiresInSuiteLaundry": boolean,
  "hasTeens": boolean,
  "requiresShuttle": boolean,
  "preferredCategory": "Resort" | "Hotel" | "Villa" | "Boutique" | "All" | null,
  "keyAmenities": string[],
  "summaryOfIntent": string
}

Extraction Rules:
- Destination: Detect any mentioned city or region (e.g. Orlando, Miami, Hawaii, New York, San Diego, অরল্যান্ডো, মায়ামি). If not in message, check Explicit Context Destination.
- Guests & Room Capacity: Look for "family of X", "X guests", "X adults and Y children", etc. Calculate totalGuests and minRoomCapacity accurately (e.g. 2 adults + 1 infant + 1 child = totalGuests 4, minRoomCapacity 4).
- Kids Ages: Look for ages mentioned in digits or words (e.g., "4 and 8 years old", "toddler", "1 infant under 2", "1 child aged 6", "6 months"). Convert month-old infants to age 0 or 1.
- Crib or Pack 'n Play: If they mention crib, pack 'n play, pack and play, set requiresCrib to true. CRITICAL: A crib or Pack 'n Play must NOT be interpreted as infant care!
- Infant Care vs Babysitting:
  * Babysitting: If they ask for babysitter or babysitting, set requiresBabysitting to true.
  * Supervised Infant Care: If they ask for infant care, nursery, or daycare, set requiresInfantCare to true.
  * If they mention "infant care or babysitting", set requiresInfantCareOrBabysitting to true, requiresInfantCare to true, and requiresBabysitting to true.
- Accessibility (STRICTLY INDEPENDENT — NEVER substitute one for another):
  * Elevator Access: Set requiresElevator to true ONLY if the user explicitly mentions elevator or lift access. Never infer elevator from wheelchair or step-free.
  * Step-free public areas: Set requiresStepFreeAccess to true ONLY if the user explicitly asks for step-free access, level entry, or ramps. Never infer accessible rooms from step-free.
  * Accessible family room: Set requiresAccessibleRoom to true ONLY if the user explicitly asks for an accessible room, accessible suite, or ADA room. Never infer accessible room from wheelchair accessibility or accessible bathrooms.
  * Accessible bathroom: Set requiresAccessibleBathroom to true ONLY if the user explicitly asks for an accessible bathroom, roll-in shower, or grab bars.
  * Wheelchair routes: Set requiresWheelchairRoutes to true ONLY if the user explicitly asks for wheelchair accessibility or wheelchair-accessible routes.
- Connecting Rooms: If they mention connecting doors, adjoining rooms, family suites, 2 bedrooms, or large family, set requiresConnectingRooms to true.
- Kitchen / Laundry:
  * If they mention "full kitchen only" or "strictly full kitchen", set requiresFullKitchenOnly to true.
  * If they mention kitchen, kitchenette, in-room cooking, set requiresKitchen and requiresKitchenetteOrFull to true.
  * If they mention in-suite washer/dryer specifically, set requiresInSuiteLaundry to true.
  * If washer, dryer, or laundry facilities mentioned, set requiresLaundry to true.
- Shuttle / Theme Parks: If they ask for theme park shuttles, park transportation, Disney or Universal shuttles, set requiresShuttle to true.
- Budget: Set maxBudgetPerNight ONLY when the user explicitly says per night, nightly, /night, or Bengali equivalents প্রতি রাতে, রাতের জন্য, প্রতি রাত, or রাতপ্রতি. Never infer nightly scope from amount or amount thresholds. For total/entire-stay wording, populate budgetAmount and budgetScope=TOTAL_STAY, and leave maxBudgetPerNight null. If scope is not explicit, use UNSPECIFIED and leave maxBudgetPerNight null.\n- Stay duration: Extract explicit nights, days, and weeks independently of check-in/check-out dates. One week means 7 nights. Do not invent dates from duration.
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
    // Deterministic scope guard: model output cannot promote an unscoped/total amount to nightly.
    const explicitPerNight = /\b(?:per\s+night|\/night|nightly|a\s+night)\b|(?:প্রতি\s*রাত(?:ে|ের)?|রাতের\s+জন্য|রাত্রির\s+জন্য|রাতপ্রতি)/i.test(userMessage);
    const explicitTotalStay = /\b(?:total(?:\s+accommodation)?\s+budget|entire\s+stay|whole\s+stay|total\s+stay|all\s+nights)\b/i.test(userMessage);
    const parsedMoney = parseMoneyAmount(userMessage);
    const rawBudgetMatch = userMessage.match(/\$\s*([0-9][0-9,]*(?:\.\d{1,2})?)/i) ||
      userMessage.match(/\b(?:budget|cap|limit)\s*(?:is|of|to|:|=)?\s*([0-9][0-9,]*(?:\.\d{1,2})?)/i);
    if (parsedMoney || rawBudgetMatch) {
      const amount = parsedMoney?.amount ?? Number(rawBudgetMatch?.[1]?.replace(/,/g, ''));
      if (Number.isFinite(amount) && amount > 0) {
        parsed.budgetAmount = amount;
        parsed.budgetCurrency = parsedMoney?.currency || resolveCurrencyCode(userMessage) || 'UNKNOWN';
        parsed.budgetScope = explicitPerNight ? 'PER_NIGHT' : explicitTotalStay ? 'TOTAL_STAY' : 'UNSPECIFIED';
        parsed.totalStayBudget = parsed.budgetScope === 'TOTAL_STAY' ? amount : null;
        parsed.maxBudgetPerNight = explicitPerNight ? amount : null;
      }
    } else if (explicitPerNight) {
      const amount = typeof parsed.budgetAmount === 'number' ? parsed.budgetAmount : parsed.maxBudgetPerNight;
      parsed.budgetAmount = typeof amount === 'number' ? amount : null;
      parsed.budgetScope = 'PER_NIGHT';
      parsed.totalStayBudget = null;
      parsed.maxBudgetPerNight = typeof amount === 'number' ? amount : null;
    } else {
      const amount = typeof parsed.budgetAmount === 'number' ? parsed.budgetAmount : parsed.totalStayBudget;
      parsed.budgetAmount = typeof amount === 'number' ? amount : null;
      parsed.budgetScope = explicitTotalStay ? 'TOTAL_STAY' : 'UNSPECIFIED';
      parsed.totalStayBudget = explicitTotalStay && typeof amount === 'number' ? amount : null;
      parsed.maxBudgetPerNight = null;
      parsed.budgetCurrency = typeof amount === 'number'
        ? (resolveCurrencyCode(userMessage) || 'UNKNOWN')
        : null;
    }
    if (typeof parsed.budgetAmount === 'number' && !parsed.budgetCurrency) {
      parsed.budgetCurrency = resolveCurrencyCode(userMessage) || 'UNKNOWN';
    }
    const numberWords: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 };
    const durationMatch = userMessage.toLowerCase().match(/\b(?:stay(?:ing)?|spend(?:ing)?|trip|visit(?:ing)?)\s+(?:for\s+)?(\d+|a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s*(nights?|days?|weeks?)\b/i) ||
      userMessage.toLowerCase().match(/\b(\d+|a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)[ -]?(nights?|days?|weeks?)\b/i);
    if (durationMatch) {
      const count = numberWords[durationMatch[1].toLowerCase()] ?? parseInt(durationMatch[1], 10);
      const unit = durationMatch[2].toLowerCase();
      parsed.stayDurationNights = unit.startsWith('week') ? count * 7 : unit.startsWith('night') ? count : null;
      parsed.stayDurationDays = unit.startsWith('day') ? count : null;
    }
    parsed.averageNightlyBudget = parsed.budgetScope === 'TOTAL_STAY' &&
      typeof parsed.totalStayBudget === 'number' && typeof parsed.stayDurationNights === 'number' && parsed.stayDurationNights > 0
        ? Math.round((parsed.totalStayBudget / parsed.stayDurationNights) * 100) / 100
        : null;
    const finalKidsAges = Array.isArray(parsed.kidsAges) && parsed.kidsAges.length > 0 ? parsed.kidsAges : contextAges;

    const rawTotalGuests = typeof parsed.totalGuests === 'number' ? parsed.totalGuests : null;
    const rawAdults = typeof parsed.adultsCount === 'number' ? parsed.adultsCount : null;
    const rawChildren = typeof parsed.childrenCount === 'number' ? parsed.childrenCount : (finalKidsAges.length > 0 ? finalKidsAges.length : null);
    
    let totalGuests = rawTotalGuests;
    if (totalGuests === null && (rawAdults !== null || rawChildren !== null)) {
      totalGuests = (rawAdults || 0) + (rawChildren || 0);
    }
    const minRoomCapacity = typeof parsed.minRoomCapacity === 'number' ? parsed.minRoomCapacity : totalGuests;
    const explicitlyRejectsKitchen =
      /\b(?:have\s+no|no|no\s+longer\s+need|don't\s+need|dont\s+need|do\s+not\s+need|not\s+needed|not\s+required|remove|forget|drop|avoid|without)\b.{0,35}\b(?:full\s+|small\s+)?kitchen\b/i.test(userMessage) ||
      /\bkitchen\b[^.!?]{0,65}\b(?:(?:is|are)\s+)?(?:not\s+(?:a\s+)?requirements?|not\s+required|not\s+needed|not\s+necessary|no\s+longer\s+required)\b/i.test(userMessage);
    const explicitlyRejectsLaundry =
      /\b(?:have\s+no|no|no\s+longer\s+need|don't\s+need|dont\s+need|do\s+not\s+need|not\s+needed|not\s+required|remove|forget|drop|avoid|without)\b.{0,35}\b(?:laundry|washer|dryer)\b/i.test(userMessage) ||
      /\b(?:laundry|washer|dryer)\b[^.!?]{0,65}\b(?:(?:is|are)\s+)?(?:not\s+(?:a\s+)?requirements?|not\s+required|not\s+needed|not\s+necessary|no\s+longer\s+required)\b/i.test(userMessage);
    const explicitlyRejectsConnectingRooms =
      /\b(?:have\s+no|no|no\s+longer\s+need|don't\s+need|dont\s+need|do\s+not\s+need|not\s+needed|not\s+required|remove|forget|drop|avoid|without)\b.{0,35}\b(?:connecting|adjoining)\s*rooms?\b/i.test(userMessage) ||
      /\b(?:connecting|adjoining)\s*rooms?\b[^.!?]{0,50}\b(?:(?:is|are)\s+)?(?:not\s+(?:a\s+)?requirements?|not\s+required|not\s+needed|not\s+necessary|no\s+longer\s+required)\b/i.test(userMessage);
    const reqKitchen = !explicitlyRejectsKitchen && Boolean(parsed.requiresKitchen || parsed.requiresKitchenetteOrFull || parsed.requiresFullKitchenOnly);
    const reqLaundry = !explicitlyRejectsLaundry && Boolean(parsed.requiresLaundry || parsed.requiresInSuiteLaundry);
    const reqConnectingRooms = !explicitlyRejectsConnectingRooms && Boolean(parsed.requiresConnectingRooms);
    const reqGuaranteedConnectingRooms = !explicitlyRejectsConnectingRooms && Boolean(parsed.requiresGuaranteedConnectingRooms);
    const requiresCrib = Boolean(parsed.requiresCrib);
    const requiresBabysitting = Boolean(parsed.requiresBabysitting);
    const explicitlyRejectsInfantCare =
      /\b(?:do\s+not\s+add|don't\s+add|dont\s+add|do\s+not\s+need|don't\s+need|dont\s+need|no\s+longer\s+need|not\s+needed|not\s+required|remove|forget|drop|avoid|without)\b.{0,45}\b(?:supervised\s+)?infant\s*care\b/i.test(userMessage) ||
      /\b(?:supervised\s+)?infant\s*care\b.{0,30}\b(?:not\s+needed|not\s+required|unnecessary)\b/i.test(userMessage);
    const explicitInfantCareSignal = /\b(?:infant\s*care|supervised\s*infant\s*care|nursery|daycare|cr[eè]che)\b|শিশু\s*যত্ন/i.test(userMessage);
    const requiresInfantCare = !explicitlyRejectsInfantCare && explicitInfantCareSignal && Boolean(parsed.requiresInfantCare);
    const explicitCareOrBabysitting = !explicitlyRejectsInfantCare && /\b(?:infant\s*care\s*or\s*babysitting|babysitting\s*or\s*infant\s*care)\b/i.test(userMessage);
    const requiresInfantCareOrBabysitting = explicitCareOrBabysitting || (requiresInfantCare && Boolean(parsed.requiresBabysitting));
    const requiresElevator = Boolean(parsed.requiresElevator) && /\b(?:elevator|lift\s*access|lift)\b/i.test(userMessage);
    const requiresStepFreeAccess = Boolean(parsed.requiresStepFreeAccess);
    const requiresAccessibleRoom = Boolean(parsed.requiresAccessibleRoom) && /\b(?:accessible\s*(?:family\s*)?rooms?|accessible\s*suites?|wheelchair\s*accessible\s*rooms?|ada\s*rooms?)\b/i.test(userMessage);
    const requiresAccessibleBathroom = Boolean(parsed.requiresAccessibleBathroom) || /\b(?:accessible\s*bath(?:rooms?)?|roll[- ]in\s*shower|ada\s*tub|grab\s*bars)\b/i.test(userMessage);
    const requiresWheelchairRoutes = Boolean(parsed.requiresWheelchairRoutes) || /\bwheelchair\b/i.test(userMessage);

    const mandatoryRequirements: string[] = [];
    if (minRoomCapacity && minRoomCapacity > 0) mandatoryRequirements.push('occupancy');
    if (requiresCrib) mandatoryRequirements.push('crib');
    if (requiresInfantCareOrBabysitting) mandatoryRequirements.push('infant_care_or_babysitting');
    else {
      if (requiresInfantCare) mandatoryRequirements.push('infant_care');
      if (requiresBabysitting) mandatoryRequirements.push('babysitting');
    }
    if (requiresElevator) mandatoryRequirements.push('elevator');
    if (requiresStepFreeAccess) mandatoryRequirements.push('step_free');
    if (requiresAccessibleRoom) mandatoryRequirements.push('accessible_room');
    if (requiresAccessibleBathroom) mandatoryRequirements.push('accessible_bathroom');
    if (requiresWheelchairRoutes) mandatoryRequirements.push('wheelchair_routes');
    if (parsed.requiresFullKitchenOnly) mandatoryRequirements.push('full_kitchen');
    else if (reqKitchen) mandatoryRequirements.push('kitchen');
    if (parsed.requiresInSuiteLaundry) mandatoryRequirements.push('in_suite_laundry');
    else if (reqLaundry) mandatoryRequirements.push('laundry');

    const explicitlyRejectsPool =
      /\b(?:no\s+longer\s+need|don't\s+need|dont\s+need|do\s+not\s+need|not\s+needed|not\s+required|remove|forget|drop|avoid|without)\b.{0,30}\b(?:swimming\s+)?pool\b/i.test(userMessage);
    const reqPool = !explicitlyRejectsPool && Boolean(parsed.requiresPool || /pool|swimming|splash\s*(?:pad|area)|water\s*park|সুইমিং\s*পুল/i.test(userMessage));
    const reqActivities = Boolean(parsed.requiresActivities || parsed.requiresChildrenActivities || parsed.requiresFamilyActivities || /children['’\s]*activities|activities\s+for\s+children|kids\s*activities|family\s*activit(?:y|ies)|family\s*activity\s*program|activity\s*program|kids\s*program|পারিবারিক\s*কার্যক্রম|বাচ্চাদের\s*কার্যক্রম/i.test(userMessage));
    if (reqPool && !mandatoryRequirements.includes('pool')) mandatoryRequirements.push('pool');
    if (reqActivities && !mandatoryRequirements.includes('activities')) mandatoryRequirements.push('activities');

    const explicitlyRejectsKidsClub =
      /\b(?:do\s+not\s+add|don't\s+add|dont\s+add|do\s+not\s+need|don't\s+need|dont\s+need|no\s+longer\s+need|not\s+needed|not\s+required|remove|forget|drop|avoid|without)\b.{0,45}\b(?:kids?\s*club|children['’\s]*club|child\s*care|supervised\s*(?:play|program|activities))\b/i.test(userMessage);
    const keyAmenities = Array.isArray(parsed.keyAmenities) ? [...parsed.keyAmenities] : [];
    const rejectedAmenityMatchers: Array<{ rejected: boolean; pattern: RegExp }> = [
      { rejected: explicitlyRejectsKidsClub, pattern: /kids?\s*club|children['’\s]*club/i },
      { rejected: explicitlyRejectsPool, pattern: /pool|swimming/i },
      { rejected: explicitlyRejectsKitchen, pattern: /kitchen/i },
      { rejected: explicitlyRejectsLaundry, pattern: /laundry|washer|dryer/i },
      { rejected: /\b(?:no\s+longer\s+need|don't\s+need|dont\s+need|do\s+not\s+need|not\s+needed|not\s+required|remove|forget|drop|avoid|without)\b.{0,30}\b(?:free\s+|complimentary\s+)?breakfast\b/i.test(userMessage), pattern: /breakfast/i },
    ];
    for (let i = keyAmenities.length - 1; i >= 0; i--) {
      const amenity = String(keyAmenities[i]);
      if (rejectedAmenityMatchers.some(rule => rule.rejected && rule.pattern.test(amenity))) keyAmenities.splice(i, 1);
    }
    if (reqPool && !keyAmenities.includes('Pool')) keyAmenities.push('Pool');

    const hasMandatoryCapacity = Boolean(
      parsed.hasMandatoryCapacity ||
      /\b(?:family of|party of|accommodate(?: a family of)?|accommodating|sleeps?|capacity\s*of)\s*[0-9]+/i.test(userMessage) ||
      /\b(?:room\s*capacity|minimum\s*capacity|capacity\s*for)\b/i.test(userMessage) ||
      /\b[0-9]+\s*adults?\b/i.test(userMessage)
    );

    return {
      destination: parsed.destination || familyContext?.destination || null,
      maxBudgetPerNight: typeof parsed.maxBudgetPerNight === 'number' ? parsed.maxBudgetPerNight : null,
      budgetAmount: typeof parsed.budgetAmount === 'number' ? parsed.budgetAmount : null,
      budgetScope: parsed.budgetScope || 'UNSPECIFIED',
      totalStayBudget: typeof parsed.totalStayBudget === 'number' ? parsed.totalStayBudget : null,
      stayDurationNights: typeof parsed.stayDurationNights === 'number' ? parsed.stayDurationNights : null,
      stayDurationDays: typeof parsed.stayDurationDays === 'number' ? parsed.stayDurationDays : null,
      averageNightlyBudget: typeof parsed.averageNightlyBudget === 'number' ? parsed.averageNightlyBudget : null,
      minRating: typeof parsed.minRating === 'number' ? parsed.minRating : null,
      kidsAges: finalKidsAges,
      adultsCount: rawAdults,
      childrenCount: rawChildren,
      totalGuests,
      minRoomCapacity: hasMandatoryCapacity ? (typeof parsed.minRoomCapacity === 'number' ? parsed.minRoomCapacity : totalGuests) : null,
      hasMandatoryCapacity,
      requiresInfantCare,
      requiresBabysitting,
      requiresInfantCareOrBabysitting,
      requiresCrib,
      requiresElevator,
      requiresElevatorAccess: requiresElevator,
      requiresStepFreeAccess,
      requiresStepFreeAreas: requiresStepFreeAccess,
      requiresAccessibleRoom,
      requiresAccessibleBathroom,
      requiresWheelchairRoutes,
      mandatoryRequirements,
      requiresConnectingRooms: reqConnectingRooms,
      requiresGuaranteedConnectingRooms: reqGuaranteedConnectingRooms,
      requiresKitchen: reqKitchen,
      requiresKitchenetteOrFull: !explicitlyRejectsKitchen && Boolean(parsed.requiresKitchenetteOrFull || reqKitchen),
      requiresFullKitchenOnly: !explicitlyRejectsKitchen && Boolean(parsed.requiresFullKitchenOnly),
      requiresLaundry: reqLaundry,
      requiresInSuiteLaundry: !explicitlyRejectsLaundry && Boolean(parsed.requiresInSuiteLaundry),
      hasTeens: Boolean(parsed.hasTeens) || finalKidsAges.some((a: number) => a >= 13 && a <= 17),
      requiresKidsClub: !explicitlyRejectsKidsClub && Boolean(parsed.requiresKidsClub || /kids\s*club|children['’\s]*club|child\s*care|supervised\s*(?:play|program|activities)|কিডস\s*ক্লাব/i.test(userMessage)),
      requiresPool: reqPool,
      requiresActivities: reqActivities,
      requiresChildrenActivities: reqActivities,
      requiresFamilyActivities: reqActivities,
      requiresShuttle: Boolean(parsed.requiresShuttle),
      preferredCategory: parsed.preferredCategory || null,
      keyAmenities,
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

  // Universal negation helper for amenity/facility keywords
  const isNegated = (fieldRegex: RegExp): boolean => {
    const match = lower.match(fieldRegex);
    if (!match || match.index === undefined) return false;
    const start = Math.max(0, match.index - 60);
    const end = Math.min(lower.length, match.index + match[0].length + 60);
    const windowText = lower.slice(start, end);
    const negationPatterns = /\b(?:no\s+longer\s+need|don'?t\s+need|do\s+not\s+need|forget|remove|drop|without|no\s+need\s+for|not\s+needed|not\s+required|do\s+not\s+add|don'?t\s+add|do\s+not\s+include|don'?t\s+include|do\s+not\s+want|don'?t\s+want|cancel|stop)\b/i;
    const bengaliNegationPatterns = /(?:লাগবে\s*না|দরকার\s*নেই|চাই\s*না|বাদ\s*(?:দিন|দাও)|মুছে\s*ফেলুন|যোগ\s*করবেন\s*না)/;
    return negationPatterns.test(windowText) || bengaliNegationPatterns.test(message);
  };
  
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

  // Pattern C: English & Bengali multi-age clauses e.g. "kids are 3, 7, and 11", "children aged 9 and 12", "ages: 4, 8", "age 4 and 9"
  const kidsClauseMatch = lower.match(/(?:ages?|aged)\s*(?:of|are|:)?\s*([0-9\s,& এবং ও and]+)|(?:kids?|children|বাচ্চা(?:দের)?|ছেলেমেয়ে(?:দের)?)\s+(?:of|are|aged|age|:)\s*([0-9\s,& এবং ও and]+)/i);
  const clauseNumbers = kidsClauseMatch ? (kidsClauseMatch[1] || kidsClauseMatch[2]) : null;
  if (clauseNumbers) {
    const numbers = clauseNumbers.match(/\b([0-9]{1,2})\b/g);
    if (numbers) {
      numbers.forEach(numStr => {
        const n = parseInt(numStr, 10);
        if (!isNaN(n) && n >= 0 && n <= 18 && !detectedAges.includes(n)) {
          detectedAges.push(n);
        }
      });
    }
  }

  // Pattern D: Relational child age updates e.g. "The younger child is actually 5", "older kid is 10"
  const relationalMatch = lower.match(/\b(?:the\s+)?(younger|older|first|second)\s+(?:child|kid|one)\s+(?:is|turned|now)?\s*(?:actually\s+)?([0-9]{1,2})\b/i);
  if (relationalMatch && relationalMatch[2]) {
    const targetRef = relationalMatch[1].toLowerCase();
    const newAge = parseInt(relationalMatch[2], 10);
    if (!isNaN(newAge) && newAge >= 0 && newAge <= 18 && detectedAges.length > 0) {
      if (targetRef === 'younger') {
        const minVal = Math.min(...detectedAges);
        const idx = detectedAges.indexOf(minVal);
        if (idx !== -1) detectedAges[idx] = newAge;
      } else if (targetRef === 'older') {
        const maxVal = Math.max(...detectedAges);
        const idx = detectedAges.indexOf(maxVal);
        if (idx !== -1) detectedAges[idx] = newAge;
      } else if (targetRef === 'first') {
        detectedAges[0] = newAge;
      } else if (targetRef === 'second' && detectedAges.length > 1) {
        detectedAges[1] = newAge;
      }
    } else if (!isNaN(newAge) && newAge >= 0 && newAge <= 18 && detectedAges.length === 0) {
      detectedAges.push(newAge);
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

  // 3. Infant Care vs Crib vs Babysitting Requirements
  // CRITICAL RULE 2: A crib or Pack 'n Play must not be interpreted as infant care!
  // CRITICAL RULE 3: Babysitting and supervised infant care must be separately represented!
  const requiresCrib = /crib|wooden\s*crib|full[- ]size\s*crib|bassinet/i.test(lower) || (/pack\s*['’n\s-]*play|pack-and-play/i.test(lower) && !lower.includes('only pack-and-play'));
  const requiresPackAndPlay = /pack\s*['’n\s-]*play|pack-and-play|pack\s*and\s*play|playpen|portable\s*playard/i.test(lower);
  const requiresBabysitting = !isNegated(/babysitt|babysit|বেবিসিটিং/i) && /babysitt|babysit|বেবিসিটিং/i.test(lower);
  // A negative mention must not be promoted into a supervised-care requirement.
  const explicitlyRejectsInfantCare =
    /\b(?:do\s+not\s+add|don't\s+add|dont\s+add|do\s+not\s+need|don't\s+need|dont\s+need|no\s+longer\s+need|not\s+needed|not\s+required|remove|forget|drop|avoid|without)\b.{0,45}\b(?:supervised\s+)?infant\s*care\b/i.test(lower) ||
    /\b(?:supervised\s+)?infant\s*care\b.{0,30}\b(?:not\s+needed|not\s+required|unnecessary)\b/i.test(lower);
  const requiresSupervisedInfantCare = !explicitlyRejectsInfantCare && /supervised\s*infant|infant\s*care\s*center|nursery|daycare|cr[eè]che/i.test(lower);
  const requiresBottleWarming = /bottle\s*warm|warm(?:ing)?\s*bottles/i.test(lower);
  const requiresBabyFoodPrep = /baby\s*food\s*prep|baby\s*food|puree|baby\s*puree/i.test(lower);
  const requiresInfantCare = !explicitlyRejectsInfantCare && (requiresSupervisedInfantCare || /infant\s*care|শিশু\s*যত্ন/i.test(lower));
  const requiresInfantCareOrBabysitting = /infant\s*care\s*or\s*babysitt|babysitt\s*or\s*infant\s*care/i.test(lower) || (requiresInfantCare && requiresBabysitting);

  // 3b. Accessibility Requirements
  // CRITICAL RULE 4: Elevator access must not imply step-free public access!
  // CRITICAL RULE 5: Step-free public access must not imply an accessible family room!
  const requiresElevator = /elevator|lift\s*access|lift\b/i.test(lower);
  const requiresElevatorAccess = requiresElevator;
  const requiresStepFreeAccess = /step-free|step\s*free|level\s*entry|flat\s*entry|no\s*steps|ramp\s*access/i.test(lower);
  const requiresStepFreeAreas = requiresStepFreeAccess;
  const requiresAccessibleRoom = /accessible\s*(?:family\s*)?rooms?|accessible\s*suites?|wheelchair\s*accessible\s*rooms?|ada\s*rooms?/i.test(lower);
  const requiresAccessibleBathroom = /accessible\s*bath(?:rooms?)?|roll-in\s*shower|roll\s*in\s*shower|ada\s*tub|grab\s*bars|accessible\s*sink/i.test(lower);
  const requiresWheelchairRoutes = /wheelchair[- ]accessible\s*routes?|wheelchair\s*accessibility|uses\s+a\s+wheelchair|accessible\s*paths?|wheelchair\s*pathways?|accessible\s*routes?/i.test(lower);

  // 4a. Guest Count & Room Capacity Detection
  const WORD_TO_NUM: Record<string, number> = {
    one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
    eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, twenty: 20
  };

  let totalGuests: number | null = null;
  let adultsCount: number | null = null;
  let childrenCount: number | null = null;
  let infantsCount: number | null = null;

  // Match "family of 6", "party of 6", "accommodate a family of 6", "accommodate 6", "sleeps 6", "capacity of 6"
  const familyOfMatch = lower.match(/\b(?:family of|party of|accommodate(?: a family of)?|accommodating(?: a family of)?|sleeps?|capacity\s*of|for\s*(?:a\s*family\s*of|party\s*of))\s*([0-9]{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|twenty)\b/i);
  if (familyOfMatch && familyOfMatch[1]) {
    const rawVal = familyOfMatch[1].toLowerCase();
    totalGuests = WORD_TO_NUM[rawVal] || parseInt(rawVal, 10);
  }

  // Match "X people", "X guests", "X persons" (e.g. "12 people", "party of 10 people", "room for 4 guests")
  const peopleGuestsMatch = lower.match(/\b([0-9]{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|twenty)\s*(?:people|guests|persons|জন)\b/i);
  if (peopleGuestsMatch && peopleGuestsMatch[1]) {
    const rawP = peopleGuestsMatch[1].toLowerCase();
    totalGuests = WORD_TO_NUM[rawP] || parseInt(rawP, 10);
  }

  // Adults count
  const adultsMatch = lower.match(/\b([0-9]{1,2}|one|two|three|four|five|six)\s*adults?\b/i);
  if (adultsMatch && adultsMatch[1]) {
    const rawA = adultsMatch[1].toLowerCase();
    adultsCount = WORD_TO_NUM[rawA] || parseInt(rawA, 10);
  }

  // Children count
  const kidsCountMatch =
    lower.match(/\b([0-9]{1,2}|one|two|three|four|five|six|seven|eight)\s*(?:kids?|children|বাচ্চা)\b/i) ||
    lower.match(/\b(?:kids?|children|বাচ্চা(?:দের)?)\s*(?:count|total|:|is|are)?\s*([0-9]{1,2}|one|two|three|four|five|six|seven|eight)\b/i);
  if (kidsCountMatch && (kidsCountMatch[1] || kidsCountMatch[2])) {
    const rawK = (kidsCountMatch[1] || kidsCountMatch[2]).toLowerCase();
    childrenCount = WORD_TO_NUM[rawK] || parseInt(rawK, 10);
  } else if (detectedAges.length > 0) {
    childrenCount = detectedAges.length;
  }

  // Infant count
  const infantsMatch = lower.match(/\b([0-9]{1,2}|one|two|three)\s*(?:infants?|bab(?:y|ies)|নবজাতক)\b/i);
  if (infantsMatch && infantsMatch[1]) {
    const rawI = infantsMatch[1].toLowerCase();
    infantsCount = WORD_TO_NUM[rawI] || parseInt(rawI, 10);
  } else {
    const infantAgesCount = detectedAges.filter(a => a <= 2).length;
    if (infantAgesCount > 0) infantsCount = infantAgesCount;
  }

  const hasExplicitCapacityMention = Boolean(
    familyOfMatch ||
    peopleGuestsMatch ||
    (adultsMatch && (kidsCountMatch || infantsMatch)) ||
    lower.match(/\b(?:room\s*capacity|minimum\s*capacity|capacity\s*for|accommodate\b|accommodating\b)/i)
  );

  const hasMandatoryCapacity = Boolean(
    hasExplicitCapacityMention ||
    (Array.isArray(profileAges) && profileAges.length > 0 && familyOfMatch)
  );

  if (totalGuests === null) {
    if (adultsCount !== null || childrenCount !== null || infantsCount !== null) {
      if (hasExplicitCapacityMention) {
        totalGuests = (adultsCount || 0) + (childrenCount || 0) + (infantsCount || 0);
      }
    }
  } else {
    if (adultsCount === null && childrenCount !== null) {
      adultsCount = Math.max(1, totalGuests - childrenCount - (infantsCount || 0));
    }
  }

  const minRoomCapacity = hasMandatoryCapacity && totalGuests ? totalGuests : null;

  // 4b. Connecting Rooms Requirement
  const explicitlyRejectsConnectingRooms =
    /\b(?:have\s+no|no|no\s+longer\s+need|don'?t\s+need|do\s+not\s+need|not\s+needed|not\s+required|remove|forget|drop|avoid|without)\b.{0,35}\b(?:connecting|adjoining)\s*rooms?\b/i.test(lower) ||
    /\b(?:connecting|adjoining)\s*rooms?\b[^.!?]{0,50}\b(?:(?:is|are)\s+)?(?:not\s+(?:a\s+)?requirements?|not\s+required|not\s+needed|not\s+necessary|no\s+longer\s+required)\b/i.test(lower);
  const requiresGuaranteedConnectingRooms = !explicitlyRejectsConnectingRooms && /guaranteed\s*connecting|confirmed\s*connecting|guaranteed\s*2\s*connecting/i.test(lower);
  const requiresConnectingRooms = !explicitlyRejectsConnectingRooms && (requiresGuaranteedConnectingRooms || /connecting|adjoining|2\s*bedroom|two\s*bedroom|interconnected|family\s*suite|side-by-side|কানেক্টিং/i.test(lower));

  // 4bb. Car Seats & Dietary/Allergy Requirements
  const requiresCarSeat = /car\s*seat|car-seat|child\s*seat|booster\s*seat/i.test(lower);
  const requiresAllergyDining = /allergy|allergies|dietary|gluten-free|nut-free|dairy-free/i.test(lower);

  // 4c. Kitchen Classification Requirements
  const explicitlyRejectsKitchen =
    /\b(?:no\s+longer\s+need|don't\s+need|dont\s+need|do\s+not\s+need|not\s+needed|not\s+required|remove|forget|drop|avoid|without)\b.{0,35}\b(?:full\s+|small\s+)?kitchen\b/i.test(lower);
  const requiresFullKitchenOnly = !explicitlyRejectsKitchen && /full\s*kitchen\s*only|strictly\s*full\s*kitchen/i.test(lower);
  const requiresFullKitchen = !explicitlyRejectsKitchen && (requiresFullKitchenOnly || /full\s*kitchen|fully\s*equipped\s*kitchen|full-size\s*refrigerator/i.test(lower));
  const requiresKitchenette = !explicitlyRejectsKitchen && /kitchenette/i.test(lower);
  const requiresMiniFridgeOnly = !explicitlyRejectsKitchen && /mini[- ]fridge(?:\s*only)?|small\s*fridge(?:\s*only)?/i.test(lower);
  const requiresMicrowaveOnly = !explicitlyRejectsKitchen && /microwave(?:\s*only)?/i.test(lower);
  const requiresKitchenetteOrFull = !explicitlyRejectsKitchen && (requiresKitchenette || requiresFullKitchen || /cook|stove|kitchen|রান্নাঘর/i.test(lower));
  const requiresKitchen = !explicitlyRejectsKitchen && (requiresKitchenetteOrFull || requiresFullKitchenOnly);

  // 4d. Laundry Classification Requirements
  const explicitlyRejectsLaundry =
    /\b(?:no\s+longer\s+need|don't\s+need|dont\s+need|do\s+not\s+need|not\s+needed|not\s+required|remove|forget|drop|avoid|without)\b.{0,35}\b(?:laundry|washer|dryer)\b/i.test(lower);
  const requiresInSuiteWasherDryer = !explicitlyRejectsLaundry && /in-suite\s*(?:laundry|washer|dryer)|in-room\s*(?:laundry|washer|dryer)|private\s*washer/i.test(lower);
  const requiresInSuiteLaundry = requiresInSuiteWasherDryer;
  const requiresSharedGuestLaundry = !explicitlyRejectsLaundry && /shared\s*(?:guest\s*)?laundry|communal\s*laundry|laundromat|coin[- ]operated\s*laundry/i.test(lower);
  const requiresLaundryService = !explicitlyRejectsLaundry && /laundry\s*service|valet\s*laundry|dry\s*cleaning|send-out\s*laundry/i.test(lower);
  const requiresLaundry = !explicitlyRejectsLaundry && (requiresInSuiteLaundry || requiresSharedGuestLaundry || requiresLaundryService || /guest\s*laundry|laundry(?:\s*facilities)?|washer|dryer|washing\s*machine|লন্ড্রি/i.test(lower));

  // 4e. Teens & Theme Park Shuttles
  const hasTeens = detectedAges.some(a => a >= 13 && a <= 17) || /teen|teenager|older\s*kids|কিশোর/i.test(lower);
  const requiresShuttle = !isNegated(/shuttle|শাটল/i) && /shuttle|transportation|disney\s*transport|universal\s*transport|park\s*access|skyliner|শাটল/i.test(lower);

  // 5. Price Budget per Night (supports $0, negative budgets, and positive limits)
  let maxBudget: number | null = null;
  const budgetMatch = lower.match(/(?:budget|বাজেট)\s*(?:is|of|:)?\s*(-?\s*\$|\$?\s*-?)\s*([0-9,]+)|(?<!(?:infant|child|kid|age|aged|baby)\s+)(?:under|below|less than|up to)\s*(?:is|of|:)?\s*(-?\s*\$|\$?\s*-?)\s*([0-9,]+)/i);
  const directPriceMatch = lower.match(/(?:^|\s)(?:-\$|\$-|\$)\s*([0-9,]+)(?:\s*(?:\/|\s*a\s*|\s*per\s*)night)?/i);
  const currencyMatch = lower.match(/(-?\s*[0-9,]+)\s*(?:dollar|dollars|usd|ডলার)/i);

  if (budgetMatch) {
    const rawNum = budgetMatch[2] || budgetMatch[4];
    const prefix = budgetMatch[1] || budgetMatch[3] || '';
    if (rawNum) {
      const val = parseInt(rawNum.replace(/,/g, ''), 10);
      const hasDollar = prefix.includes('$') || lower.includes('dollar') || lower.includes('usd') || lower.includes('per night');
      if (hasDollar || val >= 30) {
        maxBudget = prefix.includes('-') || val <= 0 ? 0 : val;
      }
    }
  } else if (directPriceMatch && directPriceMatch[1]) {
    const isNeg = directPriceMatch[0].includes('-');
    const val = parseInt(directPriceMatch[1].replace(/,/g, ''), 10);
    maxBudget = isNeg || val <= 0 ? 0 : val;
  } else if (currencyMatch && currencyMatch[1]) {
    const isNeg = currencyMatch[1].includes('-');
    const val = parseInt(currencyMatch[1].replace(/[^0-9]/g, ''), 10);
    maxBudget = isNeg || val <= 0 ? 0 : val;
  }

  // International currency formats (₹, €, £, AED, ISO codes, and suffix codes).
  if (maxBudget === null) {
    const parsedMoney = parseMoneyAmount(message);
    if (parsedMoney) maxBudget = parsedMoney.amount;
  }

  // Budget scope is explicit; an amount alone is never a nightly limit.
  const explicitPerNight = /\b(?:per\s+night|\/night|nightly|a\s+night)\b|(?:প্রতি\s*রাত(?:ে|ের)?|রাতের\s+জন্য|রাত্রির\s+জন্য|রাতপ্রতি)/i.test(lower);
  const explicitTotalStay = /\b(?:total(?:\s+accommodation)?\s+budget|entire\s+stay|whole\s+stay|total\s+stay|all\s+nights)\b/i.test(lower);
  const budgetAmount = maxBudget;
  const budgetScope = explicitPerNight ? 'PER_NIGHT' : explicitTotalStay ? 'TOTAL_STAY' : 'UNSPECIFIED';
  const totalStayBudget = budgetScope === 'TOTAL_STAY' ? budgetAmount : null;
  maxBudget = budgetScope === 'PER_NIGHT' ? budgetAmount : null;

  const durationWords: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 };
  const durationMatch = lower.match(/\b(?:stay(?:ing)?|spend(?:ing)?|trip|visit(?:ing)?)\s+(?:for\s+)?(\d+|a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s*(nights?|days?|weeks?)\b/i) ||
    lower.match(/\b(\d+|a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)[ -]?(nights?|days?|weeks?)\b/i);
  let stayDurationNights: number | null = null;
  let stayDurationDays: number | null = null;
  if (durationMatch) {
    const count = durationWords[durationMatch[1].toLowerCase()] ?? parseInt(durationMatch[1], 10);
    const unit = durationMatch[2].toLowerCase();
    if (Number.isFinite(count) && count > 0) {
      stayDurationNights = unit.startsWith('week') ? count * 7 : unit.startsWith('night') ? count : null;
      stayDurationDays = unit.startsWith('day') ? count : null;
    }
  }

  const averageNightlyBudget = budgetScope === 'TOTAL_STAY' && totalStayBudget !== null &&
    stayDurationNights !== null && stayDurationNights > 0
      ? Math.round((totalStayBudget / stayDurationNights) * 100) / 100
      : null;

  // 6. Preferred Category
  let preferredCategory: ParsedTripIntent['preferredCategory'] = null;
  if (lower.includes('resort') || lower.includes('রিসোর্ট')) preferredCategory = 'Resort';
  else if (lower.includes('villa') || lower.includes('ভিল্লা')) preferredCategory = 'Villa';
  else if (lower.includes('boutique')) preferredCategory = 'Boutique';
  else if (lower.includes('hotel') || lower.includes('হোটেল')) preferredCategory = 'Hotel';

  // 7. Desired Key Amenities
  const keyAmenities: string[] = [];
  const explicitlyRejectsPool =
    /\b(?:no\s+longer\s+need|don't\s+need|dont\s+need|do\s+not\s+need|not\s+needed|not\s+required|remove|forget|drop|avoid|without)\b.{0,30}\b(?:swimming\s+)?pool\b/i.test(lower);
  const requiresPool = !explicitlyRejectsPool && Boolean(
    lower.includes('pool') || lower.includes('সুইমিং pool') || lower.includes('সুইমিং पूल') || lower.includes('সুইমিং পুল') ||
    lower.includes('swimming') || lower.includes('splash')
  );
  if (requiresPool) keyAmenities.push('Pool');
  if (lower.includes('water park') || lower.includes('waterpark') || lower.includes('পানি পার্ক')) keyAmenities.push('Water Park');
  if (lower.includes('beach') || lower.includes('সৈকত')) keyAmenities.push('Beach');
  if (!/\b(?:no\s+longer\s+need|don't\s+need|dont\s+need|do\s+not\s+need|not\s+needed|not\s+required|remove|forget|drop|avoid|without)\b.{0,30}\b(?:free\s+|complimentary\s+)?breakfast\b/i.test(lower) &&
      (lower.includes('breakfast') || lower.includes('নাস্তা'))) keyAmenities.push('Breakfast');
  if (lower.includes('shuttle') || lower.includes('শাটল')) keyAmenities.push('Shuttle');
  if (!explicitlyRejectsKitchen && (lower.includes('kitchen') || lower.includes('রান্নাঘর'))) keyAmenities.push('Kitchen');
  if (lower.includes('parking') || lower.includes('গ্যারেজ')) keyAmenities.push('Parking');
  if (lower.includes('pet-friendly') || lower.includes('pet friendly') || lower.includes('dog')) keyAmenities.push('Pet Friendly');
  if (lower.includes('gym') || lower.includes('fitness')) keyAmenities.push('Fitness Center');
  if (lower.includes('spa') || lower.includes('massage')) keyAmenities.push('Spa');
  if (lower.includes('suite') || lower.includes('2-bedroom') || lower.includes('family suite')) keyAmenities.push('Family Suite');
  if (lower.includes('crib') || lower.includes('pack and play') || lower.includes('pack n play')) keyAmenities.push('Baby Gear');
  // Do not invent amenities when the user has not requested any.
  // An empty list is meaningful and must remain empty.

  const requiresActivities = !isNegated(/activit/i) && /children['’\s]*activities|activities\s+for\s+children|kids\s*activities|family\s*activit(?:y|ies)|family\s*activity\s*program|activity\s*program|kids\s*program|পারিবারিক\s*কার্যক্রম|বাচ্চাদের\s*কার্যক্রম/i.test(lower);
  const requiresChildrenActivities = requiresActivities;
  const requiresFamilyActivities = requiresActivities;

  // QA 5 Helper: Detect if an amenity is expressed as a preference rather than a mandatory requirement
  const isPref = (keywordRegex: RegExp): boolean => {
    const match = lower.match(keywordRegex);
    if (!match || match.index === undefined) return false;
    const start = Math.max(0, match.index - 70);
    const end = Math.min(lower.length, match.index + match[0].length + 70);
    const windowText = lower.slice(start, end);
    const prefTerms = /\b(ideally|preferably|prefer|preference|would be nice|would be useful|useful|nice to have|if possible|bonus if|would love|great to have|optional|if available|open to|flexible on)\b/i;
    const mandatoryTerms = /\b(must|strictly|required|mandatory|dealbreaker|need to have|have to have|essential|only|guaranteed)\b/i;
    return prefTerms.test(windowText) && !mandatoryTerms.test(windowText);
  };

  // QA 5 Requirement 2: Ask clarification when the distinction between mandatory requirements and preferences is unclear
  let isClarificationNeeded = false;
  let clarificationPrompt: string | undefined = undefined;
  const ambiguousMatch = lower.match(/\b(maybe|perhaps|thinking of|thinking about|might want|could use|could have|possibly)\s+(?:a\s+|an\s+|with\s+)?(full\s*kitchen|kitchen|in-suite\s*laundry|laundry|pool|connecting\s*rooms?|kids\s*club|infant\s*care|crib)/i);
  if (ambiguousMatch && ambiguousMatch[2]) {
    isClarificationNeeded = true;
    const fac = ambiguousMatch[2].trim();
    clarificationPrompt = `To make sure we find the best match for your family: Is having a ${fac} a strict mandatory requirement (must-have) or a flexible preference (nice-to-have)?`;
  }

  const mandatoryRequirements: string[] = [];
  const preferenceRequirements: string[] = [];

  if (minRoomCapacity && minRoomCapacity > 0) mandatoryRequirements.push('occupancy');

  if (requiresPool) {
    if (isPref(/pool|swimming|splash|পুলের/i)) preferenceRequirements.push('pool');
    else mandatoryRequirements.push('pool');
  }

  if (requiresActivities) {
    if (isPref(/activities|program/i)) preferenceRequirements.push('activities');
    else mandatoryRequirements.push('activities');
  }

  if (requiresCrib) {
    if (isPref(/crib|pack\s*['’n\s-]*play/i)) preferenceRequirements.push('crib');
    else mandatoryRequirements.push('crib');
  }
  if (requiresPackAndPlay) {
    if (isPref(/pack\s*['’n\s-]*play/i)) preferenceRequirements.push('pack_and_play');
    else mandatoryRequirements.push('pack_and_play');
  }
  if (requiresBottleWarming) mandatoryRequirements.push('bottle_warming');
  if (requiresBabyFoodPrep) mandatoryRequirements.push('baby_food_prep');
  if (requiresInfantCareOrBabysitting) {
    if (isPref(/infant\s*care|babysitt/i)) preferenceRequirements.push('infant_care_or_babysitting');
    else mandatoryRequirements.push('infant_care_or_babysitting');
  } else {
    if (requiresSupervisedInfantCare || requiresInfantCare) {
      if (isPref(/infant\s*care|nursery|daycare/i)) preferenceRequirements.push('infant_care');
      else mandatoryRequirements.push('infant_care');
    }
    if (requiresBabysitting) {
      if (isPref(/babysitt/i)) preferenceRequirements.push('babysitting');
      else mandatoryRequirements.push('babysitting');
    }
  }

  if (requiresElevatorAccess || requiresElevator) {
    if (isPref(/elevator|lift/i)) preferenceRequirements.push('elevator');
    else mandatoryRequirements.push('elevator');
  }
  if (requiresStepFreeAreas || requiresStepFreeAccess) {
    if (isPref(/step[- ]free/i)) preferenceRequirements.push('step_free');
    else mandatoryRequirements.push('step_free');
  }
  if (requiresAccessibleRoom) {
    if (isPref(/accessible\s*room/i)) preferenceRequirements.push('accessible_room');
    else mandatoryRequirements.push('accessible_room');
  }
  if (requiresAccessibleBathroom) mandatoryRequirements.push('accessible_bathroom');
  if (requiresWheelchairRoutes) mandatoryRequirements.push('wheelchair_routes');

  // Kitchen handling (QA 5: "ideally", "preferably", "would be nice" are preferences)
  if (requiresFullKitchenOnly || requiresFullKitchen) {
    if (isPref(/full\s*kitchen/i)) preferenceRequirements.push('full_kitchen');
    else mandatoryRequirements.push('full_kitchen');
  } else if (requiresKitchenette) {
    if (isPref(/kitchenette/i)) preferenceRequirements.push('kitchenette');
    else mandatoryRequirements.push('kitchenette');
  } else if (requiresMiniFridgeOnly) {
    mandatoryRequirements.push('mini_fridge');
  } else if (requiresMicrowaveOnly) {
    mandatoryRequirements.push('microwave');
  } else if (requiresKitchen) {
    if (isPref(/kitchen|cook|stove|রান্নাঘর/i)) preferenceRequirements.push('kitchen');
    else mandatoryRequirements.push('kitchen');
  }

  // Laundry handling (QA 5: "ideally", "preferably", "would be nice" are preferences)
  if (requiresInSuiteWasherDryer || requiresInSuiteLaundry) {
    if (isPref(/in-suite\s*(?:laundry|washer)|in-room\s*(?:laundry|washer)/i)) preferenceRequirements.push('in_suite_laundry');
    else mandatoryRequirements.push('in_suite_laundry');
  } else if (requiresSharedGuestLaundry) {
    if (isPref(/shared\s*(?:guest\s*)?laundry/i)) preferenceRequirements.push('shared_laundry');
    else mandatoryRequirements.push('shared_laundry');
  } else if (requiresLaundryService) {
    if (isPref(/laundry\s*service|valet\s*laundry|dry\s*cleaning/i)) preferenceRequirements.push('laundry_service');
    else mandatoryRequirements.push('laundry_service');
  } else if (requiresLaundry) {
    if (isPref(/guest\s*laundry|laundry(?:\s*facilities)?|washer|dryer|লন্ড্রি/i)) preferenceRequirements.push('laundry');
    else mandatoryRequirements.push('laundry');
  }

  if (requiresGuaranteedConnectingRooms) {
    mandatoryRequirements.push('guaranteed_connecting_rooms');
  } else if (requiresConnectingRooms) {
    if (isPref(/connecting|adjoining/i)) preferenceRequirements.push('connecting_rooms');
    else mandatoryRequirements.push('connecting_rooms');
  }

  if (requiresCarSeat) mandatoryRequirements.push('car_seat');
  if (requiresAllergyDining) mandatoryRequirements.push('allergy_dining');

  const explicitlyRejectsKidsClub =
    /\b(?:do\s+not\s+add|don't\s+add|dont\s+add|do\s+not\s+need|don't\s+need|dont\s+need|no\s+longer\s+need|not\s+needed|not\s+required|remove|forget|drop|avoid|without)\b.{0,45}\b(?:kids?\s*club|children['’\s]*club|child\s*care|supervised\s*(?:play|program|activities))\b/i.test(lower);
  const requiresKidsClub = !explicitlyRejectsKidsClub && /kids\s*club|children['’\s]*club|child\s*care|supervised\s*(?:play|program|activities)|কিডস\s*ক্লাব/i.test(lower);
  if (requiresKidsClub) {
    if (isPref(/kids\s*club/i)) preferenceRequirements.push('kids_club');
    else mandatoryRequirements.push('kids_club');
  }

  const hasMandatoryBudget = Boolean(budgetAmount !== null && (lower.includes('under') || lower.includes('below') || lower.includes('max') || lower.includes('strictly') || lower.includes('budget') || lower.includes('বাজেট')));
  if (hasMandatoryBudget) mandatoryRequirements.push('budget');

  return {
    destination,
    maxBudgetPerNight: typeof maxBudget === 'number' ? maxBudget : null,
    budgetAmount: typeof budgetAmount === 'number' ? budgetAmount : null,
    budgetCurrency: typeof budgetAmount === 'number' ? (resolveCurrencyCode(message) || 'UNKNOWN') : null,
    budgetScope,
    totalStayBudget,
    stayDurationNights,
    stayDurationDays,
    averageNightlyBudget,
    minRating: lower.includes('luxury') || lower.includes('5 star') || lower.includes('সেরা') ? 4.6 : null,
    kidsAges: detectedAges,
    adultsCount,
    childrenCount,
    infantsCount,
    totalGuests,
    minRoomCapacity,
    hasMandatoryCapacity,
    requiresInfantCare,
    requiresBabysitting,
    requiresInfantCareOrBabysitting,
    requiresCrib,
    requiresPackAndPlay,
    requiresSupervisedInfantCare,
    requiresBottleWarming,
    requiresBabyFoodPrep,
    requiresElevator,
    requiresElevatorAccess,
    requiresStepFreeAccess,
    requiresStepFreeAreas,
    requiresAccessibleRoom,
    requiresAccessibleBathroom,
    requiresWheelchairRoutes,
    mandatoryRequirements,
    preferenceRequirements,
    isClarificationNeeded,
    clarificationPrompt,
    requiresConnectingRooms,
    requiresGuaranteedConnectingRooms,
    requiresCarSeat,
    requiresAllergyDining,
    hasMandatoryBudget,
    requiresKitchen,
    requiresKitchenetteOrFull,
    requiresFullKitchenOnly,
    requiresFullKitchen,
    requiresKitchenette,
    requiresMiniFridgeOnly,
    requiresMicrowaveOnly,
    requiresLaundry,
    requiresInSuiteLaundry,
    requiresInSuiteWasherDryer,
    requiresSharedGuestLaundry,
    requiresLaundryService,
    hasTeens,
    requiresKidsClub,
    requiresPool,
    requiresActivities,
    requiresChildrenActivities,
    requiresFamilyActivities,
    requiresShuttle,
    preferredCategory,
    keyAmenities,
    summaryOfIntent: 'Family vacation request with verified kid policies',
  };
}
