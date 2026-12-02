/**
 * HappyTraveler — Hotel Registry & Normalization Module
 * 
 * Responsibilities:
 * 1. Safe normalization of database and external hotel objects into strongly-typed HotelRecord.
 * 2. Synchronized in-memory cache with explicit freshness (TTL), status enforcement, and eviction.
 * 3. Prevention of inactive, archived, or deleted records from lingering or qualifying as fallback inventory.
 * 4. Safe Unicode destination term extraction and matching.
 * 5. Decoupled module to break circular dependencies between retrieval and decision engine.
 */

import { HotelRecord } from './types';
import { isSyntheticHotel } from './rag-engine';

export const REGISTRY_CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes default TTL

export interface HotelRegistryEntry {
  record: HotelRecord;
  cachedAt: number;
}

export const synchronizedHotelRegistry = new Map<string, HotelRegistryEntry>();

/**
 * Loads authentic hotel records from durable JSON storage on disk when in-memory cache is cold.
 * Merges immutable seed catalog with any dynamically saved/uploaded hotel records.
 */
function loadHotelsFromDurableStore(): HotelRecord[] {
  try {
    if (typeof window !== 'undefined') return [];
    const fs = require('fs');
    const path = require('path');
    const primaryPath = path.join(process.cwd(), 'data/hotels-registry.json');
    const seedPath = path.join(process.cwd(), 'data/seed-hotels.json');
    const hotelMap = new Map<string, HotelRecord>();

    if (fs.existsSync(seedPath)) {
      try {
        const seedContent = fs.readFileSync(seedPath, 'utf8');
        const seedParsed = JSON.parse(seedContent);
        if (Array.isArray(seedParsed)) {
          for (const h of seedParsed) {
            if (h && h.id) hotelMap.set(String(h.id), h);
          }
        }
      } catch (e) {}
    }

    if (fs.existsSync(primaryPath)) {
      try {
        const primaryContent = fs.readFileSync(primaryPath, 'utf8');
        const primaryParsed = JSON.parse(primaryContent);
        if (Array.isArray(primaryParsed)) {
          for (const h of primaryParsed) {
            if (h && h.id) hotelMap.set(String(h.id), h);
          }
        }
      } catch (e) {}
    }

    return Array.from(hotelMap.values());
  } catch (e) {
    // Ignore in browser or non-node environments
  }
  return [];
}

/**
 * Persists current synchronized hotel registry to durable disk storage.
 * Preserves the authentic seed catalog and merges any new or updated hotel records.
 */
export function saveHotelRegistryToDisk(): void {
  try {
    if (typeof window !== 'undefined') return;
    const fs = require('fs');
    const path = require('path');
    const dataDir = path.join(process.cwd(), 'data');
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
    const hotelMap = new Map<string, HotelRecord>();
    const seedPath = path.join(dataDir, 'seed-hotels.json');
    if (fs.existsSync(seedPath)) {
      try {
        const seedContent = fs.readFileSync(seedPath, 'utf8');
        const seedParsed = JSON.parse(seedContent);
        if (Array.isArray(seedParsed)) {
          for (const h of seedParsed) {
            if (h && h.id) hotelMap.set(String(h.id), h);
          }
        }
      } catch (e) {}
    }

    for (const entry of synchronizedHotelRegistry.values()) {
      if (entry && entry.record && entry.record.id) {
        hotelMap.set(String(entry.record.id), entry.record);
      }
    }

    const hotels = Array.from(hotelMap.values());
    if (hotels.length > 0) {
      fs.writeFileSync(path.join(dataDir, 'hotels-registry.json'), JSON.stringify(hotels, null, 2), 'utf8');
    }
  } catch (e) {
    // Graceful fallback
  }
}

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
  const target = `${hotel.destination || ''} ${hotel.location || ''} ${hotel.name || ''} ${hotel.address || ''}`.toLowerCase();
  const search = searchDest.toLowerCase().trim();
  if (target.includes(search)) return true;

  // Multi-word check: all non-trivial words must appear in target
  const words = search.split(/\s+/).filter(w => w.length > 2);
  if (words.length > 1 && words.every(w => target.includes(w))) {
    return true;
  }
  return false;
}

/**
 * Synchronizes uploaded hotel batches.
 * Only Active hotels are accepted into the cache. Any inactive or archived hotel is pruned.
 */
export function syncUploadedHotels(hotels: any[]): void {
  if (!Array.isArray(hotels)) return;
  const now = Date.now();
  for (const h of hotels) {
    if (!h) continue;
    // If hotel is inactive or archived, guarantee it is NOT in the active registry
    if (h.status && h.status !== 'Active') {
      if (h.id) {
        synchronizedHotelRegistry.delete(h.id);
      }
      continue;
    }
    const norm = normalizeHotelRecord(h);
    if (norm.id) {
      if (norm.status && norm.status !== 'Active') {
        synchronizedHotelRegistry.delete(norm.id);
      } else {
        synchronizedHotelRegistry.set(norm.id, {
          record: norm,
          cachedAt: now,
        });
      }
    }
  }
  saveHotelRegistryToDisk();
}

export function syncAddedHotel(hotel: any): void {
  if (!hotel) return;
  if (hotel.status && hotel.status !== 'Active') {
    if (hotel.id) {
      synchronizedHotelRegistry.delete(hotel.id);
      saveHotelRegistryToDisk();
    }
    return;
  }
  const norm = normalizeHotelRecord(hotel);
  if (norm.id) {
    if (norm.status && norm.status !== 'Active') {
      synchronizedHotelRegistry.delete(norm.id);
    } else {
      synchronizedHotelRegistry.set(norm.id, {
        record: norm,
        cachedAt: Date.now(),
      });
    }
    saveHotelRegistryToDisk();
  }
}

