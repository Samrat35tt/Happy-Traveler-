export interface FamilyMember {
  id?: string;
  name?: string;
  relationship: 'partner' | 'child' | 'infant' | 'other';
  age: number;
}

export interface ChatHistoryMessage {
  sender: 'user' | 'assistant';
  text: string;
}

export interface UserFamilyContext {
  familyMembers?: FamilyMember[];
  homeLocation?: string;
  travelStyle?: string;
  conversationHistory?: ChatHistoryMessage[];
  destination?: string;
}

export interface ParsedTripIntent {
  destination: string | null;
  maxBudgetPerNight: number | null;
  minRating: number | null;
  kidsAges: number[];
  requiresInfantCare: boolean;
  requiresConnectingRooms: boolean;
  requiresKitchen?: boolean;
  requiresLaundry?: boolean;
  hasTeens?: boolean;
  requiresShuttle?: boolean;
  preferredCategory: 'Resort' | 'Hotel' | 'Villa' | 'Boutique' | 'All' | null;
  keyAmenities: string[];
  summaryOfIntent: string;
}

export interface HotelRecord {
  id: string;
  name: string;
  destination: string;
  location: string;
  category: string;
  status?: 'Active' | 'Inactive' | 'Archived' | string;
  rating: number;
  review_count: number;
  starting_price: number;
  kids_club_age_range: string;
  infant_care_status: string;
  connecting_rooms_status: string;
  image_url: string;
  amenities?: string[];
  best_for?: string;
  room_setup?: string;
  kitchen_type?: string;
  laundry_type?: string;
  teen_activities?: string;
  baby_gear?: string;
  pool_features?: string;
  accessibility?: string;
  shuttle_transportation?: string;
  airport_transportation?: string;
  dining_allergy_info?: string;
  must_confirm_checklist?: string[];
  official_source_url?: string;
  additional_source_url?: string;
  last_verified_at?: string;
  price_is_dynamic?: boolean;
  queries_count?: number;
  saves_count?: number;
}

export interface RecommendedHotel extends HotelRecord {
  matchScore: number;
  matchReasons: string[];
}

export interface EngineDecisionResult {
  reply: string;
  recommendedHotels: RecommendedHotel[];
  followUpSuggestions: string[];
  parsedIntent: ParsedTripIntent;
}
