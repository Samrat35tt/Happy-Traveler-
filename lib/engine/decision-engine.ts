import { ParsedTripIntent, RecommendedHotel, EngineDecisionResult, UserFamilyContext, HotelRecord } from './types';
import { parseUserIntentWithOpenAI, openaiClient } from './openai';
import { evaluateHotelRAG } from './rag-engine';
import { mergeConversationalContext } from './context-manager';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/client';

function getSupabaseClient() {
  try {
    return createAdminClient();
  } catch {
    return createClient();
  }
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

  // 5. Intelligent follow-up suggestions
  const followUpSuggestions = generateFollowUpSuggestions(parsedIntent, recommendedHotels);

  return {
    reply,
    recommendedHotels,
    followUpSuggestions,
    parsedIntent,
  };
}

/**
 * Normalizes raw database records into strongly-typed HotelRecords with safe defaults.
 */
function normalizeHotelRecord(hotel: any): HotelRecord {
  let parsedAmenities: string[] = [];
  if (Array.isArray(hotel.amenities)) {
    parsedAmenities = hotel.amenities;
  } else if (typeof hotel.amenities === 'string') {
    try {
      parsedAmenities = JSON.parse(hotel.amenities);
    } catch {
      parsedAmenities = [hotel.amenities];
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
    starting_price: Number(hotel.starting_price) || 0,
    kids_club_age_range: String(hotel.kids_club_age_range || 'None'),
    infant_care_status: String(hotel.infant_care_status || 'Not Available'),
    connecting_rooms_status: String(hotel.connecting_rooms_status || 'On request'),
    image_url: String(hotel.image_url || 'https://images.unsplash.com/photo-1582719478250-c89cae4dc85b?w=600&auto=format&fit=crop&q=80'),
    amenities: parsedAmenities,
  };
}

/**
 * Dynamic Multi-Tier Retrieval from Supabase:
 * - Tier 1: Targeted query with status='Active' + destination + budget + kids_club/infant_care constraints
 * - Tier 2: Relaxed query matching destination from Supabase if strict filters yield < 2 records
 * - Tier 3: All active hotels from Supabase catalog if destination returns 0 records
 * - Tier 4: Offline backup catalog ONLY if network/database is completely unreachable
 */
export async function fetchHotelsFromDatabase(intent: ParsedTripIntent): Promise<HotelRecord[]> {
  const supabase = getSupabaseClient();

  try {
    // -------------------------------------------------------------------------
    // Tier 1: Targeted Query with specific filters
    // -------------------------------------------------------------------------
    let query = supabase.from('hotels').select('*').eq('status', 'Active');

    if (intent.destination) {
      const cleanDest = intent.destination.split(',')[0].trim();
      query = query.or(`destination.ilike.%${cleanDest}%,location.ilike.%${cleanDest}%`);
    }

    if (intent.maxBudgetPerNight) {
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
      return tier1Data.map(normalizeHotelRecord);
    }

    // -------------------------------------------------------------------------
    // Tier 2: Relaxed Destination Query
    // Relax tight budget or care status constraints to return real destination hotels
    // -------------------------------------------------------------------------
    if (intent.destination) {
      const cleanDest = intent.destination.split(',')[0].trim();
      const { data: tier2Data, error: tier2Error } = await supabase
        .from('hotels')
        .select('*')
        .eq('status', 'Active')
        .or(`destination.ilike.%${cleanDest}%,location.ilike.%${cleanDest}%`)
        .order('rating', { ascending: false })
        .limit(10);

      if (!tier2Error && tier2Data && tier2Data.length > 0) {
        return tier2Data.map(normalizeHotelRecord);
      }
    }

    // If Tier 1 had 1 record and Tier 2 found nothing more, return Tier 1 result
    if (!tier1Error && tier1Data && tier1Data.length > 0) {
      return tier1Data.map(normalizeHotelRecord);
    }

    // -------------------------------------------------------------------------
    // Tier 3: All Active Catalog Query from Supabase
    // If destination has no records in inventory, retrieve all active hotels from Supabase
    // -------------------------------------------------------------------------
    const { data: allActiveData, error: allActiveError } = await supabase
      .from('hotels')
      .select('*')
      .eq('status', 'Active')
      .order('rating', { ascending: false })
      .limit(10);

    if (!allActiveError && allActiveData && allActiveData.length > 0) {
      return allActiveData.map(normalizeHotelRecord);
    }

    if (allActiveError) {
      console.warn('[Supabase active hotels query warning]:', allActiveError.message);
    }
  } catch (err) {
    console.warn('[Supabase query fallback to offline catalog]:', err);
  }

  // ---------------------------------------------------------------------------
  // Tier 4: Offline Backup Catalog (Emergency fallback if DB is completely unreachable)
  // ---------------------------------------------------------------------------
  return FALLBACK_OFFLINE_HOTELS.map(normalizeHotelRecord);
}

export function rankHotelsForFamily(hotels: any[], intent: ParsedTripIntent): RecommendedHotel[] {
  return hotels.map(rawHotel => {
    const hotel = normalizeHotelRecord(rawHotel);
    const evaluation = evaluateHotelRAG(hotel, intent);
    return {
      ...hotel,
      matchScore: evaluation.matchScore,
      matchReasons: evaluation.matchReasons,
    };
  }).sort((a, b) => b.matchScore - a.matchScore);
}

async function synthesizePersonalizedReply(
  userMessage: string,
  intent: ParsedTripIntent,
  hotels: RecommendedHotel[]
): Promise<string> {
  const topHotel = hotels[0];
  if (!topHotel) {
    return `We searched our verified inventory for ${intent.destination || 'your destination'}, but couldn't find an exact match under your specific budget. Would you like to adjust your dates or view nearby options?`;
  }

  if (openaiClient) {
    try {
      const prompt = `
You are the HappyTraveler AI Assistant, an empathetic, top-tier luxury family travel consultant.
User request: "${userMessage}"
Requested destination: ${intent.destination || 'Not specified'}
Top recommendation: ${topHotel.name} (Location: ${topHotel.destination}, Match score: ${topHotel.matchScore}%, Rating: ${topHotel.rating})
Why it matched: ${topHotel.matchReasons.join('; ')}
Kids ages: ${intent.kidsAges.join(', ')}

Craft a warm, concise (2-3 sentences), highly personalized response to the parents.
Directly mention how the resort's kids club and infant policies solve their specific family situation.
`;
      const response = await openaiClient.chat.completions.create({
        model: process.env.OPENAI_MODEL || 'gpt-4o-mini',
        messages: [{ role: 'user', content: prompt }],
        temperature: 0.4,
        max_tokens: 150,
      });

      const reply = response.choices[0]?.message?.content?.trim();
      if (reply) return reply;
    } catch (e) {
      console.warn('[OpenAI Synthesis fallback]:', e);
    }
  }

  // Fallback high-quality template
  const destinationNote = intent.destination && !topHotel.destination.toLowerCase().includes(intent.destination.toLowerCase().split(',')[0].trim())
    ? `While we are currently expanding our verified inventory to ${intent.destination}, `
    : '';

  return `${destinationNote}Based on your request, **${topHotel.name}** in ${topHotel.destination} is the highest-rated match for your family. Their kids club specifically welcomes your children's age group (${topHotel.kids_club_age_range}), and offers ${topHotel.infant_care_status.toLowerCase()} with ${topHotel.connecting_rooms_status.toLowerCase()} to keep everyone together comfortably.`;
}

function generateFollowUpSuggestions(intent: ParsedTripIntent, hotels: RecommendedHotel[]): string[] {
  const suggestions: string[] = [];
  if (intent.requiresInfantCare) {
    suggestions.push('Check nursery hours & certified babysitter rates');
  }
  if (!intent.maxBudgetPerNight) {
    suggestions.push('Show options under $350 / night');
  }
  suggestions.push('Compare top 2 hotels side-by-side');
  suggestions.push('View verified kid menus & pool safety policies');
  return suggestions.slice(0, 3);
}

// Emergency offline fallback (used strictly if Supabase connection fails)
const FALLBACK_OFFLINE_HOTELS: Partial<HotelRecord>[] = [
  {
    id: 'HT-0001',
    name: 'Loews Royal Pacific Resort',
    destination: 'Orlando, FL',
    location: 'Orlando, FL',
    category: 'Resort',
    rating: 4.6,
    review_count: 3892,
    starting_price: 420.00,
    kids_club_age_range: '4-12 years',
    infant_care_status: 'Available (Certified Nanny)',
    connecting_rooms_status: 'Guaranteed at booking',
    image_url: 'https://images.unsplash.com/photo-1582719478250-c89cae4dc85b?w=600&auto=format&fit=crop&q=80',
    amenities: ['Pool', 'Kids Club', 'Water Park Access', 'Certified Babysitting']
  },
  {
    id: 'HT-0002',
    name: "Disney's Grand Floridian Resort",
    destination: 'Orlando, FL',
    location: 'Orlando, FL',
    category: 'Resort',
    rating: 4.7,
    review_count: 5421,
    starting_price: 680.00,
    kids_club_age_range: '3-12 years',
    infant_care_status: 'In-room Babysitting',
    connecting_rooms_status: 'On request',
    image_url: 'https://images.unsplash.com/photo-1566073771259-6a8506099945?w=600&auto=format&fit=crop&q=80',
    amenities: ['Monorail Access', 'Character Dining', 'Zero-entry Pool', 'Babysitting']
  },
  {
    id: 'HT-0003',
    name: 'Hilton Orlando Buena Vista',
    destination: 'Orlando, FL',
    location: 'Orlando, FL',
    category: 'Hotel',
    rating: 4.5,
    review_count: 2804,
    starting_price: 289.00,
    kids_club_age_range: '5-12 years',
    infant_care_status: 'Not Available',
    connecting_rooms_status: 'Guaranteed at booking',
    image_url: 'https://images.unsplash.com/photo-1520250497591-112f2f40a3f4?w=600&auto=format&fit=crop&q=80',
    amenities: ['Free Theme Park Shuttle', 'Arcade Room', 'Heated Pool']
  },
  {
    id: 'HT-0004',
    name: 'JW Marriott Orlando',
    destination: 'Orlando, FL',
    location: 'Orlando, FL',
    category: 'Hotel',
    rating: 4.6,
    review_count: 1982,
    starting_price: 380.00,
    kids_club_age_range: '4-12 years',
    infant_care_status: 'Available upon request',
    connecting_rooms_status: 'Guaranteed at booking',
    image_url: 'https://images.unsplash.com/photo-1551882547-ff40c63fe5fa?w=600&auto=format&fit=crop&q=80',
    amenities: ['Lazy River', 'Golf Course', 'Kids Activity Center']
  }
];