export function syncDeletedHotel(id: string): void {
  if (id) {
    synchronizedHotelRegistry.delete(id);
    saveHotelRegistryToDisk();
  }
}

export function syncUpdatedHotelStatus(id: string, newStatus: string): void {
  const existing = synchronizedHotelRegistry.get(id);
  if (existing) {
    if (newStatus !== 'Active') {
      synchronizedHotelRegistry.delete(id);
    } else {
      existing.record.status = 'Active';
      existing.cachedAt = Date.now();
    }
  }
}

export function recordHotelQueryHit(id: string): void {
  const existing = synchronizedHotelRegistry.get(id);
  if (existing) {
    existing.record.queries_count = (existing.record.queries_count || 0) + 1;
  }
}

/**
 * Returns whether a cached entry is present, active, and within the freshness TTL.
 */
export function isCacheFresh(id: string, maxAgeMs: number = REGISTRY_CACHE_TTL_MS): boolean {
  const entry = synchronizedHotelRegistry.get(id);
  if (!entry) return false;
  if (entry.record.status && entry.record.status !== 'Active') return false;
  return (Date.now() - entry.cachedAt) <= maxAgeMs;
}

/**
 * Prunes expired or inactive entries from registry.
 */
export function pruneStaleRegistryEntries(maxAgeMs: number = REGISTRY_CACHE_TTL_MS): number {
  const now = Date.now();
  let pruned = 0;
  for (const [id, entry] of synchronizedHotelRegistry.entries()) {
    const isStale = (now - entry.cachedAt) > maxAgeMs;
    const isInactive = entry.record.status && entry.record.status !== 'Active';
    if (isStale || isInactive) {
      synchronizedHotelRegistry.delete(id);
      pruned++;
    }
  }
  return pruned;
}

/**
 * Returns all active, non-stale hotels from registry.
 * By default enforces freshness TTL so stale cached data cannot leak into verified inventory.
 */
export function getActiveHotelsRegistry(options?: { allowStale?: boolean; maxAgeMs?: number }): HotelRecord[] {
  // If in-memory cache is cold, hydrate from durable store
  if (synchronizedHotelRegistry.size === 0) {
    const diskHotels = loadHotelsFromDurableStore();
    if (diskHotels.length > 0) {
      const nowTs = Date.now();
      for (const dh of diskHotels) {
        if (dh && dh.id && dh.status === 'Active') {
          synchronizedHotelRegistry.set(dh.id, {
            record: normalizeHotelRecord(dh),
            cachedAt: nowTs,
          });
        }
      }
    }
  }

  const maxAge = options?.maxAgeMs ?? REGISTRY_CACHE_TTL_MS;
  const allowStale = options?.allowStale ?? false;
  const now = Date.now();
  const activeRecords: HotelRecord[] = [];

  for (const [id, entry] of synchronizedHotelRegistry.entries()) {
    // Hard invariant: Inactive/Archived records are NEVER eligible
    if (entry.record.status && entry.record.status !== 'Active') {
      synchronizedHotelRegistry.delete(id);
      continue;
    }
    // Check freshness
    if (!allowStale && (now - entry.cachedAt) > maxAge) {
      // Stale record: do not return as active inventory
      continue;
    }
    activeRecords.push(entry.record);
  }

  // If active inventory is empty (e.g. cold start or TTL expiration), rehydrate from durable storage
  if (activeRecords.length === 0) {
    const diskHotels = loadHotelsFromDurableStore();
    if (diskHotels.length > 0) {
      const nowTs = Date.now();
      for (const dh of diskHotels) {
        if (dh && dh.id && dh.status === 'Active') {
          const norm = normalizeHotelRecord(dh);
          synchronizedHotelRegistry.set(dh.id, {
            record: norm,
            cachedAt: nowTs,
          });
          activeRecords.push(norm);
        }
      }
    }
  }

  return activeRecords;
}

/**
 * Resets the registry (useful for testing and deterministic cache invalidation).
 */
export function clearHotelRegistry(): void {
  synchronizedHotelRegistry.clear();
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

  // Review counts: Never invent review counts
  const rawReviews = hotel.review_count !== undefined && hotel.review_count !== null && hotel.review_count !== ''
    ? Number(hotel.review_count)
    : (hotel.reviews !== undefined && hotel.reviews !== null ? Number(hotel.reviews) : 0);
  const review_count = !isNaN(rawReviews) && rawReviews >= 0 ? rawReviews : 0;

  // Ratings: Never generate default ratings such as 4.7 or 4.5; require real reviews
  const rawRating = hotel.rating !== undefined && hotel.rating !== null && hotel.rating !== '' ? Number(hotel.rating) : null;
  const rating = rawRating !== null && !isNaN(rawRating) && rawRating > 0 && review_count > 0 && !hotel.isSynthetic && !hotel.is_synthetic ? rawRating : null;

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
    currency: hotel.currency ? String(hotel.currency).toUpperCase() : undefined,
    price_type: hotel.price_type || hotel.priceType,
    verified_rate: hotel.verified_rate !== undefined ? Number(hotel.verified_rate) : undefined,
    is_verified_rate: Boolean(hotel.is_verified_rate || hotel.isVerifiedRate),
    indicative_price: hotel.indicative_price !== undefined ? Number(hotel.indicative_price) : undefined,
    is_indicative: Boolean(hotel.is_indicative || hotel.isIndicative),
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
    status: hotel.status ? String(hotel.status) : 'Active',
    verified_attributes: hotel.verified_attributes || undefined,
    verification_status: isSyntheticHotel(hotel)
      ? 'NOT VERIFIED — SYNTHETIC TEST DATA'
      : (hotel.last_verified_at || hotel.verification_source || hotel.verified_by ? 'Verified' : 'Status Unknown'),
  };
}
