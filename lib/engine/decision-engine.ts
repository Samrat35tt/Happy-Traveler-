import { ParsedTripIntent, RecommendedHotel, EngineDecisionResult, UserFamilyContext, HotelRecord } from './types';
import { parseUserIntentWithOpenAI, openaiClient } from './openai';
import { evaluateHotelRAG } from './rag-engine';
import { mergeConversationalContext } from './context-manager';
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

  // 3. Match and Rank against Family Requirements via Hybrid RAG
  const recommendedHotels = rankHotelsForFamily(hotelList, parsedIntent);

  // 4. Generate Personalized Conversational Recommendation via OpenAI
  const reply = await synthesizePersonalizedReply(userMessage, parsedIntent, recommendedHotels);

  // 5. Intelligent follow-up suggestions (matches user query language)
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
 */
export function normalizeHotelRecord(hotel: any): HotelRecord {
  if (!hotel || typeof hotel !== 'object') {
    return {
      id: '',
      name: '',
      destination: '',
      location: '',
      category: 'Resort',
      rating: 4.5,
      review_count: 0,
      starting_price: 0,
      kids_club_age_range: '',
      infant_care_status: '',
      connecting_rooms_status: '',
      image_url: '',
      amenities: [],
    };
  }

  let parsedAmenities: string[] = [];
  if (Array.isArray(hotel.amenities)) {
    parsedAmenities = hotel.amenities.map((a: any) => String(a).trim());
  } else if (typeof hotel.amenities === 'string') {
    try {
      const parsed = JSON.parse(hotel.amenities);
      if (Array.isArray(parsed)) {
        parsedAmenities = parsed.map((a: any) => String(a).trim());
      } else {
        parsedAmenities = [String(parsed).trim()];
      }
    } catch {
      parsedAmenities = hotel.amenities.split(',').map((s: string) => s.trim()).filter(Boolean);
    }
  }

  // Parse must confirm checklist
  let parsedChecklist: string[] = [];
  if (Array.isArray(hotel.must_confirm_checklist)) {
    parsedChecklist = hotel.must_confirm_checklist.map((c: any) => String(c).trim());
  } else if (typeof hotel.must_confirm_checklist === 'string') {
    try {
      const parsed = JSON.parse(hotel.must_confirm_checklist);
      if (Array.isArray(parsed)) {
        parsedChecklist = parsed.map((c: any) => String(c).trim());
      } else {
        parsedChecklist = [String(parsed).trim()];
      }
    } catch {
      parsedChecklist = hotel.must_confirm_checklist.split(',').map((s: string) => s.trim()).filter(Boolean);
    }
  }

  return {
    id: String(hotel.id || ''),
    name: String(hotel.name || 'Featured Resort'),
    destination: String(hotel.destination || hotel.location || ''),
    location: String(hotel.location || hotel.destination || ''),
    category: String(hotel.category || 'Resort'),
    rating: Number(hotel.rating) || 4.5,
    review_count: Number(hotel.review_count) || 0,
    starting_price: Number(hotel.starting_price || hotel.price) || 250,
    kids_club_age_range: String(hotel.kids_club_age_range || hotel.kids_club || 'Ages 4–12'),
    infant_care_status: String(hotel.infant_care_status || hotel.infant_care || 'Available'),
    connecting_rooms_status: String(hotel.connecting_rooms_status || hotel.connecting_rooms || 'Available'),
    image_url: String(hotel.image_url || hotel.image || 'https://images.unsplash.com/photo-1582719478250-c89cae4dc85b?w=600&auto=format&fit=crop&q=80'),
    amenities: parsedAmenities.length > 0 ? parsedAmenities : ['Pool', 'Kids Club', 'Family Suites'],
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
        return normalized;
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
          return normalized;
        }

        // If Tier 1 had 1 record matching destination, return it
        if (!tier1Error && tier1Data && tier1Data.length > 0) {
          const normalized = tier1Data.map(normalizeHotelRecord);
          syncUploadedHotels(normalized);
          return normalized;
        }

        // Check synchronized registry for this specific destination
        const activeCatalog = Array.from(synchronizedHotelRegistry.values());
        let destMatches = activeCatalog.filter(h => matchesDestination(h, cleanDest));
        if (typeof intent.maxBudgetPerNight === 'number') {
          destMatches = destMatches.filter(h => h.starting_price <= intent.maxBudgetPerNight!);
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
      destMatches = destMatches.filter(h => h.starting_price <= intent.maxBudgetPerNight!);
    }
    if (destMatches.length > 0) {
      return destMatches;
    }
    // Destination requested but no matches found -> strictly return []
    return [];
  }

  // If no destination was specified: return active catalog filtered by budget if specified, else []
  if (typeof intent.maxBudgetPerNight === 'number') {
    return activeCatalog.filter(h => h.starting_price <= intent.maxBudgetPerNight!);
  }

  return activeCatalog;
}

