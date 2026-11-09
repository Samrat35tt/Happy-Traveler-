import {
  TravelDatesRequirement,
  FamilyCompositionRequirement,
  BudgetRequirement,
  AccommodationRequirement,
  KitchenRequirement,
  LaundryRequirement,
  KidsFacilitiesRequirement,
  InfantCareRequirement,
  AccessibilityRequirement,
  DiningAllergyRequirement,
  TransportationRequirement,
  RequirementMetadataItem,
  UserFamilyContext,
} from './types';
import { classifyRequirementPriority, buildRequirementItem } from './requirement-classifier';

// Helper: Convert Bengali & Hindi numerals to Western digits
export function normalizeMultilingualNumerals(text: string): string {
  const bengaliDigits = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
  const hindiDigits = ['०', '१', '२', '३', '४', '५', '६', '७', '८', '९'];

  let normalized = text;
  bengaliDigits.forEach((digit, i) => {
    normalized = normalized.replace(new RegExp(digit, 'g'), String(i));
  });
  hindiDigits.forEach((digit, i) => {
    normalized = normalized.replace(new RegExp(digit, 'g'), String(i));
  });
  return normalized;
}

const DESTINATION_CATALOG: Record<string, { city: string; stateOrRegion?: string; country: string }> = {
  'orlando': { city: 'Orlando', stateOrRegion: 'FL', country: 'USA' },
  'অরল্যান্ডো': { city: 'Orlando', stateOrRegion: 'FL', country: 'USA' },
  'ऑरलैंडो': { city: 'Orlando', stateOrRegion: 'FL', country: 'USA' },
  'miami': { city: 'Miami', stateOrRegion: 'FL', country: 'USA' },
  'মায়ামি': { city: 'Miami', stateOrRegion: 'FL', country: 'USA' },
  'মায়ামি': { city: 'Miami', stateOrRegion: 'FL', country: 'USA' },
  'मियामी': { city: 'Miami', stateOrRegion: 'FL', country: 'USA' },
  'tampa': { city: 'Tampa', stateOrRegion: 'FL', country: 'USA' },
  'ট্যাম্পা': { city: 'Tampa', stateOrRegion: 'FL', country: 'USA' },
  'new york': { city: 'New York', stateOrRegion: 'NY', country: 'USA' },
  'নিউ ইয়র্ক': { city: 'New York', stateOrRegion: 'NY', country: 'USA' },
  'নিউইয়র্ক': { city: 'New York', stateOrRegion: 'NY', country: 'USA' },
  'san diego': { city: 'San Diego', stateOrRegion: 'CA', country: 'USA' },
  'সান দিয়েগো': { city: 'San Diego', stateOrRegion: 'CA', country: 'USA' },
  'সান দিয়েগো': { city: 'San Diego', stateOrRegion: 'CA', country: 'USA' },
  'सैन डिएगो': { city: 'San Diego', stateOrRegion: 'CA', country: 'USA' },
  'san francisco': { city: 'San Francisco', stateOrRegion: 'CA', country: 'USA' },
  'anaheim': { city: 'Anaheim', stateOrRegion: 'CA', country: 'USA' },
  'los angeles': { city: 'Los Angeles', stateOrRegion: 'CA', country: 'USA' },
  'hawaii': { city: 'Hawaii', country: 'USA' },
  'honolulu': { city: 'Honolulu', stateOrRegion: 'HI', country: 'USA' },
  'হনুলুলু': { city: 'Honolulu', stateOrRegion: 'HI', country: 'USA' },
  'cancun': { city: 'Cancun', country: 'Mexico' },
  'কানকুন': { city: 'Cancun', country: 'Mexico' },
  'ক্যানকুন': { city: 'Cancun', country: 'Mexico' },
  'paris': { city: 'Paris', country: 'France' },
  'london': { city: 'London', country: 'UK' },
  'dubai': { city: 'Dubai', country: 'UAE' },
  'দুবাই': { city: 'Dubai', country: 'UAE' },
  'दुबई': { city: 'Dubai', country: 'UAE' },
  'bali': { city: 'Bali', country: 'Indonesia' },
  'maldives': { city: 'Maldives', country: 'Maldives' },
  'মালদ্বীপ': { city: 'Maldives', country: 'Maldives' },
  'cox\'s bazar': { city: 'Cox\'s Bazar', country: 'Bangladesh' },
  'কক্সবাজার': { city: 'Cox\'s Bazar', country: 'Bangladesh' },
  'goa': { city: 'Goa', country: 'India' },
  'गोवा': { city: 'Goa', country: 'India' },
};

const STOP_WORDS = new Set([
  'a resort', 'resort', 'a hotel', 'hotel', 'villa', 'vacation', 'family resort',
  'trip', 'place', 'room', 'stay', 'holiday', 'family vacation', 'luxury resort',
  'a budget', 'budget', 'the beach', 'beach', 'request', 'site', 'booking'
]);

