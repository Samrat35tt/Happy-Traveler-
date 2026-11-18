"use client";

import React from "react";
import {
  KidsClubIcon,
  InfantCareIcon,
  ConnectingRoomsIcon,
} from "./HappyTravelerIcons";
import { Check, Info, ShieldCheck, Building2 } from "lucide-react";
import { validateHotelCardData, NOT_AVAILABLE_TEXT } from "@/lib/engine/hotel-validator";

export interface HotelData {
  id: string;
  name: string;
  location: string;
  address?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  directionsUrl?: string | null;
  proximity?: string;
  imageUrl?: string;
  matchStatus: "matches" | "most" | "worth";
  matchLabel: string;
  matchScore?: number | null;
  rating?: number | null;
  reviewCount?: string | number | null;
  kidsClub?: {
    ageRange?: string;
    details?: string;
  };
  infantCare?: {
    status?: string;
    details?: string;
  };
  connectingRooms?: {
    status?: string;
    details?: string;
  };
  verifiedSource?: string;
  verifiedDate?: string;
  verificationStatus?: string;
  pricePerNight?: string | null;
  amenitiesSummary?: string[];
  description?: string;
  officialUrl?: string;
  isSynthetic?: boolean;
  roomSetup?: string;
  kitchenType?: string;
  laundryType?: string;
  shuttleTransportation?: string;
  airportTransportation?: string;
  poolFeatures?: string;
  babyGear?: string;
  evaluationDetail?: {
    capacityStatus?: string;
    documentedCapacity?: number | null;
    capacityNotes?: string;
    kitchenStatus?: string;
    classifiedKitchen?: string;
    kitchenNotes?: string;
    laundryStatus?: string;
    classifiedLaundry?: string;
    laundryNotes?: string;
    overallEligibilityStatus?: string;
    overallQualified?: boolean;
    requirementsMet?: string[];
    requirementsNotMet?: string[];
    requirementsUnknown?: string[];
    evidenceVerification?: string;
    isSynthetic?: boolean;
  };
}

interface HotelCardProps {
  hotel: HotelData;
  onViewDetails: (hotel: HotelData) => void;
}

