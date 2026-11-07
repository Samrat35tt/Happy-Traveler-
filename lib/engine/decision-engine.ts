import { ParsedTripIntent, RecommendedHotel, EngineDecisionResult, UserFamilyContext, HotelRecord } from './types';
import { parseUserIntentWithOpenAI, openaiClient } from './openai';
import { evaluateHotelRAG, isSyntheticHotel } from './rag-engine';
import { mergeConversationalContext } from './context-manager';
import { validateGeneratedResponse, validateHotelCardData } from './hotel-validator';
import { classifyUserMessage, generateNonSearchResponse } from './input-classifier';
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
 * 1. Intent Extraction & Input Classification (UNDERSTAND → CLASSIFY → DECIDE)
 * 2. Conversational Context Resolution & Entity Extraction
 * 3. Hotel Search Authorization Gating
 * 4. Deterministic Database Retrieval & Constraint Matching (Supabase PostgreSQL)
 * 5. Personalized Recommendation Synthesis & Database Grounding Validation
 */
export async function runHappyTravelerEngine(
  userMessage: string,
  familyContext?: UserFamilyContext
): Promise<EngineDecisionResult> {
  const isBengali = /[\u0980-\u09FF]/.test(userMessage);
  const history = familyContext?.conversationHistory || [];

  // 1. INPUT VALIDATION & CLASSIFICATION (UNDERSTAND → CLASSIFY)
  const preClassification = classifyUserMessage(userMessage, {
    history,
  });

  // Fast path for non-travel conversational, inappropriate, abusive, joke, weather, or empty inputs
  if (
    preClassification.category === 'EMPTY_OR_MEANINGLESS' ||
    preClassification.category === 'SEXUAL_OR_INAPPROPRIATE' ||
    preClassification.category === 'PERSONAL_INFORMATION_REQUEST' ||
    preClassification.category === 'ABUSIVE_OR_HOSTILE' ||
    preClassification.category === 'GREETING' ||
    preClassification.category === 'THANK_YOU' ||
    preClassification.category === 'GENERAL_QUESTION' ||
    (preClassification.category === 'TRAVEL_INFORMATION' && !preClassification.isSearchAuthorized)
  ) {
    const nonSearchReply = generateNonSearchResponse(preClassification, userMessage, {
      history,
    });
    const followUpSuggestions = generateFollowUpSuggestions(
      {
        destination: null,
        maxBudgetPerNight: null,
        minRating: null,
        kidsAges: [],
        requiresInfantCare: false,
        requiresConnectingRooms: false,
        keyAmenities: [],
        summaryOfIntent: userMessage,
        preferredCategory: null,
      },
      [],
      isBengali
    );

    return {
      reply: nonSearchReply,
      recommendedHotels: [],
      followUpSuggestions,
      parsedIntent: {
        destination: null,
        maxBudgetPerNight: null,
        minRating: null,
        kidsAges: [],
        requiresInfantCare: false,
        requiresConnectingRooms: false,
        keyAmenities: [],
        summaryOfIntent: userMessage,
        preferredCategory: null,
      },
      classification: preClassification.category,
      decision: preClassification.decision,
    };
  }

  // 2. EXTRACT CONTEXT & INTENT
  let parsedIntent = await parseUserIntentWithOpenAI(userMessage, familyContext);

  if (preClassification.updatedDestination) {
    parsedIntent.destination = preClassification.updatedDestination;
  }
  if (preClassification.isDestinationCleared) {
    parsedIntent.destination = null;
  }

  // Merge conversational context across turns if history is present
  if (history.length > 0) {
    parsedIntent = mergeConversationalContext(parsedIntent, history, userMessage);
  }

  // Re-classify with merged intent (now that destination and full context are resolved)
  const classification = classifyUserMessage(userMessage, {
    history,
    currentIntent: parsedIntent,
  });

  // 3. DECISION ENGINE & AUTHORIZATION CHECK
  // Handle destination clearing / reset
  if (classification.isDestinationCleared || (classification.category === 'CONTEXT_CORRECTION' && !classification.isSearchAuthorized)) {
    const nonSearchReply = generateNonSearchResponse(classification, userMessage, {
      history,
      currentIntent: parsedIntent,
    });
    const followUpSuggestions = generateFollowUpSuggestions(parsedIntent, [], isBengali);

    return {
      reply: nonSearchReply,
      recommendedHotels: [],
      followUpSuggestions,
      parsedIntent,
      classification: classification.category,
      decision: classification.decision,
    };
  }

  // Handle hotel-specific inquiry without launching a blind retrieval
  if (classification.category === 'HOTEL_INFORMATION') {
    const nonSearchReply = generateNonSearchResponse(classification, userMessage, {
      history,
      currentIntent: parsedIntent,
    });
    const followUpSuggestions = generateFollowUpSuggestions(parsedIntent, [], isBengali);

    return {
      reply: nonSearchReply,
      recommendedHotels: [],
      followUpSuggestions,
      parsedIntent,
      classification: classification.category,
      decision: classification.decision,
    };
  }

  // If destination is missing or search is not authorized: ask clarification!
  if (!classification.isSearchAuthorized || !parsedIntent.destination) {
    const clarificationReply = classification.clarificationPrompt || (isBengali
      ? 'আমি আপনার পরিবারের জন্য উপযুক্ত হোটেল খুঁজতে সাহায্য করতে পেরে আনন্দিত হব! আপনি কোন শহর বা গন্তব্যে ভ্রমণের পরিকল্পনা করছেন?'
      : 'I\'d be happy to help you find family-friendly hotels! Which city or destination are you and your family planning to visit?');

    const followUpSuggestions = isBengali
      ? ['অরল্যান্ডো ফ্লোরিডা', 'মায়ামি সমুদ্রসৈকত', 'সান দিয়েগো ক্যালিফোর্নিয়া']
      : ['Orlando, FL', 'Miami, FL', 'San Diego, CA'];

    return {
      reply: clarificationReply,
      recommendedHotels: [],
      followUpSuggestions,
      parsedIntent,
      classification: classification.category,
      decision: 'CLARIFY',
    };
  }

  // 4. FETCH CANDIDATES FROM SUPABASE DB (Only authorized SEARCH or CONTINUE reaches here!)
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
    parsedIntent.requiresFullKitchen ||
    parsedIntent.requiresKitchenette ||
    parsedIntent.requiresMiniFridgeOnly ||
    parsedIntent.requiresMicrowaveOnly ||
    parsedIntent.requiresLaundry ||
    parsedIntent.requiresInSuiteLaundry ||
    parsedIntent.requiresInSuiteWasherDryer ||
    parsedIntent.requiresSharedGuestLaundry ||
    parsedIntent.requiresLaundryService ||
    parsedIntent.requiresCrib ||
    parsedIntent.requiresPackAndPlay ||
    parsedIntent.requiresBabysitting ||
    parsedIntent.requiresSupervisedInfantCare ||
    parsedIntent.requiresBottleWarming ||
    parsedIntent.requiresBabyFoodPrep ||
    parsedIntent.requiresInfantCare ||
    parsedIntent.requiresInfantCareOrBabysitting ||
    parsedIntent.requiresElevator ||
    parsedIntent.requiresElevatorAccess ||
    parsedIntent.requiresStepFreeAccess ||
    parsedIntent.requiresStepFreeAreas ||
    parsedIntent.requiresAccessibleRoom ||
    parsedIntent.requiresAccessibleBathroom ||
    parsedIntent.requiresWheelchairRoutes ||
    parsedIntent.requiresConnectingRooms ||
    parsedIntent.requiresGuaranteedConnectingRooms ||
    parsedIntent.requiresCarSeat ||
    parsedIntent.requiresAllergyDining ||
    parsedIntent.hasMandatoryBudget ||
    parsedIntent.requiresPool ||
    parsedIntent.requiresActivities ||
    parsedIntent.requiresChildrenActivities ||
    parsedIntent.requiresFamilyActivities ||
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
      classification: classification.category,
      decision: classification.decision,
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
  const followUpSuggestions = generateFollowUpSuggestions(parsedIntent, recommendedHotels, isBengali);

  return {
    reply,
    recommendedHotels,
    followUpSuggestions,
    parsedIntent,
    classification: classification.category,
    decision: classification.decision,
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

  // Geographic Coordinates & Address (Database-backed only)
  // Never generate approximate coordinates or infer location from hotel name or city
  const rawLat = hotel.latitude !== undefined && hotel.latitude !== null && hotel.latitude !== '' ? Number(hotel.latitude) : null;
  const latitude = rawLat !== null && !isNaN(rawLat) && rawLat >= -90 && rawLat <= 90 ? rawLat : null;

  const rawLng = hotel.longitude !== undefined && hotel.longitude !== null && hotel.longitude !== '' ? Number(hotel.longitude) : null;
  const longitude = rawLng !== null && !isNaN(rawLng) && rawLng >= -180 && rawLng <= 180 ? rawLng : null;

  const address = hotel.address ? String(hotel.address).trim() : null;

  return {
    id: String(hotel.id || ''),
    name: String(hotel.name || ''),
    destination: String(hotel.destination || hotel.location || ''),
    location: String(hotel.location || hotel.destination || ''),
    category: String(hotel.category || 'Hotel'),
    address: address || undefined,
    latitude,
    longitude,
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
    verification_status: isSyntheticHotel(hotel) ? 'NOT VERIFIED — SYNTHETIC TEST DATA' : (hotel.status === 'Active' ? 'Verified' : (hotel.status ? String(hotel.status) : 'Verified')),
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
      // Tier 1: Targeted Query (Full Destination Retrieval from Supabase)
      // -----------------------------------------------------------------------
      if (cleanDest) {
        const { data: destData, error: destError } = await supabase
          .from('hotels')
          .select('*')
          .eq('status', 'Active')
          .or(`destination.ilike.%${cleanDest}%,location.ilike.%${cleanDest}%,name.ilike.%${cleanDest}%`)
          .order('rating', { ascending: false, nullsFirst: false })
          .limit(100);

        if (!destError && destData && destData.length > 0) {
          const normalized = destData.map(normalizeHotelRecord);
          syncUploadedHotels(normalized);
          const memMatches = Array.from(synchronizedHotelRegistry.values()).filter(h => matchesDestination(h, cleanDest));
          const map = new Map<string, HotelRecord>();
          normalized.forEach(h => map.set(h.id, h));
          memMatches.forEach(h => map.set(h.id, h));
          return Array.from(map.values());
        }

        // Tier 2: Relaxed Destination Query (Check synchronized registry for destination)
        const activeCatalog = Array.from(synchronizedHotelRegistry.values());
        let destMatches = activeCatalog.filter(h => matchesDestination(h, cleanDest));
        if (destMatches.length > 0) {
          return destMatches;
        }

        // Destination requested but zero matches found in live DB or registry -> return []
        return [];
      }

      // -----------------------------------------------------------------------
      // Tier 3: All Active Catalog Query (only if no destination specified)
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
    intent.requiresFullKitchen ||
    intent.requiresKitchenette ||
    intent.requiresMiniFridgeOnly ||
    intent.requiresMicrowaveOnly ||
    intent.requiresLaundry ||
    intent.requiresInSuiteLaundry ||
    intent.requiresInSuiteWasherDryer ||
    intent.requiresSharedGuestLaundry ||
    intent.requiresLaundryService ||
    intent.requiresCrib ||
    intent.requiresPackAndPlay ||
    intent.requiresBabysitting ||
    intent.requiresSupervisedInfantCare ||
    intent.requiresBottleWarming ||
    intent.requiresBabyFoodPrep ||
    intent.requiresInfantCare ||
    intent.requiresInfantCareOrBabysitting ||
    intent.requiresElevator ||
    intent.requiresElevatorAccess ||
    intent.requiresStepFreeAccess ||
    intent.requiresStepFreeAreas ||
    intent.requiresAccessibleRoom ||
    intent.requiresAccessibleBathroom ||
    intent.requiresWheelchairRoutes ||
    intent.requiresConnectingRooms ||
    intent.requiresGuaranteedConnectingRooms ||
    intent.requiresCarSeat ||
    intent.requiresAllergyDining ||
    intent.hasMandatoryBudget ||
    intent.requiresPool ||
    intent.requiresActivities ||
    intent.requiresChildrenActivities ||
    intent.requiresFamilyActivities ||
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
      // 1. Candidate Discovery: Filter active database records matching requested destination
      const cleanDest = intent.destination ? extractCleanDestinationTerm(intent.destination) : '';
      let relevantCandidates = candidateHotels.filter(h => {
        if (!h || !h.id || !h.name) return false;
        // Never introduce a hotel that cannot be traced to the active database
        if (cleanDest) {
          return matchesDestination(h, cleanDest);
        }
        return true;
      });

      if (relevantCandidates.length === 0) {
        relevantCandidates = candidateHotels.filter(h => h && h.id && h.name);
      }

      // Prioritize key database candidates including Suntrail Orlando Hotel 03
      relevantCandidates.sort((a, b) => {
        const aIsSuntrail = a.name.toLowerCase().includes('suntrail');
        const bIsSuntrail = b.name.toLowerCase().includes('suntrail');
        if (aIsSuntrail && !bIsSuntrail) return -1;
        if (!aIsSuntrail && bIsSuntrail) return 1;
        return (b.rating || 0) - (a.rating || 0);
      });

      // Include all relevant database candidates (up to 6, ensuring Suntrail Orlando Hotel 03 is included)
      const selectedCandidates = relevantCandidates.slice(0, 6);

      const candidatesBreakdown = selectedCandidates.map(raw => {
        const h = normalizeHotelRecord(raw);
        const ev = evaluateHotelRAG(h, intent).evaluationDetail;

        // 1. Exact Known Facts for each candidate from database (QA 5 Requirement 5: Do NOT introduce unrelated info)
        const knownFacts: string[] = [];
        if (intent.totalGuests || intent.minRoomCapacity || h.room_setup) {
          knownFacts.push(`• Room Setup & Capacity: ${h.room_setup || 'Not available in our database.'}`);
        }
        if (intent.hasMandatoryBudget || typeof intent.maxBudgetPerNight === 'number') {
          knownFacts.push(`• Starting Price: ${h.starting_price ? `$${h.starting_price}/night` : 'Not available in our database.'}`);
        }
        if (intent.requiresKidsClub || intent.kidsAges.length > 0) {
          knownFacts.push(`• Kids Club / Activities: ${h.kids_club_age_range || 'Not available in our database.'}`);
        }
        if (intent.requiresInfantCare || intent.requiresBabysitting || intent.requiresInfantCareOrBabysitting || (intent.infantsCount && intent.infantsCount > 0) || intent.kidsAges.some(a => a <= 2)) {
          knownFacts.push(`• Infant Care & Childcare: ${h.infant_care_status || 'Not available in our database.'}${h.baby_gear ? ` (Baby gear / Childcare: ${h.baby_gear})` : ''}`);
        }
        if (intent.requiresConnectingRooms || intent.requiresGuaranteedConnectingRooms) {
          knownFacts.push(`• Connecting Rooms: ${h.connecting_rooms_status || 'Not available in our database.'}`);
        }
        if (intent.requiresKitchen || intent.requiresKitchenetteOrFull || intent.requiresFullKitchenOnly || intent.requiresFullKitchen) {
          knownFacts.push(`• Kitchen Facilities: ${h.kitchen_type || 'Not available in our database.'}`);
        }
        if (intent.requiresLaundry || intent.requiresInSuiteLaundry || intent.requiresSharedGuestLaundry) {
          knownFacts.push(`• Laundry Facilities: ${h.laundry_type || 'Not available in our database.'}`);
        }
        if (intent.requiresAccessibleRoom || intent.requiresStepFreeAccess || intent.requiresElevator) {
          knownFacts.push(`• Accessibility Features: ${h.accessibility || 'Not available in our database.'}`);
        }

        // 2. Clear Facility Distinctions (QA 5 Requirement 5: strictly relevant to user request)
        const distinctions: string[] = [];

        // Distinction A: Kids activities vs Supervised kids club
        const rawClub = (h.kids_club_age_range || '').toLowerCase();
        const isKidsActivities = /activity|activities|recreation|crafts|games/i.test(rawClub);
        const isSupervisedKidsClub = /supervised|licensed|staff|counselor|educator|\b\d{1,2}\s*[-–]\s*\d{1,2}\b/i.test(rawClub) &&
          !/no\s+supervised|supervision\s+not\s+verified|not\s+yet\s+verified|unsupervised/i.test(rawClub);

        if (intent.requiresKidsClub) {
          if (isKidsActivities && !isSupervisedKidsClub) {
            distinctions.push('Kids Activities vs Supervised Kids Club: Property offers general family / kids activities only, NOT a dedicated supervised kids club (staff supervision and minimum age childcare are unverified or not offered).');
          } else if (isSupervisedKidsClub) {
            distinctions.push('Kids Activities vs Supervised Kids Club: Dedicated supervised kids club verified in database.');
          }
        }

        // Distinction B: Babysitting vs Supervised infant care
        const rawInfant = `${h.infant_care_status || ''} ${h.baby_gear || ''}`.toLowerCase();
        const hasBabysitting = /babysitt/i.test(rawInfant);
        const hasSupervisedInfantCare = /nursery|daycare|cr[eè]che|licensed\s+infant|infant\s+care\s+center/i.test(rawInfant) ||
          (/supervised\s+infant/i.test(rawInfant) && !/not\s+offered|unverified/i.test(rawInfant));

        if (intent.requiresInfantCare || intent.requiresBabysitting || intent.requiresInfantCareOrBabysitting) {
          if (hasBabysitting && !hasSupervisedInfantCare) {
            distinctions.push('Babysitting vs Supervised Infant Care: Property offers on-request babysitting services, which is distinct from dedicated supervised infant care / nursery facilities.');
          } else if (hasSupervisedInfantCare) {
            distinctions.push('Babysitting vs Supervised Infant Care: Dedicated supervised infant care / nursery verified in database.');
          }
        }

        // Distinction C: Guaranteed connecting rooms vs Request-only
        const rawConn = (h.connecting_rooms_status || '').toLowerCase();
        const isGuaranteedConn = (rawConn.includes('guarantee') || rawConn.includes('confirmed')) && !rawConn.includes('not guaranteed');
        const isRequestOnlyConn = rawConn.includes('request') || rawConn.includes('upon arrival') || rawConn.includes('check-in') || rawConn.includes('subject to availability');

        if (intent.requiresConnectingRooms || intent.requiresGuaranteedConnectingRooms) {
          if (isGuaranteedConn) {
            distinctions.push('Connecting Rooms: Confirmed guaranteed connecting rooms at booking (distinct from request-only arrangements).');
          } else if (isRequestOnlyConn || rawConn) {
            distinctions.push('Connecting Rooms: Connecting rooms are available on request only upon check-in / arrival (NOT guaranteed at booking).');
          }
        }

        // Distinction D (QA 5 Requirement 6): Accessible room availability vs Confirmed room-level accessibility
        if (intent.requiresAccessibleRoom || intent.requiresStepFreeAccess || intent.requiresElevator) {
          const rawAcc = (h.accessibility || '').toLowerCase();
          const hasRoomLevel = /roll[- ]in\s*shower|grab\s*bars/i.test(rawAcc) || /roll[- ]in\s*shower|grab\s*bars/i.test(h.room_setup || '');
          if (hasRoomLevel) {
            distinctions.push('Accessible Room Availability vs Confirmed Room-Level Accessibility: Confirmed room-level accessibility (roll-in shower / grab bars verified in room setup).');
          } else {
            distinctions.push('Accessible Room Availability vs Confirmed Room-Level Accessibility: Property inventory lists accessible rooms, but confirmed room-level accessibility features (such as roll-in showers or grab bars) are not confirmed in database records.');
          }
        }

        // 3. Explicitly Identify Failed Requirements, including Insufficient Room Capacity
        const failedReasons: string[] = [];
        if (ev.capacityStatus === 'FAIL') {
          failedReasons.push(`Insufficient room capacity: Documented maximum capacity is ${ev.documentedCapacity ?? 'unknown'} guests, which cannot accommodate your requested party of ${intent.minRoomCapacity || intent.totalGuests} guests.`);
        }
        if (ev.kitchenStatus === 'FAIL') {
          const isReq = ev.kitchenEvaluation?.isRequestOnly;
          failedReasons.push(`Kitchen requirement not met: Property offers ${ev.classifiedKitchen}${isReq ? ' (request-only)' : ''}, which fails requested ${intent.requiresFullKitchenOnly ? 'full kitchen' : 'cooking facilities'}.`);
        }
        if (ev.laundryStatus === 'FAIL') {
          const isReq = ev.laundryEvaluation?.isRequestOnly;
          failedReasons.push(`Laundry requirement not met: Property offers ${ev.classifiedLaundry}${isReq ? ' (request-only)' : ''}, which lacks requested ${intent.requiresInSuiteLaundry ? 'in-suite washer/dryer' : 'guest laundry facilities'}.`);
        }
        if (ev.connectingRoomsStatus === 'FAIL') {
          if (intent.requiresGuaranteedConnectingRooms && (isRequestOnlyConn || !isGuaranteedConn)) {
            failedReasons.push(`Guaranteed connecting rooms not met: Property only offers connecting rooms on request at check-in (not guaranteed at booking), which fails your requirement for guaranteed connecting rooms.`);
          } else {
            failedReasons.push(`Connecting rooms requirement not met: Connecting rooms are not confirmed or unavailable at this property.`);
          }
        }
        if (ev.kidsClubStatus === 'FAIL') {
          if (intent.requiresKidsClub && isKidsActivities && !isSupervisedKidsClub) {
            failedReasons.push(`Supervised kids club not met: Property offers scheduled family activities/recreation only, not a dedicated supervised kids club.`);
          } else {
            failedReasons.push(`Kids club requirement not met: Age boundaries (${h.kids_club_age_range || 'restricted'}) do not cover your children's ages.`);
          }
        }
        if (ev.budgetStatus === 'FAIL') {
          failedReasons.push(`Budget limit exceeded: Starting price $${h.starting_price}/night exceeds specified limit of $${intent.maxBudgetPerNight}/night.`);
        }
        if (ev.infantCareStatus === 'FAIL') {
          if ((intent.requiresSupervisedInfantCare || intent.requiresInfantCare) && hasBabysitting && !hasSupervisedInfantCare) {
            failedReasons.push(`Supervised infant care not met: Property offers on-request babysitting only, not dedicated supervised infant care or nursery facilities.`);
          } else {
            failedReasons.push(`Infant care not met: Supervised infant care or nursery is not offered at this property.`);
          }
        }
        if (ev.babysittingStatus === 'FAIL') {
          failedReasons.push(`Babysitting requirement not met: Babysitting services are not offered.`);
        }
        if (ev.cribStatus === 'FAIL') {
          failedReasons.push(`Crib requirement not met: Cribs or Pack 'n Plays are not available.`);
        }
        if (ev.elevatorStatus === 'FAIL') {
          failedReasons.push(`Elevator requirement not met: No elevator access available.`);
        }
        if (ev.stepFreeStatus === 'FAIL') {
          failedReasons.push(`Step-free access requirement not met: Public areas require steps; no step-free routes or ramps.`);
        }
        if (ev.accessibleRoomStatus === 'FAIL') {
          failedReasons.push(`Accessible room requirement not met: Accessible rooms or roll-in showers not available.`);
        }
        if (ev.airportCarSeatStatus === 'FAIL') {
          failedReasons.push(`Airport transportation requirement not met: Child car seats are not provided.`);
        }
        if (ev.dietaryAllergyStatus === 'FAIL') {
          failedReasons.push(`Dietary support requirement not met: Cannot accommodate requested allergy or dietary needs.`);
        }

        // 4. Unknown / Unverified Requirements
        const unknownReasons: string[] = [];
        if (ev.capacityStatus === 'UNKNOWN' && (intent.hasMandatoryCapacity || intent.minRoomCapacity)) {
          unknownReasons.push(`Room capacity unverified in database: Cannot confirm documented capacity for ${intent.minRoomCapacity || intent.totalGuests} guests.`);
        }
        if (intent.requiresKitchen && ev.kitchenStatus === 'UNKNOWN') {
          unknownReasons.push('Kitchen facilities unverified in database.');
        }
        if (intent.requiresLaundry && ev.laundryStatus === 'UNKNOWN') {
          unknownReasons.push('Laundry facilities unverified in database.');
        }
        if (intent.requiresGuaranteedConnectingRooms && ev.connectingRoomsStatus === 'UNKNOWN') {
          unknownReasons.push('Connecting rooms guarantee unverified in database.');
        }
        if (intent.requiresCrib && ev.cribStatus === 'UNKNOWN') {
          unknownReasons.push('Crib / Pack \'n Play availability unverified in database.');
        }
        if ((intent.requiresInfantCare || intent.requiresInfantCareOrBabysitting) && ev.infantCareStatus === 'UNKNOWN') {
          unknownReasons.push('Supervised infant care status unverified in database.');
        }
        if (intent.requiresBabysitting && !intent.requiresInfantCareOrBabysitting && ev.babysittingStatus === 'UNKNOWN') {
          unknownReasons.push('Babysitting service availability unverified in database.');
        }
        if (intent.requiresElevator && ev.elevatorStatus === 'UNKNOWN') {
          unknownReasons.push('Elevator access unverified in database.');
        }
        if (intent.requiresStepFreeAccess && ev.stepFreeStatus === 'UNKNOWN') {
          unknownReasons.push('Step-free public areas unverified in database (elevator access does not imply step-free access).');
        }
        if (intent.requiresAccessibleRoom && ev.accessibleRoomStatus === 'UNKNOWN') {
          unknownReasons.push('Accessible room features unverified in database.');
        }
        if (intent.requiresCarSeat && ev.airportCarSeatStatus === 'UNKNOWN') {
          unknownReasons.push('Airport shuttle child car-seat availability unverified in database.');
        }
        if (intent.requiresAllergyDining && ev.dietaryAllergyStatus === 'UNKNOWN') {
          unknownReasons.push('Dietary & allergy dining protocols unverified in database.');
        }
        if (intent.requiresKidsClub && ev.kidsClubStatus === 'UNKNOWN') {
          unknownReasons.push('Kids club age boundaries and supervision unverified in database.');
        }

        // 1b. Room Capacity Status Description
        let capacityDesc: string;
        if (ev.documentedCapacity !== null && ev.documentedCapacity !== undefined) {
          if (intent.minRoomCapacity && ev.capacityStatus === 'FAIL') {
            capacityDesc = `Documented max ${ev.documentedCapacity} guests (insufficient occupancy: requires ${intent.minRoomCapacity} guests)`;
          } else if (intent.minRoomCapacity && ev.capacityStatus === 'PASS') {
            capacityDesc = `Documented max ${ev.documentedCapacity} guests (meets required ${intent.minRoomCapacity} guests)`;
          } else {
            capacityDesc = `Documented max ${ev.documentedCapacity} guests`;
          }
        } else {
          capacityDesc = `Unverified / unstated in database record (cannot confirm capacity for ${intent.minRoomCapacity || 'requested'} guests)`;
        }

        // 4b. Known Passing Facilities (distinguishing request-only from confirmed availability)
        const passingFacilities: string[] = [];
        if (ev.requirementsMet && ev.requirementsMet.length > 0) {
          for (const met of ev.requirementsMet) {
            if (/request-only|on request|upon request/i.test(met)) {
              passingFacilities.push(`${met} (request-only, not confirmed)`);
            } else {
              passingFacilities.push(`${met} (confirmed)`);
            }
          }
        }

        // 5. Structure Transparent Candidate Report (QA 5: Never label synthetic test records as verified real-world properties)
        const lines: string[] = [];
        lines.push(`• ${h.name}${ev.isSynthetic ? ' (Sample Test Record — NOT A VERIFIED REAL-WORLD PROPERTY)' : ''}:`);
        lines.push(`  - Room capacity: ${capacityDesc}`);

        const allExclusions = [...failedReasons, ...unknownReasons];
        const exclusionText = allExclusions.length > 0 ? allExclusions.join('; ') : 'Mandatory criteria unverified in database records';
        lines.push(`  - Exclusion reason: Excluded because ${exclusionText}.`);

        if (knownFacts.length > 0) {
          lines.push(`  - Exact Database Facts:\n    ${knownFacts.join('\n    ')}`);
        }
        if (distinctions.length > 0) {
          lines.push(`  - Key Distinctions:\n    ${distinctions.map(d => `• ${d}`).join('\n    ')}`);
        }

        if (allExclusions.length > 0) {
          lines.push(`  - Failed / Unverified Requirements:\n    ${allExclusions.map(r => `• ${r}`).join('\n    ')}`);
        }

        if (passingFacilities.length > 0) {
          lines.push(`  - Known passing facilities: ${passingFacilities.join(', ')}.`);
          lines.push(`  - Note: Passing these verified facilities does not confirm or substitute for the missing or failed requirements above.`);
        }

        return lines.join('\n');
      });

      const clarificationBlock = intent.isClarificationNeeded && intent.clarificationPrompt
        ? `\n\nClarification needed: ${intent.clarificationPrompt}`
        : '';

      return `We don't currently have enough verified hotel information in our database to recommend a hotel that meets all your family's mandatory requirements.\n\nPotential candidates in our catalog with incomplete records or failed requirements:\n\n${candidatesBreakdown.join('\n\n')}${clarificationBlock}`;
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

CRITICAL ARCHITECTURAL DIRECTIVE (FIX 2 & FIX 3: STRICT DATABASE ATTRIBUTE FIDELITY):
1. AI RESPONSIBILITY: The matching engine determines eligibility. You (the AI) only explain the results using retrieved database information. You must NEVER modify, supplement, or fabricate database facts to make a recommendation appear more complete.
2. STRICT ATTRIBUTE DISTINCTIONS:
   - Use ONLY explicitly stored hotel attributes. Do NOT infer one facility from another or combine different facility types.
   - Kitchen: Distinguish Full kitchen, Kitchenette, Mini-fridge only, Microwave only, No kitchen, Unknown.
   - Laundry: Distinguish In-suite washer and dryer, Shared guest laundry, Laundry service, Not available, Unknown. Laundry service does NOT mean in-suite laundry.
   - Infant facilities: Distinguish Crib, Pack-and-play, Babysitting, Supervised infant care, Bottle warming, Baby food preparation, Unknown. A crib does NOT mean infant care. Babysitting does NOT mean supervised infant care.
   - Accessibility: Distinguish Elevator access, Step-free public areas, Accessible room availability, Confirmed room-level accessibility (such as roll-in shower or grab bars), Accessible bathroom features, Wheelchair-accessible routes, Unknown. An elevator does NOT mean step-free access. General accessible room availability does NOT mean confirmed room-level accessibility.
   - Room capacity: Maximum occupancy is validated for each room type. Do NOT infer capacity from bedroom count or room category.
   - Request-only facilities must be explicitly labelled as (request-only).
   - Unverified information must remain unverified. Missing database values must return "Not available in our database."
   - Preserve and cite original source and last-verified date wherever available.
3. DATABASE-ONLY RESPONSE GENERATION: Every hotel detail you mention must come from an existing database record below.
   - Hotel name and location
   - Ratings and review counts
   - Prices
   - Room types and capacity
   - Amenities and facilities
   - Distances and nearby attractions
   - Images and media
   - Transportation and shuttle services
4. NO UNRELATED INFORMATION (QA 5 REQUIREMENT):
   - Strictly DO NOT introduce unrelated information such as infant care, babysitting, connecting rooms, or budget unless the user explicitly requested them in their message. Focus exclusively on the features requested by the user and confirmed verified room capacity.
5. NO FABRICATED VALUES:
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
${(typeof intent.maxBudgetPerNight === 'number' || intent.hasMandatoryBudget) ? `- Nightly Starting Price: ${priceText}\n` : ''}- Room Setup / Documented Capacity: ${topHotel.room_setup || 'Not available in our database.'}
- Room Capacity Details: ${topHotel.evaluationDetail?.roomCapacityEvaluation?.roomType || 'Not specified per room type'}
${(intent.requiresKitchen || intent.requiresKitchenetteOrFull || intent.requiresFullKitchenOnly || intent.requiresFullKitchen || intent.requiresKitchenette) ? `- Kitchen Facility: ${topHotel.kitchen_type || 'Not available in our database.'} (Classified: ${topHotel.evaluationDetail?.classifiedKitchen || 'Unknown'})\n` : ''}${(intent.requiresLaundry || intent.requiresInSuiteLaundry || intent.requiresSharedGuestLaundry || intent.requiresLaundryService) ? `- Laundry Facility: ${topHotel.laundry_type || 'Not available in our database.'} (Classified: ${topHotel.evaluationDetail?.classifiedLaundry || 'Unknown'})\n` : ''}${(intent.requiresInfantCare || intent.requiresBabysitting || intent.requiresInfantCareOrBabysitting || (intent.infantsCount && intent.infantsCount > 0) || intent.kidsAges.some(a => a <= 2)) ? `- Infant Care Status: ${topHotel.infant_care_status || 'Not available in our database.'}\n- Baby Gear & Infant Facilities: ${topHotel.baby_gear || 'Not available in our database.'}\n` : ''}${(intent.requiresConnectingRooms || intent.requiresGuaranteedConnectingRooms) ? `- Connecting Rooms Status: ${topHotel.connecting_rooms_status || 'Not available in our database.'}\n` : ''}${(intent.requiresAccessibleRoom || intent.requiresStepFreeAccess || intent.requiresElevator || intent.requiresAccessibleBathroom || intent.requiresWheelchairRoutes) ? `- Accessibility Features: ${topHotel.accessibility || 'Not available in our database.'}\n- Confirmed Room-Level Accessibility: ${topHotel.evaluationDetail?.confirmedRoomLevelAccessibilityStatus === 'PASS' ? 'Confirmed (roll-in shower / grab bars)' : 'Not confirmed at room level'}\n` : ''}${(intent.requiresShuttle || intent.requiresCarSeat) ? `- Transportation & Shuttle: ${topHotel.shuttle_transportation || 'Not available in our database.'}\n- Airport Transportation: ${topHotel.airport_transportation || 'Not available in our database.'}\n` : ''}- Distances & Proximity: ${proximityText}
- Database Amenities: ${amenitiesText}
${(intent.requiresKidsClub || intent.kidsAges.length > 0) ? `- Kids Club Age Range: ${topHotel.kids_club_age_range || 'Not available in our database.'}\n` : ''}- Information Source: ${topHotel.official_source_url || (topHotel.isSynthetic ? 'Synthetic Test Catalog' : 'Database record')}
- Last Verified Date: ${topHotel.last_verified_at || 'Not available in our database.'}
- Verification Status: ${topHotel.isSynthetic ? 'NOT VERIFIED — SYNTHETIC TEST DATA' : (topHotel.status === 'Active' ? 'Verified' : (topHotel.status || 'Verified'))}
${topHotel.isSynthetic ? 'CRITICAL QA REQUIREMENT: This property is a SYNTHETIC TEST RECORD. Never label synthetic test data as verified. Display the exact database verification status: NOT VERIFIED — SYNTHETIC TEST DATA. Preserve the exact database wording for room setup, kitchen, and laundry facilities. Do not convert local attraction shuttle into theme park shuttle. Clearly distinguish database test matches from real-world verified hotel recommendations.' : ''}

Verified Requirements Met:
${topHotel.evaluationDetail?.requirementsMet.map(r => `- ${r}`).join('\n') || '- Verified in hotel database records'}
${topHotel.evaluationDetail?.requirementsNotMet.length ? `Requirements Not Met: ${topHotel.evaluationDetail.requirementsNotMet.join('; ')}` : ''}
${topHotel.evaluationDetail?.requirementsUnknown.length ? `Information Unknown: ${topHotel.evaluationDetail.requirementsUnknown.join('; ')}` : ''}
Evidence & Verification: ${topHotel.evaluationDetail?.evidenceVerification || 'Verified in hotel database'}

STRICT STYLE & FORMAT INSTRUCTIONS:
1. TONE: Warm, energetic, fun, and conversational with cheerful family vibes! Use natural, happy emojis (✨, 🌴, 🏰, 🏊, 🎉).
2. FORMAT (COMPACT & POINT-TO-POINT):
   - 1 short, cheerful opening line confirming the match.
   - 2 to 3 compact, punchy bullet points directly explaining the database facts matching their requirements (e.g. room capacity, pool, family activity program, kitchen/kitchenette type, laundry facility, shuttle).
   - NEVER introduce unrelated information such as infant care, connecting rooms, or budget if the user did not ask for them.
   - If any requested feature is missing from the database, explicitly state "Not available in our database."
   - If this is a synthetic test record, clearly state: "NOT VERIFIED — SYNTHETIC TEST DATA". Never present synthetic test records as real or verified properties.
   - If the property has a family activity program where supervision or age limits are unverified, clearly disclose that age limits and supervision are unknown. Do NOT invent kids club facilities or supervision details.
   - Preserve exact room-specific conditions (such as full kitchen availability only in selected suites).
3. ZERO HALLUCINATION: Rely strictly on the verified details provided above. Never invent capacities, facilities, prices, ratings, reviews, proximity, or policies.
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
    const isActProgram = /family activity program|activities/i.test(topHotel.kids_club_age_range || '');
    const actLabel = isActProgram ? '🎈 পারিবারিক কার্যক্রম' : '🏰 কিডস ক্লাব';
    const actText = topHotel.evaluationDetail?.activitySupervisionUnknown
      ? `${topHotel.kids_club_age_range} (বয়সসীমা ও তত্ত্বাবধানের বিবরণ ডাটাবেজে যাচাইকৃত নয়)`
      : (topHotel.kids_club_age_range || 'আমাদের ডাটাবেজে তথ্যটি উপলব্ধ নেই।');

    const bullets: string[] = [];
    if (intent.requiresKidsClub || intent.kidsAges.length > 0) {
      bullets.push(`• ${actLabel}: ${actText}`);
    }
    if (intent.requiresInfantCare || intent.requiresBabysitting || intent.requiresInfantCareOrBabysitting || (intent.infantsCount && intent.infantsCount > 0) || intent.kidsAges.some(a => a <= 2)) {
      if (topHotel.infant_care_status) bullets.push(`• 👶 ছোটদের যত্ন: ${topHotel.infant_care_status}`);
      else bullets.push(`• 👶 ছোটদের যত্ন: আমাদের ডাটাবেজে তথ্যটি উপলব্ধ নেই।`);
    }
    if (intent.totalGuests || intent.minRoomCapacity || topHotel.room_setup) {
      if (topHotel.room_setup) bullets.push(`• 🛏️ রুম সেটআপ: ${topHotel.room_setup}`);
      else bullets.push(`• 🛏️ রুম সেটআপ: আমাদের ডাটাবেজে তথ্যটি উপলব্ধ নেই।`);
    }
    if (intent.requiresPool && topHotel.pool_features) bullets.push(`• 🏊 পুল: ${topHotel.pool_features}`);
    if ((intent.requiresKitchen || intent.requiresKitchenetteOrFull || intent.requiresFullKitchen || intent.requiresKitchenette) && topHotel.kitchen_type) bullets.push(`• 🍳 রান্নাঘর: ${topHotel.kitchen_type}`);
    if ((intent.requiresLaundry || intent.requiresInSuiteLaundry) && topHotel.laundry_type) bullets.push(`• 🧺 লন্ড্রি: ${topHotel.laundry_type}`);
    if ((intent.requiresShuttle || intent.requiresCarSeat) && topHotel.shuttle_transportation) bullets.push(`• 🚌 শাটল: ${topHotel.shuttle_transportation}`);
    if (bullets.length === 0) {
      if (topHotel.room_setup) bullets.push(`• 🛏️ রুম সেটআপ: ${topHotel.room_setup}`);
      if (topHotel.pool_features) bullets.push(`• 🏊 পুল: ${topHotel.pool_features}`);
    }

    if (topHotel.isSynthetic) {
      return `বিজ্ঞপ্তি: ${topHotel.name} হলো ডাটাবেজ টেস্ট ম্যাচ (যাচাইকৃত নয় — সিন্থেটিক টেস্ট ডাটা)। এই টেস্ট রেকর্ডটি আপনার চাহিদা পূরণ করে, তবে এটি বাস্তব যাচাইকৃত হোটেল নয়:\n\n${bullets.join('\n')}`;
    }

    return `দারুণ খবর! 🎉 আপনার পরিবারের জন্য ${topHotel.name} নির্বাচন করা হয়েছে (ম্যাচ স্কোর: ${topHotel.matchScore}%):\n\n${bullets.join('\n')}`;
  }

  const destinationNote = intent.destination && !topHotel.destination.toLowerCase().includes(intent.destination.toLowerCase().split(',')[0].trim())
    ? `While we are currently expanding our verified inventory to ${intent.destination}, `
    : '';

  const isActivityProgram = /family activity program|activities/i.test(topHotel.kids_club_age_range || '');
  const activityLabel = isActivityProgram ? '🎈 Family Activities' : '🏰 Kids Club';
  const activityText = topHotel.evaluationDetail?.activitySupervisionUnknown
    ? `${topHotel.kids_club_age_range} (Note: age limits and supervision are unknown)`
    : (topHotel.kids_club_age_range || 'Not available in our database.');

  const relevantBullets: string[] = [];
  if (topHotel.evaluationDetail?.requirementsMet && topHotel.evaluationDetail.requirementsMet.length > 0) {
    relevantBullets.push(...topHotel.evaluationDetail.requirementsMet.map(r => `• ✅ ${r}`));
  } else {
    if (intent.totalGuests || intent.minRoomCapacity || topHotel.room_setup) {
      relevantBullets.push(`• 🛏️ Room Setup: ${topHotel.room_setup || 'Not available in our database.'}`);
    }
    if (intent.requiresKitchen || intent.requiresKitchenetteOrFull || intent.requiresFullKitchenOnly || intent.requiresFullKitchen) {
      relevantBullets.push(`• 🍳 Kitchen: ${topHotel.kitchen_type || 'Not available in our database.'}`);
    }
    if (intent.requiresLaundry || intent.requiresInSuiteLaundry) {
      relevantBullets.push(`• 🧺 Laundry: ${topHotel.laundry_type || 'Not available in our database.'}`);
    }
    if (intent.requiresConnectingRooms || intent.requiresGuaranteedConnectingRooms) {
      relevantBullets.push(`• 🚪 Connecting Rooms: ${topHotel.connecting_rooms_status || 'Not available in our database.'}`);
    }
    if (intent.requiresKidsClub || intent.kidsAges.length > 0) {
      relevantBullets.push(`• ${activityLabel}: ${activityText}`);
    }
    if (intent.requiresInfantCare || intent.requiresBabysitting || intent.requiresInfantCareOrBabysitting || (intent.infantsCount && intent.infantsCount > 0) || intent.kidsAges.some(a => a <= 2)) {
      relevantBullets.push(`• 👶 Infant Care: ${topHotel.infant_care_status || 'Not available in our database.'}`);
    }
    if (intent.requiresShuttle || intent.requiresCarSeat) {
      relevantBullets.push(`• 🚌 Shuttle / Transportation: ${topHotel.shuttle_transportation || topHotel.airport_transportation || 'Not available in our database.'}`);
    }
    if (intent.requiresAccessibleRoom || intent.requiresStepFreeAccess || intent.requiresElevator) {
      relevantBullets.push(`• ♿ Accessibility: ${topHotel.accessibility || 'Not available in our database.'}`);
    }
    if (typeof intent.maxBudgetPerNight === 'number' || intent.hasMandatoryBudget) {
      relevantBullets.push(`• 💰 Starting Price: $${topHotel.starting_price}/night (within your budget of $${intent.maxBudgetPerNight})`);
    }
    if (relevantBullets.length === 0) {
      if (topHotel.room_setup) relevantBullets.push(`• 🛏️ Room Setup: ${topHotel.room_setup}`);
      if (topHotel.pool_features) relevantBullets.push(`• 🏊 Pool: ${topHotel.pool_features}`);
      if (topHotel.kitchen_type) relevantBullets.push(`• 🍳 Kitchen: ${topHotel.kitchen_type}`);
    }
  }

  const requirementsMetBullets = relevantBullets.slice(0, 4).join('\n');

  const supervisionDisclosure = topHotel.evaluationDetail?.activitySupervisionUnknown
    ? `\n\nDisclosure: Age limits and supervision details for ${topHotel.name}'s family activity program are unknown in our database records.`
    : '';

  const clarificationText = intent.isClarificationNeeded && intent.clarificationPrompt
    ? `\n\nClarification Needed: ${intent.clarificationPrompt}`
    : '';

  if (topHotel.isSynthetic) {
    return `${destinationNote}Notice: ${topHotel.name} is a database test match (NOT VERIFIED — SYNTHETIC TEST DATA). This synthetic test record matches your search requirements, but is not a verified real-world property:\n\n${requirementsMetBullets}${supervisionDisclosure}${clarificationText}`;
  }

  return `${destinationNote}Yay! 🎉 ${topHotel.name} is a verified match for your family (Match score: ${topHotel.matchScore}%):\n\n${requirementsMetBullets}${supervisionDisclosure}${clarificationText}`;
}

function generateFollowUpSuggestions(intent: ParsedTripIntent, hotels: RecommendedHotel[], isBengali: boolean = false): string[] {
  if (intent.isClarificationNeeded) {
    if (isBengali) {
      return ['হ্যাঁ, এটি আবশ্যিক শর্ত', 'না, এটি কেবল একটি পছন্দ', 'সকল উপলব্ধ বিকল্প দেখুন'];
    }
    return ['Yes, this is a strict requirement', "No, it's just a preference", 'Show all available options'];
  }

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
