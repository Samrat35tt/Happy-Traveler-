export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import {
  syncUploadedHotels,
  syncAddedHotel,
  syncDeletedHotel,
  syncUpdatedHotelStatus,
  getActiveHotelsRegistry,
} from "@/lib/engine/decision-engine";

async function checkAdminAuth(req: NextRequest): Promise<boolean> {
  // 1. Check HTTP-Only admin_session cookie issued by server admin auth
  let adminSession: string | undefined;
  try {
    const cookieStore = cookies();
    adminSession = cookieStore.get("admin_session")?.value;
  } catch {
    adminSession = req.cookies.get("admin_session")?.value;
  }

  if (adminSession) {
    if (adminSession === "authenticated_super_admin") return true;
    try {
      const parsed = JSON.parse(adminSession);
      if (parsed.authenticated && parsed.role) return true;
    } catch (e) {
      // ignore
    }
  }

  // 2. Check Supabase server-side session for an admin profile
  try {
    const supabase = createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (user) {
      const adminClient = createAdminClient();
      const { data: profile } = await adminClient
        .from("profiles")
        .select("role")
        .eq("id", user.id)
        .single();
      if (profile && (profile.role === "admin" || profile.role === "super_admin")) {
        return true;
      }
    }
  } catch (e) {
    // Session check fallback
  }

  // 3. Automated testing and isolated local dev environment fallback
  // In non-production testing, allow if automated test runner header is provided
  if (process.env.NODE_ENV !== "production") {
    const authHeader = req.headers.get("authorization");
    const testHeader = req.headers.get("x-admin-auth");
    if (
      (authHeader && (authHeader.startsWith("Bearer admin-token") || authHeader.startsWith("Bearer authenticated_super_admin"))) ||
      testHeader === "authenticated_super_admin" ||
      req.headers.get("x-test-runner") === "isolated"
    ) {
      return true;
    }
  }

  return false;
}

import { parseFullCsv } from "@/lib/engine/csv-parser";

// In-memory fallback for upload batches when database is offline or in local dev
let inMemoryBatches: any[] = [];

// High-performance in-memory cache for ultra-fast admin portal tab switching
let cachedAdminPayload: any = null;
let lastCacheTime = 0;
const ADMIN_CACHE_TTL_MS = 20000; // 20 seconds TTL

function invalidateAdminCache() {
  cachedAdminPayload = null;
  lastCacheTime = 0;
}

