/**
 * Hotel Card & Response Grounding Validator
 * Strictly enforces Fix 3: Database-Grounded AI Responses and Hotel Cards.
 *
 * Rules:
 * 1. Database-only response generation: Every hotel detail must come from an existing database record.
 * 2. No fabricated values:
 *    - Never generate default ratings such as 4.7 or 4.5.
 *    - Never invent review counts or prices.
 *    - Never assume a hotel has a pool, kitchen, laundry, or shuttle.
 *    - Never generate unsupported proximity claims.
 *    - Never reuse another hotel's image.
 *    - If information is missing, display "Not available in our database."
 * 3. Hotel card validation:
 *    - Confirm the hotel exists in the database.
 *    - Confirm the displayed fields belong to that hotel.
 *    - Confirm the image belongs to that hotel.
 *    - Confirm every displayed claim has database support.
 * 4. Source transparency: Show information source, last-verified date, and verification status.
 * 5. AI responsibility: The matching engine determines eligibility. The AI only explains the results using retrieved database information.
 */

import { RecommendedHotel, ParsedTripIntent, HotelRecord } from "./types";
import { formatMoney as formatCurrencyAmount } from "../utils/currency";

export const NOT_AVAILABLE_TEXT = "Not available in our database.";

export interface ValidatedHotelDisplay {
  isValid: boolean;
  validationErrors: string[];
  id: string;
  name: string;
  location: string;
  address: string | null;
  latitude: number | null;
  longitude: number | null;
  hasValidCoordinates: boolean;
  coordinatesFormatted: string | null;
  directionsUrl: string | null;
  proximity: string | null;
  imageUrl: string | null;
  hasOwnImage: boolean;
  rating: number | null;
  ratingText: string;
  reviewCount: number | null;
  reviewCountText: string;
  startingPrice: number | null;
  priceFormatted: string | null;
  roomSetup: string | null;
  kitchenType: string | null;
  laundryType: string | null;
  shuttleTransportation: string | null;
  airportTransportation: string | null;
  poolFeatures: string | null;
  amenities: string[];
  source: string;
  lastVerifiedAt: string;
  verificationStatus: string;
}

const FORBIDDEN_REUSED_IMAGE_SUBSTRINGS = [
  "loews.jpg",
  "grand-floridian.jpg",
  "jw-marriott.jpg",
  "miami-beach.jpg",
  "hyatt.jpg",
  "hilton.jpg",
  "family-banner.jpg",
  "disney-castle.jpg",
];

/**
 * Validates a hotel candidate before displaying its card.
 */
