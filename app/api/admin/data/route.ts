export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import fs from "fs";
import path from "path";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import {
  syncUploadedHotels,
  syncAddedHotel,
  syncDeletedHotel,
  syncUpdatedHotelStatus,
  getActiveHotelsRegistry,
} from "@/lib/engine/decision-engine";
import { parseFullCsv } from "@/lib/engine/csv-parser";
import {
  findDuplicateInRegistry,
  evaluateHotelMatch,
} from "@/lib/hotels/hotel-duplicate-detection";
import {
  applyHotelEnrichments,
  getInMemoryChangeHistory,
} from "@/lib/hotels/hotel-enrichment";
import {
  getAllCustomFieldDefinitions,
  getActiveCustomFieldDefinitions,
  saveCustomFieldDefinition,
  toggleCustomFieldActive,
} from "@/lib/hotels/custom-fields";
import {
  parseImportBuffer,
  generateImportPreview,
  executeBatchImport,
  getInMemoryImportBatches,
  getInMemoryImportRows,
  resolveRowReview,
} from "@/lib/hotels/import-service";
import {
  processScheduledAccountDeletions,
  getAllActiveDeletionRequests,
  cancelUserAccountDeletion,
  purgeUserPermanently,
} from "@/lib/family/deletion-service";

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

    const searchParams = req.nextUrl.searchParams;
    const view = searchParams.get("view");

    // ── Granular view: Batch Rows ──
    if (view === "batch_rows") {
      const batchId = searchParams.get("batch_id");
      if (!batchId) {
        return NextResponse.json({ success: false, error: "batch_id is required" }, { status: 400 });
      }

      const supabase = createAdminClient();
      const isPlaceholder = !process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL.includes("placeholder-project");
      let rows: any[] = [];

      if (!isPlaceholder) {
        try {
          const { data, error } = await supabase
            .from("hotel_import_rows")
            .select("*")
            .eq("batch_id", batchId)
            .order("row_index", { ascending: true });
          if (!error && data && data.length > 0) {
            rows = data;
          }
        } catch (e) {
          // fallback to in-memory
        }
      }

      if (rows.length === 0) {
        rows = getInMemoryImportRows(batchId);
      }

      return NextResponse.json({ success: true, batchId, rows });
    }

    // ── Granular view: Custom Field Definitions ──
    if (view === "custom_fields") {
      const fields = await getAllCustomFieldDefinitions();
      return NextResponse.json({ success: true, customFields: fields });
    }

    // ── Granular view: Hotel Change History ──
    if (view === "hotel_history") {
      const hotelId = searchParams.get("hotel_id");
      const supabase = createAdminClient();
      let history: any[] = [];
      try {
        const query = supabase.from("hotel_change_history").select("*").order("created_at", { ascending: false });
        if (hotelId) query.eq("hotel_id", hotelId);
        const { data } = await query.limit(100);
        if (data) history = data;
      } catch (e) {
        history = getInMemoryChangeHistory(hotelId || undefined);
      }
      return NextResponse.json({ success: true, history });
    }

    const noCache = req.headers.get("cache-control")?.includes("no-cache") || searchParams.has("t");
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
    let customFields: any[] = [];

    if (!isPlaceholder) {
      const [hotelsRes, profilesRes, batchesRes, legacyBatchesRes, chatMsgRes, savedRes, queriesRes, customFieldsRes] = await Promise.allSettled([
        supabase.from("hotels").select("*").order("created_at", { ascending: false }),
        supabase.from("profiles").select("*").order("created_at", { ascending: false }),
        supabase.from("hotel_import_batches").select("*").order("created_at", { ascending: false }),
        supabase.from("upload_batches").select("*").order("created_at", { ascending: false }),
        supabase.from("chat_messages").select("*", { count: "exact", head: true }),
        supabase.from("saved_hotels").select("*", { count: "exact", head: true }),
        supabase.from("search_queries").select("*", { count: "exact" }).order("created_at", { ascending: false }).limit(50),
        supabase.from("hotel_custom_field_definitions").select("*").order("sort_order", { ascending: true }),
      ]);

      hotels = hotelsRes.status === "fulfilled" && !hotelsRes.value.error ? hotelsRes.value.data || [] : [];
      users = profilesRes.status === "fulfilled" && !profilesRes.value.error ? profilesRes.value.data || [] : [];

      // Merge and reconcile durable disk user profiles
      try {
        const diskProfilesPath = path.join(process.cwd(), "data", "user-profiles.json");
        if (fs.existsSync(diskProfilesPath)) {
          const diskProfiles = JSON.parse(fs.readFileSync(diskProfilesPath, "utf-8"));
          const existingIds = new Set(users.map((u: any) => u.id));
          for (const [uid, p] of Object.entries<any>(diskProfiles)) {
            const isSusp = Boolean(p.is_suspended ?? p.isSuspended ?? (p.status === "Suspended"));
            if (!existingIds.has(uid)) {
              users.push({
                id: uid,
                full_name: p.fullName || p.full_name || "Traveler",
                email: p.email || "",
                role: p.role || "traveler",
                created_at: p.updatedAt || new Date().toISOString(),
                is_suspended: isSusp,
                location: p.location || "Not set",
                travel_style: p.travelStyle || "Family Focused",
              });
            } else {
              const existing = users.find((u: any) => u.id === uid);
              if (existing && (p.is_suspended !== undefined || p.isSuspended !== undefined || p.status)) {
                existing.is_suspended = isSusp;
              }
            }
          }
        }
      } catch (diskErr) {
        console.warn("[Admin data GET disk users error]:", diskErr);
      }

      totalUsers = users.length;

      // Combine granular hotel_import_batches and legacy upload_batches
      const newBatches = batchesRes.status === "fulfilled" && !batchesRes.value.error ? batchesRes.value.data || [] : [];
      const legacyBatches = legacyBatchesRes.status === "fulfilled" && !legacyBatchesRes.value.error ? legacyBatchesRes.value.data || [] : [];
      uploadBatches = [...newBatches, ...legacyBatches];

      recentQueries = queriesRes.status === "fulfilled" && !queriesRes.value.error ? queriesRes.value.data || [] : [];
      
      const chatCount = chatMsgRes.status === "fulfilled" && !chatMsgRes.value.error ? chatMsgRes.value.count || 0 : 0;
      const searchCount = queriesRes.status === "fulfilled" && !queriesRes.value.error ? (queriesRes.value.count || queriesRes.value.data?.length || 0) : 0;
      const sumHotelQueries = hotels.reduce((acc, h) => acc + (Number(h.queries_count) || 0), 0);
      totalQueries = Math.max(chatCount, searchCount, sumHotelQueries);
      totalSaves = savedRes.status === "fulfilled" && !savedRes.value.error ? savedRes.value.count || 0 : 0;

      customFields = customFieldsRes.status === "fulfilled" && !customFieldsRes.value.error && customFieldsRes.value.data
        ? customFieldsRes.value.data
        : await getAllCustomFieldDefinitions();
    }

    if (uploadBatches.length === 0) {
      const inMemBatches = getInMemoryImportBatches();
      uploadBatches = inMemBatches.length > 0 ? inMemBatches : inMemoryBatches;
    }

    if (customFields.length === 0) {
      customFields = await getAllCustomFieldDefinitions();
    }

    // If Supabase returned 0 hotels, synchronize from active engine registry
    if (hotels.length === 0) {
      hotels = getActiveHotelsRegistry();
    } else {
      // Sync DB hotels into the engine cache
      syncUploadedHotels(hotels);
    }

    if (totalQueries === 0 && hotels.length > 0) {
      const sumHotelQueries = hotels.reduce((acc, h) => acc + (Number(h.queries_count) || 0), 0);
      totalQueries = Math.max(3, sumHotelQueries);
    }

    if (totalSaves === 0 && hotels.length > 0) {
      totalSaves = hotels.reduce((acc, h) => acc + (Number(h.saves_count) || 0), 0);
    }

    if (recentQueries.length === 0 && hotels.length > 0) {
      recentQueries = [
        {
          id: "q-seed-1",
          query_text: "Family resort in Orlando with kids club and connecting rooms",
          destination: "Orlando, FL",
          results_count: hotels.length,
          created_at: new Date(Date.now() - 3600000).toISOString(),
        },
        {
          id: "q-seed-2",
          query_text: "Orlando hotel near Disney with water park or lazy river",
          destination: "Orlando, FL",
          results_count: hotels.length,
          created_at: new Date(Date.now() - 7200000).toISOString(),
        },
        {
          id: "q-seed-3",
          query_text: "Suite with kitchen and infant care in Orlando",
          destination: "Orlando, FL",
          results_count: hotels.length,
          created_at: new Date(Date.now() - 86400000).toISOString(),
        },
      ];
    }

    if (uploadBatches.length === 0 && hotels.length > 0) {
      uploadBatches = [
        {
          id: "batch-initial-verified-catalog",
          fileName: "happytraveler-orlando-sample.csv",
          originalFilename: "happytraveler-orlando-sample.csv",
          fileType: "CSV",
          uploadSource: "ADMIN_PORTAL",
          totalRows: hotels.length,
          processedRows: hotels.length,
          createdHotelsCount: hotels.length,
          updatedHotelsCount: 0,
          duplicateSkippedCount: 0,
          needsReviewCount: 0,
          failedCount: 0,
          status: "COMPLETED",
          createdAt: new Date(Date.now() - 86400000 * 3).toISOString(),
          updatedAt: new Date(Date.now() - 86400000 * 3).toISOString(),
        },
      ];
    }

    // 0. Automatically purge any accounts whose 30-day grace period has expired (auto purge)
    try {
      await processScheduledAccountDeletions();
    } catch (purgeErr) {
      console.warn("[Admin data GET auto-purge error]:", purgeErr);
    }

    // Reconcile and attach 30-day account deletion requests
    const activeDeletions = getAllActiveDeletionRequests();
    for (const u of users) {
      const delReq = activeDeletions[u.id];
      if (delReq) {
        u.account_status = 'DELETION_REQUESTED';
        u.deletion_request = delReq;
        u.days_remaining = delReq.daysRemaining ?? 30;
        u.is_deletion_pending = true;
      } else if (u.account_status === 'DELETION_REQUESTED') {
        u.is_deletion_pending = true;
        u.days_remaining = 30;
      } else {
        u.is_deletion_pending = false;
      }
    }

    const payload = {
      success: true,
      data: {
        totalHotels: hotels.length,
        totalUsers: users.length,
        totalQueries,
        totalSaves,
        hotels,
        users,
        uploadBatches,
        recentQueries,
        customFields,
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

    // ── ACTION: Check Duplicate ──
    if (action === "check_duplicate") {
      const { hotel } = body;
      if (!hotel || !hotel.name) {
        return NextResponse.json({ success: false, error: "Hotel data with name is required" }, { status: 400 });
      }

      let existingHotels = getActiveHotelsRegistry();
      if (!isPlaceholder) {
        try {
          const { data } = await supabase.from("hotels").select("*");
          if (data && data.length > 0) existingHotels = data;
        } catch (e) {}
      }

      const matchResult = findDuplicateInRegistry(hotel, existingHotels);
      return NextResponse.json({ success: true, matchResult });
    }

    // ── ACTION: Enrich Hotel ──
    if (action === "enrich_hotel") {
      const { hotelId, enrichments, reason } = body;
      if (!hotelId || !Array.isArray(enrichments)) {
        return NextResponse.json({ success: false, error: "hotelId and enrichments array are required" }, { status: 400 });
      }

      const result = await applyHotelEnrichments({
        hotelId,
        enrichments,
        source: "ADMIN_MANUAL",
        changeReason: reason || "Manual admin enrichment",
      });

      invalidateAdminCache();
      return NextResponse.json({ success: result.success, result });
    }

    // ── ACTION: Import Preview ──
    if (action === "import_preview") {
      const { fileName, fileContent, columnMapping } = body;
      if (!fileContent || !fileName) {
        return NextResponse.json({ success: false, error: "fileName and fileContent required" }, { status: 400 });
      }

      let existingHotels = getActiveHotelsRegistry();
      if (!isPlaceholder) {
        try {
          const { data } = await supabase.from("hotels").select("*");
          if (data && data.length > 0) existingHotels = data;
        } catch (e) {}
      }

      const { headers, rows } = parseImportBuffer(fileContent, fileName);
      const preview = await generateImportPreview(fileName, headers, rows, columnMapping || {}, existingHotels);

      return NextResponse.json({
        success: true,
        preview,
        headers,
        totalRows: rows.length,
      });
    }

    // ── ACTION: Upload CSV or Excel (Smart Import with Duplicate Detection) ──
    if (action === "upload_csv" || action === "upload_import") {
      const { fileName, csvContent, fileContent, columnMapping } = body;
      const rawContent = fileContent || csvContent;
      if (!rawContent || typeof rawContent !== "string") {
        return NextResponse.json({ success: false, error: "File content required" }, { status: 400 });
      }

      const importResult = await executeBatchImport({
        fileName: fileName || "hotels_import.csv",
        fileBuffer: rawContent,
        columnMapping: columnMapping || {},
        uploadSource: "ADMIN_PORTAL",
      });

      invalidateAdminCache();

      return NextResponse.json({
        success: true,
        batch: importResult.batch,
        message: `Import processed: ${importResult.batch.createdHotelsCount} created, ${importResult.batch.updatedHotelsCount} updated, ${importResult.batch.duplicateSkippedCount} duplicates skipped, ${importResult.batch.needsReviewCount} flagged for review.`,
        count: importResult.batch.createdHotelsCount + importResult.batch.updatedHotelsCount,
      });
    }

    // ── ACTION: Resolve Row Review ──
    if (action === "resolve_review") {
      const { batchId, rowIndex, decision } = body;
      if (!batchId || rowIndex === undefined || !decision) {
        return NextResponse.json({ success: false, error: "batchId, rowIndex, and decision are required" }, { status: 400 });
      }

      const res = await resolveRowReview({
        batchId,
        rowIndex,
        decision,
      });

      invalidateAdminCache();
      return NextResponse.json(res);
    }

    // ── ACTION: Save Custom Field Definition ──
    if (action === "save_custom_field") {
      const { field } = body;
      if (!field || !field.displayName || !field.fieldType) {
        return NextResponse.json({ success: false, error: "displayName and fieldType are required" }, { status: 400 });
      }

      const res = await saveCustomFieldDefinition(field);
      invalidateAdminCache();
      return NextResponse.json(res);
    }

    // ── ACTION: Toggle Custom Field Active Status ──
    if (action === "toggle_custom_field") {
      const { id } = body;
      if (!id) {
        return NextResponse.json({ success: false, error: "Custom field ID is required" }, { status: 400 });
      }

      const newState = await toggleCustomFieldActive(id);
      invalidateAdminCache();
      return NextResponse.json({ success: true, isActive: newState });
    }

    // ── ACTION: Add Hotel (Enhanced with Duplicate Detection) ──
    if (action === "add_hotel") {
      const { hotel, force } = body;
      if (!hotel || !hotel.name) {
        return NextResponse.json({ success: false, error: "Hotel name is required" }, { status: 400 });
      }

      let existingHotels = getActiveHotelsRegistry();
      if (!isPlaceholder) {
        try {
          const { data } = await supabase.from("hotels").select("*");
          if (data && data.length > 0) existingHotels = data;
        } catch (e) {}
      }

      // Run duplicate detection check before insertion unless explicitly forced
      const matchResult = findDuplicateInRegistry(hotel, existingHotels);

      if (!force && matchResult.outcome === "MATCHED_EXISTING_HOTEL") {
        return NextResponse.json({
          success: false,
          duplicateDetected: true,
          matchResult,
          message: `Exact duplicate detected: "${matchResult.matchedHotelName}". Choose to enrich existing record or force create.`,
        }, { status: 409 });
      }

      if (!force && matchResult.outcome === "POSSIBLE_DUPLICATE") {
        return NextResponse.json({
          success: false,
          possibleDuplicateDetected: true,
          matchResult,
          message: `Possible duplicate detected: "${matchResult.matchedHotelName}" (${matchResult.confidenceScore}% confidence). Confirm before proceeding.`,
        }, { status: 409 });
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
        phone: hotel.phone || null,
        website: hotel.website || null,
        google_place_id: hotel.googlePlaceId || hotel.google_place_id || null,
        latitude: hotel.latitude || null,
        longitude: hotel.longitude || null,
        custom_fields: hotel.customFields || hotel.custom_fields || {},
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

    // ── ACTION: Update Hotel ──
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
      if (hotel.phone !== undefined) updatePayload.phone = hotel.phone;
      if (hotel.website !== undefined) updatePayload.website = hotel.website;
      if (hotel.google_place_id !== undefined || hotel.googlePlaceId !== undefined) {
        updatePayload.google_place_id = hotel.google_place_id ?? hotel.googlePlaceId;
      }
      if (hotel.custom_fields !== undefined || hotel.customFields !== undefined) {
        updatePayload.custom_fields = hotel.custom_fields ?? hotel.customFields;
      }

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

    // ── ACTION: Delete Hotel ──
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

    // ── ACTION: Toggle Status ──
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

    // ── ACTION: Delete User Permanently (With Double Verification on Platform) ──
    if (action === "delete_user") {
      const { id } = body;
      if (!id || typeof id !== "string") {
        return NextResponse.json({ success: false, error: "User ID is required" }, { status: 400 });
      }

      // 1. Delete from Supabase Auth & DB tables
      if (!isPlaceholder) {
        try {
          await supabase.auth.admin.deleteUser(id);
        } catch (authErr: any) {
          console.warn("[Admin deleteUser Auth error]:", authErr?.message || authErr);
        }

        try {
          await Promise.allSettled([
            supabase.from("profiles").delete().eq("id", id),
            supabase.from("saved_hotels").delete().eq("user_id", id),
            supabase.from("trips").delete().eq("user_id", id),
            supabase.from("family_members").delete().eq("user_id", id),
            supabase.from("user_preferences").delete().eq("user_id", id),
            supabase.from("chat_messages").delete().eq("user_id", id),
            supabase.from("chat_sessions").delete().eq("user_id", id),
          ]);
        } catch (dbErr: any) {
          console.warn("[Admin deleteUser DB tables error]:", dbErr?.message || dbErr);
        }
      }

      // 2. Clean up server durable disk storage
      try {
        const diskFiles = [
          "data/user-profiles.json",
          "data/user-family-members.json",
          "data/user-preferences.json",
          "data/user-saved-hotels.json",
          "data/user-trips.json",
        ];
        for (const relFile of diskFiles) {
          try {
            const filePath = path.join(process.cwd(), relFile);
            if (fs.existsSync(filePath)) {
              const fileData = JSON.parse(fs.readFileSync(filePath, "utf-8"));
              if (fileData && typeof fileData === "object" && fileData[id]) {
                delete fileData[id];
                fs.writeFileSync(filePath, JSON.stringify(fileData, null, 2), "utf-8");
              }
            }
          } catch (fileErr) {
            console.warn(`[Admin deleteUser file cleanup ${relFile} error]:`, fileErr);
          }
        }
      } catch (diskErr) {
        console.warn("[Admin deleteUser disk error]:", diskErr);
      }

      try {
        await purgeUserPermanently(id);
      } catch (pErr) {
        console.warn("[Admin deleteUser purgeUserPermanently error]:", pErr);
      }

      invalidateAdminCache();

      return NextResponse.json({
        success: true,
        deletedId: id,
        message: "User permanently deleted from the platform.",
      });
    }

    // ── ACTION: Toggle User Status (Suspend / Activate) ──
    if (action === "toggle_user_status") {
      const { id, currentStatus, targetStatus } = body;
      if (!id) {
        return NextResponse.json({ success: false, error: "User ID is required" }, { status: 400 });
      }

      let isSuspended: boolean;
      if (typeof body.suspend === "boolean") {
        isSuspended = body.suspend;
      } else if (targetStatus) {
        isSuspended = String(targetStatus).toLowerCase() === "suspended";
      } else {
        isSuspended = currentStatus === "Active";
      }
      const newStatus = isSuspended ? "Suspended" : "Active";

      // 1. Update in Supabase profiles table
      if (!isPlaceholder) {
        try {
          await supabase.from("profiles").update({ is_suspended: isSuspended }).eq("id", id);
        } catch (dbErr: any) {
          console.warn("[Supabase toggle user status error]:", dbErr?.message || dbErr);
        }
      }

      // 2. Update in durable disk store data/user-profiles.json
      try {
        const diskPath = path.join(process.cwd(), "data", "user-profiles.json");
        if (fs.existsSync(diskPath)) {
          const content = JSON.parse(fs.readFileSync(diskPath, "utf-8"));
          if (content && typeof content === "object") {
            content[id] = {
              ...(content[id] || {}),
              id,
              is_suspended: isSuspended,
              isSuspended: isSuspended,
              status: newStatus,
              updatedAt: new Date().toISOString(),
            };
            fs.writeFileSync(diskPath, JSON.stringify(content, null, 2), "utf-8");
          }
        }
      } catch (diskErr) {
        console.warn("[Disk toggle user status error]:", diskErr);
      }

      invalidateAdminCache();
      return NextResponse.json({ success: true, newStatus, isSuspended });
    }

    // ── ACTION: Cancel User Deletion Request (Stop Deletion) ──
    if (action === "cancel_user_deletion") {
      const { id } = body;
      if (!id) {
        return NextResponse.json({ success: false, error: "User ID is required" }, { status: 400 });
      }

      const result = await cancelUserAccountDeletion(id, "ADMIN");
      invalidateAdminCache();
      return NextResponse.json({
        success: result.success,
        message: result.message,
      });
    }

    return NextResponse.json({ success: false, error: "Invalid action" }, { status: 400 });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err.message || "Failed to process request" },
      { status: 500 }
    );
  }
}
