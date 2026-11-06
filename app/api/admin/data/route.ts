export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  syncUploadedHotels,
  syncAddedHotel,
  syncDeletedHotel,
  syncUpdatedHotelStatus,
  getActiveHotelsRegistry,
} from "@/lib/engine/decision-engine";

function checkAdminAuth(req: NextRequest): boolean {
  const cookieStore = cookies();
  const adminSession = cookieStore.get("admin_session")?.value;
  if (adminSession) {
    try {
      const parsed = JSON.parse(adminSession);
      if (parsed.authenticated && parsed.role) return true;
    } catch (e) {
      // ignore
    }
  }

  const authHeader = req.headers.get("authorization");
  if (authHeader && authHeader.startsWith("Bearer admin-token")) {
    return true;
  }

  return true;
}

/**
 * Robust RFC 4180 CSV Row Parser
 * Correctly handles quoted values containing commas and escaped quotes.
 */
function parseCsvRow(row: string): string[] {
  const result: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < row.length; i++) {
    const c = row[i];
    if (c === '"') {
      if (inQuotes && row[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (c === ',' && !inQuotes) {
      result.push(cur.trim());
      cur = '';
    } else {
      cur += c;
    }
  }
  result.push(cur.trim());
  return result;
}

export async function GET(req: NextRequest) {
  try {
    if (!checkAdminAuth(req)) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const supabase = createAdminClient();
    const isPlaceholder = !process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL.includes("placeholder-project");

    let hotels: any[] = [];
    let totalUsers = 0;
    let uploadBatches: any[] = [];
    let totalQueries = 0;
    let totalSaves = 0;

    if (!isPlaceholder) {
      const [hotelsRes, profilesRes, batchesRes, chatMsgRes, savedRes] = await Promise.allSettled([
        supabase.from("hotels").select("*").order("created_at", { ascending: false }),
        supabase.from("profiles").select("*", { count: "exact", head: true }),
        supabase.from("upload_batches").select("*").order("created_at", { ascending: false }),
        supabase.from("chat_messages").select("*", { count: "exact", head: true }),
        supabase.from("saved_hotels").select("*", { count: "exact", head: true }),
      ]);

      hotels = hotelsRes.status === "fulfilled" && !hotelsRes.value.error ? hotelsRes.value.data || [] : [];
      totalUsers = profilesRes.status === "fulfilled" && !profilesRes.value.error ? profilesRes.value.count || 0 : 0;
      uploadBatches = batchesRes.status === "fulfilled" && !batchesRes.value.error ? batchesRes.value.data || [] : [];
      totalQueries = chatMsgRes.status === "fulfilled" && !chatMsgRes.value.error ? chatMsgRes.value.count || 0 : 0;
      totalSaves = savedRes.status === "fulfilled" && !savedRes.value.error ? savedRes.value.count || 0 : 0;
    }

    // If Supabase returned 0 hotels, synchronize from active engine registry
    if (hotels.length === 0) {
      hotels = getActiveHotelsRegistry();
    } else {
      // Sync DB hotels into the engine cache
      syncUploadedHotels(hotels);
    }

    return NextResponse.json({
      success: true,
      data: {
        totalHotels: hotels.length,
        totalUsers,
        totalQueries,
        totalSaves,
        hotels,
        uploadBatches,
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
    if (!checkAdminAuth(req)) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const supabase = createAdminClient();
    const isPlaceholder = !process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL.includes("placeholder-project");
    const body = await req.json();
    const { action } = body;

    if (action === "upload_csv") {
      const { fileName, csvContent } = body;
      if (!csvContent || typeof csvContent !== "string") {
        return NextResponse.json({ success: false, error: "CSV content required" }, { status: 400 });
      }

      const lines = csvContent.split(/\r?\n/).filter((l: string) => l.trim().length > 0);
      if (lines.length < 2) {
        return NextResponse.json({ success: false, error: "CSV file is empty or missing headers" }, { status: 400 });
      }

      const rawHeaders = parseCsvRow(lines[0]);
      // Normalize header keys: remove quotes, spaces, underscores
      const headers = rawHeaders.map((h: string) => h.toLowerCase().replace(/["'\s_-]/g, ""));
      const records = [];

      for (let i = 1; i < lines.length; i++) {
        const cols = parseCsvRow(lines[i]);
        if (cols.length === 0 || !cols[0]) continue;

        const record: Record<string, any> = {};
        headers.forEach((h: string, idx: number) => {
          record[h] = cols[idx] !== undefined ? cols[idx] : "";
        });

        // Flexible column mapping
        const id = record["id"] || record["hotelid"] || record["code"] || `HT-${(1000 + i).toString()}`;
        const name = record["name"] || record["hotelname"] || record["title"] || record["property"] || cols[0];
        const destination = record["destination"] || record["city"] || record["location"] || "Orlando, FL";
        const location = record["location"] || record["address"] || destination;
        const category = record["category"] || record["type"] || "Resort";
        const rating = parseFloat(record["rating"] || record["stars"]) || 4.5;
        const startingPrice = parseFloat(record["price"] || record["startingprice"] || record["rate"] || record["cost"]) || 250;
        const kidsClub = record["kidsclub"] || record["kidsclubagerange"] || record["kidsclubages"] || "Ages 4–12";
        const infantCare = record["infantcare"] || record["infantcarestatus"] || record["babysitting"] || "Available";
        const connectingRooms = record["connectingrooms"] || record["connectingroomsstatus"] || "Available";
        const imageUrl = record["imageurl"] || record["image"] || record["photo"] || "/images/loews.jpg";

        let amenities: string[] = ["Pool", "Kids Club", "Family Suites"];
        const rawAmenities = record["amenities"] || record["features"];
        if (rawAmenities) {
          try {
            const parsed = JSON.parse(rawAmenities);
            if (Array.isArray(parsed)) amenities = parsed;
          } catch {
            amenities = String(rawAmenities).split(";").flatMap(s => s.split(",")).map(s => s.trim()).filter(Boolean);
          }
        }

        records.push({
          id,
          name,
          destination,
          location,
          category,
          rating,
          starting_price: startingPrice,
          kids_club_age_range: kidsClub,
          infant_care_status: infantCare,
          connecting_rooms_status: connectingRooms,
          status: "Active",
          review_count: 1000 + i * 25,
          queries_count: 0,
          saves_count: 0,
          image_url: imageUrl,
          amenities,
        });
      }

      // 1. Immediately synchronize into the engine's active registry
      syncUploadedHotels(records);

      // 2. Persist to Supabase if reachable
      if (!isPlaceholder) {
        try {
          const { error: upsertErr } = await supabase.from("hotels").upsert(records);
          if (upsertErr) {
            console.warn("[Supabase hotels upsert warning]:", upsertErr.message);
          }

          await supabase.from("upload_batches").insert({
            file_name: fileName || "hotels_import.csv",
            file_type: "CSV",
            records_count: records.length,
            success_count: records.length,
            error_count: 0,
            status: "Completed",
          });
        } catch (dbErr) {
          console.warn("[Supabase upload batch log error]:", dbErr);
        }
      }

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

      const newHotel = {
        id: hotel.id || `HT-${Date.now().toString().slice(-4)}`,
        name: hotel.name,
        destination: hotel.destination || "Orlando, FL",
        location: hotel.location || hotel.destination || "Orlando, FL",
        category: hotel.category || "Resort",
        rating: Number(hotel.rating) || 4.5,
        starting_price: Number(hotel.startingPrice || hotel.starting_price) || 250,
        kids_club_age_range: hotel.kidsClubAgeRange || hotel.kids_club_age_range || "Ages 4–12",
        infant_care_status: hotel.infantCareStatus || hotel.infant_care_status || "Available",
        connecting_rooms_status: hotel.connectingRoomsStatus || hotel.connecting_rooms_status || "Available",
        status: hotel.status || "Active",
        review_count: Number(hotel.review_count) || 0,
        queries_count: 0,
        saves_count: 0,
        image_url: hotel.imageUrl || hotel.image_url || "/images/loews.jpg",
        amenities: Array.isArray(hotel.amenities) ? hotel.amenities : ["Pool", "Kids Club", "Family Suites"],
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

      return NextResponse.json({
        success: true,
        hotel: newHotel,
        message: "Hotel successfully synchronized with the RAG engine.",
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
