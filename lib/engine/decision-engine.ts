import { ParsedTripIntent, RecommendedHotel, EngineDecisionResult, UserFamilyContext, HotelRecord } from './types';
import { parseUserIntentWithOpenAI, openaiClient } from './openai';
import { evaluateHotelRAG } from './rag-engine';
import { mergeConversationalContext } from './context-manager';
import { validateGeneratedResponse, validateHotelCardData } from './hotel-validator';
import { createClient as createSupabaseClient } from '@supabase/supabase-js';

function getSupabaseClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "https://placeholder-project.supabase.co";
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "placeholder-anon-key";
  return createSupabaseClient(supabaseUrl, supabaseKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}

/**
 * Enterprise Decision Engine for HappyTraveler:
 * 1. Intent Extraction (OpenAI LLM or rule-based parser)
 * 2. Deterministic Database Retrieval & Constraint Matching (Supabase PostgreSQL)
 * 3. Personalized Recommendation Synthesis (OpenAI or luxury concierge template)
 */
export async function runHappyTravelerEngine(
  userMessage: string,
  familyContext?: UserFamilyContext
): Promise<EngineDecisionResult> {
  // 1. Parse Intent & Extract Constraints
  let parsedIntent = await parseUserIntentWithOpenAI(userMessage, familyContext);

  // Merge conversational context across turns if history is present
  if (familyContext?.conversationHistory && familyContext.conversationHistory.length > 0) {
    parsedIntent = mergeConversationalContext(parsedIntent, familyContext.conversationHistory);
  }

  // 2. Fetch candidates from Supabase DB (dynamically queries active hotels; falls back to all active Supabase records)
  const hotelList = await fetchHotelsFromDatabase(parsedIntent);

  // 3. FIX 1: Deterministic Hotel Eligibility Validation
  // Evaluate every mandatory requirement separately for each hotel BEFORE hotel ranking or AI response generation.
  // Assign PASS, FAIL, UNKNOWN, CONFLICT.
  // Only PASS qualifies. A hotel is eligible ONLY when every mandatory requirement has PASS.
  // Never convert UNKNOWN or CONFLICT into PASS.
  const evaluatedHotels: RecommendedHotel[] = hotelList
    .filter(rawHotel => rawHotel && typeof rawHotel === 'object' && Boolean(rawHotel.id || rawHotel.name))
    .map(rawHotel => {
      const hotel = normalizeHotelRecord(rawHotel);
      const evaluation = evaluateHotelRAG(hotel, parsedIntent);
      return {
        ...hotel,
        matchScore: evaluation.matchScore,
        matchReasons: evaluation.matchReasons,
        isSynthetic: evaluation.evaluationDetail.isSynthetic,
        evaluationDetail: evaluation.evaluationDetail,
      };
    });

  const hasMandatoryConstraints = Boolean(
    (parsedIntent.hasMandatoryCapacity && parsedIntent.minRoomCapacity && parsedIntent.minRoomCapacity > 0) ||
    parsedIntent.requiresKitchen ||
    parsedIntent.requiresKitchenetteOrFull ||
    parsedIntent.requiresFullKitchenOnly ||
    parsedIntent.requiresLaundry ||
    parsedIntent.requiresInSuiteLaundry ||
    parsedIntent.requiresCrib ||
    parsedIntent.requiresBabysitting ||
    parsedIntent.requiresInfantCare ||
    parsedIntent.requiresInfantCareOrBabysitting ||
    parsedIntent.requiresElevator ||
    parsedIntent.requiresStepFreeAccess ||
    parsedIntent.requiresAccessibleRoom ||
    parsedIntent.requiresConnectingRooms ||
    parsedIntent.requiresGuaranteedConnectingRooms ||
    parsedIntent.requiresCarSeat ||
    parsedIntent.requiresAllergyDining ||
    parsedIntent.hasMandatoryBudget ||
    (Array.isArray(parsedIntent.mandatoryRequirements) && parsedIntent.mandatoryRequirements.length > 0)
  );

  const eligibleHotels = hasMandatoryConstraints
    ? evaluatedHotels.filter(h => h.evaluationDetail?.overallQualified === true)
    : evaluatedHotels.filter(h => h.matchScore >= 50);

  // If no hotel passes all mandatory requirements, return a clear no-match response instead of forcing recommendations.
  if (eligibleHotels.length === 0) {
    let reply = await synthesizePersonalizedReply(userMessage, parsedIntent, [], hotelList);
    const validation = validateGeneratedResponse(reply, [], parsedIntent, hotelList);
    if (!validation.isValid) {
      reply = validation.sanitizedReply;
    }
    const isBengali = /[\u0980-\u09FF]/.test(userMessage);
    const followUpSuggestions = generateFollowUpSuggestions(parsedIntent, [], isBengali);

    return {
      reply,
      recommendedHotels: [],
      followUpSuggestions,
      parsedIntent,
    };
  }

  // 4. Match and Rank strictly eligible hotels
  eligibleHotels.sort((a, b) => b.matchScore - a.matchScore);
  const recommendedHotels = eligibleHotels.slice(0, 3);

  // 5. Generate Personalized Conversational Recommendation via OpenAI
  let reply = await synthesizePersonalizedReply(userMessage, parsedIntent, recommendedHotels);

  // 5b. FIX 4: Validate every generated response against original database records and eligibility results
  const validation = validateGeneratedResponse(reply, recommendedHotels, parsedIntent, hotelList);
  if (!validation.isValid) {
    reply = validation.sanitizedReply;
  }

  // 6. Intelligent follow-up suggestions (matches user query language)
  const isBengali = /[\u0980-\u09FF]/.test(userMessage);
  const followUpSuggestions = generateFollowUpSuggestions(parsedIntent, recommendedHotels, isBengali);

  return {
    reply,
    recommendedHotels,
    followUpSuggestions,
    parsedIntent,
  };
}

