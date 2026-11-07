"use client";

import React, { useState, useEffect } from "react";
import { HotelData } from "./HotelCard";
import {
  KidsClubIcon,
  InfantCareIcon,
  ConnectingRoomsIcon,
} from "./HappyTravelerIcons";
import {
  Bookmark,
  MapPin,
  Heart,
  FileText,
  ArrowLeftRight,
  MoreHorizontal,
  Check,
  AlertCircle,
  X,
  Sparkles,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";

export interface SavedHotelItem extends HotelData {
  notes?: string;
  tripTag?: string;
  isCompared?: boolean;
}

interface SavedHotelsViewProps {
  onViewDetails: (hotel: HotelData) => void;
  onAskAssistant: (hotel: HotelData) => void;
}

const LOCAL_SAVED_KEY = "happytraveler_saved_hotels_v1";
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function SavedHotelsView({
  onViewDetails,
  onAskAssistant,
}: SavedHotelsViewProps) {
  const supabase = createClient();
  const [activeFilter, setActiveFilter] = useState<string>("all");
  const [comparedHotels, setComparedHotels] = useState<string[]>([]);
  const [isCompareModalOpen, setIsCompareModalOpen] = useState(false);
  const [savedList, setSavedList] = useState<SavedHotelItem[]>(() => {
    if (typeof window !== "undefined") {
      try {
        const local = localStorage.getItem(LOCAL_SAVED_KEY);
        if (local) {
          const parsed = JSON.parse(local);
          if (Array.isArray(parsed) && parsed.length > 0) {
            return parsed;
          }
        }
      } catch (e) {}
    }
    return [];
  });
  const [isLoading, setIsLoading] = useState(false);

  // Background revalidation without blocking initial 0ms render
  useEffect(() => {
    let isMounted = true;
    async function fetchSaved() {
      try {
        let dbMapped: SavedHotelItem[] = [];
        const { data: { session } } = await supabase.auth.getSession();
        const user = session?.user;
        if (user && UUID_REGEX.test(user.id) && isMounted) {
          const { data, error } = await supabase
            .from("saved_hotels")
            .select("*, hotels(*)")
            .eq("user_id", user.id);

          if (!error && data && data.length > 0 && isMounted) {
            dbMapped = data.map((item: any) => {
              const h = item.hotels || {};
              return {
                id: item.hotel_id || h.id || `saved-${item.id}`,
                name: h.name || (item.notes?.startsWith("Saved from chat: ") ? item.notes.replace("Saved from chat: ", "") : "Family Resort"),
                location: h.location || h.destination || "Popular Destination",
                proximity: h.destination ? `Near ${h.destination}` : "Family Resort Area",
                imageUrl: h.image_url || "/images/loews.jpg",
                matchStatus: "matches",
                matchLabel: "Saved Favorite",
                kidsClub: { ageRange: h.kids_club_age_range || "Ages 4–12" },
                infantCare: {
                  status: (h.infant_care_status || "").toLowerCase().includes("available")
                    ? "Available"
                    : "Not clearly stated",
                },
                connectingRooms: {
                  status: (h.connecting_rooms_status || "").toLowerCase().includes("guaranteed")
                    ? "Available"
                    : "Limited availability",
                },
                verifiedSource: "Verified Hotel Catalog",
                verifiedDate: "Live Sync",
                officialUrl: h.official_source_url || h.officialUrl || undefined,
                pricePerNight: h.starting_price ? `$${Math.round(h.starting_price)}` : "$280",
                tripTag: (h.destination || h.location || "").toLowerCase().includes("miami") ? "miami" : "orlando",
                notes: item.notes || "Family friendly accommodation",
              };
            });
          }
        }

        // Read local storage saved hotels (safe JSON parse)
        let localHotels: SavedHotelItem[] = [];
        try {
          const local = localStorage.getItem(LOCAL_SAVED_KEY);
          if (local) {
            const parsed = JSON.parse(local);
            if (Array.isArray(parsed)) {
              localHotels = parsed;
            }
          }
        } catch (e) {
          console.warn("Failed to parse local saved hotels:", e);
        }

        // Multi-source merge and deduplication: Supabase takes precedence, local items merged without overwriting
        const map = new Map<string, SavedHotelItem>();
        for (const h of dbMapped) {
          if (h && h.id) map.set(h.id, h);
        }
        for (const h of localHotels) {
          if (h && h.id && !map.has(h.id)) {
            map.set(h.id, h);
          }
        }

        if (isMounted) {
          const merged = Array.from(map.values());
          setSavedList(merged);
          try {
            localStorage.setItem(LOCAL_SAVED_KEY, JSON.stringify(merged));
          } catch (e) {}
        }
      } catch (err) {
        console.warn("Fast saved hotels revalidation note:", err);
      } finally {
        if (isMounted) setIsLoading(false);
      }
    }
    fetchSaved();
    return () => {
      isMounted = false;
    };
  }, []);

  const toggleCompare = (id: string) => {
    setComparedHotels((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const toggleHeart = async (id: string) => {
    const updated = savedList.filter((h) => h.id !== id);
    setSavedList(updated);
    setComparedHotels((prev) => prev.filter((item) => item !== id));
    try {
      localStorage.setItem(LOCAL_SAVED_KEY, JSON.stringify(updated));
      const { data: { user } } = await supabase.auth.getUser();
      if (user?.id && UUID_REGEX.test(user.id)) {
        await supabase
          .from("saved_hotels")
          .delete()
          .eq("user_id", user.id)
          .eq("hotel_id", id);
      }
    } catch (e) {
      console.warn("Unsave hotel error:", e);
    }
  };

  // Extract distinct dynamic tags from saved hotels
  const distinctTags = Array.from(
    new Set(savedList.map((h) => h.tripTag).filter(Boolean))
  ) as string[];

  const filteredHotels = savedList.filter((hotel) => {
    if (activeFilter === "all") return true;
    return hotel.tripTag === activeFilter;
  });

  return (
    <div className="max-w-6xl mx-auto space-y-6 pb-12 animate-in fade-in duration-200">
      {/* 1. TOP HEADER: Title, Subtitle & Compare Action Button */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-1">
        <div className="flex items-start gap-3.5">
          <div className="w-10 h-10 rounded-2xl bg-[#ECF1F9] text-[#4B5F9B] flex items-center justify-center shrink-0 mt-0.5 shadow-2xs">
            <Bookmark className="w-5.5 h-5.5 stroke-[2.2]" />
          </div>
          <div>
            <h1 className="text-2xl sm:text-[28px] font-bold text-gray-900 tracking-tight leading-tight">
              Saved Hotels
            </h1>
            <p className="text-xs sm:text-sm text-gray-500 mt-0.5 font-normal">
              Hotels you've saved for future reference, comparison, or trip planning.
            </p>
          </div>
        </div>

        {savedList.length > 0 && (
          <div>
            <button
              onClick={() => setIsCompareModalOpen(true)}
              className="inline-flex items-center gap-2 rounded-xl border border-[#4B5F9B] bg-white text-[#4B5F9B] hover:bg-[#ECF1F9] active:scale-[0.98] transition-all font-semibold text-xs sm:text-sm px-5 py-2.5 shadow-2xs cursor-pointer"
            >
              <ArrowLeftRight className="w-4 h-4 stroke-[2.2]" />
              <span>Compare ({comparedHotels.length})</span>
            </button>
          </div>
        )}
      </div>

      {/* 2. FILTER TABS (PILL BUTTONS) */}
      {savedList.length > 0 && (
        <div className="flex items-center gap-2.5 pt-1 overflow-x-auto">
          <button
            onClick={() => setActiveFilter("all")}
            className={`rounded-full px-4 py-1.5 text-xs font-semibold transition-all ${
              activeFilter === "all"
                ? "bg-[#4B5F9B] text-white shadow-xs"
                : "bg-[#F8F3EC] border border-[#e5dfd4] text-gray-700 hover:bg-white"
            }`}
          >
            All Saved ({savedList.length})
          </button>

          {distinctTags.map((tag) => (
            <button
              key={tag}
              onClick={() => setActiveFilter(tag)}
              className={`rounded-full px-4 py-1.5 text-xs font-semibold capitalize transition-all ${
                activeFilter === tag
                  ? "bg-[#4B5F9B] text-white shadow-xs"
                  : "bg-[#F8F3EC] border border-[#e5dfd4] text-gray-700 hover:bg-white"
              }`}
            >
              {tag} ({savedList.filter((h) => h.tripTag === tag).length})
            </button>
          ))}
        </div>
      )}

      {/* 3. LIVE SAVED HOTEL CARDS LIST OR CLEAN EMPTY STATE */}
      {isLoading ? (
        <div className="bg-white rounded-3xl border border-gray-200/90 p-12 text-center shadow-xs">
          <div className="w-8 h-8 border-3 border-[#4B5F9B] border-t-transparent rounded-full animate-spin mx-auto mb-3" />
          <p className="text-sm text-gray-500">Loading your saved hotels...</p>
        </div>
      ) : savedList.length === 0 ? (
        <div className="bg-white rounded-3xl border border-gray-200/90 p-12 text-center shadow-[0_1px_3px_rgba(0,0,0,0.03)]">
          <div className="w-16 h-16 rounded-full bg-[#ECF1F9] text-[#4B5F9B] flex items-center justify-center mx-auto mb-4">
            <Bookmark className="w-8 h-8 stroke-[1.8]" />
          </div>
          <h3 className="text-xl font-bold text-gray-900 tracking-tight">
            No Saved Hotels Yet
          </h3>
          <p className="text-gray-500 max-w-md mx-auto text-sm mt-2 leading-relaxed">
            Search for family-friendly hotels or chat with our AI assistant. Click the heart icon on any hotel card to save and compare them here.
          </p>
          <button
            onClick={() =>
              onAskAssistant({
                id: "discover",
                name: "Family Friendly Resorts",
                location: "Top Destinations",
                proximity: "Near Parks and Beaches",
                imageUrl: "/images/loews.jpg",
                matchStatus: "matches",
                matchLabel: "Recommended",
                kidsClub: { ageRange: "All Ages" },
                infantCare: { status: "Available" },
                connectingRooms: { status: "Available" },
                verifiedSource: "HappyTraveler",
                verifiedDate: "Live",
              })
            }
            className="mt-6 inline-flex items-center gap-2 px-6 py-3 rounded-2xl bg-[#4B5F9B] text-white font-semibold text-sm hover:bg-[#3d4e80] transition-all shadow-sm"
          >
            <Sparkles className="w-4 h-4" />
            <span>Discover Hotels with AI Assistant</span>
          </button>
        </div>
      ) : (
        <div className="space-y-4 pt-1">
          {filteredHotels.map((hotel) => {
            const isCompared = comparedHotels.includes(hotel.id);
            return (
              <div
                key={hotel.id}
                className="bg-white rounded-3xl border border-gray-200/90 p-4 sm:p-5 shadow-[0_1px_3px_rgba(0,0,0,0.03)] hover:shadow-md transition-shadow group flex flex-col lg:flex-row gap-5 items-stretch"
              >
                {/* Hotel Image with Heart Button */}
                <div className="relative w-full lg:w-[240px] h-[155px] rounded-2xl overflow-hidden shrink-0 bg-gray-100">
                  <img
                    src={hotel.imageUrl}
                    alt={hotel.name}
                    className="w-full h-full object-cover group-hover:scale-103 transition-transform duration-300"
                  />
                  <button
                    onClick={() => toggleHeart(hotel.id)}
                    title="Remove from saved"
                    className="absolute top-3 right-3 w-8 h-8 rounded-full bg-white shadow-md flex items-center justify-center text-[#4B5F9B] hover:scale-110 active:scale-95 transition-all"
                    aria-label="Remove saved hotel"
                  >
                    <Heart className="w-4.5 h-4.5 fill-[#4B5F9B] text-[#4B5F9B]" />
                  </button>
                </div>

                {/* Middle Section: Title, Location & 3 Amenity Badges */}
                <div className="flex-1 flex flex-col justify-between min-w-0">
                  <div>
                    <h3
                      onClick={() => onViewDetails(hotel)}
                      className="text-lg font-bold text-gray-900 tracking-tight hover:text-[#4B5F9B] cursor-pointer transition-colors leading-snug"
                    >
                      {hotel.name}
                    </h3>

                    <div className="flex items-center gap-1.5 text-xs text-gray-500 mt-1">
                      <MapPin className="w-3.5 h-3.5 text-gray-400 shrink-0" />
                      <span>{hotel.location}</span>
                    </div>
                  </div>

                  {/* 3 Amenity Badges */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 my-3">
                    <div className="bg-[#ECF1F9] border border-[#DCE4F3] rounded-2xl p-2.5 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <div className="scale-90 shrink-0">
                          <KidsClubIcon />
                        </div>
                        <div className="min-w-0">
                          <div className="text-[10px] text-gray-500 font-medium">Kids Club</div>
                          <div className="text-xs font-bold text-gray-900 truncate">
                            {hotel.kidsClub?.ageRange || "Ages 4–12"}
                          </div>
                        </div>
                      </div>
                      <Check className="w-4 h-4 text-[#4B5F9B] stroke-[2.5] shrink-0" />
                    </div>

                    <div className="bg-[#ECF1F9] border border-[#DCE4F3] rounded-2xl p-2.5 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <div className="scale-85 shrink-0">
                          <InfantCareIcon />
                        </div>
                        <div className="min-w-0">
                          <div className="text-[10px] text-gray-500 font-medium">Infant Care</div>
                          <div className="text-xs font-bold text-gray-900 truncate">
                            {hotel.infantCare?.status || "Available"}
                          </div>
                        </div>
                      </div>
                      {hotel.infantCare?.status === "Available" ? (
                        <Check className="w-4 h-4 text-[#4B5F9B] stroke-[2.5] shrink-0" />
                      ) : (
                        <AlertCircle className="w-4 h-4 text-amber-500 shrink-0" />
                      )}
                    </div>

                    <div className="bg-[#ECF1F9] border border-[#DCE4F3] rounded-2xl p-2.5 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <div className="scale-85 shrink-0">
                          <ConnectingRoomsIcon />
                        </div>
                        <div className="min-w-0">
                          <div className="text-[10px] text-gray-500 font-medium">Connecting Rooms</div>
                          <div className="text-xs font-bold text-gray-900 truncate">
                            {hotel.connectingRooms?.status || "Available"}
                          </div>
                        </div>
                      </div>
                      {hotel.connectingRooms?.status === "Available" ? (
                        <Check className="w-4 h-4 text-[#4B5F9B] stroke-[2.5] shrink-0" />
                      ) : (
                        <AlertCircle className="w-4 h-4 text-amber-500 shrink-0" />
                      )}
                    </div>
                  </div>

                  {hotel.notes && (
                    <div className="flex items-start gap-2 bg-[#F8F9FA] border border-gray-100 rounded-xl p-2 text-xs text-gray-600">
                      <FileText className="w-3.5 h-3.5 text-[#4B5F9B] mt-0.5 shrink-0" />
                      <span className="line-clamp-1">{hotel.notes}</span>
                    </div>
                  )}
                </div>

                {/* Right Column: Actions */}
                <div className="flex lg:flex-col justify-between items-end gap-3 shrink-0 pt-3 lg:pt-0 border-t lg:border-t-0 border-gray-100">
                  <div className="text-right">
                    <span className="text-xl font-bold text-gray-900">
                      {hotel.pricePerNight}
                    </span>
                    <span className="text-xs text-gray-500"> / night</span>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => toggleCompare(hotel.id)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                        isCompared
                          ? "bg-[#4B5F9B] text-white"
                          : "border border-gray-200 text-gray-700 hover:bg-gray-50"
                      }`}
                    >
                      {isCompared ? "Added to Compare" : "Compare"}
                    </button>
                    <button
                      onClick={() => onViewDetails(hotel)}
                      className="px-3 py-1.5 rounded-xl bg-[#4B5F9B] text-white text-xs font-semibold hover:bg-[#3d4e80] transition-colors"
                    >
                      Details
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Compare Modal */}
      {isCompareModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl border border-gray-200 p-6 max-w-2xl w-full shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-gray-100">
              <h3 className="text-lg font-bold text-gray-900">Hotel Comparison</h3>
              <button
                onClick={() => setIsCompareModalOpen(false)}
                className="p-1.5 text-gray-400 hover:text-gray-700 rounded-lg hover:bg-gray-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {comparedHotels.length === 0 ? (
              <p className="text-sm text-gray-500 py-6 text-center">
                Select hotels by clicking "Compare" to view side-by-side family amenities.
              </p>
            ) : (
              <div className="grid grid-cols-2 gap-4">
                {comparedHotels.map((id) => {
                  const h = savedList.find((item) => item.id === id);
                  if (!h) return null;
                  return (
                    <div key={h.id} className="p-4 rounded-2xl border border-gray-200 space-y-2">
                      <div className="font-bold text-sm text-gray-900">{h.name}</div>
                      <div className="text-xs text-gray-500">{h.location}</div>
                      <div className="text-xs font-semibold text-[#4B5F9B]">{h.pricePerNight} / night</div>
                      <div className="text-xs text-gray-600">Kids Club: {h.kidsClub?.ageRange || "Ages 4–12"}</div>
                      <div className="text-xs text-gray-600">Infant Care: {h.infantCare?.status || "Available"}</div>
                      <div className="text-xs text-gray-600">Connecting Rooms: {h.connectingRooms?.status || "Available"}</div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
