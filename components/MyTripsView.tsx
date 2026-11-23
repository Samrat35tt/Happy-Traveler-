"use client";

import React, { useState, useEffect } from "react";
import {
  KidsClubIcon,
  InfantCareIcon,
  ConnectingRoomsIcon,
} from "./HappyTravelerIcons";
import {
  Calendar,
  Plus,
  Users,
  MoreHorizontal,
  ChevronRight,
  Sparkles,
  Waves,
  Building2,
  Tent,
  X,
  MapPin,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import {
  CACHE_KEYS,
  getStoredSessionUserId,
  isValidUserUuid,
  purgeOtherUserCaches,
  readUserScopedCache,
  writeUserScopedCache,
} from "@/lib/auth/client-cache";

interface MyTripsViewProps {
  onSelectTrip: (tripId: string) => void;
  onPlanNewTrip: () => void;
}

export interface Trip {
  id: string;
  title: string;
  status: "Planned" | "Completed" | "Cancelled";
  destination: string;
  dates: string;
  startDate?: string;
  endDate?: string;
  duration: string;
  travelers: string;
  description: string;
  imageUrl: string;
  tags?: Array<{ label: string } | string>;
}

export function getTripTagIcon(tag: any) {
  if (typeof tag !== "string" && tag && React.isValidElement(tag.icon)) {
    return tag.icon;
  }
  const rawLabel = typeof tag === 'string' ? tag : (tag?.label != null ? String(tag.label) : '');
  const label = typeof rawLabel === 'string' ? rawLabel : '';
  const lower = label.toLowerCase();
  if (lower.includes("baby") || lower.includes("infant") || lower.includes("care")) {
    return <InfantCareIcon />;
  }
  if (lower.includes("connect") || lower.includes("room")) {
    return <ConnectingRoomsIcon />;
  }
  if (
    lower.includes("suite") ||
    lower.includes("hotel") ||
    lower.includes("vacation") ||
    lower.includes("resort") ||
    lower.includes("building")
  ) {
    return <Building2 className="w-3.5 h-3.5 text-[#4B5F9B]" />;
  }
  return <KidsClubIcon />;
}

export const renderTripTagIcon = (label: string) => getTripTagIcon(label);

export function MyTripsView({ onSelectTrip, onPlanNewTrip }: MyTripsViewProps) {
  const supabase = createClient();
  const [activeTab, setActiveTab] = useState<"upcoming" | "past">("upcoming");
  const [trips, setTrips] = useState<Trip[]>(() => {
    const activeUserId = getStoredSessionUserId();
    const cached = readUserScopedCache<Trip[]>(CACHE_KEYS.TRIPS, activeUserId);
    return Array.isArray(cached) ? cached.filter(Boolean) : [];
  });
  const [isLoading, setIsLoading] = useState(false);

  // New Trip Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newDestination, setNewDestination] = useState("");
  const [newStartDate, setNewStartDate] = useState("");
  const [newEndDate, setNewEndDate] = useState("");
  const [newTravelers, setNewTravelers] = useState("2 Adults, 2 Kids");
  const [newDescription, setNewDescription] = useState("");
  const [dateError, setDateError] = useState<string | null>(null);

  // Phase 5: Family Association State (§8)
  const [families, setFamilies] = useState<Array<{ id: string; displayName: string }>>([]);
  const [selectedFamilyId, setSelectedFamilyId] = useState<string>("");

  // Background revalidation strictly scoped to authenticated user
  useEffect(() => {
    let isMounted = true;
    async function loadTripsAndFamilies() {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        const user = session?.user;

        if (!user || !isValidUserUuid(user.id)) {
          if (isMounted) {
            setTrips([]);
            setFamilies([]);
          }
          return;
        }

        purgeOtherUserCaches(user.id);

        // Fetch families for trip linking (§8)
        fetch("/api/family")
          .then((res) => res.json())
          .then((data) => {
            if (isMounted && data.success && Array.isArray(data.families)) {
              setFamilies(data.families);
              if (data.families.length > 0 && !selectedFamilyId) {
                setSelectedFamilyId(data.families[0].id);
              }
            }
          })
          .catch(() => {});

        if (isMounted) {
          const res = await fetch("/api/user/trips");
          if (res.ok) {
            const json = await res.json();
            if (json.success && Array.isArray(json.trips) && isMounted) {
              const mapped: Trip[] = json.trips.map((t: any) => ({
                id: t.id,
                title: t.title,
                status: t.status || "Planned",
                destination: t.destination,
                dates: `${t.start_date || "Upcoming"} - ${t.end_date || ""}`,
                startDate: t.start_date,
                endDate: t.end_date,
                duration: `${t.nights || 5} nights`,
                travelers: t.travelers_summary || "Family Group",
                description: `Family vacation to ${t.destination} with family-friendly accommodation preferences.`,
                imageUrl: "/images/miami-beach.jpg",
                tags: [
                  { label: "Family Suites" },
                  { label: "Kids Club" },
                ],
              }));
              setTrips(mapped);
              writeUserScopedCache(CACHE_KEYS.TRIPS, user.id, mapped);
            }
          }
        }
      } catch (err) {
        console.warn("Background trips revalidation note:", err);
      } finally {
        if (isMounted) setIsLoading(false);
      }
    }
    loadTripsAndFamilies();
    return () => {
      isMounted = false;
    };
  }, []);

  const handleCreateTrip = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() || !newDestination.trim()) return;

    if (newStartDate && newEndDate) {
      const start = new Date(newStartDate);
      const end = new Date(newEndDate);
      if (!isNaN(start.getTime()) && !isNaN(end.getTime()) && start > end) {
        setDateError("Trip start date must not be after end date.");
        return;
      }
    }
    setDateError(null);

    const now = Date.now();
    const parsedStart = newStartDate ? new Date(newStartDate) : new Date(now);
    const parsedEnd = newEndDate ? new Date(newEndDate) : new Date(now + 5 * 86400000);

    const startTime = !isNaN(parsedStart.getTime()) ? parsedStart.getTime() : now;
    const endTime = !isNaN(parsedEnd.getTime()) ? parsedEnd.getTime() : (startTime + 5 * 86400000);

    const diffDays = Math.round((endTime - startTime) / (1000 * 3600 * 24));
    const nights = Math.max(1, isNaN(diffDays) ? 5 : diffDays);

    const safeStartDateStr = newStartDate && !isNaN(parsedStart.getTime())
      ? parsedStart.toISOString().split("T")[0]
      : new Date(startTime).toISOString().split("T")[0];
    const safeEndDateStr = newEndDate && !isNaN(parsedEnd.getTime())
      ? parsedEnd.toISOString().split("T")[0]
      : new Date(endTime).toISOString().split("T")[0];

    const createdTrip: Trip = {
      id: `trip-${Date.now()}`,
      title: newTitle.trim(),
      destination: newDestination.trim(),
      status: "Planned",
      dates: `${newStartDate || "TBD"} – ${newEndDate || "TBD"}`,
      startDate: newStartDate || safeStartDateStr,
      endDate: newEndDate || safeEndDateStr,
      duration: `${nights} nights`,
      travelers: newTravelers.trim() || "Family Trip",
      description: newDescription.trim() || `Vacation to ${newDestination.trim()} planned with HappyTraveler.`,
      imageUrl: "/images/miami-beach.jpg",
      tags: [
        { label: "Family Vacation" },
        { label: "Kids Activities" },
      ],
    };

    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user || !isValidUserUuid(user.id)) {
        setDateError("Please sign in again before saving this trip.");
        return;
      }

      const response = await fetch("/api/user/trips", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: createdTrip.title,
          destination: createdTrip.destination,
          startDate: safeStartDateStr,
          endDate: safeEndDateStr,
          nights,
          travelersSummary: createdTrip.travelers,
          status: "Planned",
        }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || !result?.success || !result.trip?.id) {
        setDateError(result?.error || "Could not save this trip. Please try again.");
        return;
      }

      const persistedTrip: Trip = {
        ...createdTrip,
        id: result.trip.id,
        startDate: result.trip.start_date,
        endDate: result.trip.end_date,
        dates: `${result.trip.start_date} - ${result.trip.end_date}`,
        duration: `${result.trip.nights} nights`,
      };
      const updated = [persistedTrip, ...(trips || []).filter(Boolean)];
      setTrips(updated);
      writeUserScopedCache(CACHE_KEYS.TRIPS, user.id, updated);
    } catch (err) {
      console.warn("Error saving trip to database:", err);
      setDateError("Could not save this trip. Please try again.");
      return;
    }

    setIsModalOpen(false);
    setDateError(null);
    setNewTitle("");
    setNewDestination("");
    setNewStartDate("");
    setNewEndDate("");
    setNewDescription("");
  };

  const safeTrips = (trips || []).filter(Boolean);

  const displayedTrips = safeTrips.filter((t) => {
    if (!t) return false;
    if (activeTab === "upcoming") return t.status === "Planned";
    return t.status === "Completed" || t.status === "Cancelled";
  });

  return (
    <div className="max-w-6xl mx-auto space-y-6 pb-12 animate-in fade-in duration-200">
      {/* 1. TOP HEADER: Title, Subtitle & Plan a New Trip Button */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-1">
        <div className="flex items-start gap-3.5">
          <div className="w-10 h-10 rounded-2xl bg-[#ECF1F9] text-[#4B5F9B] flex items-center justify-center shrink-0 mt-0.5 shadow-2xs">
            <Calendar className="w-5.5 h-5.5 stroke-[2.2]" />
          </div>
          <div>
            <h1 className="text-2xl sm:text-[28px] font-bold text-gray-900 tracking-tight leading-tight">
              My Trips
            </h1>
            <p className="text-xs sm:text-sm text-gray-500 mt-0.5 font-normal">
              Plan, track, and manage your family trips.
            </p>
          </div>
        </div>

        <div>
          <button
            onClick={() => setIsModalOpen(true)}
            className="inline-flex items-center gap-2 rounded-xl bg-[#4B5F9B] hover:bg-[#3d4e80] active:scale-[0.98] transition-all text-white font-semibold text-sm px-6 py-2.5 shadow-sm cursor-pointer"
          >
            <Plus className="w-4 h-4 stroke-[2.5]" />
            <span>Plan a New Trip</span>
          </button>
        </div>
      </div>

      {/* 2. FILTER PILL TABS */}
      {safeTrips.length > 0 && (
        <div className="flex items-center gap-2.5 pt-1">
          <button
            onClick={() => setActiveTab("upcoming")}
            className={`rounded-full px-4 py-1.5 text-xs font-semibold transition-all ${
              activeTab === "upcoming"
                ? "bg-[#4B5F9B] text-white shadow-xs"
                : "bg-[#F8F3EC] border border-[#e5dfd4] text-gray-700 hover:bg-white"
            }`}
          >
            Upcoming ({safeTrips.filter((t) => t?.status === "Planned").length})
          </button>

          <button
            onClick={() => setActiveTab("past")}
            className={`rounded-full px-4 py-1.5 text-xs font-semibold transition-all ${
              activeTab === "past"
                ? "bg-[#4B5F9B] text-white shadow-xs"
                : "bg-[#F8F3EC] border border-[#e5dfd4] text-gray-700 hover:bg-white"
            }`}
          >
            Past ({safeTrips.filter((t) => t?.status !== "Planned").length})
          </button>
        </div>
      )}

      {/* 3. TRIP CARDS LIST OR CLEAN EMPTY STATE */}
      {isLoading ? (
        <div className="bg-white rounded-3xl border border-gray-200/90 p-12 text-center shadow-xs">
          <div className="w-8 h-8 border-3 border-[#4B5F9B] border-t-transparent rounded-full animate-spin mx-auto mb-3" />
          <p className="text-sm text-gray-500">Loading your family itineraries...</p>
        </div>
      ) : safeTrips.length === 0 ? (
        <div className="bg-white rounded-3xl border border-gray-200/90 p-12 text-center shadow-[0_1px_3px_rgba(0,0,0,0.03)]">
          <div className="w-16 h-16 rounded-full bg-[#ECF1F9] text-[#4B5F9B] flex items-center justify-center mx-auto mb-4">
            <Calendar className="w-8 h-8 stroke-[1.8]" />
          </div>
          <h3 className="text-xl font-bold text-gray-900 tracking-tight">
            No Upcoming Trips Planned Yet
          </h3>
          <p className="text-gray-500 max-w-md mx-auto text-sm mt-2 leading-relaxed">
            Create your next family getaway or let our AI assistant suggest top-rated family destinations with guaranteed kids amenities.
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <button
              onClick={() => setIsModalOpen(true)}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-2xl bg-[#4B5F9B] text-white font-semibold text-sm hover:bg-[#3d4e80] transition-all shadow-sm"
            >
              <Plus className="w-4 h-4" />
              <span>Create First Trip</span>
            </button>
            <button
              onClick={onPlanNewTrip}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-2xl border border-gray-300 bg-white text-gray-700 font-semibold text-sm hover:bg-gray-50 transition-all"
            >
              <Sparkles className="w-4 h-4 text-[#4B5F9B]" />
              <span>Ask AI Assistant to Plan</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-4 pt-1">
          {displayedTrips.map((trip) => (
            <div
              key={trip.id}
              className="bg-white rounded-3xl border border-gray-200/90 p-4 sm:p-5 shadow-[0_1px_3px_rgba(0,0,0,0.03)] hover:shadow-md transition-shadow group flex flex-col md:flex-row gap-5 items-stretch"
            >
              <div className="relative w-full md:w-[260px] h-[165px] rounded-2xl overflow-hidden shrink-0 bg-gray-100">
                <img
                  src={trip.imageUrl}
                  alt={trip.title}
                  className="w-full h-full object-cover group-hover:scale-103 transition-transform duration-300"
                />
                <div className="absolute top-3 left-3 bg-white/95 backdrop-blur-xs text-gray-800 text-[11px] font-semibold px-2.5 py-1 rounded-xl shadow-xs flex items-center gap-1.5 border border-white/60">
                  <Calendar className="w-3 h-3 text-gray-600" />
                  <span>{trip.status}</span>
                </div>
              </div>

              <div className="flex-1 flex flex-col justify-between py-0.5">
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <h3
                      onClick={() => onSelectTrip(trip.id)}
                      className="text-lg sm:text-[19px] font-bold text-gray-900 tracking-tight hover:text-[#4B5F9B] cursor-pointer transition-colors leading-snug"
                    >
                      {trip.title}
                    </h3>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 mt-2 text-xs text-gray-700 font-medium">
                    <div className="flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5 text-gray-500 shrink-0" />
                      <span>{trip.destination}</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Calendar className="w-3.5 h-3.5 text-gray-500 shrink-0" />
                      <span>
                        {trip.dates} ({trip.duration})
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Users className="w-3.5 h-3.5 text-gray-500 shrink-0" />
                      <span>{trip.travelers}</span>
                    </div>
                  </div>

                  <p className="text-xs sm:text-[12.5px] text-gray-500 mt-2 font-normal leading-relaxed">
                    {trip.description}
                  </p>
                </div>

                <div className="flex items-center justify-between gap-3 pt-3 mt-3 border-t border-gray-100/70">
                  <div className="flex flex-wrap items-center gap-2">
                    {(Array.isArray(trip.tags) ? trip.tags : []).map((tag, idx) => {
                      const rawLabel = typeof tag === 'string' ? tag : (tag?.label != null ? String(tag.label) : '');
                      const label = typeof rawLabel === 'string' ? rawLabel : '';
                      if (!label) return null;
                      return (
                        <div
                          key={idx}
                          className="flex items-center gap-1.5 bg-[#ECF1F9] text-gray-900 px-3 py-1.5 rounded-xl text-xs font-medium hover:bg-[#DCE4F3] transition-colors"
                        >
                          <span className="shrink-0">{getTripTagIcon(tag)}</span>
                          <span>{label}</span>
                        </div>
                      );
                    })}
                  </div>

                  <button
                    onClick={() => onSelectTrip(trip.id)}
                    className="p-2 rounded-xl text-gray-400 group-hover:text-[#4B5F9B] hover:bg-[#ECF1F9] transition-colors shrink-0"
                    aria-label="View trip details"
                  >
                    <ChevronRight className="w-5 h-5 stroke-[2]" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Plan New Trip Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl border border-gray-200 p-6 max-w-lg w-full shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-gray-100">
              <h3 className="text-lg font-bold text-gray-900">Plan a New Family Trip</h3>
              <button
                onClick={() => setIsModalOpen(false)}
                className="p-1.5 text-gray-400 hover:text-gray-700 rounded-lg hover:bg-gray-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {dateError && (
              <div className="p-3 bg-red-50 border border-red-200 text-red-700 text-xs rounded-xl font-medium">
                {dateError}
              </div>
            )}

            <form onSubmit={handleCreateTrip} className="space-y-3.5">
              {families.length > 0 && (
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">
                    Link to Family (§8)
                  </label>
                  <select
                    value={selectedFamilyId}
                    onChange={(e) => setSelectedFamilyId(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-xl border border-gray-300 text-sm outline-none focus:border-[#4B5F9B]"
                  >
                    <option value="">No specific family (Personal trip)</option>
                    {families.map((fam) => (
                      <option key={fam.id} value={fam.id}>
                        {fam.displayName}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">
                  Trip Name
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Summer Orlando Getaway"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl border border-gray-300 text-sm outline-none focus:border-[#4B5F9B]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">
                  Destination
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Orlando, FL"
                  value={newDestination}
                  onChange={(e) => setNewDestination(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl border border-gray-300 text-sm outline-none focus:border-[#4B5F9B]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">
                    Start Date
                  </label>
                  <input
                    type="date"
                    required
                    value={newStartDate}
                    onChange={(e) => setNewStartDate(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-xl border border-gray-300 text-sm outline-none focus:border-[#4B5F9B]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">
                    End Date
                  </label>
                  <input
                    type="date"
                    required
                    value={newEndDate}
                    onChange={(e) => setNewEndDate(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-xl border border-gray-300 text-sm outline-none focus:border-[#4B5F9B]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">
                  Travelers Summary
                </label>
                <input
                  type="text"
                  placeholder="e.g. 2 Adults, 2 Kids (Ages 5 & 8)"
                  value={newTravelers}
                  onChange={(e) => setNewTravelers(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl border border-gray-300 text-sm outline-none focus:border-[#4B5F9B]"
                />
              </div>

              <div className="pt-2 flex justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-gray-300 text-xs font-semibold text-gray-700 hover:bg-gray-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-[#4B5F9B] text-white text-xs font-semibold hover:bg-[#3d4e80]"
                >
                  Save Trip
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