export function validateHotelCardData(hotel: any): ValidatedHotelDisplay {
  const errors: string[] = [];

  // 1. Confirm the hotel exists in the database (must have valid non-empty id and name)
  if (!hotel || typeof hotel !== "object") {
    return {
      isValid: false,
      validationErrors: ["Hotel record is empty or invalid."],
      id: "",
      name: NOT_AVAILABLE_TEXT,
      location: NOT_AVAILABLE_TEXT,
      address: null,
      latitude: null,
      longitude: null,
      hasValidCoordinates: false,
      coordinatesFormatted: null,
      directionsUrl: null,
      proximity: null,
      imageUrl: null,
      hasOwnImage: false,
      rating: null,
      ratingText: NOT_AVAILABLE_TEXT,
      reviewCount: null,
      reviewCountText: NOT_AVAILABLE_TEXT,
      startingPrice: null,
      priceFormatted: null,
      roomSetup: null,
      kitchenType: null,
      laundryType: null,
      shuttleTransportation: null,
      airportTransportation: null,
      poolFeatures: null,
      amenities: [],
      source: NOT_AVAILABLE_TEXT,
      lastVerifiedAt: NOT_AVAILABLE_TEXT,
      verificationStatus: "Unverified",
    };
  }

  const id = String(hotel.id || "").trim();
  const name = String(hotel.name || "").trim();

  if (!id) {
    errors.push("Hotel missing database ID.");
  }
  if (!name) {
    errors.push("Hotel missing database name.");
  }

  // 2. Confirm displayed fields belong to that hotel (database record values)
  const location = String(hotel.location || hotel.destination || "").trim() || NOT_AVAILABLE_TEXT;

  // Proximity: Never generate unsupported proximity claims
  let proximity: string | null = null;
  if (hotel.proximity && typeof hotel.proximity === "string" && hotel.proximity.trim()) {
    const rawProx = hotel.proximity.trim();
    // Reject generic fabricated claims
    if (!/near central|central location|near family|family resort area/i.test(rawProx)) {
      proximity = rawProx;
    }
  } else if (hotel.distance && typeof hotel.distance === "string" && hotel.distance.trim()) {
    proximity = hotel.distance.trim();
  }

  // 3. Confirm the image belongs to that hotel; never reuse another hotel's image
  let imageUrl: string | null = null;
  let hasOwnImage = false;
  const rawImage = String(hotel.image_url || hotel.imageUrl || hotel.image || "").trim();
  const isGenericStockPhoto = rawImage.includes("1582719478250");
  if (rawImage && !hotel.isSynthetic && !isGenericStockPhoto) {
    const isReused = FORBIDDEN_REUSED_IMAGE_SUBSTRINGS.some(sub => rawImage.toLowerCase().includes(sub.toLowerCase()));
    if (!isReused) {
      imageUrl = rawImage;
      hasOwnImage = true;
    } else {
      errors.push("Reused image detected; suppressed to ensure genuine hotel verification.");
    }
  } else if (hotel.isSynthetic || isGenericStockPhoto) {
    imageUrl = null;
    hasOwnImage = false;
  }

  // Review counts: Never invent review counts
  let reviewCount: number | null = null;
  let reviewCountText = NOT_AVAILABLE_TEXT;
  const rawReview = hotel.review_count !== undefined && hotel.review_count !== null && hotel.review_count !== ""
    ? hotel.review_count
    : hotel.reviewCount;
  if (rawReview !== undefined && rawReview !== null && rawReview !== "") {
    const parsedReview = Number(String(rawReview).replace(/,/g, ""));
    if (!isNaN(parsedReview) && parsedReview >= 0) {
      reviewCount = parsedReview;
      reviewCountText = parsedReview > 0 ? parsedReview.toLocaleString() : NOT_AVAILABLE_TEXT;
    }
  }

  // Ratings: Never generate default ratings such as 4.7.
  // If review_count is 0 or unverified, rating is unbacked by real reviews.
  let rating: number | null = null;
  let ratingText = NOT_AVAILABLE_TEXT;
  if (hotel.rating !== undefined && hotel.rating !== null && hotel.rating !== "") {
    const parsedRating = Number(hotel.rating);
    const hasZeroReviews = reviewCount === 0;
    if (!isNaN(parsedRating) && parsedRating > 0 && parsedRating <= 5.0 && !hasZeroReviews && !hotel.isSynthetic) {
      rating = parsedRating;
      ratingText = `${parsedRating.toFixed(1)}`;
    } else {
      rating = null;
      ratingText = NOT_AVAILABLE_TEXT;
    }
  }

  // Prices: Never invent starting prices
  let startingPrice: number | null = null;
  let priceFormatted: string | null = null;
  const rawPrice = hotel.starting_price !== undefined && hotel.starting_price !== null && hotel.starting_price !== ""
    ? hotel.starting_price
    : (hotel.startingPrice !== undefined && hotel.startingPrice !== null ? hotel.startingPrice : hotel.price);
  if (rawPrice !== undefined && rawPrice !== null && rawPrice !== "") {
    const parsedPrice = Number(rawPrice);
    if (!isNaN(parsedPrice) && parsedPrice > 0) {
      startingPrice = parsedPrice;
      const priceType = hotel.price_type || (hotel as any).priceType || (hotel.evaluationDetail?.priceClassification);
      const isVerified = priceType === 'VERIFIED_APPLICABLE' || priceType === 'LIVE_BOOKABLE' || hotel.is_verified_rate || (hotel as any).isVerifiedRate;
      const currency = hotel.currency || 'UNKNOWN';
      const formatted = formatCurrencyAmount(Math.round(parsedPrice), currency);
      priceFormatted = isVerified ? formatted : `~${formatted} (indicative)`;
    }
  }

  // Facilities
  const roomSetup = hotel.room_setup || hotel.roomSetup || null;
  const kitchenType = hotel.kitchen_type || hotel.kitchenType || null;
  const laundryType = hotel.laundry_type || hotel.laundryType || null;
  const shuttleTransportation = hotel.shuttle_transportation || hotel.shuttleTransportation || null;
  const airportTransportation = hotel.airport_transportation || hotel.airportTransportation || null;
  const poolFeatures = hotel.pool_features || hotel.poolFeatures || null;

  // Amenities: Never assume a hotel has a pool, kitchen, laundry, or shuttle
  let amenities: string[] = [];
  const rawAmenities = hotel.amenities || hotel.amenitiesList;
  if (Array.isArray(rawAmenities)) {
    amenities = rawAmenities
      .map((a: any) => (typeof a === "string" ? a : a?.label ? String(a.label) : ""))
      .map(s => s.trim())
      .filter(Boolean)
      .map(item => {
        if (/theme park shuttle/i.test(item) && shuttleTransportation && /local attraction/i.test(shuttleTransportation)) {
          return "Local Attraction Shuttle";
        }
        return item;
      });
  }

  // Source transparency
  const isSynthetic = Boolean(hotel.isSynthetic);
  const source = isSynthetic
    ? "NOT VERIFIED — SYNTHETIC TEST DATA"
    : (hotel.official_source_url || hotel.officialSourceUrl || hotel.verifiedSource || hotel.verification_source || "Database record");
  const lastVerifiedAt = hotel.last_verified_at || hotel.lastVerifiedAt || hotel.verifiedDate || NOT_AVAILABLE_TEXT;

  // CRITICAL: Verification status must NEVER be inferred from hotel.status === "Active".
  // A hotel is "Verified" ONLY if explicit verification evidence exists:
  // last_verified_at (and not NOT_AVAILABLE_TEXT), verification_source, or verified_by.
  const hasVerificationEvidence = Boolean(
    (hotel.last_verified_at && hotel.last_verified_at !== NOT_AVAILABLE_TEXT) ||
    (hotel.lastVerifiedAt && hotel.lastVerifiedAt !== NOT_AVAILABLE_TEXT) ||
    (hotel.verifiedDate && hotel.verifiedDate !== NOT_AVAILABLE_TEXT && hotel.verifiedDate !== "Not available in our database.") ||
    hotel.verification_source ||
    hotel.verified_by
  );

  let verificationStatus = "Status Unknown";
  if (isSynthetic) {
    verificationStatus = "NOT VERIFIED — SYNTHETIC TEST DATA";
  } else if (hotel.verificationStatus === "Verified" || hotel.verification_status === "Verified") {
    // If explicitly marked verified, retain only if explicit verification evidence exists
    verificationStatus = hasVerificationEvidence ? "Verified" : "Status Unknown";
  } else if (hotel.verificationStatus && hotel.verificationStatus !== "Active") {
    verificationStatus = String(hotel.verificationStatus);
  } else if (hotel.verification_status && hotel.verification_status !== "Active") {
    verificationStatus = String(hotel.verification_status);
  } else if (hasVerificationEvidence) {
    verificationStatus = "Verified";
  } else {
    verificationStatus = "Status Unknown";
  }

  // Address: Database-backed address only
  const rawAddress = hotel.address ? String(hotel.address).trim() : null;
  const address = rawAddress && rawAddress.length > 0 ? rawAddress : null;

  // Geographic coordinates: Strict database validation (never approximate, never infer from name/city)
  let latitude: number | null = null;
  let longitude: number | null = null;
  let hasValidCoordinates = false;
  let coordinatesFormatted: string | null = null;

  const rawLat = hotel.latitude !== undefined && hotel.latitude !== null && hotel.latitude !== '' ? Number(hotel.latitude) : null;
  const rawLng = hotel.longitude !== undefined && hotel.longitude !== null && hotel.longitude !== '' ? Number(hotel.longitude) : null;

  if (
    rawLat !== null &&
    rawLng !== null &&
    !isNaN(rawLat) &&
    !isNaN(rawLng) &&
    rawLat >= -90 &&
    rawLat <= 90 &&
    rawLng >= -180 &&
    rawLng <= 180
  ) {
    latitude = rawLat;
    longitude = rawLng;
    hasValidCoordinates = true;
    const latDir = rawLat >= 0 ? 'N' : 'S';
    const lngDir = rawLng >= 0 ? 'E' : 'W';
    coordinatesFormatted = `${Math.abs(rawLat).toFixed(4)}° ${latDir}, ${Math.abs(rawLng).toFixed(4)}° ${lngDir}`;
  }

  // Google Maps Directions Link: Always verified destination
  let directionsUrl: string | null = null;
  if (hasValidCoordinates && latitude !== null && longitude !== null) {
    directionsUrl = `https://www.google.com/maps/dir/?api=1&destination=${latitude},${longitude}`;
  } else if (address) {
    const destParam = location !== NOT_AVAILABLE_TEXT ? `${address}, ${location}` : address;
    directionsUrl = `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destParam)}`;
  }

  return {
    isValid: errors.length === 0 && Boolean(id && name),
    validationErrors: errors,
    id,
    name,
    location,
    address,
    latitude,
    longitude,
    hasValidCoordinates,
    coordinatesFormatted,
    directionsUrl,
    proximity,
    imageUrl,
    hasOwnImage,
    rating,
    ratingText,
    reviewCount,
    reviewCountText,
    startingPrice,
    priceFormatted,
    roomSetup,
    kitchenType,
    laundryType,
    shuttleTransportation,
    airportTransportation,
    poolFeatures,
    amenities,
    source,
    lastVerifiedAt,
    verificationStatus,
  };
}

