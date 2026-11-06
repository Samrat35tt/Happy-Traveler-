"use client";

import React, { useState } from "react";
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
} from "lucide-react";

interface SavedHotelItem extends HotelData {
  notes: string;
  tripTag: "orlando" | "miami";
  isCompared?: boolean;
}

interface SavedHotelsViewProps {
  onViewDetails: (hotel: HotelData) => void;
  onAskAssistant: (hotel: HotelData) => void;
}

export function SavedHotelsView({
  onViewDetails,
  onAskAssistant,
}: SavedHotelsViewProps) {
  const [activeFilter, setActiveFilter] = useState<"all" | "orlando" | "miami">("all");
  const [comparedHotels, setComparedHotels] = useState<string[]>([
    "loews-royal-pacific",
    "disney-grand-floridian",
  ]);
  const [isCompareModalOpen, setIsCompareModalOpen] = useState(false);

  const [savedList, setSavedList] = useState<SavedHotelItem[]>([
    {
      id: "loews-royal-pacific",
      name: "Loews Royal Pacific Resort",
      location: "Orlando, FL",
      proximity: "Near Universal Studios",
      imageUrl: "/images/loews.jpg",
      matchStatus: "matches",
      matchLabel: "Matches your needs",
      kidsClub: {
        ageRange: "Ages 4–14",
      },
      infantCare: {
        status: "Available",
      },
      connectingRooms: {
        status: "Available",
      },
      verifiedSource: "Official hotel website",
      verifiedDate: "Mar 1, 2026",
      pricePerNight: "$349",
      tripTag: "orlando",
      notes: "Great option for our family. Has kids club and connecting rooms.",
    },
    {
      id: "disney-grand-floridian",
      name: "Disney's Grand Floridian Resort",
      location: "Orlando, FL",
      proximity: "Walt Disney World Resort",
      imageUrl: "/images/grand-floridian.jpg",
      matchStatus: "most",
      matchLabel: "Meets most needs",
      kidsClub: {
        ageRange: "Ages 4–12",
      },
      infantCare: {
        status: "Available",
      },
      connectingRooms: {
        status: "Limited availability",
      },
      verifiedSource: "Official hotel website",
      verifiedDate: "Feb 28, 2026",
      pricePerNight: "$685",
      tripTag: "orlando",
      notes: "Beautiful property, family-friendly, but connecting rooms may be limited.",
    },
    {
      id: "hilton-buena-vista",
      name: "Hilton Orlando Buena Vista Palace",
      location: "Orlando, FL",
      proximity: "Near Disney Springs",
      imageUrl: "/images/hilton.jpg",
      matchStatus: "worth",
      matchLabel: "Worth considering",
      kidsClub: {
        ageRange: "Ages 4–12",
      },
      infantCare: {
        status: "Not clearly stated",
      },
      connectingRooms: {
        status: "Available",
      },
      verifiedSource: "Multiple sources",
      verifiedDate: "Feb 25, 2026",
      pricePerNight: "$219",
      tripTag: "miami",
      notes: "Good location and family amenities. Need to confirm infant care.",
    },
  ]);

  const toggleCompare = (id: string) => {
    setComparedHotels((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const toggleHeart = (id: string) => {
    setSavedList((prev) => prev.filter((h) => h.id !== id));
  };

  const filteredHotels = savedList.filter((hotel) => {
    if (activeFilter === "all") return true;
    return hotel.tripTag === activeFilter;
  });

  return (
    <div className="max-w-6xl mx-auto space-y-6 pb-12 animate-in fade-in duration-200">
      {/* 1. TOP HEADER: Title, Subtitle & Compare Action Button */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-1">
        <div className="flex items-start gap-3.5">
          <div className="w-10 h-10 rounded-2xl bg-[#edf8f0] text-[#0c8756] flex items-center justify-center shrink-0 mt-0.5 shadow-2xs">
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

        {/* Compare (2) Button */}
        <div>
          <button
            onClick={() => setIsCompareModalOpen(true)}
            className="flex items-center gap-2 rounded-2xl border border-[#0c8756] bg-white text-[#0c8756] hover:bg-[#edf8f0] active:scale-95 transition-all font-semibold text-xs sm:text-sm px-4.5 py-2 shadow-2xs"
          >
            <ArrowLeftRight className="w-4 h-4 stroke-[2.2]" />
            <span>Compare ({comparedHotels.length})</span>
          </button>
        </div>
      </div>

      {/* 2. FILTER TABS (PILL BUTTONS) */}
      <div className="flex items-center gap-2.5 pt-1">
        {/* All Saved */}
        <button
          onClick={() => setActiveFilter("all")}
          className={`rounded-full px-4 py-1.5 text-xs font-semibold transition-all ${
            activeFilter === "all"
              ? "bg-[#0c8756] text-white shadow-xs"
              : "bg-[#F8F3EC] border border-[#e5dfd4] text-gray-700 hover:bg-white"
          }`}
        >
          All Saved ({savedList.length})
        </button>

        {/* Orlando Trip */}
        <button
          onClick={() => setActiveFilter("orlando")}
          className={`rounded-full px-4 py-1.5 text-xs font-semibold transition-all ${
            activeFilter === "orlando"
              ? "bg-[#0c8756] text-white shadow-xs"
              : "bg-[#F8F3EC] border border-[#e5dfd4] text-gray-700 hover:bg-white"
          }`}
        >
          Orlando Trip (2)
        </button>

        {/* Miami Trip */}
        <button
          onClick={() => setActiveFilter("miami")}
          className={`rounded-full px-4 py-1.5 text-xs font-semibold transition-all ${
            activeFilter === "miami"
              ? "bg-[#0c8756] text-white shadow-xs"
              : "bg-[#F8F3EC] border border-[#e5dfd4] text-gray-700 hover:bg-white"
          }`}
        >
          Miami Trip (1)
        </button>
      </div>

      {/* 3. SAVED HOTEL CARDS LIST */}
      <div className="space-y-4 pt-1">
        {filteredHotels.map((hotel) => {
          const isCompared = comparedHotels.includes(hotel.id);
          return (
            <div
              key={hotel.id}
              className="bg-white rounded-3xl border border-gray-200/90 p-4 sm:p-5 shadow-[0_1px_3px_rgba(0,0,0,0.03)] hover:shadow-md transition-shadow group flex flex-col lg:flex-row gap-5 items-stretch"
            >
              {/* Hotel Image with Green Heart Button */}
              <div className="relative w-full lg:w-[240px] h-[155px] rounded-2xl overflow-hidden shrink-0 bg-gray-100">
                <img
                  src={hotel.imageUrl}
                  alt={hotel.name}
                  className="w-full h-full object-cover group-hover:scale-103 transition-transform duration-300"
                />
                {/* Green Heart Bookmark Badge */}
                <button
                  onClick={() => toggleHeart(hotel.id)}
                  title="Remove from saved"
                  className="absolute top-3 right-3 w-8 h-8 rounded-full bg-white shadow-md flex items-center justify-center text-[#0c8756] hover:scale-110 active:scale-95 transition-all"
                  aria-label="Saved hotel"
                >
                  <Heart className="w-4.5 h-4.5 fill-[#0c8756] text-[#0c8756]" />
                </button>
              </div>

              {/* Middle Section: Title, Location & 3 Amenity Badges */}
              <div className="flex-1 flex flex-col justify-between min-w-0">
                <div>
                  <h3
                    onClick={() => onViewDetails(hotel)}
                    className="text-lg font-bold text-gray-900 tracking-tight hover:text-[#0c8756] cursor-pointer transition-colors leading-snug"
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
                  {/* Badge 1: Kids Club */}
                  <div className="bg-[#edf8f0] border border-[#cbead3] rounded-2xl p-2.5 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <div className="scale-90 shrink-0">
                        <KidsClubIcon />
                      </div>
                      <div className="text-[11px] leading-tight">
                        <div className="font-semibold text-gray-900">Kids Club</div>
                        <div className="text-gray-500">{hotel.kidsClub.ageRange}</div>
                      </div>
                    </div>
                    <div className="w-4.5 h-4.5 rounded-full bg-[#0c8756] text-white flex items-center justify-center shrink-0">
                      <Check className="w-3 h-3 stroke-[3]" />
                    </div>
                  </div>

                  {/* Badge 2: Infant Care */}
                  <div className="bg-[#edf8f0] border border-[#cbead3] rounded-2xl p-2.5 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <div className="scale-85 shrink-0">
                        <InfantCareIcon />
                      </div>
                      <div className="text-[11px] leading-tight">
                        <div className="font-semibold text-gray-900">Infant Care</div>
                        <div className="text-gray-500">
                          {hotel.infantCare.status === "Available" ? "Available" : "Not stated"}
                        </div>
                      </div>
                    </div>
                    {hotel.infantCare.status === "Available" ? (
                      <div className="w-4.5 h-4.5 rounded-full bg-[#0c8756] text-white flex items-center justify-center shrink-0">
                        <Check className="w-3 h-3 stroke-[3]" />
                      </div>
                    ) : (
                      <div className="w-4.5 h-4.5 rounded-full bg-[#f59e0b] text-white flex items-center justify-center shrink-0">
                        <span className="text-[10px] font-bold">!</span>
                      </div>
                    )}
                  </div>

                  {/* Badge 3: Connecting Rooms */}
                  <div className="bg-[#edf8f0] border border-[#cbead3] rounded-2xl p-2.5 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <div className="scale-75 shrink-0">
                        <ConnectingRoomsIcon />
                      </div>
                      <div className="text-[11px] leading-tight">
                        <div className="font-semibold text-gray-900">Connecting</div>
                        <div className="text-gray-500">
                          {hotel.connectingRooms.status === "Available"
                            ? "Rooms"
                            : "Rooms Limited"}
                        </div>
                      </div>
                    </div>
                    <div className="w-4.5 h-4.5 rounded-full bg-[#0c8756] text-white flex items-center justify-center shrink-0">
                      <Check className="w-3 h-3 stroke-[3]" />
                    </div>
                  </div>
                </div>
              </div>

              {/* Right Side: My Notes Box */}
              <div className="w-full lg:w-[220px] bg-gray-50/90 rounded-2xl p-3.5 border border-gray-100 flex flex-col justify-between shrink-0">
                <div>
                  <div className="flex items-center gap-1.5 text-xs font-bold text-gray-800">
                    <FileText className="w-3.5 h-3.5 text-gray-500" />
                    <span>My Notes</span>
                  </div>
                  <p className="text-[11.5px] text-gray-600 mt-1 leading-snug">
                    {hotel.notes}
                  </p>
                </div>
              </div>

              {/* Action Buttons Column */}
              <div className="flex flex-row lg:flex-col justify-center gap-2 shrink-0">
                {/* View Details */}
                <button
                  onClick={() => onViewDetails(hotel)}
                  className="flex-1 lg:flex-none rounded-xl border border-[#0c8756] text-[#0c8756] hover:bg-[#edf8f0] text-xs font-semibold px-4 py-2 transition-colors whitespace-nowrap shadow-2xs"
                >
                  View Details
                </button>

                {/* Compare */}
                <button
                  onClick={() => toggleCompare(hotel.id)}
                  className={`flex-1 lg:flex-none rounded-xl border text-xs font-semibold px-4 py-2 flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                    isCompared
                      ? "border-[#0c8756] bg-[#edf8f0] text-[#0c8756]"
                      : "border-gray-200 text-gray-700 hover:bg-gray-50"
                  }`}
                >
                  <ArrowLeftRight className="w-3.5 h-3.5 stroke-[2]" />
                  <span>{isCompared ? "Compared" : "Compare"}</span>
                </button>

                {/* More Options */}
                <button
                  onClick={() => onAskAssistant(hotel)}
                  title="Ask HappyTraveler about this hotel"
                  className="w-9 h-9 rounded-xl border border-gray-200 hover:bg-gray-50 text-gray-500 flex items-center justify-center shrink-0 transition-colors"
                  aria-label="More options"
                >
                  <MoreHorizontal className="w-4 h-4" />
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* 4. COMPARE MODAL */}
      {isCompareModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-xs">
          <div className="bg-white rounded-3xl max-w-3xl w-full max-h-[85vh] overflow-y-auto p-6 shadow-2xl border border-gray-100 animate-in fade-in zoom-in-95 duration-200">
            <div className="flex items-center justify-between pb-4 border-b border-gray-100">
              <div className="flex items-center gap-2.5">
                <ArrowLeftRight className="w-5 h-5 text-[#0c8756]" />
                <h3 className="text-lg font-bold text-gray-900">
                  Compare Saved Family Hotels
                </h3>
              </div>
              <button
                onClick={() => setIsCompareModalOpen(false)}
                className="w-8 h-8 rounded-full bg-gray-100 hover:bg-gray-200 text-gray-600 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-4 mt-6">
              {comparedHotels.map((id) => {
                const hotel = savedList.find((h) => h.id === id);
                if (!hotel) return null;
                return (
                  <div
                    key={hotel.id}
                    className="rounded-2xl border border-gray-200 p-4 space-y-3 bg-gray-50/50"
                  >
                    <img
                      src={hotel.imageUrl}
                      alt={hotel.name}
                      className="w-full h-32 rounded-xl object-cover"
                    />
                    <h4 className="font-bold text-base text-gray-900 leading-snug">
                      {hotel.name}
                    </h4>
                    <p className="text-xs text-gray-500">
                      {hotel.location} • {hotel.proximity}
                    </p>

                    <div className="space-y-2 pt-2 border-t border-gray-200 text-xs">
                      <div className="flex justify-between">
                        <span className="text-gray-500">Est. Rate:</span>
                        <span className="font-bold text-gray-900">{hotel.pricePerNight} / night</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-gray-500">Kids Club:</span>
                        <span className="font-semibold text-emerald-800">{hotel.kidsClub.ageRange}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-gray-500">Infant Care:</span>
                        <span className="font-semibold text-gray-800">{hotel.infantCare.status}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-gray-500">Connecting Rooms:</span>
                        <span className="font-semibold text-gray-800">{hotel.connectingRooms.status}</span>
                      </div>
                    </div>

                    <button
                      onClick={() => {
                        setIsCompareModalOpen(false);
                        onViewDetails(hotel);
                      }}
                      className="w-full mt-3 bg-[#0c8756] text-white py-2 rounded-xl text-xs font-semibold hover:bg-[#096a43]"
                    >
                      View Details
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
