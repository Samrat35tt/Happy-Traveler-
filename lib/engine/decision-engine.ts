import { ParsedTripIntent, RecommendedHotel, EngineDecisionResult, UserFamilyContext } from './types';
import { parseUserIntentWithOpenAI, openaiClient } from './openai';
import { createClient } from '@/lib/supabase/client';

const supabase = createClient();

/**
 * Enterprise Decision Engine for HappyTraveler:
 * 1. Intent Extraction (OpenAI LLM)
 * 2. Deterministic Database Retrieval & Constraint Matching (PostgreSQL)
 * 3. Personalized Recommendation Synthesis (OpenAI)
 */
export async function runHappyTravelerEngine(
  userMessage: string,
  familyContext?: UserFamilyContext
): Promise<EngineDecisionResult> {
  // 1. Parse Intent & Extract Constraints
  const parsedIntent = await parseUserIntentWithOpenAI(userMessage, familyContext);

  // 2. Fetch candidates from Supabase DB (or mock fallback if DB not yet connected)
  let hotelList = await fetchHotelsFromDatabase(parsedIntent);

  // 3. Match and Rank against Family Requirements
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

async function fetchHotelsFromDatabase(intent: ParsedTripIntent) {
  try {
    let query = supabase.from('hotels').select('*').eq('status', 'Active');

    if (intent.destination) {
      query = query.ilike('destination', `%${intent.destination}%`);
    }

    if (intent.maxBudgetPerNight) {
      query = query.lte('starting_price', intent.maxBudgetPerNight);
    }

    const { data, error } = await query.limit(10);
    if (!error && data && data.length > 0) {
      return data;
    }
  } catch (err) {
    console.warn('[Supabase query fallback to catalog]:', err);
  }

  // Fallback default catalog if database is in setup state
  return [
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
}

function rankHotelsForFamily(hotels: any[], intent: ParsedTripIntent): RecommendedHotel[] {
  return hotels.map(hotel => {
    let score = 70; // baseline
    const reasons: string[] = [];

    // Check Kids Club Age eligibility
    if (intent.kidsAges && intent.kidsAges.length > 0) {
      const matchAgeRange = hotel.kids_club_age_range.match(/([0-9]+)\s*-\s*([0-9]+)/);
      if (matchAgeRange) {
        const minAge = parseInt(matchAgeRange[1], 10);
        const maxAge = parseInt(matchAgeRange[2], 10);
        const eligibleKids = intent.kidsAges.filter(a => a >= minAge && a <= maxAge);
        if (eligibleKids.length > 0) {
          score += 15;
          reasons.push(`Kids Club covers children ages ${minAge}-${maxAge} (${eligibleKids.join(', ')} yrs eligible)`);
        }
      }
    }

    // Infant care validation
    if (intent.requiresInfantCare) {
      if (hotel.infant_care_status && !hotel.infant_care_status.toLowerCase().includes('not')) {
        score += 15;
        reasons.push(`Verified Infant Care: ${hotel.infant_care_status}`);
      } else {
        score -= 20;
      }
    }

    // Connecting rooms guarantee
    if (intent.requiresConnectingRooms) {
      if (hotel.connecting_rooms_status?.toLowerCase().includes('guaranteed')) {
        score += 15;
        reasons.push('Guaranteed connecting rooms at booking');
      }
    }

    // Budget alignment
    if (intent.maxBudgetPerNight && hotel.starting_price <= intent.maxBudgetPerNight) {
      score += 10;
      reasons.push(`Within your $${intent.maxBudgetPerNight}/night budget`);
    }

    return {
      ...hotel,
      matchScore: Math.min(99, score),
      matchReasons: reasons.length > 0 ? reasons : ['Top rated family-friendly resort in ' + hotel.destination],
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
Top recommendation: ${topHotel.name} (Match score: ${topHotel.matchScore}%, Rating: ${topHotel.rating})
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
  return `Based on your request, **${topHotel.name}** is the highest-rated match for your family. Their kids club specifically welcomes your children's age group (${topHotel.kids_club_age_range}), and offers ${topHotel.infant_care_status.toLowerCase()} with ${topHotel.connecting_rooms_status.toLowerCase()} to keep everyone together comfortably.`;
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