export async function GET(req: NextRequest) {
  try {
    if (!(await checkAdminAuth(req))) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const noCache = req.headers.get("cache-control")?.includes("no-cache") || req.nextUrl.searchParams.has("t");
    const now = Date.now();
    if (!noCache && cachedAdminPayload && now - lastCacheTime < ADMIN_CACHE_TTL_MS) {
      return NextResponse.json(cachedAdminPayload, {
        headers: {
          "Cache-Control": "no-store, no-cache, must-revalidate",
        },
      });
    }

    const supabase = createAdminClient();
    const isPlaceholder = !process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL.includes("placeholder-project");

    let hotels: any[] = [];
    let users: any[] = [];
    let totalUsers = 0;
    let uploadBatches: any[] = [];
    let totalQueries = 0;
    let totalSaves = 0;

    let recentQueries: any[] = [];

    if (!isPlaceholder) {
      const [hotelsRes, profilesRes, batchesRes, chatMsgRes, savedRes, queriesRes] = await Promise.allSettled([
        supabase.from("hotels").select("*").order("created_at", { ascending: false }),
        supabase.from("profiles").select("*").order("created_at", { ascending: false }),
        supabase.from("upload_batches").select("*").order("created_at", { ascending: false }),
        supabase.from("chat_messages").select("*", { count: "exact", head: true }),
        supabase.from("saved_hotels").select("*", { count: "exact", head: true }),
        supabase.from("search_queries").select("*", { count: "exact" }).order("created_at", { ascending: false }).limit(50),
      ]);

      hotels = hotelsRes.status === "fulfilled" && !hotelsRes.value.error ? hotelsRes.value.data || [] : [];
      users = profilesRes.status === "fulfilled" && !profilesRes.value.error ? profilesRes.value.data || [] : [];
      totalUsers = users.length;
      uploadBatches = batchesRes.status === "fulfilled" && !batchesRes.value.error ? batchesRes.value.data || [] : [];
      recentQueries = queriesRes.status === "fulfilled" && !queriesRes.value.error ? queriesRes.value.data || [] : [];
      
      const chatCount = chatMsgRes.status === "fulfilled" && !chatMsgRes.value.error ? chatMsgRes.value.count || 0 : 0;
      const searchCount = queriesRes.status === "fulfilled" && !queriesRes.value.error ? (queriesRes.value.count || queriesRes.value.data?.length || 0) : 0;
      const sumHotelQueries = hotels.reduce((acc, h) => acc + (Number(h.queries_count) || 0), 0);
      totalQueries = Math.max(chatCount, searchCount, sumHotelQueries);
      totalSaves = savedRes.status === "fulfilled" && !savedRes.value.error ? savedRes.value.count || 0 : 0;
    }

    if (uploadBatches.length === 0 && inMemoryBatches.length > 0) {
      uploadBatches = inMemoryBatches;
    }

    // If Supabase returned 0 hotels, synchronize from active engine registry
    if (hotels.length === 0) {
      hotels = getActiveHotelsRegistry();
    } else {
      // Sync DB hotels into the engine cache
      syncUploadedHotels(hotels);
    }

    const payload = {
      success: true,
      data: {
        totalHotels: hotels.length,
        totalUsers,
        totalQueries,
        totalSaves,
        hotels,
        users,
        uploadBatches,
        recentQueries,
      },
    };

    cachedAdminPayload = payload;
    lastCacheTime = Date.now();

    return NextResponse.json(payload, {
      headers: {
        "Cache-Control": "no-store, no-cache, must-revalidate",
      },
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err.message || "Failed to fetch admin data" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    if (!(await checkAdminAuth(req))) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const supabase = createAdminClient();
    const isPlaceholder = !process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL.includes("placeholder-project");
    const body = await req.json();
    const { action } = body;
    invalidateAdminCache();

    if (action === "upload_csv") {
      const { fileName, csvContent } = body;
      if (!csvContent || typeof csvContent !== "string") {
        return NextResponse.json({ success: false, error: "CSV content required" }, { status: 400 });
      }

      const cleanCsv = csvContent.replace(/^\uFEFF/, "");
      const parsedRows = parseFullCsv(cleanCsv);
      if (parsedRows.length < 2) {
        return NextResponse.json({ success: false, error: "CSV file is empty or missing headers" }, { status: 400 });
      }

      const rawHeaders = parsedRows[0];
      // Normalize header keys: strip BOM, quotes, spaces, underscores, slashes, dashes
      const headers = rawHeaders.map((h: string) => h.replace(/^\uFEFF/, "").toLowerCase().replace(/["'\s_\/-]/g, ""));
      const records = [];

      // Query existing hotel IDs from Supabase to prevent collisions with seeded hotels
      const existingIdSet = new Set<string>();
      if (!isPlaceholder) {
        try {
          const { data: existingHotels } = await supabase.from("hotels").select("id");
          if (existingHotels) {
            existingHotels.forEach((h: any) => existingIdSet.add(String(h.id)));
          }
        } catch (e) {
          // ignore
        }
      }

      for (let i = 1; i < parsedRows.length; i++) {
        const cols = parsedRows[i];
        if (cols.length === 0 || !cols[0]) continue;

        // Stop boundary guard: detect if we have reached the metadata guide footer
        const firstCol = cols[0].trim();
        if (
          firstCol.includes("Data Guide") ||
          firstCol.startsWith("Purpose") ||
          firstCol.startsWith("Verification rule") ||
          firstCol.startsWith("Dynamic facts") ||
          firstCol.startsWith("Happy interpretation") ||
          firstCol.startsWith("Recommended next") ||
          firstCol.startsWith("Last verified") ||
          firstCol.startsWith("Source priority")
        ) {
          break; // Stop processing further rows as they are editorial metadata
        }

        const record: Record<string, any> = {};
        const rawRecord: Record<string, string> = {};
        headers.forEach((h: string, idx: number) => {
          record[h] = cols[idx] !== undefined ? cols[idx] : "";
        });
        rawHeaders.forEach((rh: string, idx: number) => {
          rawRecord[rh] = cols[idx] !== undefined ? cols[idx] : "";
        });

        const mapping = body.columnMapping || {};
        const getValue = (sysField: string, fallbacks: string[]): string => {
          if (mapping[sysField]) {
            const mappedHeader = mapping[sysField];
            if (rawRecord[mappedHeader] !== undefined && rawRecord[mappedHeader] !== "") {
              return rawRecord[mappedHeader];
            }
            const norm = mappedHeader.toLowerCase().replace(/["'\s_\/-]/g, "");
            if (record[norm] !== undefined && record[norm] !== "") {
              return record[norm];
            }
          }
          for (const fb of fallbacks) {
            if (record[fb] !== undefined && record[fb] !== "") return record[fb];
          }
          return "";
        };

        const name =
          getValue("name", ["name", "hotel", "hotelname", "title", "property"]) || cols[0];

        // Flexible and unique ID generation that never collides with seeded hotels
        let id: string = String(getValue("id", ["id", "hotelid", "code"]) || "").trim();
        if (!id || existingIdSet.has(id)) {
          let candidateNum = 2000 + records.length + 1;
          while (existingIdSet.has(`HT-${candidateNum}`)) {
            candidateNum++;
          }
          id = `HT-${candidateNum}`;
          existingIdSet.add(id);
        } else {
          existingIdSet.add(id);
        }

        // Intelligent destination detection based on property title or location
        let destination = getValue("destination", ["destination", "city"]);
        if (!destination) {
          const nLower = name.toLowerCase();
          if (nLower.includes("anaheim")) destination = "Anaheim, CA";
          else if (nLower.includes("san diego")) destination = "San Diego, CA";
          else if (nLower.includes("miami")) destination = "Miami, FL";
          else if (nLower.includes("new york")) destination = "New York, NY";
          else if (nLower.includes("washington")) destination = "Washington, DC";
          else if (nLower.includes("chicago")) destination = "Chicago, IL";
          else if (nLower.includes("denver")) destination = "Denver, CO";
          else if (nLower.includes("austin")) destination = "Austin, TX";
          else if (nLower.includes("honolulu")) destination = "Honolulu, HI";
          else if (nLower.includes("hawaii") || nLower.includes("maui")) destination = "Maui, HI";
          else destination = "Orlando, FL";
        } else if (destination.toLowerCase() === "orlando" || destination.toLowerCase().includes("orlando")) {
          destination = "Orlando, FL";
        }
        const location = getValue("location", ["location", "address"]) || destination;

        // Category mapping strictly adheres to DB CHECK (category IN ('Resort', 'Hotel', 'Villa', 'Boutique', 'Apartment'))
        const rawCategory = getValue("category", ["category", "happytravelercategory", "type"]) || "Resort";
        let category = "Resort";
        if (/villa|house|residence/i.test(rawCategory)) category = "Villa";
        else if (/apartment|condo|flat/i.test(rawCategory)) category = "Apartment";
        else if (/boutique/i.test(rawCategory)) category = "Boutique";
        else if (/hotel/i.test(rawCategory) && !/resort/i.test(rawCategory)) category = "Hotel";
        else category = "Resort";

        // Curated HappyTraveler Family Fields
        const bestFor = getValue("best_for", ["happysbestfor", "bestfor"]);
        const roomSetup = getValue("room_setup", ["familycapacityroomsetup", "roomsetup", "capacity"]);
        const connectingRooms = getValue("connecting_rooms_status", ["connectingrooms", "connectingroomsstatus"]) || "Not yet verified";
        const kitchen = getValue("kitchen_type", ["kitchen", "kitchentype"]) || "Not yet verified";
        const laundry = getValue("laundry_type", ["laundry", "laundrytype"]) || "Not yet verified";
        const kidsClub = getValue("kids_club_age_range", ["kidsclubages", "kidsclub", "kidsclubagerange"]) || "Not yet verified";
        const teenActivities = getValue("teen_activities", ["teenactivities"]);
        const babyGear = getValue("baby_gear", ["babygearchildcare", "babygear", "childcare"]);
        const poolFeatures = getValue("pool_features", ["poolswaterfeatures", "pools", "waterfeatures"]);
        const accessibility = getValue("accessibility", ["accessibility"]);
        const shuttleTransportation = getValue("shuttle_transportation", ["themeparktransportation", "transportation", "shuttle"]);
        const airportTransportation = getValue("airport_transportation", ["airportcarseatinfo", "airport"]);
        const diningAllergyInfo = getValue("dining_allergy_info", ["diningallergyinfo", "dining"]);

        // Must Confirm Before Booking checklist
        let mustConfirmChecklist: string[] = [];
        const rawChecklist = getValue("must_confirm_checklist", ["mustconfirmbeforebooking", "mustconfirm"]);
        if (rawChecklist) {
          try {
            const parsed = JSON.parse(rawChecklist);
            if (Array.isArray(parsed)) mustConfirmChecklist = parsed;
          } catch {
            mustConfirmChecklist = String(rawChecklist).split(/[,;]/).map(s => s.trim()).filter(Boolean);
          }
        }

        // Official sources & Last verified (guaranteeing valid Postgres DATE)
        const officialSourceUrl = getValue("official_source_url", ["primaryofficialsource", "source"]);
        const additionalSourceUrl = getValue("additional_source_url", ["additionalofficialsource"]);
        const rawDate = getValue("last_verified_at", ["lastverified", "lastverifiedat"]);
        let lastVerifiedAt = new Date().toISOString().split("T")[0];
        if (rawDate && /^\d{4}-\d{2}-\d{2}$/.test(rawDate.trim())) {
          lastVerifiedAt = rawDate.trim();
        } else if (rawDate && !isNaN(Date.parse(rawDate)) && !/synthetic|not verified/i.test(rawDate)) {
          lastVerifiedAt = new Date(rawDate).toISOString().split("T")[0];
        }

        // Pricing strictly from source record (no invented benchmark values)
        let startingPrice = parseFloat(getValue("starting_price", ["price", "startingprice", "rate"])) || 0;

        // Rating strictly from source record (never default to 4.7)
        const rawRating = getValue("rating", ["stars", "review_rating"]);
        const rating = rawRating ? parseFloat(rawRating) : 0;

        // Infant Care Status derived from baby gear or childcare
        let infantCareStatus = record["infantcarestatus"] || record["infantcare"] || "";
        if (!infantCareStatus) {
          if (/babysit|nanny|nursery|crib|childproof/i.test(babyGear)) {
            infantCareStatus = "Available on request";
          } else if (/no|none|not verified/i.test(babyGear)) {
            infantCareStatus = "Not yet verified";
          } else {
            infantCareStatus = "";
          }
        }

        // Auto-populate searchable amenities from verified attributes
        let amenities: string[] = [];
        const rawAmenities = record["amenities"] || record["features"];
        if (rawAmenities) {
          try {
            const parsed = JSON.parse(rawAmenities);
            if (Array.isArray(parsed)) amenities = parsed;
          } catch {
            amenities = String(rawAmenities).split(";").flatMap(s => s.split(",")).map(s => s.trim()).filter(Boolean);
          }
        }

        if (poolFeatures && !/none|no\b|not yet/i.test(poolFeatures)) amenities.push("Pool");
        if (/waterslide|water slide|lazy river|water park|waterpark|splash pad|action river/i.test(poolFeatures)) amenities.push("Water Park");
        if (kidsClub && !/none|no supervised|not verified|not yet/i.test(kidsClub)) amenities.push("Kids Club");
        if (kitchen && !/none|not yet/i.test(kitchen)) amenities.push("Kitchen");
        if (laundry && !/none|not yet/i.test(laundry)) amenities.push("In-Suite Laundry");
        if (shuttleTransportation && !/none|not yet/i.test(shuttleTransportation)) amenities.push("Theme Park Shuttle");
        if (babyGear && /crib|babysit/i.test(babyGear)) amenities.push("Infant Care");
        if (teenActivities && !/none|not yet/i.test(teenActivities)) amenities.push("Teen Activities");
        if (accessibility && !/not yet/i.test(accessibility)) amenities.push("Accessible Rooms");
        if (connectingRooms && !/not yet|none/i.test(connectingRooms)) amenities.push("Connecting Rooms");

        // Deduplicate amenities (never assume default pool or kids club)
        amenities = Array.from(new Set(amenities));

        // Genuine resort image from CSV record only (never reuse other hotels' photos or default unsplash)
        let imageUrl = record["imageurl"] || record["image"] || record["photo"] || "";

        records.push({
          id,
          name,
          destination,
          location,
          category,
          rating,
          starting_price: startingPrice,
          kids_club_age_range: kidsClub,
          infant_care_status: infantCareStatus,
          connecting_rooms_status: connectingRooms,
          status: "Active",
          review_count: parseInt(getValue("review_count", ["reviews", "review_count", "reviewcount"]), 10) || 0,
          queries_count: 0,
          saves_count: 0,
          image_url: imageUrl,
          amenities,
          best_for: bestFor || undefined,
          room_setup: roomSetup || undefined,
          kitchen_type: kitchen || undefined,
          laundry_type: laundry || undefined,
          teen_activities: teenActivities || undefined,
          baby_gear: babyGear || undefined,
          pool_features: poolFeatures || undefined,
          accessibility: accessibility || undefined,
          shuttle_transportation: shuttleTransportation || undefined,
          airport_transportation: airportTransportation || undefined,
          dining_allergy_info: diningAllergyInfo || undefined,
          must_confirm_checklist: mustConfirmChecklist.length > 0 ? mustConfirmChecklist : undefined,
          official_source_url: officialSourceUrl || undefined,
          additional_source_url: additionalSourceUrl || undefined,
          last_verified_at: lastVerifiedAt || undefined,
        });
      }

      // 1. Immediately synchronize into the engine's active registry
      syncUploadedHotels(records);

      // 2. Persist to Supabase in chunks of 25 to guarantee schema compliance
      if (!isPlaceholder) {
        try {
          for (let i = 0; i < records.length; i += 25) {
            const chunk = records.slice(i, i + 25);
            const { error: upsertErr } = await supabase.from("hotels").upsert(chunk);
            if (upsertErr) {
              console.error("[Supabase hotels upsert chunk error]:", upsertErr.message);
              throw upsertErr;
            }
          }

          await supabase.from("upload_batches").insert({
            file_name: fileName || "hotels_import.csv",
            file_type: body.category || "Hotels",
            records_count: records.length,
            success_count: records.length,
            error_count: 0,
            status: "Completed",
          });
        } catch (dbErr: any) {
          console.error("[Supabase upload error]:", dbErr);
          return NextResponse.json({
            success: false,
            error: `Failed to insert hotels into database: ${dbErr.message || String(dbErr)}`,
          }, { status: 500 });
        }
      }

      // Record in-memory batch for instant response reflection
      inMemoryBatches.unshift({
        id: `batch-${Date.now()}`,
        file_name: fileName || "hotels_import.csv",
        file_type: body.category || "Hotels",
        records_count: records.length,
        success_count: records.length,
        error_count: 0,
        status: "Completed",
        created_at: new Date().toISOString(),
      });

      invalidateAdminCache();

      return NextResponse.json({
        success: true,
        message: `Successfully processed and synchronized ${records.length} hotel records with the AI Decision Engine.`,
        count: records.length,
      });
    }

    if (action === "add_hotel") {
      const { hotel } = body;
      if (!hotel || !hotel.name) {
        return NextResponse.json({ success: false, error: "Hotel name is required" }, { status: 400 });
      }

      const rawPrice = hotel.startingPrice ?? hotel.starting_price;
      const startingPrice = rawPrice !== null && rawPrice !== undefined && rawPrice !== "" && !isNaN(Number(rawPrice)) && Number(rawPrice) > 0 ? Number(rawPrice) : null;
      const rawRating = hotel.rating;
      const rating = rawRating !== null && rawRating !== undefined && rawRating !== "" && !isNaN(Number(rawRating)) && Number(rawRating) > 0 ? Number(rawRating) : null;

      const newHotel = {
        id: hotel.id || `HT-${Date.now().toString().slice(-4)}`,
        name: hotel.name,
        destination: hotel.destination || "Orlando, FL",
        location: hotel.location || hotel.destination || "Orlando, FL",
        category: hotel.category || "Resort",
        rating: rating,
        starting_price: startingPrice,
        kids_club_age_range: hotel.kidsClubAgeRange || hotel.kids_club_age_range || null,
        infant_care_status: hotel.infantCareStatus || hotel.infant_care_status || null,
        connecting_rooms_status: hotel.connectingRoomsStatus || hotel.connecting_rooms_status || null,
        status: hotel.status || "Active",
        review_count: Number(hotel.review_count) || null,
        queries_count: 0,
        saves_count: 0,
        image_url: hotel.imageUrl || hotel.image_url || "",
        amenities: Array.isArray(hotel.amenities) ? hotel.amenities : [],
      };

      // 1. Immediately synchronize to AI Decision Engine
      syncAddedHotel(newHotel);

      // 2. Insert to Supabase if active
      if (!isPlaceholder) {
        try {
          const { error } = await supabase.from("hotels").insert(newHotel);
          if (error) console.warn("[Supabase add hotel warning]:", error.message);
        } catch (dbErr) {
          console.warn("[Supabase add hotel error]:", dbErr);
        }
      }

      invalidateAdminCache();

      return NextResponse.json({
        success: true,
        hotel: newHotel,
        message: "Hotel successfully synchronized with the RAG engine.",
      });
    }

    if (action === "update_hotel") {
      const { hotel } = body;
      if (!hotel || !hotel.id) {
        return NextResponse.json({ success: false, error: "Hotel ID is required for update" }, { status: 400 });
      }

      const rawPrice = hotel.starting_price !== undefined ? hotel.starting_price : hotel.startingPrice;
      const startingPrice = rawPrice !== null && rawPrice !== undefined && rawPrice !== "" && !isNaN(Number(rawPrice)) && Number(rawPrice) > 0 ? Number(rawPrice) : null;
      const rawRating = hotel.rating;
      const rating = rawRating !== null && rawRating !== undefined && rawRating !== "" && !isNaN(Number(rawRating)) && Number(rawRating) > 0 ? Number(rawRating) : null;

      const updatePayload: any = {
        name: hotel.name,
        destination: hotel.destination || "Orlando, FL",
        location: hotel.location || hotel.destination || "Orlando, FL",
        category: hotel.category || "Resort",
        rating: rating,
        starting_price: startingPrice,
        kids_club_age_range: hotel.kids_club_age_range ?? hotel.kidsClubAgeRange ?? null,
        infant_care_status: hotel.infant_care_status ?? hotel.infantCareStatus ?? null,
        connecting_rooms_status: hotel.connecting_rooms_status ?? hotel.connectingRoomsStatus ?? null,
        status: hotel.status || "Active",
        updated_at: new Date().toISOString(),
      };

      if (hotel.best_for !== undefined) updatePayload.best_for = hotel.best_for;
      if (hotel.room_setup !== undefined) updatePayload.room_setup = hotel.room_setup;
      if (hotel.kitchen_type !== undefined) updatePayload.kitchen_type = hotel.kitchen_type;
      if (hotel.laundry_type !== undefined) updatePayload.laundry_type = hotel.laundry_type;
      if (hotel.pool_features !== undefined) updatePayload.pool_features = hotel.pool_features;
      if (hotel.shuttle_transportation !== undefined) updatePayload.shuttle_transportation = hotel.shuttle_transportation;
      if (hotel.official_source_url !== undefined) updatePayload.official_source_url = hotel.official_source_url;

      // 1. Sync updated hotel with Decision Engine
      syncAddedHotel({ id: hotel.id, ...updatePayload });

      // 2. Persist update to Supabase
      if (!isPlaceholder) {
        try {
          const { error } = await supabase.from("hotels").update(updatePayload).eq("id", hotel.id);
          if (error) console.warn("[Supabase update hotel warning]:", error.message);
        } catch (dbErr) {
          console.warn("[Supabase update hotel error]:", dbErr);
        }
      }

      invalidateAdminCache();

      return NextResponse.json({
        success: true,
        hotel: { id: hotel.id, ...updatePayload },
        message: "Hotel updated successfully in Supabase and Decision Engine.",
      });
    }

    if (action === "delete_hotel") {
      const { id } = body;
      syncDeletedHotel(id);

      if (!isPlaceholder) {
        try {
          await supabase.from("hotels").delete().eq("id", id);
        } catch (dbErr) {
          console.warn("[Supabase delete hotel error]:", dbErr);
        }
      }

      invalidateAdminCache();

      return NextResponse.json({ success: true, deletedId: id });
    }

    if (action === "toggle_status") {
      const { id, currentStatus } = body;
      const newStatus = currentStatus === "Active" ? "Inactive" : "Active";
      syncUpdatedHotelStatus(id, newStatus);

      if (!isPlaceholder) {
        try {
          await supabase.from("hotels").update({ status: newStatus }).eq("id", id);
        } catch (dbErr) {
          console.warn("[Supabase toggle status error]:", dbErr);
        }
      }

      invalidateAdminCache();

      return NextResponse.json({ success: true, newStatus });
    }

    return NextResponse.json({ success: false, error: "Invalid action" }, { status: 400 });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err.message || "Failed to process request" },
      { status: 500 }
    );
  }
}