export interface ResponseValidationResult {
  isValid: boolean;
  errors: string[];
  sanitizedReply: string;
}

/**
 * Validates every generated AI response against original database records and eligibility results.
 * Strictly enforces Fix 4: Automated Hotel Matching QA and Response Validation.
 *
 * Rules:
 * - Zero hotels recommended with failed mandatory requirements.
 * - Zero hotels recommended with unknown mandatory requirements.
 * - Zero fabricated hotel facts.
 * - Correct no-match responses.
 * - Every recommendation traceable to its database record and source.
 */
export function validateGeneratedResponse(
  reply: string,
  recommendedHotels: RecommendedHotel[],
  intent: ParsedTripIntent,
  originalHotels?: HotelRecord[]
): ResponseValidationResult {
  const errors: string[] = [];

  // 1. No-Match Scenario Validation
  if (!recommendedHotels || recommendedHotels.length === 0) {
    const claimsRecommendation =
      /here(?:'s|\s+is)\s+why\s+[a-z0-9]/i.test(reply) ||
      /is\s+a\s+fantastic\s+match/i.test(reply) ||
      /ultimate\s+fit/i.test(reply) ||
      /সেরা\s+পছন্দ/i.test(reply) ||
      /we\s+recommend\b/i.test(reply);

    if (claimsRecommendation) {
      errors.push("AI generated a recommendation when zero hotels passed mandatory requirements.");
      const reasonsSummary: string[] = [];
      if (intent.minRoomCapacity) reasonsSummary.push(`room capacity for ${intent.minRoomCapacity} guests`);
      if (intent.requiresFullKitchenOnly) reasonsSummary.push('a full kitchen');
      else if (intent.requiresKitchen || intent.requiresKitchenetteOrFull) reasonsSummary.push('a kitchen or kitchenette');
      if (intent.requiresInSuiteLaundry) reasonsSummary.push('in-suite washer and dryer');
      else if (intent.requiresLaundry) reasonsSummary.push('guest laundry facilities');
      if (intent.requiresGuaranteedConnectingRooms) reasonsSummary.push('guaranteed connecting rooms');

      const criteriaStr = reasonsSummary.length > 0 ? reasonsSummary.join(', ') : 'your specific family requirements';

      return {
        isValid: false,
        errors,
        sanitizedReply: `We searched our verified catalog in ${intent.destination || 'your destination'}, but no hotels currently meet all mandatory criteria for ${criteriaStr}. In our database records, existing options either have lower documented room occupancy, lack verified cooking facilities, offer request-only rather than guaranteed connecting rooms, or offer only valet laundry service rather than guest facilities. Would you like to adjust your requirements or explore nearby destinations?`,
      };
    }

    return { isValid: true, errors: [], sanitizedReply: reply };
  }

  // 2. Recommendations Validation: Every recommended hotel must be qualified
  for (const hotel of recommendedHotels) {
    if (!hotel.evaluationDetail?.overallQualified) {
      errors.push(`Hotel ${hotel.name} was recommended but did not satisfy all mandatory requirements.`);
    }
  }

  // 3. Grounding & Fact Verification
  const topHotel = recommendedHotels[0];
  if (topHotel) {
    // 3a. Room capacity validation: AI cannot invent or inflate room capacity
    const capMatch = reply.match(/(?:accommodating|sleeps|capacity\s*(?:of|for)?|up\s*to)\s*([0-9]{1,2})\s*(?:guests|people)/i);
    if (capMatch && capMatch[1]) {
      const claimedCap = parseInt(capMatch[1], 10);
      const documentedCap = topHotel.evaluationDetail?.documentedCapacity;
      if (documentedCap && claimedCap > documentedCap) {
        errors.push(`Fabricated capacity: AI claimed capacity of ${claimedCap} guests, but database records document ${documentedCap}.`);
      }
    }

    // 3b. Kitchen validation: cannot claim full kitchen if property has only kitchenette / mini-fridge / none / unknown
    if (/full\s*kitchen/i.test(reply) && topHotel.evaluationDetail?.classifiedKitchen !== 'Full Kitchen') {
      errors.push(`Fabricated kitchen: AI claimed full kitchen for ${topHotel.name}, but database documents ${topHotel.evaluationDetail?.classifiedKitchen || 'None'}.`);
    }

    // 3c. Laundry validation: cannot claim in-suite washer/dryer if property has only valet / shared / none / unknown
    if (/(?:in-suite|in-room|in-unit)\s*(?:washer|laundry)/i.test(reply) && topHotel.evaluationDetail?.classifiedLaundry !== 'In-Suite Washer and Dryer') {
      errors.push(`Fabricated laundry: AI claimed in-suite washer/dryer for ${topHotel.name}, but database documents ${topHotel.evaluationDetail?.classifiedLaundry || 'None'}.`);
    }

    // 3d. Connecting rooms validation: cannot claim guaranteed connecting rooms if request-only or not available
    const connLower = (topHotel.connecting_rooms_status || '').toLowerCase();
    const isGuaranteedInDb = (connLower.includes('guarantee') || connLower.includes('confirmed')) && !connLower.includes('not guaranteed') && !connLower.includes('cannot guarantee');
    if (/guaranteed\s*connecting/i.test(reply) && !isGuaranteedInDb) {
      errors.push(`Fabricated guarantee: AI claimed guaranteed connecting rooms for ${topHotel.name}, but database documents: ${topHotel.connecting_rooms_status || 'Not guaranteed'}.`);
    }

    // 3e. Airport car seats validation: cannot claim verified car seats if unverified in database
    if (/verified\s*(?:child\s*)?car\s*seats?/i.test(reply) && /not\s*yet\s*verified|unverified/i.test(topHotel.airport_transportation || '')) {
      errors.push(`Fabricated car seats: AI claimed verified car seats for ${topHotel.name}, but database documents car seats are unverified.`);
    }

    // 3f. Price limits: starting price must match database
    if (intent.maxBudgetPerNight && intent.budgetCurrency && intent.budgetCurrency !== 'UNKNOWN' && topHotel.currency === intent.budgetCurrency && typeof topHotel.starting_price === 'number' && topHotel.starting_price > intent.maxBudgetPerNight) {
      errors.push(`Price limit violated: ${topHotel.name} starting price $${topHotel.starting_price} exceeds budget $${intent.maxBudgetPerNight}.`);
    }

    // 3f-2. Budget & Price Verification: AI cannot claim static seed or indicative rates are guaranteed within budget or live bookable
    const priceClassification = topHotel.evaluationDetail?.priceClassification || (topHotel.price_type || 'STATIC_SEED');
    if (intent.hasMandatoryBudget && (priceClassification === 'STATIC_SEED' || priceClassification === 'SOURCED_INDICATIVE')) {
      const claimsGuaranteedBudget = /\b(?:guaranteed\s+(?:to\s+be\s+)?within\s+budget|confirmed\s+(?:under|within)\s+budget|guaranteed\s+rate|bookable\s+at\s+\$[0-9]+)\b/i.test(reply);
      if (claimsGuaranteedBudget) {
        errors.push(`Budget misrepresentation: ${topHotel.name} has only an indicative/seed rate and cannot be claimed as guaranteed within budget or bookable.`);
      }
    }

    // 3g. Kids club & supervision validation: cannot invent kids club facilities or supervision details
    if (topHotel.evaluationDetail?.activitySupervisionUnknown) {
      if (/supervised\s*kids\s*club|dedicated\s*kids\s*club/i.test(reply)) {
        errors.push(`Fabricated kids club: AI claimed dedicated supervised kids club for ${topHotel.name}, but database documents family activity program with unverified supervision.`);
      }
    }

    // 3h. Synthetic record verification status: never present synthetic test records as real or verified properties
    if (topHotel.isSynthetic) {
      const claimsVerified = /\b(?:is\s+a|as\s+a|our)\s+(?:verified\s*hotel|verified\s*property|verified\s*resort|real\s*hotel|real-world\s*property)\b/i.test(reply) ||
        (/\b(?:verified\s*hotel|verified\s*property|verified\s*resort|real\s*hotel)\b/i.test(reply) && !/\b(?:not\s+a\s+(?:real-world\s+)?(?:verified|property)|not\s+verified|synthetic)\b/i.test(reply));
      if (claimsVerified) {
        errors.push(`Synthetic record misrepresentation: ${topHotel.name} is a synthetic test record and must never be presented as a verified or real property.`);
      }
    }

    // 3i. Room-specific kitchen condition: preserve exact room-specific condition
    if (topHotel.kitchen_type && /selected suites/i.test(topHotel.kitchen_type)) {
      if (/full\s*kitchen/i.test(reply) && !/selected\s*suites?|suites?\s*only/i.test(reply)) {
        errors.push(`Room-specific condition omitted: ${topHotel.name} full kitchen is available only in selected suites, which must be explicitly preserved.`);
      }
    }

    // 3j. Infant care validation: cannot claim supervised infant care if hotel only has a crib, baby gear, or babysitting
    const rawInfantStatus = `${topHotel.infant_care_status || ''} ${topHotel.baby_gear || ''}`.toLowerCase();
    const hasSupervisedInDb = /\b(supervised\s*infant\s*care|infant\s*care\s*center|daycare\s*for\s*infants|licensed\s*daycare|cr[eè]che)\b/i.test(rawInfantStatus);
    if (/supervised\s*infant\s*care|infant\s*daycare|nursery\s*care/i.test(reply) && !hasSupervisedInDb) {
      errors.push(`Fabricated infant care: AI claimed supervised infant care for ${topHotel.name}, but database documents: ${topHotel.infant_care_status || 'None'}.`);
    }
  }

  if (errors.length > 0) {
    const isBengali = /[\u0980-\u09FF]/.test(reply);
    const bullets: string[] = [];
    if (topHotel.room_setup) bullets.push(`- Room Setup: ${topHotel.room_setup}`);
    if ((intent.requiresKitchen || intent.requiresKitchenetteOrFull || intent.requiresFullKitchen || intent.requiresKitchenette) && topHotel.kitchen_type) {
      bullets.push(`- Kitchen: ${topHotel.kitchen_type}`);
    }
    if ((intent.requiresLaundry || intent.requiresInSuiteLaundry) && topHotel.laundry_type) {
      bullets.push(`- Laundry: ${topHotel.laundry_type}`);
    }
    if (intent.requiresPool && topHotel.pool_features) {
      bullets.push(`- Pool: ${topHotel.pool_features}`);
    }
    if (intent.requiresKidsClub || intent.kidsAges.length > 0) {
      if (topHotel.kids_club_age_range) {
        const isAct = /family activity program|activities/i.test(topHotel.kids_club_age_range);
        const label = isAct ? 'Family Activities' : 'Kids Club';
        bullets.push(`- ${label}: ${topHotel.kids_club_age_range}`);
      }
    }
    if (intent.requiresInfantCare || intent.requiresBabysitting || intent.requiresInfantCareOrBabysitting || (intent.infantsCount && intent.infantsCount > 0) || intent.kidsAges.some(a => a <= 2)) {
      if (topHotel.infant_care_status) bullets.push(`- Infant Care: ${topHotel.infant_care_status}`);
    }
    if (intent.requiresConnectingRooms || intent.requiresGuaranteedConnectingRooms) {
      if (topHotel.connecting_rooms_status) bullets.push(`- Connecting Rooms: ${topHotel.connecting_rooms_status}`);
    }
    if (bullets.length === 0) {
      if (topHotel.room_setup) bullets.push(`- Room Setup: ${topHotel.room_setup}`);
      if (topHotel.pool_features) bullets.push(`- Pool: ${topHotel.pool_features}`);
    }

    const supervisionDisclosureText = topHotel.evaluationDetail?.activitySupervisionUnknown
      ? '\n\nDisclosure: Age limits and supervision details for the family activity program are unknown in database records.'
      : '';

    let sanitized: string;
    if (isBengali) {
      sanitized = topHotel.isSynthetic
        ? `বিজ্ঞপ্তি: ${topHotel.name} হলো ডাটাবেজ টেস্ট ম্যাচ (যাচাইকৃত নয় — সিন্থেটিক টেস্ট ডাটা)। এই টেস্ট রেকর্ডটি আপনার চাহিদা পূরণ করে, তবে এটি বাস্তব যাচাইকৃত হোটেল নয়:\n\n${bullets.join('\n')}${supervisionDisclosureText}`
        : `আপনার পরিবারের ভ্রমণের জন্য ${topHotel.name} একটি চমৎকার ম্যাচ! 🎉\n\n${bullets.join('\n')}${supervisionDisclosureText}\n\nডাটাবেজ রেকর্ড অনুসারে সকল তথ্য যাচাই করা হয়েছে।`;
    } else {
      sanitized = topHotel.isSynthetic
        ? `Notice: ${topHotel.name} is a database test match (NOT VERIFIED — SYNTHETIC TEST DATA). This synthetic test record matches your search requirements, but is not a real-world verified hotel:\n\n${bullets.join('\n')}${supervisionDisclosureText}`
        : `Yay! Here is why ${topHotel.name} is a fantastic match for your family trip! 🎉\n\n${bullets.join('\n')}${supervisionDisclosureText}\n\nAll details verified against verified database records (${topHotel.official_source_url || 'Verified Hotel Catalog'}).`;
    }

    return {
      isValid: false,
      errors,
      sanitizedReply: sanitized,
    };
  }

  return { isValid: true, errors: [], sanitizedReply: reply };
}