export interface ExtractedTravelRequirements {
  destination: {
    resolvedDestination: string | null;
    city?: string | null;
    stateOrRegion?: string | null;
    country?: string | null;
    areaOrNeighborhood?: string | null;
    rawMention?: string | null;
    alternatives?: string[];
    isMultiple: boolean;
    certainty: 'CONFIRMED' | 'INFERRED' | 'UNKNOWN' | 'CONFLICT';
  };
  dates: TravelDatesRequirement;
  familyComposition: FamilyCompositionRequirement;
  budget: BudgetRequirement;
  accommodation: AccommodationRequirement;
  kitchen: KitchenRequirement;
  laundry: LaundryRequirement;
  kidsFacilities: KidsFacilitiesRequirement;
  infantCare: InfantCareRequirement;
  accessibility: AccessibilityRequirement;
  dining: DiningAllergyRequirement;
  transportation: TransportationRequirement;
  additionalConstraints: string[];
  registry: Record<string, RequirementMetadataItem>;
}

/**
 * Deterministic and semantic requirement extraction engine for family travel.
 */
export function extractTravelRequirements(
  userMessage: string,
  familyContext?: UserFamilyContext
): ExtractedTravelRequirements {
  const normMessage = normalizeMultilingualNumerals(userMessage);
  const lower = normMessage.toLowerCase();
  const registry: Record<string, RequirementMetadataItem> = {};

  // ---------------------------------------------------------------------------
  // 1. Destination Extraction
  // ---------------------------------------------------------------------------
  let resolvedDestination: string | null = null;
  let city: string | null = null;
  let stateOrRegion: string | null = null;
  let country: string | null = null;
  let rawMention: string | null = null;
  const alternatives: string[] = [];
  let isMultiple = false;

  for (const [key, meta] of Object.entries(DESTINATION_CATALOG)) {
    if (lower.includes(key)) {
      if (!resolvedDestination) {
        city = meta.city;
        stateOrRegion = meta.stateOrRegion || null;
        country = meta.country;
        resolvedDestination = meta.stateOrRegion ? `${meta.city}, ${meta.stateOrRegion}` : (meta.country === 'USA' ? meta.city : `${meta.city}, ${meta.country}`);
        rawMention = key;
      } else if (!alternatives.includes(meta.city) && meta.city !== city) {
        alternatives.push(meta.city);
        isMultiple = true;
      }
    }
  }

  // Bengali SOV extraction ("আমরা কক্সবাজারে যাব", "অরল্যান্ডোতে যেতে চাই")
  if (!resolvedDestination) {
    const bMatch = normMessage.match(/([\u0980-\u09FFA-Za-z\s]+?)(?:ে|তে|র)?\s*(?:যাব|যেতে চাই|ভ্রমণ|ট্যুর|ঘুরতে)/i);
    if (bMatch && bMatch[1]) {
      const cand = bMatch[1].trim();
      if (cand.length >= 2 && !STOP_WORDS.has(cand.toLowerCase())) {
        resolvedDestination = cand;
        city = cand;
        rawMention = cand;
      }
    }
  }

  // Prepositional match: "in Miami", "to Orlando", "visiting San Diego"
  if (!resolvedDestination) {
    const pMatch = normMessage.match(/\b(?:in|to|at|visiting|trip to|vacation in)\s+([A-Za-z\s,]+?)(?:\s+(?:with|for|under|around|this|next|\.|$)|$)/i);
    if (pMatch && pMatch[1]) {
      const cand = pMatch[1].trim().replace(/,\s*$/, '');
      if (cand.length > 2 && !STOP_WORDS.has(cand.toLowerCase())) {
        resolvedDestination = cand;
        city = cand;
        rawMention = cand;
      }
    }
  }

  const destinationCertainty = resolvedDestination ? 'CONFIRMED' : 'UNKNOWN';
  if (resolvedDestination) {
    registry['DESTINATION'] = buildRequirementItem('destination', resolvedDestination, 'string', 'MANDATORY', 'CONFIRMED', userMessage);
  }

  // ---------------------------------------------------------------------------
  // 2. Travel Dates Extraction & Validation
  // ---------------------------------------------------------------------------
  let checkInDate: string | null = null;
  let checkOutDate: string | null = null;
  let isFlexibleDates = false;
  let approximatePeriod: string | null = null;
  let isWeekend = false;
  let isHoliday = false;

  // Check for ISO dates: YYYY-MM-DD
  const isoDates = normMessage.match(/\b([0-9]{4}-[0-9]{2}-[0-9]{2})\b/g);
  if (isoDates && isoDates.length >= 2) {
    checkInDate = isoDates[0];
    checkOutDate = isoDates[1];
  } else if (isoDates && isoDates.length === 1) {
    checkInDate = isoDates[0];
  }

  // Month + Day format: "from Dec 10 to Dec 15", "December 10 to 15, 2026"
  if (!checkInDate) {
    const monthDayMatch = lower.match(/\b(?:from\s+)?(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+([0-9]{1,2})(?:st|nd|rd|th)?(?:\s*(?:to|-)\s*(?:(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+)?([0-9]{1,2})(?:st|nd|rd|th)?)?(?:,?\s*([0-9]{4}))?/i);
    if (monthDayMatch) {
      const months: Record<string, string> = {
        jan: '01', january: '01', feb: '02', february: '02', mar: '03', march: '03',
        apr: '04', april: '04', may: '05', jun: '06', june: '06', jul: '07', july: '07',
        aug: '08', august: '08', sep: '09', september: '09', oct: '10', october: '10',
        nov: '11', november: '11', dec: '12', december: '12'
      };
      const year = monthDayMatch[5] || '2026';
      const m1 = months[monthDayMatch[1].toLowerCase().slice(0, 3)] || '01';
      const d1 = String(parseInt(monthDayMatch[2], 10)).padStart(2, '0');
      checkInDate = `${year}-${m1}-${d1}`;

      if (monthDayMatch[4]) {
        const m2 = monthDayMatch[3] ? (months[monthDayMatch[3].toLowerCase().slice(0, 3)] || m1) : m1;
        const d2 = String(parseInt(monthDayMatch[4], 10)).padStart(2, '0');
        checkOutDate = `${year}-${m2}-${d2}`;
      }
    }
  }

  // Check flexible / approximate dates
  if (/\b(?:flexible\s*dates?|dates?\s*(?:are\s*)?flexible|anytime|whenever)\b/i.test(lower)) {
    isFlexibleDates = true;
  }
  const approxMatch = lower.match(/\b(?:next\s+(?:month|week|summer|weekend)|this\s+(?:summer|spring|fall|winter|weekend)|in\s+(?:july|august|december|spring|summer|fall|winter)|spring\s*break|summer\s*break|christmas|thanksgiving)\b/i);
  if (approxMatch) {
    approximatePeriod = approxMatch[0];
  }
  if (/\b(?:weekend|weekends)\b/i.test(lower)) {
    isWeekend = true;
  }
  if (/\b(?:christmas|thanksgiving|holiday|new\s*year|easter|spring\s*break)\b/i.test(lower)) {
    isHoliday = true;
  }

  // Validation: checkOutDate must be after checkInDate
  if (checkInDate && checkOutDate) {
    if (new Date(checkOutDate) <= new Date(checkInDate)) {
      // Invalidate invalid order
      checkOutDate = null;
    }
  }

  const datesCertainty = (checkInDate && checkOutDate) ? 'CONFIRMED' : (approximatePeriod || isFlexibleDates ? 'INFERRED' : 'UNKNOWN');
  const dates: TravelDatesRequirement = {
    checkInDate,
    checkOutDate,
    isFlexible: isFlexibleDates,
    approximatePeriod,
    isWeekendTravel: isWeekend,
    isHolidayTravel: isHoliday,
    certainty: datesCertainty,
  };
  if (checkInDate) {
    registry['DATES'] = buildRequirementItem('dates', dates, 'object', 'PREFERRED', datesCertainty, userMessage);
  }

  // ---------------------------------------------------------------------------
  // 3. Family Composition & Age Bands
  // ---------------------------------------------------------------------------
  let adultsCount: number | null = null;
  let childrenCount: number | null = null;
  let infantsCount: number | null = null;
  const detectedAges: number[] = [];

  // Parse adults count
  const adultMatch = lower.match(/(?:^|\s|\b)([0-9]{1,2}|one|two|three|four|five|six|seven|eight|এক|দুই|তিন|চার|পাঁচ|ছয়|दो|तीन|चार)\s*(?:জন\s*)?(?:adults?|grown[- ]ups?|বাবা-মা|वयस्क|প্রাপ্তবয়স্ক)/i) ||
    lower.match(/\b(?:couple|husband\s+and\s+wife|(?:my\s+)?partner\s+and\s+(?:me|i)|me\s+and\s+my\s+wife|me\s+and\s+my\s+husband)\b|(?:দম্পতি|স্বামী-স্ত্রী)/i);

  if (adultMatch) {
    const wordNums: Record<string, number> = {
      one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8,
      'এক': 1, 'দুই': 2, 'তিন': 3, 'চার': 4, 'পাঁচ': 5, 'ছয়': 6,
      'दो': 2, 'तीन': 3, 'चार': 4,
    };
    if (adultMatch[0].includes('couple') || adultMatch[0].includes('husband') || adultMatch[0].includes('wife') || adultMatch[0].includes('partner')) {
      adultsCount = 2;
    } else if (adultMatch[1]) {
      adultsCount = wordNums[adultMatch[1].toLowerCase()] || parseInt(adultMatch[1], 10);
    }
  }

  // Parse children count
  const childMatch = lower.match(/(?:^|\s|\b)([0-9]{1,2}|one|two|three|four|five|six|এক|দুই|তিন|চার|दो|तीन|चार)\s*(?:জন\s*)?(?:kids?|child(?:ren)?|বাচ্চা(?:রা|দের)?|বাচ্চার|बच्च(?:े|ा|ों)?)/i);
  if (childMatch && childMatch[1]) {
    const wordNums: Record<string, number> = {
      one: 1, two: 2, three: 3, four: 4, five: 5, six: 6,
      'এক': 1, 'দুই': 2, 'তিন': 3, 'চার': 4,
      'दो': 2, 'तीन': 3, 'चार': 4,
    };
    childrenCount = wordNums[childMatch[1].toLowerCase()] || parseInt(childMatch[1], 10);
  }

  // Parse infants count
  if (/\b(?:a\s+baby|an?\s+infant|one\s+infant|one\s+baby|একটি\s+বাচ্চা|एक\s+बच्चा)\b/i.test(lower)) {
    infantsCount = 1;
  } else {
    const infantMatch = lower.match(/\b([0-9]{1,2}|one|two|three|এক|দুই)\s*(?:infants?|bab(?:y|ies))\b/i);
    if (infantMatch && infantMatch[1]) {
      const wordNums: Record<string, number> = { one: 1, two: 2, three: 3, 'এক': 1, 'দুই': 2 };
      infantsCount = wordNums[infantMatch[1].toLowerCase()] || parseInt(infantMatch[1], 10);
    }
  }

  // Parse kids ages: e.g. "4-year-old", "aged 7", "4 and 1 year old", "5 months old"
  const ageRegex = /\b([0-9]{1,2})\s*(?:years?|yrs?|yo|yr|বছর|साल)?\s*(?:old)?\b/gi;
  // Specific pattern for "X year old"
  const compoundAgeRegex = /\b([0-9]{1,2})\s*[- ](?:year|yr)[- ]old\b/gi;
  let cMatch: RegExpExecArray | null;
  while ((cMatch = compoundAgeRegex.exec(normMessage)) !== null) {
    const a = parseInt(cMatch[1], 10);
    if (!isNaN(a) && a <= 17 && !detectedAges.includes(a)) {
      detectedAges.push(a);
    }
  }

  const listAgeMatch = lower.match(/(?:kids?|children|ages?|বাচ্চাদের\s*বয়স|বাচ্চা)\s*(?:are|of|aged)?\s*([0-9]{1,2}(?:\s*(?:,|and|&|ও)\s*[0-9]{1,2})*)/i);
  if (listAgeMatch && listAgeMatch[1]) {
    const nums = listAgeMatch[1].match(/[0-9]{1,2}/g);
    if (nums) {
      nums.forEach(n => {
        const val = parseInt(n, 10);
        if (!isNaN(val) && val <= 17 && !detectedAges.includes(val)) {
          detectedAges.push(val);
        }
      });
    }
  }

  // Check month-old baby: e.g. "6 months old" -> age 0 or 1
  if (/\b[0-9]{1,2}\s*(?:months?|মাস|महीने)\s*(?:old)?\b/i.test(lower)) {
    if (!detectedAges.includes(0)) detectedAges.push(0);
    if (!infantsCount) infantsCount = 1;
  }

  const hasNoKidsOverride = /\b(?:no\s+(?:kids?|children)|just\s+(?:the\s+)?adults?|without\s+(?:kids?|children)|only\s+adults?|just\s+(?:my\s+)?partner\s+and\s+(?:me|i)|just\s+(?:the\s+)?two\s+of\s+us)\b/i.test(lower);
  if (hasNoKidsOverride) {
    childrenCount = 0;
    infantsCount = 0;
  }

  // If familyContext has profile members and current message didn't specify ages, inherit cleanly
  if (!hasNoKidsOverride && detectedAges.length === 0 && familyContext?.familyMembers && familyContext.familyMembers.length > 0) {
    familyContext.familyMembers.forEach(m => {
      if (typeof m.age === 'number' && m.age <= 17) {
        detectedAges.push(m.age);
      }
    });
    if (infantsCount === null) {
      const infs = familyContext.familyMembers.filter(m => m.relationship === 'infant' || m.age <= 2).length;
      if (infs > 0) infantsCount = infs;
    }
    if (childrenCount === null) {
      const chs = familyContext.familyMembers.filter(m => m.relationship === 'child' && m.age > 2).length;
      if (chs > 0) childrenCount = chs;
    }
    if (adultsCount === null) {
      adultsCount = (familyContext.familyMembers.filter(m => m.relationship === 'partner' || m.age >= 18).length) + 1;
    }
  }

  // Total guests calculation
  const totalGuests = (adultsCount || 0) + (childrenCount || 0) + (infantsCount || 0) ||
    (detectedAges.length > 0 ? (adultsCount || 2) + detectedAges.length : null);

  // Age bands
  const ageBands = {
    infants: detectedAges.filter(a => a <= 2).length + (infantsCount && !detectedAges.some(a => a <= 2) ? infantsCount : 0),
    toddlers: detectedAges.filter(a => a >= 3 && a <= 4).length,
    children: detectedAges.filter(a => a >= 5 && a <= 12).length,
    teens: detectedAges.filter(a => a >= 13 && a <= 17).length,
    adults: adultsCount || (totalGuests ? Math.max(1, totalGuests - detectedAges.length) : 0),
  };

  const familyCertainty = totalGuests ? 'CONFIRMED' : 'UNKNOWN';
  const familyComposition: FamilyCompositionRequirement = {
    adultsCount,
    childrenCount,
    infantsCount,
    totalGuests,
    kidsAges: detectedAges,
    ageBands,
    certainty: familyCertainty,
  };

  if (totalGuests) {
    registry['FAMILY_COMPOSITION'] = buildRequirementItem('family_composition', familyComposition, 'object', 'MANDATORY', familyCertainty, userMessage);
  }

  // ---------------------------------------------------------------------------
  // 4. Budget Extraction
  // ---------------------------------------------------------------------------
  let minBudget: number | null = null;
  let maxBudget: number | null = null;
  let approxNightly: number | null = null;
  let totalTripBudget: number | null = null;
  let budgetType: 'NIGHTLY' | 'TOTAL_STAY' | 'TOTAL_TRIP' | 'UNKNOWN' = 'UNKNOWN';
  let currency = 'USD';
  let isBudgetFlexible = false;
  let isBudgetExact = false;

  // Currency detection
  if (/[\$]|usd|dollars?/i.test(lower)) currency = 'USD';
  else if (/[৳]|bdt|টাকা/i.test(lower)) currency = 'BDT';
  else if (/[₹]|inr|rupees?/i.test(lower)) currency = 'INR';
  else if (/[€]|eur|euros?/i.test(lower)) currency = 'EUR';
  else if (/[£]|gbp|pounds?/i.test(lower)) currency = 'GBP';

  // Budget patterns
  const budgetMatch = lower.match(/(?:budget|around|under|below|max|up\s+to|strictly|less\s+than|\$|৳|₹)\s*[\$৳₹]?\s*([0-9]{2,5})(?:\s*(?:to|-)\s*[\$৳₹]?\s*([0-9]{2,5}))?(?:\s*(?:per\s*night|\/night|nightly|total|for\s*the\s*trip))?/i);
  if (budgetMatch && budgetMatch[1]) {
    const val1 = parseInt(budgetMatch[1], 10);
    const val2 = budgetMatch[2] ? parseInt(budgetMatch[2], 10) : null;

    if (val2 && val2 > val1) {
      minBudget = val1;
      maxBudget = val2;
    } else {
      maxBudget = val1;
    }

    if (/total|for\s*the\s*trip|entire\s*stay/i.test(lower)) {
      budgetType = 'TOTAL_TRIP';
      totalTripBudget = maxBudget;
    } else {
      budgetType = 'NIGHTLY';
      approxNightly = maxBudget;
    }

    if (/\b(?:around|approx|approximately|about|roughly)\b/i.test(lower)) {
      isBudgetFlexible = true;
    }
    if (/\b(?:strictly|under|max|no\s+more\s+than|hard\s+cap)\b/i.test(lower)) {
      isBudgetExact = true;
    }
  }

  const budgetCertainty = maxBudget ? 'CONFIRMED' : 'UNKNOWN';
  const budgetPriority = isBudgetExact ? 'MANDATORY' : (maxBudget ? 'PREFERRED' : 'NOT_SPECIFIED');
  const budget: BudgetRequirement = {
    minBudget,
    maxBudget,
    approximateNightly: approxNightly,
    totalTripBudget,
    budgetType,
    currency,
    isFlexible: isBudgetFlexible,
    isExact: isBudgetExact,
    certainty: budgetCertainty,
  };

  if (maxBudget) {
    registry['BUDGET'] = buildRequirementItem('budget', budget, 'object', budgetPriority, budgetCertainty, userMessage);
  }

  // ---------------------------------------------------------------------------
  // 5. Accommodation Requirements
  // ---------------------------------------------------------------------------
  let hotelCategory: 'Resort' | 'Hotel' | 'Villa' | 'Boutique' | 'Apartment' | 'All' | null = null;
  if (/resort|রিসোর্ট/i.test(lower)) hotelCategory = 'Resort';
  else if (/villa|ভিল্লা/i.test(lower)) hotelCategory = 'Villa';
  else if (/boutique/i.test(lower)) hotelCategory = 'Boutique';
  else if (/apartment|flat/i.test(lower)) hotelCategory = 'Apartment';
  else if (/hotel|হোটেল/i.test(lower)) hotelCategory = 'Hotel';

  // Connecting rooms
  const connectingMatch = lower.match(/\b(connecting\s*rooms?|adjoining\s*rooms?)\b/i);
  const guaranteedConnMatch = lower.match(/\b(?:guaranteed|confirmed)\s*(?:connecting\s*rooms?)\b/i);
  const connPriority = classifyRequirementPriority(lower, /\b(?:connecting|adjoining)\s*rooms?\b/i);

  const accommodation: AccommodationRequirement = {
    hotelCategory,
    numberOfRooms: lower.match(/\b([0-9])\s*rooms?\b/i) ? parseInt(lower.match(/\b([0-9])\s*rooms?\b/i)![1], 10) : null,
    numberOfBedrooms: lower.match(/\b([0-9])\s*bedrooms?\b/i) ? parseInt(lower.match(/\b([0-9])\s*bedrooms?\b/i)![1], 10) : null,
    minCapacity: totalGuests,
    connectingRooms: {
      requested: Boolean(connectingMatch),
      guaranteedRequired: Boolean(guaranteedConnMatch),
      priority: guaranteedConnMatch ? 'MANDATORY' : connPriority.priority,
      certainty: connectingMatch ? 'CONFIRMED' : 'UNKNOWN',
    },
    suitePreference: /suite|suites/i.test(lower),
    separateSleepingAreas: /separate\s*(?:sleeping|bedroom|room)/i.test(lower),
  };

  // ---------------------------------------------------------------------------
  // 6. Kitchen Requirements
  // ---------------------------------------------------------------------------
  let kitchenType: KitchenRequirement['type'] = 'UNKNOWN';
  if (/\b(?:full\s*kitchen|proper\s*kitchen|complete\s*kitchen|full-size\s*kitchen)\b/i.test(lower)) {
    kitchenType = 'FULL_KITCHEN';
  } else if (/\b(?:kitchenette)\b/i.test(lower)) {
    kitchenType = 'KITCHENETTE';
  } else if (/\b(?:microwave\s*only)\b/i.test(lower)) {
    kitchenType = 'MICROWAVE_ONLY';
  } else if (/\b(?:mini[- ]fridge\s*only|small\s*fridge\s*only)\b/i.test(lower)) {
    kitchenType = 'MINI_FRIDGE_ONLY';
  } else if (/\b(?:kitchen|cooking\s*facilities|cook|stove)\b|(?:রান্নাঘর|किचन)/i.test(lower)) {
    kitchenType = 'ANY_COOKING';
  } else if (/\b(?:no\s+kitchen|don'?t\s+need\s+(?:a\s+)?kitchen)\b/i.test(lower)) {
    kitchenType = 'NONE';
  }

  const kitchenPriorityResult = classifyRequirementPriority(lower, /\b(?:kitchen|kitchenette|cooking|microwave|fridge)\b|(?:রান্নাঘর|किचन)/i);
  const kitchen: KitchenRequirement = {
    type: kitchenType,
    priority: kitchenPriorityResult.priority,
    certainty: kitchenType !== 'UNKNOWN' ? 'CONFIRMED' : 'UNKNOWN',
    rawMention: kitchenPriorityResult.matchedKeywords[0],
  };
  if (kitchenType !== 'UNKNOWN') {
    registry['KITCHEN'] = buildRequirementItem('kitchen', kitchen, 'object', kitchen.priority, kitchen.certainty, userMessage);
  }

  // ---------------------------------------------------------------------------
  // 7. Laundry Requirements
  // ---------------------------------------------------------------------------
  let laundryType: LaundryRequirement['type'] = 'UNKNOWN';
  if (/\b(?:in[- ]suite\s*(?:washer|laundry)|in[- ]room\s*(?:washer|laundry)|washer\s*(?:and|&)\s*dryer)\b/i.test(lower)) {
    laundryType = 'IN_SUITE_WASHER_DRYER';
  } else if (/\b(?:shared\s*(?:guest\s*)?laundry|guest\s*laundry|self[- ]service\s*laundry|laundromat)\b/i.test(lower)) {
    laundryType = 'SHARED_GUEST_LAUNDRY';
  } else if (/\b(?:valet\s*laundry|laundry\s*service|dry\s*cleaning)\b/i.test(lower)) {
    laundryType = 'LAUNDRY_SERVICE';
  } else if (/\b(?:laundry|washing\s*machine|লন্ড্রি)\b/i.test(lower)) {
    laundryType = 'ANY_LAUNDRY';
  } else if (/\b(?:no\s+laundry|don'?t\s+need\s+laundry)\b/i.test(lower)) {
    laundryType = 'NONE';
  }

  const laundryPriorityResult = classifyRequirementPriority(lower, /\b(?:laundry|washer|dryer|washing\s*machine|লন্ড্রি)\b/i);
  const laundry: LaundryRequirement = {
    type: laundryType,
    priority: laundryPriorityResult.priority,
    certainty: laundryType !== 'UNKNOWN' ? 'CONFIRMED' : 'UNKNOWN',
    rawMention: laundryPriorityResult.matchedKeywords[0],
  };
  if (laundryType !== 'UNKNOWN') {
    registry['LAUNDRY'] = buildRequirementItem('laundry', laundry, 'object', laundry.priority, laundry.certainty, userMessage);
  }

  // ---------------------------------------------------------------------------
  // 8. Kids Facilities Requirements
  // ---------------------------------------------------------------------------
  const kidsClubMatch = /\b(?:kids\s*club|children['’\s]*club|child\s*care|supervised\s*(?:play|program)|কিডস\s*ক্লাব)\b/i.test(lower);
  const teenMatch = /\b(?:teen\s*(?:club|activities|lounge)|activities\s+for\s+teens?)\b/i.test(lower);
  const poolMatch = /\b(?:pool|swimming|splash\s*pad|water\s*park|পুলের?)\b/i.test(lower);
  const kidsPoolMatch = /\b(?:kids\s*pool|children['’\s]*pool|toddler\s*pool|splash\s*pad)\b/i.test(lower);

  const kidsClubPriority = classifyRequirementPriority(lower, /\b(?:kids\s*club|children['’\s]*club)\b/i);
  const poolPriority = classifyRequirementPriority(lower, /\b(?:pool|swimming|splash)\b/i);

  const kidsFacilities: KidsFacilitiesRequirement = {
    kidsClub: {
      requested: kidsClubMatch,
      priority: kidsClubPriority.priority,
      certainty: kidsClubMatch ? 'CONFIRMED' : 'UNKNOWN',
    },
    teenActivities: {
      requested: teenMatch,
      priority: teenMatch ? 'PREFERRED' : 'NOT_SPECIFIED',
      certainty: teenMatch ? 'CONFIRMED' : 'UNKNOWN',
    },
    pool: {
      requested: poolMatch,
      kidsPoolRequired: kidsPoolMatch,
      priority: poolPriority.priority,
      certainty: poolMatch ? 'CONFIRMED' : 'UNKNOWN',
    },
    playground: /playground|play\s*area/i.test(lower),
    supervisedActivities: /supervised\s*(?:activities|play|care)/i.test(lower),
  };

  // ---------------------------------------------------------------------------
  // 9. Infant & Childcare Requirements
  // ---------------------------------------------------------------------------
  const supervisedInfantCareMatch = /\b(?:supervised\s*infant\s*care|nursery|licensed\s*(?:daycare|infant\s*care)|infant\s*daycare)\b/i.test(lower);
  const infantCareMatch = supervisedInfantCareMatch || /\b(?:infant\s*care|baby\s*care|ছোটদের\s*যত্ন)\b/i.test(lower);
  const babysittingMatch = /\b(?:babysitt(?:ing|er)|childcare\s*service)\b/i.test(lower);
  const cribMatch = /\b(?:crib|pack\s*['’n\s-]*play|baby\s*cot|toddler\s*bed)\b/i.test(lower);

  const infantCarePriority = classifyRequirementPriority(lower, /\b(?:infant\s*care|baby\s*care|nursery)\b/i);
  const babysittingPriority = classifyRequirementPriority(lower, /\b(?:babysitt|childcare)\b/i);

  const infantCare: InfantCareRequirement = {
    infantCare: {
      requested: infantCareMatch,
      supervisedRequired: supervisedInfantCareMatch,
      priority: infantCarePriority.priority,
      certainty: infantCareMatch ? 'CONFIRMED' : (ageBands.infants > 0 ? 'INFERRED' : 'UNKNOWN'),
    },
    babysitting: {
      requested: babysittingMatch,
      priority: babysittingPriority.priority,
      certainty: babysittingMatch ? 'CONFIRMED' : 'UNKNOWN',
    },
    cribOrCot: {
      requested: cribMatch,
      type: /pack\s*['’n\s-]*play/i.test(lower) ? 'PACK_AND_PLAY' : (cribMatch ? 'CRIB' : 'NONE'),
      priority: cribMatch ? 'PREFERRED' : (ageBands.infants > 0 ? 'PREFERRED' : 'NOT_SPECIFIED'),
      certainty: cribMatch ? 'CONFIRMED' : (ageBands.infants > 0 ? 'INFERRED' : 'UNKNOWN'),
    },
    highChair: /high\s*chair/i.test(lower),
    bottleWarming: /bottle\s*warm(?:ing|er)/i.test(lower),
    babyFoodPrep: /baby\s*food\s*prep/i.test(lower),
  };

  // ---------------------------------------------------------------------------
  // 10. Accessibility Requirements
  // ---------------------------------------------------------------------------
  const wheelchairMatch = /\b(?:wheelchair|handicap|disabled\s*access)\b/i.test(lower);
  const stepFreeMatch = /\b(?:step[- ]free|flat\s*entry|level\s*entry|no\s*steps)\b/i.test(lower);
  const accRoomMatch = /\b(?:accessible\s*rooms?|ada\s*rooms?)\b/i.test(lower);
  const accBathMatch = /\b(?:roll[- ]in\s*shower|grab\s*bars|accessible\s*bathroom)\b/i.test(lower);
  const elevatorMatch = /\b(?:elevator|lift)\b/i.test(lower);

  const accPriority = classifyRequirementPriority(lower, /\b(?:wheelchair|accessible|step[- ]free|roll[- ]in\s*shower|grab\s*bars|elevator)\b/i);

  const accessibility: AccessibilityRequirement = {
    wheelchairAccessible: wheelchairMatch,
    stepFreeAccess: stepFreeMatch,
    accessibleRoom: accRoomMatch,
    accessibleBathroom: accBathMatch,
    elevatorRequired: elevatorMatch,
    priority: accPriority.priority,
    certainty: (wheelchairMatch || stepFreeMatch || accRoomMatch || accBathMatch || elevatorMatch) ? 'CONFIRMED' : 'UNKNOWN',
  };

  // ---------------------------------------------------------------------------
  // 11. Dining & Allergy Requirements
  // ---------------------------------------------------------------------------
  const dietary: string[] = [];
  if (/halal|হালাল/i.test(lower)) dietary.push('halal');
  if (/kosher/i.test(lower)) dietary.push('kosher');
  if (/vegan/i.test(lower)) dietary.push('vegan');
  else if (/vegetarian/i.test(lower)) dietary.push('vegetarian');
  if (/gluten[- ]free/i.test(lower)) dietary.push('gluten-free');

  const allergies: string[] = [];
  if (/peanut|nut\s*allergy/i.test(lower)) allergies.push('peanuts');
  if (/dairy|milk\s*allergy|lactose/i.test(lower)) allergies.push('dairy');
  if (/seafood|shellfish/i.test(lower)) allergies.push('seafood');
  if (/egg\s*allergy/i.test(lower)) allergies.push('eggs');

  const diningPriority = classifyRequirementPriority(lower, /\b(?:halal|kosher|vegetarian|vegan|gluten[- ]free|allerg(?:y|ies)|dining)\b/i);
  const dining: DiningAllergyRequirement = {
    dietaryRestrictions: dietary,
    allergies,
    childFriendlyDining: /kid[- ]friendly\s*dining|children['’\s]*menu/i.test(lower),
    priority: diningPriority.priority,
    certainty: (dietary.length > 0 || allergies.length > 0) ? 'CONFIRMED' : 'UNKNOWN',
  };

  // ---------------------------------------------------------------------------
  // 12. Transportation Requirements
  // ---------------------------------------------------------------------------
  const shuttleMatch = /\b(?:shuttle|airport\s*shuttle|theme\s*park\s*shuttle|free\s*shuttle)\b/i.test(lower);
  let shuttleType: TransportationRequirement['shuttleType'] = 'ANY';
  if (/theme\s*park\s*shuttle/i.test(lower)) shuttleType = 'THEME_PARK';
  else if (/airport\s*shuttle/i.test(lower)) shuttleType = 'AIRPORT';
  else if (/attraction\s*shuttle/i.test(lower)) shuttleType = 'LOCAL_ATTRACTION';

  const transPriority = classifyRequirementPriority(lower, /\b(?:shuttle|transfer|car\s*seat|airport\s*transport)\b/i);
  const transportation: TransportationRequirement = {
    airportTransfer: /airport\s*(?:transfer|pickup|transportation)/i.test(lower),
    shuttleRequired: shuttleMatch,
    shuttleType: shuttleMatch ? shuttleType : undefined,
    carRentalNeeded: /rental\s*car|rent\s*a\s*car/i.test(lower),
    childCarSeatRequired: /car\s*seats?|booster\s*seat/i.test(lower),
    publicTransitAccess: /metro|subway|bus\s*stop|transit/i.test(lower),
    priority: transPriority.priority,
    certainty: (shuttleMatch || /airport|car\s*seat/i.test(lower)) ? 'CONFIRMED' : 'UNKNOWN',
  };

  const additionalConstraints: string[] = [];
  if (/beachfront|oceanfront|on\s+the\s+beach/i.test(lower)) additionalConstraints.push('beachfront');
  if (/water\s*park|waterslide/i.test(lower)) additionalConstraints.push('waterpark');
  if (/quiet|peaceful/i.test(lower)) additionalConstraints.push('quiet');

  return {
    destination: {
      resolvedDestination,
      city,
      stateOrRegion,
      country,
      rawMention,
      alternatives,
      isMultiple,
      certainty: destinationCertainty,
    },
    dates,
    familyComposition,
    budget,
    accommodation,
    kitchen,
    laundry,
    kidsFacilities,
    infantCare,
    accessibility,
    dining,
    transportation,
    additionalConstraints,
    registry,
  };
}
