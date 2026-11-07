"use client";

import React from "react";
import {
  KidsClubIcon,
  InfantCareIcon,
  ConnectingRoomsIcon,
} from "./HappyTravelerIcons";
import { Check, Info } from "lucide-react";

export interface HotelData {
  id: string;
  name: string;
  location: string;
  proximity: string;
  imageUrl: string;
  matchStatus: "matches" | "most" | "worth";
  matchLabel: string;
  kidsClub: {
    ageRange: string;
    details?: string;
  };
  infantCare: {
    status: "Available" | "Not clearly stated";
    details?: string;
  };
  connectingRooms: {
    status: "Available" | "Limited availability";
    details?: string;
  };
  verifiedSource: string;
  verifiedDate: string;
  pricePerNight?: string;
  amenitiesSummary?: string[];
  description?: string;
  officialUrl?: string;
}

interface HotelCardProps {
  hotel: HotelData;
  onViewDetails: (hotel: HotelData) => void;
}

export function HotelCard({ hotel, onViewDetails }: HotelCardProps) {
  const isWorth = hotel.matchStatus === "worth";

  return (
    <div className="bg-white rounded-[22px] border border-gray-200/85 p-3.5 sm:p-4 shadow-[0_1px_3px_rgba(0,0,0,0.03)] hover:shadow-md transition-shadow">
      <div className="flex flex-col sm:flex-row gap-4 sm:gap-4.5">
        {/* Hotel Image */}
        <div className="relative w-full sm:w-[210px] h-[135px] rounded-[16px] overflow-hidden shrink-0 bg-gray-100">
          <img
            src={hotel.imageUrl}
            alt={hotel.name}
            className="w-full h-full object-cover transition-transform duration-300 hover:scale-105"
          />
        </div>

        {/* Card Details */}
        <div className="flex-1 flex flex-col justify-between min-w-0">
          {/* Header Row: Title & Match Badge */}
          <div>
            <div className="flex items-start justify-between gap-2">
              <h3 className="font-bold text-[17px] text-gray-900 tracking-tight leading-snug">
                {hotel.name}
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

            {/* Location Subtitle */}
            <p className="text-[12.5px] text-gray-600 mt-0.5 font-normal">
              {hotel.location} • {hotel.proximity}
            </p>
          </div>

          {/* Amenities Row */}
          <div className="grid grid-cols-3 gap-2 my-2.5 pt-1">
            {/* 1. Kids Club */}
            <div className="flex items-center gap-2">
              <KidsClubIcon />
              <div className="leading-tight">
                <div className="text-[11.5px] font-semibold text-gray-800">
                  Kids Club
                </div>
                <div className="text-[11px] text-gray-500">
                  {hotel.kidsClub?.ageRange || "Ages 4–12"}
                </div>
              </div>
            </div>

            {/* 2. Infant Care */}
            <div className="flex items-center gap-2">
              {(hotel.infantCare?.status || "Available") === "Available" ? (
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
                <div className="text-[11px] text-gray-500">
                  {hotel.infantCare?.status || "Not clearly stated"}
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
                <div className="text-[11px] text-gray-500">
                  {hotel.connectingRooms?.status || "Limited availability"}
                </div>
              </div>
            </div>
          </div>

          {/* Footer Row: Verified Pill + View Details Button */}
          <div className="flex items-center justify-between gap-2 pt-1 border-t border-gray-100/60">
            {/* Verified badge */}
            <div className="flex items-center gap-1.5 bg-[#edf7f0] text-[#0c8756] px-2.5 py-1 rounded-full text-[11.5px] font-medium">
              <span className="w-3.5 h-3.5 rounded-full border border-[#0c8756] flex items-center justify-center text-[9.5px] font-bold leading-none">
                i
              </span>
              <span>
                Verified: {hotel.verifiedSource} ({hotel.verifiedDate})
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