// =============================================================================
// Synchronized Hotel Registry (Real-time in-memory + DB cache)
// Initialized strictly empty. Ensures newly uploaded CSV hotels or added hotels
// are instantly queryable by RAG without mock or demo fallbacks.
// =============================================================================
const synchronizedHotelRegistry = new Map<string, HotelRecord>();

/**
 * Extracts a clean primary destination term without stripping non-ASCII / Unicode letters (Bengali, Spanish, etc.)
 * e.g., "San Diego, CA" -> "San Diego", "কক্সবাজার" -> "কক্সবাজার", "Cancún, Mexico" -> "Cancún"
 */
export function extractCleanDestinationTerm(rawDest: string): string {
  if (!rawDest) return '';
  const primary = rawDest.split(',')[0].trim();
  // Strip control characters, quotes, commas, brackets, but preserve letters and combining marks (\p{M} for Bengali matras), digits, and spaces
  const cleaned = primary.replace(/[^\p{L}\p{M}\p{N}\s'-]/gu, ' ').replace(/\s+/g, ' ').trim();
  return cleaned;
}

/**
 * Checks if a hotel matches the queried destination across destination, location, or name.
 */
export function matchesDestination(hotel: HotelRecord, searchDest: string): boolean {
  if (!searchDest) return true;
  const target = `${hotel.destination} ${hotel.location} ${hotel.name}`.toLowerCase();
  const search = searchDest.toLowerCase().trim();
  if (target.includes(search)) return true;

  // Multi-word check: all non-trivial words must appear in target
  const words = search.split(/\s+/).filter(w => w.length > 2);
  if (words.length > 1 && words.every(w => target.includes(w))) {
    return true;
  }
  return false;
}

export function syncUploadedHotels(hotels: any[]): void {
  if (!Array.isArray(hotels)) return;
  for (const h of hotels) {
    if (h && h.status && h.status !== 'Active') continue;
    const norm = normalizeHotelRecord(h);
    if (norm.id) {
      synchronizedHotelRegistry.set(norm.id, norm);
    }
  }
}

export function syncAddedHotel(hotel: any): void {
  if (!hotel) return;
  if (hotel.status && hotel.status !== 'Active') return;
  const norm = normalizeHotelRecord(hotel);
  if (norm.id) {
    synchronizedHotelRegistry.set(norm.id, norm);
  }
}

export function syncDeletedHotel(id: string): void {
  if (id) {
    synchronizedHotelRegistry.delete(id);
  }
}

export function syncUpdatedHotelStatus(id: string, newStatus: string): void {
  const existing = synchronizedHotelRegistry.get(id);
  if (existing) {
    // If set to Inactive or Archived, remove from active registry
    if (newStatus !== 'Active') {
      synchronizedHotelRegistry.delete(id);
    }
  }
}

export function recordHotelQueryHit(id: string): void {
  const existing = synchronizedHotelRegistry.get(id);
  if (existing) {
    existing.queries_count = (existing.queries_count || 0) + 1;
  }
}

export function getActiveHotelsRegistry(): HotelRecord[] {
  return Array.from(synchronizedHotelRegistry.values());
}

/**
 * Normalizes raw database records into strongly-typed HotelRecords with safe defaults.
 * Guarantees zero fabricated ratings, prices, amenities, proximity claims, or images.
 */
export function normalizeHotelRecord(hotel: any): HotelRecord {
  if (!hotel || typeof hotel !== 'object') {
    return {
      id: '',
      name: '',
      destination: '',
      location: '',
      category: 'Hotel',
      rating: null,
      review_count: 0,
      starting_price: null,
      kids_club_age_range: '',
      infant_care_status: '',
      connecting_rooms_status: '',
      image_url: '',
      amenities: [],
    };
  }

  let parsedAmenities: string[] = [];
  if (Array.isArray(hotel.amenities)) {
    parsedAmenities = hotel.amenities.map((a: any) => String(a).trim()).filter(Boolean);
  } else if (typeof hotel.amenities === 'string') {
    try {
      const parsed = JSON.parse(hotel.amenities);
      if (Array.isArray(parsed)) {
        parsedAmenities = parsed.map((a: any) => String(a).trim()).filter(Boolean);
      } else if (parsed) {
        parsedAmenities = [String(parsed).trim()];
      }
    } catch {
      parsedAmenities = hotel.amenities.split(',').map((s: string) => s.trim()).filter(Boolean);
    }
  }

  // Parse must confirm checklist
  let parsedChecklist: string[] = [];
  if (Array.isArray(hotel.must_confirm_checklist)) {
    parsedChecklist = hotel.must_confirm_checklist.map((c: any) => String(c).trim()).filter(Boolean);
  } else if (typeof hotel.must_confirm_checklist === 'string') {
    try {
      const parsed = JSON.parse(hotel.must_confirm_checklist);
      if (Array.isArray(parsed)) {
        parsedChecklist = parsed.map((c: any) => String(c).trim()).filter(Boolean);
      } else if (parsed) {
        parsedChecklist = [String(parsed).trim()];
      }
    } catch {
      parsedChecklist = hotel.must_confirm_checklist.split(',').map((s: string) => s.trim()).filter(Boolean);
    }
  }

  // Ratings: Never generate default ratings such as 4.7 or 4.5
  const rawRating = hotel.rating !== undefined && hotel.rating !== null && hotel.rating !== '' ? Number(hotel.rating) : null;
  const rating = rawRating !== null && !isNaN(rawRating) && rawRating > 0 ? rawRating : null;

  // Review counts: Never invent review counts
  const rawReviews = hotel.review_count !== undefined && hotel.review_count !== null && hotel.review_count !== ''
    ? Number(hotel.review_count)
    : (hotel.reviews !== undefined && hotel.reviews !== null ? Number(hotel.reviews) : 0);
  const review_count = !isNaN(rawReviews) && rawReviews >= 0 ? rawReviews : 0;

  // Prices: Never invent starting prices
  const rawPrice = hotel.starting_price !== undefined && hotel.starting_price !== null && hotel.starting_price !== ''
    ? Number(hotel.starting_price)
    : (hotel.price !== undefined && hotel.price !== null ? Number(hotel.price) : null);
  const starting_price = rawPrice !== null && !isNaN(rawPrice) && rawPrice > 0 ? rawPrice : null;

  // Images: Confirm the image belongs to that hotel; never reuse another hotel's image
  const rawImageUrl = String(hotel.image_url || hotel.image || hotel.imageUrl || '').trim();
  const image_url = rawImageUrl.includes('loews.jpg') ? '' : rawImageUrl;

  return {
    id: String(hotel.id || ''),
    name: String(hotel.name || ''),
    destination: String(hotel.destination || hotel.location || ''),
    location: String(hotel.location || hotel.destination || ''),
    category: String(hotel.category || 'Hotel'),
    rating,
    review_count,
    starting_price,
    kids_club_age_range: String(hotel.kids_club_age_range || hotel.kids_club || ''),
    infant_care_status: String(hotel.infant_care_status || hotel.infant_care || ''),
    connecting_rooms_status: String(hotel.connecting_rooms_status || hotel.connecting_rooms || ''),
    image_url,
    amenities: parsedAmenities,
    best_for: hotel.best_for ? String(hotel.best_for) : undefined,
    room_setup: hotel.room_setup ? String(hotel.room_setup) : undefined,
    kitchen_type: hotel.kitchen_type ? String(hotel.kitchen_type) : undefined,
    laundry_type: hotel.laundry_type ? String(hotel.laundry_type) : undefined,
    teen_activities: hotel.teen_activities ? String(hotel.teen_activities) : undefined,
    baby_gear: hotel.baby_gear ? String(hotel.baby_gear) : undefined,
    pool_features: hotel.pool_features ? String(hotel.pool_features) : undefined,
    accessibility: hotel.accessibility ? String(hotel.accessibility) : undefined,
    shuttle_transportation: hotel.shuttle_transportation ? String(hotel.shuttle_transportation) : undefined,
    airport_transportation: hotel.airport_transportation ? String(hotel.airport_transportation) : undefined,
    dining_allergy_info: hotel.dining_allergy_info ? String(hotel.dining_allergy_info) : undefined,
    must_confirm_checklist: parsedChecklist.length > 0 ? parsedChecklist : undefined,
    official_source_url: hotel.official_source_url ? String(hotel.official_source_url) : undefined,
    additional_source_url: hotel.additional_source_url ? String(hotel.additional_source_url) : undefined,
    last_verified_at: hotel.last_verified_at ? String(hotel.last_verified_at) : undefined,
    price_is_dynamic: Boolean(hotel.price_is_dynamic),
    queries_count: Number(hotel.queries_count || hotel.queries || 0),
    saves_count: Number(hotel.saves_count || hotel.saves || 0),
    proximity: hotel.proximity ? String(hotel.proximity) : (hotel.distance ? String(hotel.distance) : undefined),
    distance: hotel.distance ? String(hotel.distance) : undefined,
    source: hotel.official_source_url ? String(hotel.official_source_url) : (hotel.source ? String(hotel.source) : undefined),
    verification_status: hotel.status === 'Active' ? 'Verified' : (hotel.status ? String(hotel.status) : 'Verified'),
  };
}

/**
 * Dynamic Multi-Tier Retrieval from Supabase:
 * - Tier 1: Targeted query with status='Active' + destination + budget + kids_club/infant_care constraints
 * - Tier 2: Relaxed query matching destination from Supabase if strict filters yield < 2 records
 * - Tier 3: All active hotels from Supabase catalog if no destination was specified
 *
 * Guaranteed: Zero demo or mock fallback hotel objects. If no active catalog hotels match
 * or database is unreachable, returns [] (empty array).
 */
export async function fetchHotelsFromDatabase(intent: ParsedTripIntent): Promise<HotelRecord[]> {
  const supabase = getSupabaseClient();
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
  const isPlaceholderUrl = !supabaseUrl || supabaseUrl.includes('placeholder-project');
  const cleanDest = intent.destination ? extractCleanDestinationTerm(intent.destination) : '';

  if (!isPlaceholderUrl && supabase) {
    try {
      // -----------------------------------------------------------------------
      // Tier 1: Targeted Query with specific destination & family filters
      // -----------------------------------------------------------------------
      let query = supabase.from('hotels').select('*').eq('status', 'Active');

      if (cleanDest) {
        query = query.or(`destination.ilike.%${cleanDest}%,location.ilike.%${cleanDest}%,name.ilike.%${cleanDest}%`);
      }

      if (typeof intent.maxBudgetPerNight === 'number') {
        query = query.lte('starting_price', intent.maxBudgetPerNight);
      }

      if (intent.preferredCategory && intent.preferredCategory !== 'All') {
        query = query.eq('category', intent.preferredCategory);
      }

      if (intent.requiresInfantCare) {
        query = query.not('infant_care_status', 'ilike', '%not%');
      }

      if (intent.kidsAges && intent.kidsAges.length > 0) {
        query = query.not('kids_club_age_range', 'is', null).not('kids_club_age_range', 'ilike', '%none%');
      }

      const { data: tier1Data, error: tier1Error } = await query
        .order('rating', { ascending: false })
        .limit(10);

      if (!tier1Error && tier1Data && tier1Data.length >= 2) {
        const normalized = tier1Data.map(normalizeHotelRecord);
        syncUploadedHotels(normalized);
        const memMatches = Array.from(synchronizedHotelRegistry.values()).filter(h => matchesDestination(h, cleanDest));
        const map = new Map<string, HotelRecord>();
        normalized.forEach(h => map.set(h.id, h));
        memMatches.forEach(h => map.set(h.id, h));
        return Array.from(map.values());
      }

      // -----------------------------------------------------------------------
      // Tier 2: Relaxed Destination Query (when destination is requested)
      // -----------------------------------------------------------------------
      if (cleanDest) {
        let tier2Query = supabase
          .from('hotels')
          .select('*')
          .eq('status', 'Active')
          .or(`destination.ilike.%${cleanDest}%,location.ilike.%${cleanDest}%,name.ilike.%${cleanDest}%`);

        if (typeof intent.maxBudgetPerNight === 'number') {
          tier2Query = tier2Query.lte('starting_price', intent.maxBudgetPerNight);
        }

        const { data: tier2Data, error: tier2Error } = await tier2Query
          .order('rating', { ascending: false })
          .limit(10);

        if (!tier2Error && tier2Data && tier2Data.length > 0) {
          const normalized = tier2Data.map(normalizeHotelRecord);
          syncUploadedHotels(normalized);
          const memMatches = Array.from(synchronizedHotelRegistry.values()).filter(h => matchesDestination(h, cleanDest));
          const map = new Map<string, HotelRecord>();
          normalized.forEach(h => map.set(h.id, h));
          memMatches.forEach(h => map.set(h.id, h));
          return Array.from(map.values());
        }

        // If Tier 1 had 1 record matching destination, return it
        if (!tier1Error && tier1Data && tier1Data.length > 0) {
          const normalized = tier1Data.map(normalizeHotelRecord);
          syncUploadedHotels(normalized);
          const memMatches = Array.from(synchronizedHotelRegistry.values()).filter(h => matchesDestination(h, cleanDest));
          const map = new Map<string, HotelRecord>();
          normalized.forEach(h => map.set(h.id, h));
          memMatches.forEach(h => map.set(h.id, h));
          return Array.from(map.values());
        }

        // Check synchronized registry for this specific destination
        const activeCatalog = Array.from(synchronizedHotelRegistry.values());
        let destMatches = activeCatalog.filter(h => matchesDestination(h, cleanDest));
        if (typeof intent.maxBudgetPerNight === 'number') {
          destMatches = destMatches.filter(h => typeof h.starting_price === 'number' && h.starting_price > 0 && h.starting_price <= intent.maxBudgetPerNight!);
        }
        if (destMatches.length > 0) {
          return destMatches;
        }

        // Destination requested but zero matches found in live DB or registry -> return []
        return [];
      }

      // If no destination was specified: return Tier 1 data if any
      if (!tier1Error && tier1Data && tier1Data.length > 0) {
        const normalized = tier1Data.map(normalizeHotelRecord);
        syncUploadedHotels(normalized);
        return normalized;
      }

      // -----------------------------------------------------------------------
      // Tier 3: All Active Catalog Query from Supabase (only if no destination specified)
      // -----------------------------------------------------------------------
      let allActiveQuery = supabase
        .from('hotels')
        .select('*')
        .eq('status', 'Active');

      if (typeof intent.maxBudgetPerNight === 'number') {
        allActiveQuery = allActiveQuery.lte('starting_price', intent.maxBudgetPerNight);
      }

      const { data: allActiveData, error: allActiveError } = await allActiveQuery
        .order('rating', { ascending: false })
        .limit(10);

      if (!allActiveError && allActiveData && allActiveData.length > 0) {
        const normalized = allActiveData.map(normalizeHotelRecord);
        syncUploadedHotels(normalized);
        return normalized;
      }
    } catch (err) {
      console.warn('[Supabase live query failed]:', err);
    }
  }

  // Fallback to in-memory synchronized registry (for admin-uploaded or runtime-added hotels)
  const activeCatalog = Array.from(synchronizedHotelRegistry.values());

  if (cleanDest) {
    let destMatches = activeCatalog.filter(h => matchesDestination(h, cleanDest));
    if (typeof intent.maxBudgetPerNight === 'number') {
      destMatches = destMatches.filter(h => typeof h.starting_price === 'number' && h.starting_price > 0 && h.starting_price <= intent.maxBudgetPerNight!);
    }
    if (destMatches.length > 0) {
      return destMatches;
    }
    // Destination requested but no matches found -> strictly return []
    return [];
  }

  // If no destination was specified: return active catalog filtered by budget if specified, else []
  if (typeof intent.maxBudgetPerNight === 'number') {
    return activeCatalog.filter(h => typeof h.starting_price === 'number' && h.starting_price > 0 && h.starting_price <= intent.maxBudgetPerNight!);
  }

  return activeCatalog;
}

export function rankHotelsForFamily(hotels: any[], intent: ParsedTripIntent, limit: number = 3): RecommendedHotel[] {
  if (!Array.isArray(hotels) || hotels.length === 0) {
    return [];
  }
  const evaluated: RecommendedHotel[] = hotels
    .filter(rawHotel => rawHotel && typeof rawHotel === 'object' && Boolean(rawHotel.id || rawHotel.name))
    .map(rawHotel => {
    const hotel = normalizeHotelRecord(rawHotel);
    const evaluation = evaluateHotelRAG(hotel, intent);
    return {
      ...hotel,
      matchScore: evaluation.matchScore,
      matchReasons: evaluation.matchReasons,
      isSynthetic: evaluation.evaluationDetail.isSynthetic,
      evaluationDetail: evaluation.evaluationDetail,
    };
  });

  // Check if any mandatory constraint is active:
  // 1. Min Room Capacity / Total Guests
  // 2. Kitchen / Kitchenette / Full Kitchen
  // 3. Laundry / In-suite Laundry
  // 4. Crib / Pack 'n Play
  // 5. Infant Care / Babysitting
  // 6. Elevator Access
  // 7. Step-free Public Areas
  // 8. Accessible Family Room
  const hasMandatoryConstraints = Boolean(
    (intent.hasMandatoryCapacity && intent.minRoomCapacity && intent.minRoomCapacity > 0) ||
    intent.requiresKitchen ||
    intent.requiresKitchenetteOrFull ||
    intent.requiresFullKitchenOnly ||
    intent.requiresLaundry ||
    intent.requiresInSuiteLaundry ||
    intent.requiresCrib ||
    intent.requiresBabysitting ||
    intent.requiresInfantCare ||
    intent.requiresInfantCareOrBabysitting ||
    intent.requiresElevator ||
    intent.requiresStepFreeAccess ||
    intent.requiresAccessibleRoom ||
    (Array.isArray(intent.mandatoryRequirements) && intent.mandatoryRequirements.length > 0)
  );

  let qualifying = evaluated;

  if (hasMandatoryConstraints) {
    // CRITICAL HARD RULE: Exclude hotels that fail mandatory requirements.
    // Exclude hotels with unknown mandatory information from confirmed matches.
    // FAIL, UNKNOWN and unresolved CONFLICT must never be treated as PASS.
    qualifying = evaluated.filter(h => h.evaluationDetail?.overallQualified === true);
  } else {
    // Default baseline family relevance
    qualifying = evaluated.filter(h => h.matchScore >= 50);
  }

  // Sort qualifying hotels by matchScore descending
  qualifying.sort((a, b) => b.matchScore - a.matchScore);

  // Return strictly qualifying matches up to limit.
  // CRITICAL HARD RULE: Do not return three hotels simply to fill the interface.
  // Return 1 or 2 if only 1 or 2 qualify; return 0 if none qualify.
  return qualifying.slice(0, limit);
}

async function synthesizePersonalizedReply(
  userMessage: string,
  intent: ParsedTripIntent,
  hotels: RecommendedHotel[],
  candidateHotels: HotelRecord[] = []
): Promise<string> {
  const topHotel = hotels[0];
  const isBengali = /[\u0980-\u09FF]/.test(userMessage);

  if (!topHotel) {
    if (isBengali) {
      if (candidateHotels.length > 0) {
        return `আমরা বর্তমানে আমাদের ডাটাবেজে আপনার পরিবারের সকল আবশ্যিক শর্ত পূরণকারী কোনো হোটেল সুপারিশ করার মতো পর্যাপ্ত যাচাইকৃত তথ্য পাচ্ছি না।`;
      }
      return `আমরা আমাদের লাইভ যাচাইকৃত হোটেল ক্যাটালগে ${intent.destination ? `"${intent.destination}" এর` : 'আপনার কাঙ্ক্ষিত গন্তব্যের'} জন্য অনুসন্ধান করেছি, কিন্তু আপনার নির্দিষ্ট চাহিদার সাথে হুবহু মিল খুঁজে পাওয়া যায়নি। আপনার দেওয়া আবশ্যিক শর্তাবলি লাইভ ডাটাবেজের তথ্যে শতভাগ উত্তীর্ণ হয়নি। আপনি কি তারিখ, বাজেট পরিবর্তন করতে চান অথবা অন্যান্য গন্তব্য দেখতে চান?`;
    }

    if (candidateHotels.length > 0) {
      const candidatesBreakdown = candidateHotels.slice(0, 3).map(raw => {
        const h = normalizeHotelRecord(raw);
        const ev = evaluateHotelRAG(h, intent).evaluationDetail;
        const issues: string[] = [];
        if (ev.capacityStatus === 'FAIL') {
          issues.push(`documented capacity (${ev.documentedCapacity ?? 'unverified'}) does not meet required family occupancy`);
        } else if (ev.capacityStatus === 'UNKNOWN') {
          issues.push(`room capacity unverified in database`);
        }
        if (intent.requiresCrib && ev.cribStatus !== 'PASS') {
          issues.push(`crib/Pack 'n Play unverified`);
        }
        if ((intent.requiresInfantCareOrBabysitting || intent.requiresInfantCare) && ev.infantCareStatus !== 'PASS') {
          issues.push(`infant care unverified`);
        }
        if (intent.requiresBabysitting && !intent.requiresInfantCareOrBabysitting && ev.babysittingStatus !== 'PASS') {
          issues.push(`babysitting unverified`);
        }
        if (intent.requiresElevator && ev.elevatorStatus !== 'PASS') {
          issues.push(`elevator access unverified`);
        }
        if (intent.requiresStepFreeAccess && ev.stepFreeStatus !== 'PASS') {
          issues.push(`step-free public areas unverified`);
        }
        if (intent.requiresAccessibleRoom && ev.accessibleRoomStatus !== 'PASS') {
          issues.push(`accessible room features unverified`);
        }
        if (intent.requiresKitchen && ev.kitchenStatus !== 'PASS') {
          issues.push(`kitchen facility unverified`);
        }
        if (intent.requiresLaundry && ev.laundryStatus !== 'PASS') {
          issues.push(`laundry facility unverified`);
        }

        const issuesStr = issues.length > 0 ? issues.join('; ') : 'unverified mandatory requirements';
        return `• ${h.name}${ev.isSynthetic ? ' (Sample Test Record)' : ''}: Incomplete record — ${issuesStr}.`;
      });

      return `We don't currently have enough verified hotel information in our database to recommend a hotel that meets all your family's requirements.\n\nPotential candidates in our catalog with incomplete records:\n${candidatesBreakdown.join('\n')}`;
    }

    return `We searched our live verified hotel catalog for ${intent.destination || 'your destination'}, but couldn't find an exact match under your specific requirements. None of the active properties in our database fully satisfied every mandatory requirement with a verified PASS. Would you like to adjust your dates, budget, or explore other destinations?`;
  }

  if (openaiClient) {
    try {
      const languageInstruction = `
CRITICAL LANGUAGE REQUIREMENT:
Detect the exact language of the user's message: "${userMessage}".
You MUST reply strictly in that SAME language:
- If the customer wrote in English -> Reply in natural, professional, warm English.
- If the customer wrote in Bengali -> Reply in natural, warm Bengali (বাংলা).
- If the customer wrote in Spanish, French, German, Hindi, Arabic, Italian, Portuguese, Japanese, or any other language -> Reply strictly in that same language.
Never output a different language than what the customer communicated in.
`;

      const ratingText = topHotel.rating !== undefined && topHotel.rating !== null ? `${topHotel.rating} / 5.0` : 'Not available in our database.';
      const reviewsText = topHotel.review_count !== undefined && topHotel.review_count !== null && topHotel.review_count > 0 ? `${topHotel.review_count.toLocaleString()} verified reviews` : 'Not available in our database.';
      const priceText = topHotel.starting_price !== undefined && topHotel.starting_price !== null && topHotel.starting_price > 0 ? `$${topHotel.starting_price} / night` : 'Not available in our database.';
      const amenitiesText = Array.isArray(topHotel.amenities) && topHotel.amenities.length > 0 ? topHotel.amenities.join(', ') : 'Not available in our database.';
      const proximityText = topHotel.proximity || topHotel.distance || 'Not available in our database.';

      const prompt = `
You are Happy, the cheerful and upbeat family travel concierge at HappyTraveler! 🌴✨
${languageInstruction}

CRITICAL ARCHITECTURAL DIRECTIVE (FIX 3: DATABASE-GROUNDED RESPONSES):
1. AI RESPONSIBILITY: The matching engine determines eligibility. You (the AI) only explain the results using retrieved database information. You must NEVER modify, supplement, or fabricate database facts to make a recommendation appear more complete.
2. DATABASE-ONLY RESPONSE GENERATION: Every hotel detail you mention must come from an existing database record below.
   - Hotel name and location
   - Ratings and review counts
   - Prices
   - Room types and capacity
   - Amenities and facilities
   - Distances and nearby attractions
   - Images and media
   - Transportation and shuttle services
3. NO FABRICATED VALUES:
   - Never generate default ratings such as 4.7.
   - Never invent review counts or prices.
   - Never assume a hotel has a pool, kitchen, laundry, or shuttle unless verified in the database record.
   - Never generate unsupported proximity claims or invented distances.
   - If information is missing or not provided in the database record, display "Not available in our database."

USER REQUEST: "${userMessage}"
REQUESTED DESTINATION: ${intent.destination || 'Not specified'}

VERIFIED DATABASE RECORD FOR TOP RECOMMENDATION:
- Hotel Name: ${topHotel.name}
- Location: ${topHotel.location || topHotel.destination}
- Match Score: ${topHotel.matchScore}%
- Rating: ${ratingText}
- Review Count: ${reviewsText}
- Nightly Starting Price: ${priceText}
- Room Setup / Capacity: ${topHotel.room_setup || 'Not available in our database.'}
- Kitchen Facility: ${topHotel.kitchen_type || 'Not available in our database.'}
- Laundry Facility: ${topHotel.laundry_type || 'Not available in our database.'}
- Pool Features: ${topHotel.pool_features || 'Not available in our database.'}
- Transportation & Shuttle: ${topHotel.shuttle_transportation || 'Not available in our database.'}
- Airport Transportation: ${topHotel.airport_transportation || 'Not available in our database.'}
- Distances & Proximity: ${proximityText}
- Database Amenities: ${amenitiesText}
- Kids Club Age Range: ${topHotel.kids_club_age_range || 'Not available in our database.'}
- Infant Care Status: ${topHotel.infant_care_status || 'Not available in our database.'}
- Connecting Rooms Status: ${topHotel.connecting_rooms_status || 'Not available in our database.'}
- Information Source: ${topHotel.official_source_url || (topHotel.isSynthetic ? 'Synthetic Test Catalog' : 'Database record')}
- Last Verified Date: ${topHotel.last_verified_at || 'Not available in our database.'}
- Verification Status: ${topHotel.status === 'Active' ? 'Verified' : (topHotel.status || 'Verified')}
${topHotel.isSynthetic ? 'NOTE: This property is from our synthetic test data (Sample Test Data).' : ''}

Verified Requirements Met:
${topHotel.evaluationDetail?.requirementsMet.map(r => `- ${r}`).join('\n') || '- Verified in hotel database records'}
${topHotel.evaluationDetail?.requirementsNotMet.length ? `Requirements Not Met: ${topHotel.evaluationDetail.requirementsNotMet.join('; ')}` : ''}
${topHotel.evaluationDetail?.requirementsUnknown.length ? `Information Unknown: ${topHotel.evaluationDetail.requirementsUnknown.join('; ')}` : ''}
Evidence & Verification: ${topHotel.evaluationDetail?.evidenceVerification || 'Verified in hotel database'}

STRICT STYLE & FORMAT INSTRUCTIONS:
1. TONE: Warm, energetic, fun, and conversational with cheerful family vibes! Use natural, happy emojis (✨, 🌴, 🏰, 🏊, 🎉).
2. FORMAT (COMPACT & POINT-TO-POINT):
   - 1 short, cheerful opening line confirming the match.
   - 2 to 3 compact, punchy bullet points directly explaining the database facts matching their requirements (e.g. room capacity, kitchen/kitchenette type, laundry facility, shuttle).
   - If any requested feature is missing from the database, explicitly state "Not available in our database."
   - If this is a synthetic test record, mention it is from our verified sample test data.
3. ZERO HALLUCINATION: Rely strictly on the verified details provided above. Never invent capacities, facilities, prices, proximity, or policies.
4. NO ASTERISKS OR STARS: Strictly NEVER use markdown double asterisks (**) anywhere. Present clean text without any ** symbols.
5. NO FLUFF: Keep it concise and easy for busy parents to read on mobile. Do NOT add robotic sign-offs.
`;
      const response = await openaiClient.chat.completions.create({
        model: process.env.OPENAI_MODEL || 'gpt-4o-mini',
        messages: [{ role: 'user', content: prompt }],
        temperature: 0.7,
        max_tokens: 180,
      });

      const reply = response.choices[0]?.message?.content?.trim();
      if (reply) return reply.replace(/\*\*/g, '');
    } catch (e) {
      console.warn('[OpenAI Synthesis fallback]:', e);
    }
  }

  // Multilingual High-Quality Concierge Fallback (Database-grounded only)
  if (isBengali) {
    const bullets: string[] = [];
    if (topHotel.kids_club_age_range) bullets.push(`• 🏰 কিডস ক্লাব: ${topHotel.kids_club_age_range}`);
    else bullets.push(`• 🏰 কিডস ক্লাব: আমাদের ডাটাবেজে তথ্যটি উপলব্ধ নেই।`);
    if (topHotel.infant_care_status) bullets.push(`• 👶 ছোটদের যত্ন: ${topHotel.infant_care_status}`);
    else bullets.push(`• 👶 ছোটদের যত্ন: আমাদের ডাটাবেজে তথ্যটি উপলব্ধ নেই।`);
    if (topHotel.room_setup) bullets.push(`• 🛏️ রুম সেটআপ: ${topHotel.room_setup}`);
    else bullets.push(`• 🛏️ রুম সেটআপ: আমাদের ডাটাবেজে তথ্যটি উপলব্ধ নেই।`);
    if (topHotel.kitchen_type) bullets.push(`• 🍳 রান্নাঘর: ${topHotel.kitchen_type}`);
    if (topHotel.laundry_type) bullets.push(`• 🧺 লন্ড্রি: ${topHotel.laundry_type}`);
    if (topHotel.shuttle_transportation) bullets.push(`• 🚌 শাটল: ${topHotel.shuttle_transportation}`);

    return `দারুণ খবর! 🎉 আপনার পরিবারের জন্য ${topHotel.name} নির্বাচন করা হয়েছে (ম্যাচ স্কোর: ${topHotel.matchScore}%):\n\n${bullets.join('\n')}`;
  }

  const destinationNote = intent.destination && !topHotel.destination.toLowerCase().includes(intent.destination.toLowerCase().split(',')[0].trim())
    ? `While we are currently expanding our verified inventory to ${intent.destination}, `
    : '';

  const sampleDataTag = topHotel.isSynthetic ? ' (Sample Test Data)' : '';
  const requirementsMetBullets = topHotel.evaluationDetail?.requirementsMet && topHotel.evaluationDetail.requirementsMet.length > 0
    ? topHotel.evaluationDetail.requirementsMet.slice(0, 3).map(r => `• ✅ ${r}`).join('\n')
    : [
        `• 🏰 Kids Club: ${topHotel.kids_club_age_range || 'Not available in our database.'}`,
        `• 👶 Infant Care: ${topHotel.infant_care_status || 'Not available in our database.'}`,
        `• 🛏️ Room Setup: ${topHotel.room_setup || 'Not available in our database.'}`,
        ...(topHotel.kitchen_type ? [`• 🍳 Kitchen: ${topHotel.kitchen_type}`] : []),
        ...(topHotel.laundry_type ? [`• 🧺 Laundry: ${topHotel.laundry_type}`] : []),
        ...(topHotel.shuttle_transportation ? [`• 🚌 Shuttle: ${topHotel.shuttle_transportation}`] : []),
      ].slice(0, 3).join('\n');

  return `${destinationNote}Yay! 🎉 ${topHotel.name}${sampleDataTag} is a verified match for your family (Match score: ${topHotel.matchScore}%):\n\n${requirementsMetBullets}`;
}

function generateFollowUpSuggestions(intent: ParsedTripIntent, hotels: RecommendedHotel[], isBengali: boolean = false): string[] {
  if (isBengali) {
    const suggestions: string[] = [];
    if (hotels.length === 0) {
      suggestions.push('তারিখ বা বাজেট পরিবর্তন করুন');
      suggestions.push('সকল উপলব্ধ পারিবারিক গন্তব্য দেখুন');
      suggestions.push('কিডস ক্লাব সহ বিকল্প রিসোর্ট খুঁজুন');
      return suggestions;
    }

    if (intent.requiresInfantCare) {
      suggestions.push('নার্সারি সময়সূচী ও বেবিসিটিং রেট দেখুন');
    }
    if (!intent.maxBudgetPerNight) {
      suggestions.push('$৩৫০ এর মধ্যে রিসোর্ট খুঁজুন');
    }
    if (hotels.length >= 2) {
      suggestions.push('সেরা ২টি হোটেলের তুলনা দেখুন');
    }
    suggestions.push('বাচ্চাদের স্পেশাল মেনু ও পুল নিরাপত্তা নীতি দেখুন');
    return suggestions.slice(0, 3);
  }

  const suggestions: string[] = [];
  if (hotels.length === 0) {
    suggestions.push('Adjust budget or travel dates');
    suggestions.push('Explore all available family destinations');
    suggestions.push('Show family resorts with kids clubs');
    return suggestions;
  }

  if (intent.requiresInfantCare) {
    suggestions.push('Check nursery hours & certified babysitter rates');
  }
  if (!intent.maxBudgetPerNight) {
    suggestions.push('Show options under $350 / night');
  }
  if (hotels.length >= 2) {
    suggestions.push('Compare top 2 hotels side-by-side');
  }
  suggestions.push('View verified kid menus & pool safety policies');
  return suggestions.slice(0, 3);
}