export function rankHotelsForFamily(hotels: any[], intent: ParsedTripIntent, limit: number = 3): RecommendedHotel[] {
  if (!Array.isArray(hotels) || hotels.length === 0) {
    return [];
  }
  const evaluated = hotels.map(rawHotel => {
    const hotel = normalizeHotelRecord(rawHotel);
    const evaluation = evaluateHotelRAG(hotel, intent);
    return {
      ...hotel,
      matchScore: evaluation.matchScore,
      matchReasons: evaluation.matchReasons,
    };
  }).sort((a, b) => b.matchScore - a.matchScore);

  // Filter: Only include hotels meeting baseline family relevance (matchScore >= 50)
  const qualifying = evaluated.filter(h => h.matchScore >= 50);

  // Return strictly top-ranked matches matching user intent (default 3)
  return qualifying.slice(0, limit);
}

async function synthesizePersonalizedReply(
  userMessage: string,
  intent: ParsedTripIntent,
  hotels: RecommendedHotel[]
): Promise<string> {
  const topHotel = hotels[0];
  const isBengali = /[\u0980-\u09FF]/.test(userMessage);

  if (!topHotel) {
    if (isBengali) {
      return `আমরা আমাদের লাইভ যাচাইকৃত হোটেল ক্যাটালগে ${intent.destination ? `"${intent.destination}" এর` : 'আপনার গন্তব্যের'} জন্য অনুসন্ধান করেছি, কিন্তু আপনার নির্দিষ্ট চাহিদার সাথে হুবহু মিল খুঁজে পাওয়া যায়নি। আপনি কি তারিখ, বাজেট পরিবর্তন করতে চান অথবা অন্যান্য গন্তব্য দেখতে চান?`;
    }
    return `We searched our live verified hotel catalog for ${intent.destination || 'your destination'}, but couldn't find an exact match under your specific requirements. Would you like to adjust your dates, budget, or view other destinations?`;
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

      const prompt = `
You are Happy, the cheerful and upbeat family travel concierge at HappyTraveler! 🌴✨
${languageInstruction}
User request: "${userMessage}"
Requested destination: ${intent.destination || 'Not specified'}
Top recommendation: ${topHotel.name} (Location: ${topHotel.destination}, Match score: ${topHotel.matchScore}%, Rating: ${topHotel.rating})
Why it matched: ${topHotel.matchReasons.join('; ')}
${topHotel.best_for ? `Editorial Fit: ${topHotel.best_for}` : ''}
${topHotel.room_setup ? `Room Setup: ${topHotel.room_setup}` : ''}
${topHotel.kitchen_type ? `Kitchen: ${topHotel.kitchen_type}` : ''}
${topHotel.must_confirm_checklist?.length ? `Must Confirm: ${topHotel.must_confirm_checklist.join(', ')}` : ''}
Kids ages: ${intent.kidsAges.join(', ')}

STRICT STYLE & FORMAT INSTRUCTIONS:
1. TONE: Warm, energetic, fun, and conversational with cheerful family vibes! Use natural, happy emojis (✨, 🌴, 🏰, 🏊, 🎉). Avoid robotic, dry, or formal corporate phrasing.
2. FORMAT (COMPACT & POINT-TO-POINT):
   - 1 short, cheerful opening line (e.g., "Yay! Here's why ${topHotel.name} is a fantastic match for your family trip! 🎉").
   - Exactly 2 to 3 compact, punchy bullet points directly answering their specific needs (e.g. shuttles, kids club, room configuration).
3. NO ASTERISKS OR STARS: Strictly NEVER use markdown double asterisks (**) anywhere. Present clean hotel names and text without any ** symbols.
4. NO FLUFF: Keep it concise and easy for busy parents to read on mobile. Do NOT add robotic sign-offs like "Let me know if you have questions or need assistance with your booking".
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

  // Multilingual High-Quality Concierge Fallback
  if (isBengali) {
    return `দারুণ খবর! 🎉 আপনার পরিবারের জন্য ${topHotel.name} একদম সেরা পছন্দ (ম্যাচ স্কোর: ${topHotel.matchScore}%):\n\n• 🏰 কিডস ক্লাব: ${topHotel.kids_club_age_range}\n• 👶 ছোটদের যত্ন: ${topHotel.infant_care_status}\n• 🛏️ কানেক্টিং রুম: ${topHotel.connecting_rooms_status}`;
  }

  const destinationNote = intent.destination && !topHotel.destination.toLowerCase().includes(intent.destination.toLowerCase().split(',')[0].trim())
    ? `While we are currently expanding our verified inventory to ${intent.destination}, `
    : '';

  return `${destinationNote}Yay! 🎉 ${topHotel.name} is the ultimate fit for your family (Match score: ${topHotel.matchScore}%):\n\n• 🏰 Kids Club & Fun: ${topHotel.kids_club_age_range}\n• 👶 Family Care: ${topHotel.infant_care_status}\n• 🛏️ Room Comfort: ${topHotel.connecting_rooms_status}`;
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
