"use client";

import React, { useState } from "react";
import { HotelData } from "./HotelCard";
import {
  Star,
  MapPin,
  Heart,
  Waves,
  Building2,
  Utensils,
  Gamepad2,
  Bed,
  ExternalLink,
  ShieldCheck,
  Navigation,
} from "lucide-react";
import { validateHotelCardData, NOT_AVAILABLE_TEXT } from "@/lib/engine/hotel-validator";

export interface HorizontalCardHotel extends HotelData {
  rating?: number | null;
  reviewCount?: string | number | null;
  priceFormatted?: string | null;
  amenitiesList?: Array<{
    label: string;
    icon?: React.ReactNode;
  } | string>;
  source?: string;
  lastVerifiedAt?: string;
  verificationStatus?: string;
  shuttleTransportation?: string;
  airportTransportation?: string;
  poolFeatures?: string;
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
  isSelected?: boolean;
  onSelectHotel?: (hotelId: string) => void;
}

export function HorizontalHotelCard({
  hotel,
  onViewDetails,
  onToggleSave,
  isSaved = false,
  isSelected = false,
  onSelectHotel,
}: HorizontalHotelCardProps) {
  const [saved, setSaved] = useState(isSaved);

  // 1. Hotel card validation: Confirm hotel exists in database and displayed fields belong to it
  const validated = validateHotelCardData(hotel);
  if (!validated.isValid) {
    return null;
  }

  const handleHeartClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    setSaved(!saved);
    if (onToggleSave) {
      onToggleSave(validated.id);
    }
  };

  const neutralPlaceholder = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='400' height='260' viewBox='0 0 400 260' fill='none'%3E%3Crect width='400' height='260' fill='%23f1f5f9'/%3E%3Cpath d='M160 110h80v40h-80z' fill='%23cbd5e1'/%3E%3Ctext x='200' y='180' font-family='sans-serif' font-size='12' fill='%2364748b' text-anchor='middle'%3EImage: Not available in our database%3C/text%3E%3C/svg%3E";

  return (
    <div
      id={`hotel-card-${validated.id}`}
      onClick={() => onSelectHotel?.(validated.id)}
      className={`bg-white rounded-3xl border overflow-hidden transition-all flex flex-col justify-between group ${
        isSelected
          ? "ring-2 ring-[#4B5F9B] border-[#4B5F9B] shadow-md bg-blue-50/5"
          : "border-gray-200/90 shadow-[0_1px_3px_rgba(0,0,0,0.03)] hover:shadow-md"
      }`}
    >
      {/* Top Image: Confirm image belongs to that hotel; never reuse another hotel's photo */}
      <div className="relative h-44 w-full overflow-hidden bg-gray-100">
        {validated.hasOwnImage && validated.imageUrl ? (
          <img
            src={validated.imageUrl}
            alt={validated.name}
            className="w-full h-full object-cover group-hover:scale-103 transition-transform duration-300"
            onError={(e) => {
              (e.target as HTMLImageElement).src = neutralPlaceholder;
            }}
          />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center bg-gray-50 text-gray-400 p-4 text-center select-none">
            <Building2 className="w-8 h-8 text-gray-300 mb-1" />
            <span className="text-xs italic text-gray-500">Image: Not available in our database.</span>
          </div>
        )}
        {hotel.isSynthetic && (
          <span className="absolute top-3 left-3 bg-amber-600/95 text-white font-semibold text-[10px] px-2.5 py-0.5 rounded-full shadow-md tracking-wide">
            NOT VERIFIED — SYNTHETIC TEST DATA
          </span>
        )}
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
            title={validated.name}
          >
            {validated.name}
          </h3>

          {/* Rating: Never generate default ratings such as 4.7 */}
          <div className="flex items-center gap-1.5 mt-1.5 text-xs text-gray-700 font-medium truncate">
            {validated.rating !== null && validated.rating > 0 ? (
              <>
                <Star className="w-3.5 h-3.5 fill-[#f59e0b] text-[#f59e0b] shrink-0" />
                <span className="truncate">
                  {validated.ratingText}
                  {validated.reviewCount !== null && validated.reviewCount > 0 && (
                    <span className="text-gray-500 font-normal ml-1">({validated.reviewCountText} reviews)</span>
                  )}
                </span>
              </>
            ) : (
              <span className="text-gray-400 font-normal italic">Rating: Not available in our database.</span>
            )}
          </div>

          {/* Location, Address & Verified Coordinates: Never infer exact locations */}
          <div className="flex flex-col gap-1 mt-1 text-xs text-gray-500 min-w-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <MapPin className="w-3.5 h-3.5 text-gray-400 shrink-0" />
              <span className="truncate" title={validated.address ? `${validated.address}, ${validated.location}` : validated.location}>
                {validated.address ? `${validated.address}, ${validated.location}` : validated.location}
                {validated.proximity ? ` • ${validated.proximity}` : ""}
              </span>
            </div>

            {/* Coordinates & Google Maps Directions */}
            <div className="flex items-center gap-2 text-[11px] text-gray-500 pl-5">
              {validated.hasValidCoordinates && validated.coordinatesFormatted ? (
                <>
                  <span className="font-mono text-gray-600 bg-gray-50 px-1.5 py-0.5 rounded border border-gray-100 text-[10px] shrink-0">
                    {validated.coordinatesFormatted}
                  </span>
                  {validated.directionsUrl && (
                    <a
                      href={validated.directionsUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={(e) => e.stopPropagation()}
                      className="inline-flex items-center gap-1 text-[#4B5F9B] hover:underline font-medium text-[11px] shrink-0 ml-auto"
                      title="Open Google Maps Directions"
                    >
                      <Navigation className="w-3 h-3 text-[#4B5F9B]" />
                      <span>Directions</span>
                    </a>
                  )}
                </>
              ) : (
                <span className="text-gray-400 italic text-[10.5px]">Location coordinates: Not available in our database.</span>
              )}
            </div>
          </div>

          {/* Amenities Row: Never assume hotel has a pool, kitchen, laundry, or shuttle */}
          <div className="flex flex-wrap items-center gap-2 mt-3 pt-2.5 border-t border-gray-100 text-[11px] text-gray-600 font-medium">
            {validated.amenities.length > 0 ? (
              validated.amenities.slice(0, 3).map((item: string, idx: number) => (
                <div key={idx} className="flex items-center gap-1 bg-gray-50 px-2 py-0.5 rounded-md border border-gray-100 truncate">
                  <span className="text-[#0c8756] shrink-0">{renderAmenityIcon(item)}</span>
                  <span className="truncate">{item}</span>
                </div>
              ))
            ) : (
              <span className="text-gray-400 italic text-[11px]">Amenities: Not available in our database.</span>
            )}
          </div>

          {/* Source Transparency: Information source, last-verified date, and verification status */}
          <div className="flex items-center gap-2 mt-2 pt-2 border-t border-gray-100 text-[10.5px] text-gray-500">
            <span className={`inline-flex items-center gap-1 font-medium px-2 py-0.5 rounded-md shrink-0 ${
              hotel.isSynthetic
                ? "bg-amber-50 text-amber-800 border border-amber-200"
                : "text-[#0c8756] bg-[#edf7f0]"
            }`}>
              <ShieldCheck className={`w-3 h-3 ${hotel.isSynthetic ? "text-amber-600" : "text-[#0c8756]"}`} />
              <span>{validated.verificationStatus}</span>
            </span>
            <span className="truncate" title={`Source: ${validated.source}`}>
              Source: {validated.source}
            </span>
            <span className="shrink-0 text-gray-400 ml-auto">
              Verified: {validated.lastVerifiedAt}
            </span>
          </div>
        </div>

        {/* Card Footer: Price & View Details Button */}
        <div className="flex items-center justify-between gap-2 pt-3 mt-3 border-t border-gray-100 min-w-0">
          <div className="truncate">
            {validated.priceFormatted ? (
              <>
                <span className="font-bold text-base text-gray-900">
                  {validated.priceFormatted}
                </span>{" "}
                <span className="text-xs text-gray-500 font-normal">/ night</span>
              </>
            ) : (
              <span className="text-xs text-gray-400 italic">Price: Not available in our database.</span>
            )}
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