export function HotelCard({ hotel, onViewDetails }: HotelCardProps) {
  // 1. Hotel card validation: Confirm hotel exists in database and displayed fields belong to it
  const validated = validateHotelCardData(hotel);
  if (!validated.isValid) {
    return null;
  }

  const isWorth = hotel.matchStatus === "worth";
  const neutralPlaceholder = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='400' height='260' viewBox='0 0 400 260' fill='none'%3E%3Crect width='400' height='260' fill='%23f1f5f9'/%3E%3Cpath d='M160 110h80v40h-80z' fill='%23cbd5e1'/%3E%3Ctext x='200' y='180' font-family='sans-serif' font-size='12' fill='%2364748b' text-anchor='middle'%3EImage: Not available in our database%3C/text%3E%3C/svg%3E";

  return (
    <div className="bg-white rounded-[22px] border border-gray-200/85 p-3.5 sm:p-4 shadow-[0_1px_3px_rgba(0,0,0,0.03)] hover:shadow-md transition-shadow">
      <div className="flex flex-col sm:flex-row gap-4 sm:gap-4.5">
        {/* Hotel Image: Confirm image belongs to that hotel; never reuse another hotel's photo */}
        <div className="relative w-full sm:w-[210px] h-[135px] rounded-[16px] overflow-hidden shrink-0 bg-gray-100">
          {validated.hasOwnImage && validated.imageUrl ? (
            <img
              src={validated.imageUrl}
              alt={validated.name}
              className="w-full h-full object-cover transition-transform duration-300 hover:scale-105"
              onError={(e) => {
                (e.target as HTMLImageElement).src = neutralPlaceholder;
              }}
            />
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center bg-gray-50 text-gray-400 p-2 text-center select-none">
              <Building2 className="w-6 h-6 text-gray-300 mb-1" />
              <span className="text-[11px] italic text-gray-500 leading-tight">Image: Not available in our database.</span>
            </div>
          )}
          {hotel.isSynthetic && (
            <span className="absolute top-2 left-2 bg-amber-600/95 text-white font-semibold text-[9.5px] px-2 py-0.5 rounded-full shadow-md tracking-wide">
              NOT VERIFIED — SYNTHETIC TEST DATA
            </span>
          )}
        </div>

        {/* Card Details */}
        <div className="flex-1 flex flex-col justify-between min-w-0">
          {/* Header Row: Title & Match Badge */}
          <div>
            <div className="flex items-start justify-between gap-2">
              <h3 className="font-bold text-[17px] text-gray-900 tracking-tight leading-snug">
                {validated.name}
              </h3>

              {/* Status Badge */}
              {isWorth ? (
                <span className="shrink-0 flex items-center gap-1.5 bg-[#fef6e7] text-[#b45309] font-medium text-[11.5px] px-2.5 py-0.5 rounded-full">
                  <span className="w-3.5 h-3.5 rounded-full border border-[#b45309] flex items-center justify-center text-[10px] font-bold leading-none">
                    i
                  </span>
                  <span>{hotel.matchLabel}</span>
                </span>
              ) : (
                <span className="shrink-0 flex items-center gap-1 bg-[#e7f5eb] text-[#0a7042] font-semibold text-[11.5px] px-2.5 py-0.5 rounded-full">
                  <Check className="w-3.5 h-3.5 stroke-[3] text-[#0a7042]" />
                  <span>{hotel.matchLabel}</span>
                </span>
              )}
            </div>

            {/* Location & Proximity Subtitle */}
            <p className="text-[12.5px] text-gray-600 mt-0.5 font-normal">
              {validated.location}
              {validated.proximity ? ` • ${validated.proximity}` : ""}
            </p>
          </div>

          {/* Amenities Row: Grounded in database; never fabricate default ranges or statuses */}
          <div className="grid grid-cols-3 gap-2 my-2.5 pt-1">
            {/* 1. Kids Club */}
            <div className="flex items-center gap-2">
              <KidsClubIcon />
              <div className="leading-tight">
                <div className="text-[11.5px] font-semibold text-gray-800">
                  Kids Club
                </div>
                <div className="text-[11px] text-gray-500 truncate" title={hotel.kidsClub?.ageRange || NOT_AVAILABLE_TEXT}>
                  {hotel.kidsClub?.ageRange || NOT_AVAILABLE_TEXT}
                </div>
              </div>
            </div>

            {/* 2. Infant Care */}
            <div className="flex items-center gap-2">
              {hotel.infantCare?.status && hotel.infantCare.status.toLowerCase().includes("available") ? (
                <InfantCareIcon />
              ) : (
                <div className="w-5 h-5 rounded-full border border-gray-400 text-gray-600 flex items-center justify-center shrink-0 font-serif font-bold text-[11px]">
                  i
                </div>
              )}
              <div className="leading-tight">
                <div className="text-[11.5px] font-semibold text-gray-800">
                  Infant Care
                </div>
                <div className="text-[11px] text-gray-500 truncate" title={hotel.infantCare?.status || NOT_AVAILABLE_TEXT}>
                  {hotel.infantCare?.status || NOT_AVAILABLE_TEXT}
                </div>
              </div>
            </div>

            {/* 3. Connecting Rooms */}
            <div className="flex items-center gap-2">
              <ConnectingRoomsIcon />
              <div className="leading-tight">
                <div className="text-[11.5px] font-semibold text-gray-800">
                  Connecting Rooms
                </div>
                <div className="text-[11px] text-gray-500 truncate" title={hotel.connectingRooms?.status || NOT_AVAILABLE_TEXT}>
                  {hotel.connectingRooms?.status || NOT_AVAILABLE_TEXT}
                </div>
              </div>
            </div>
          </div>

          {/* Footer Row: Source Transparency + View Details Button */}
          <div className="flex items-center justify-between gap-2 pt-1 border-t border-gray-100/60">
            {/* Source Transparency Badge */}
            <div className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11.5px] font-medium ${
              hotel.isSynthetic
                ? "bg-amber-50 text-amber-900 border border-amber-200"
                : "bg-[#edf7f0] text-[#0c8756]"
            }`}>
              <ShieldCheck className={`w-3.5 h-3.5 ${hotel.isSynthetic ? "text-amber-600" : "text-[#0c8756]"} shrink-0`} />
              <span className="truncate max-w-[240px]">
                {validated.verificationStatus} • Source: {validated.source} ({validated.lastVerifiedAt})
              </span>
            </div>

            {/* View Details Button */}
            <button
              onClick={() => onViewDetails(hotel)}
              className="rounded-full border border-[#0c8756] text-[#0c8756] hover:bg-[#edf7f0] active:scale-95 transition-all text-xs font-semibold px-4 py-1.5 whitespace-nowrap shadow-2xs"
            >
              View Details
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
