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
  ExternalLink,
} from "lucide-react";

export interface HorizontalCardHotel extends HotelData {
  rating?: number;
  reviewCount?: string;
  priceFormatted?: string;
  amenitiesList?: Array<{
    label: string;
    icon?: React.ReactNode;
  } | string>;
}

export function renderAmenityIcon(item: any): React.ReactNode {
  if (React.isValidElement(item?.icon)) {
    return item.icon;
  }
  const rawLabel = typeof item === 'string' ? item : (item?.label != null ? String(item.label) : '');
  const label = typeof rawLabel === 'string' ? rawLabel : '';
  const lower = label.toLowerCase();
  if (lower.includes("pool") || lower.includes("water")) {
    return <Waves className="w-3.5 h-3.5 text-[#0c8756]" />;
  }
  if (lower.includes("kid") || lower.includes("game") || lower.includes("play") || lower.includes("club")) {
    return <Gamepad2 className="w-3.5 h-3.5 text-[#0c8756]" />;
  }
  if (lower.includes("food") || lower.includes("dining") || lower.includes("breakfast") || lower.includes("restaurant")) {
    return <Utensils className="w-3.5 h-3.5 text-[#0c8756]" />;
  }
  if (lower.includes("bed") || lower.includes("suite") || lower.includes("room")) {
    return <Bed className="w-3.5 h-3.5 text-[#0c8756]" />;
  }
  return <Building2 className="w-3.5 h-3.5 text-[#0c8756]" />;
}

export function getAmenityIcon(label: string): React.ReactNode {
  return renderAmenityIcon(label);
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

  const ratingVal = typeof hotel.rating === "number" ? hotel.rating : (Number(hotel.rating) || 0);
  const reviewCountStr = hotel.reviewCount !== undefined && hotel.reviewCount !== null && hotel.reviewCount !== ""
    ? String(hotel.reviewCount)
    : "0";
  const displayPrice = hotel.priceFormatted || hotel.pricePerNight || "$280";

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
          className="absolute top-3 right-3 w-8 h-8 rounded-full bg-white/95 backdrop-blur-xs shadow-md flex items-center justify-center text-gray-700 hover:text-[#4B5F9B] hover:scale-110 active:scale-95 transition-all"
          aria-label="Save hotel"
        >
          <Heart
            className={`w-4.5 h-4.5 transition-colors ${
              saved
                ? "fill-[#4B5F9B] text-[#4B5F9B]"
                : "text-gray-700 hover:text-[#4B5F9B]"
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
            className="font-bold text-[15px] sm:text-base text-gray-900 leading-snug tracking-tight hover:text-[#4B5F9B] cursor-pointer transition-colors truncate"
            title={hotel.name}
          >
            {hotel.name}
          </h3>

          {/* Rating */}
          <div className="flex items-center gap-1.5 mt-1.5 text-xs text-gray-700 font-medium truncate">
            <Star className="w-3.5 h-3.5 fill-[#f59e0b] text-[#f59e0b] shrink-0" />
            <span className="truncate">
              {ratingVal.toFixed(1)}
              {Number(reviewCountStr.replace(/,/g, '')) > 0 && (
                <span className="text-gray-500 font-normal ml-1">({reviewCountStr} reviews)</span>
              )}
            </span>
          </div>

          {/* Location */}
          <div className="flex items-center gap-1.5 mt-1 text-xs text-gray-500 min-w-0">
            <MapPin className="w-3.5 h-3.5 text-gray-400 shrink-0" />
            <span className="truncate">{hotel.proximity || hotel.location}</span>
          </div>

          {/* Amenities Row */}
          <div className="flex flex-wrap items-center gap-2 mt-3 pt-2.5 border-t border-gray-100 text-[11px] text-gray-600 font-medium">
            {(Array.isArray(hotel.amenitiesList) ? hotel.amenitiesList : []).slice(0, 3).map((item: any, idx: number) => {
              const rawLabel = typeof item === 'string' ? item : (item?.label != null ? String(item.label) : '');
              const label = typeof rawLabel === 'string' && rawLabel.length > 0 ? rawLabel : 'Amenity';
              return (
                <div key={idx} className="flex items-center gap-1 bg-gray-50 px-2 py-0.5 rounded-md border border-gray-100 truncate">
                  <span className="text-[#0c8756] shrink-0">{renderAmenityIcon(item)}</span>
                  <span className="truncate">{label}</span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Card Footer: Price & View Details Button */}
        <div className="flex items-center justify-between gap-2 pt-3 mt-3 border-t border-gray-100 min-w-0">
          <div className="truncate">
            <span className="font-bold text-base text-gray-900">
              {displayPrice}
            </span>{" "}
            <span className="text-xs text-gray-500 font-normal">/ night</span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {hotel.officialUrl && (
              <a
                href={hotel.officialUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => e.stopPropagation()}
                title="Visit Official Hotel Website"
                className="p-1.5 rounded-xl border border-gray-200 text-gray-500 hover:text-[#4B5F9B] hover:border-[#4B5F9B] hover:bg-[#ECF1F9] transition-all"
              >
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}
            <button
              onClick={() => onViewDetails(hotel)}
              className="rounded-xl border border-[#4B5F9B] text-[#4B5F9B] hover:bg-[#ECF1F9] active:scale-95 transition-all text-xs font-semibold px-3 py-1.5 shadow-2xs whitespace-nowrap"
            >
              View Details
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
