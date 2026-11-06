"use client";

import React, { useState } from "react";
import { HotelData } from "./HotelCard";
import {
  Star,
  MapPin,
  Heart,
  Waves,
  Users,
  Building2,
  Utensils,
  Gamepad2,
  Bed,
} from "lucide-react";

export interface HorizontalCardHotel extends HotelData {
  rating: number;
  reviewCount: string;
  priceFormatted: string;
  amenitiesList: {
    label: string;
    icon: React.ReactNode;
  }[];
}

interface HorizontalHotelCardProps {
  hotel: HorizontalCardHotel;
  onViewDetails: (hotel: HotelData) => void;
  onToggleSave?: (hotelId: string) => void;
  isSaved?: boolean;
}

export function HorizontalHotelCard({
  hotel,
  onViewDetails,
  onToggleSave,
  isSaved = false,
}: HorizontalHotelCardProps) {
  const [saved, setSaved] = useState(isSaved);

  const handleHeartClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    setSaved(!saved);
    if (onToggleSave) {
      onToggleSave(hotel.id);
    }
  };

  return (
    <div className="bg-white rounded-3xl border border-gray-200/90 overflow-hidden shadow-[0_1px_3px_rgba(0,0,0,0.03)] hover:shadow-md transition-shadow flex flex-col justify-between group">
      {/* Top Image with Floating Heart Button */}
      <div className="relative h-44 w-full overflow-hidden bg-gray-100">
        <img
          src={hotel.imageUrl}
          alt={hotel.name}
          className="w-full h-full object-cover group-hover:scale-103 transition-transform duration-300"
        />
        <button
          onClick={handleHeartClick}
          className="absolute top-3 right-3 w-8 h-8 rounded-full bg-white/95 backdrop-blur-xs shadow-md flex items-center justify-center text-gray-700 hover:text-emerald-700 hover:scale-110 active:scale-95 transition-all"
          aria-label="Save hotel"
        >
          <Heart
            className={`w-4.5 h-4.5 transition-colors ${
              saved
                ? "fill-[#0c8756] text-[#0c8756]"
                : "text-gray-700 hover:text-[#0c8756]"
            }`}
          />
        </button>
      </div>

      {/* Card Body */}
      <div className="p-4 flex-1 flex flex-col justify-between min-w-0">
        <div className="min-w-0">
          {/* Hotel Name */}
          <h3
            onClick={() => onViewDetails(hotel)}
            className="font-bold text-[15px] sm:text-base text-gray-900 leading-snug tracking-tight hover:text-[#0c8756] cursor-pointer transition-colors truncate"
            title={hotel.name}
          >
            {hotel.name}
          </h3>

          {/* Rating */}
          <div className="flex items-center gap-1.5 mt-1.5 text-xs text-gray-700 font-medium truncate">
            <Star className="w-3.5 h-3.5 fill-[#f59e0b] text-[#f59e0b] shrink-0" />
            <span className="truncate">
              {hotel.rating.toFixed(1)}{" "}
              <span className="text-gray-500 font-normal">({hotel.reviewCount} reviews)</span>
            </span>
          </div>

          {/* Location */}
          <div className="flex items-center gap-1.5 mt-1 text-xs text-gray-500 min-w-0">
            <MapPin className="w-3.5 h-3.5 text-gray-400 shrink-0" />
            <span className="truncate">{hotel.proximity || hotel.location}</span>
          </div>

          {/* Amenities Row */}
          <div className="flex flex-wrap items-center gap-2 mt-3 pt-2.5 border-t border-gray-100 text-[11px] text-gray-600 font-medium">
            {hotel.amenitiesList.slice(0, 3).map((item, idx) => (
              <div key={idx} className="flex items-center gap-1 bg-gray-50 px-2 py-0.5 rounded-md border border-gray-100 truncate">
                <span className="text-[#0c8756] shrink-0">{item.icon}</span>
                <span className="truncate">{item.label}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Card Footer: Price & View Details Button */}
        <div className="flex items-center justify-between gap-2 pt-3 mt-3 border-t border-gray-100 min-w-0">
          <div className="truncate">
            <span className="font-bold text-base text-gray-900">
              {hotel.priceFormatted}
            </span>{" "}
            <span className="text-xs text-gray-500 font-normal">/ night</span>
          </div>

          <button
            onClick={() => onViewDetails(hotel)}
            className="rounded-xl border border-[#0c8756] text-[#0c8756] hover:bg-[#edf8f0] active:scale-95 transition-all text-xs font-semibold px-3 py-1.5 shadow-2xs whitespace-nowrap shrink-0"
          >
            View Details
          </button>
        </div>
      </div>
    </div>
  );
}
