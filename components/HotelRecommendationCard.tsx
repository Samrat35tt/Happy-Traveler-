"use client";

import React from "react";
import {
  MapPin,
  Star,
  ShieldCheck,
  Check,
  Sparkles,
  Info,
  Heart,
  Scale,
  Building2,
  AlertTriangle,
  ExternalLink,
  MessageSquare,
} from "lucide-react";
import { HotelData } from "./HotelCard";
import { NOT_AVAILABLE_TEXT, validateHotelCardData } from "@/lib/engine/hotel-validator";

export interface HotelRecommendationCardProps {
  hotel: HotelData;
  isSaved?: boolean;
  isCompared?: boolean;
  onToggleSave?: (hotelId: string) => void;
  onToggleCompare?: (hotelId: string) => void;
  onViewDetails: (hotel: HotelData) => void;
  onReportIssue?: (hotel: HotelData) => void;
}

export function HotelRecommendationCard({
  hotel,
  isSaved = false,
  isCompared = false,
  onToggleSave,
  onToggleCompare,
  onViewDetails,
  onReportIssue,
}: HotelRecommendationCardProps) {
  const validated = validateHotelCardData(hotel);

  const evalDetail = hotel.evaluationDetail;
  const isEligible = Boolean(
    evalDetail
      ? evalDetail.overallEligibilityStatus === 'PASS' && evalDetail.overallQualified === true
      : hotel.matchStatus === 'matches'
  ) && hotel.matchStatus !== "worth";
  const isSynthetic = Boolean(hotel.isSynthetic || evalDetail?.isSynthetic);

  // Trust Provenance
  const getProvenanceBadge = () => {
    if (isSynthetic) {
      return {
        label: "SAMPLE DATA",
        bg: "bg-amber-100 text-amber-800 border-amber-200",
      };
    }
    const source = (hotel.verifiedSource || evalDetail?.evidenceVerification || "").toUpperCase();
    if (source.includes("OFFICIAL") || source.includes("PARTNER")) {
      return {
        label: "OFFICIAL VERIFIED",
        bg: "bg-emerald-50 text-emerald-800 border-emerald-200",
      };
    }
    if (source.includes("RESEARCHER") || source.includes("INSPECTION")) {
      return {
        label: "RESEARCHER VERIFIED",
        bg: "bg-blue-50 text-blue-800 border-blue-200",
      };
    }
    return {
      label: "PRE-VERIFIED ARCHIVE",
      bg: "bg-slate-100 text-slate-700 border-slate-200",
    };
  };

  const provenance = getProvenanceBadge();

  // Match score (strictly requires verified numeric match score; never invent default 95 or 82)
  const rawScore = typeof hotel.matchScore === "number" && !isNaN(hotel.matchScore)
    ? hotel.matchScore
    : (typeof (evalDetail as any)?.matchScore === "number" && !isNaN((evalDetail as any).matchScore) ? (evalDetail as any).matchScore : null);

  // Image placeholder
  const neutralPlaceholder =
    "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='400' height='260' viewBox='0 0 400 260' fill='none'%3E%3Crect width='400' height='260' fill='%23f1f5f9'/%3E%3Ctext x='200' y='135' font-family='sans-serif' font-size='12' fill='%2364748b' text-anchor='middle'%3EImage: Not available in database%3C/text%3E%3C/svg%3E";

  return (
    <article
      className="bg-white rounded-2xl border border-gray-100 shadow-sm hover:shadow-md transition-all duration-200 overflow-hidden flex flex-col focus-within:ring-2 focus-within:ring-[#4B5F9B]/40"
      aria-label={`${validated.name} recommendation card`}
    >
      {/* Top Image + Badges */}
      <div className="relative h-48 w-full bg-slate-100 overflow-hidden">
        {validated.hasOwnImage && validated.imageUrl ? (
          <img
            src={validated.imageUrl}
            alt={validated.name}
            loading="lazy"
            className="w-full h-full object-cover transition-transform duration-300 hover:scale-105"
            onError={(e) => {
              (e.target as HTMLImageElement).src = neutralPlaceholder;
            }}
          />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center bg-gray-50 text-gray-400 p-4 text-center">
            <Building2 className="w-8 h-8 text-gray-300 mb-1" />
            <span className="text-[11px] italic text-gray-500">
              Image: Not available in our database
            </span>
          </div>
        )}

        {/* Top Floating Actions: Save & Compare */}
        <div className="absolute top-3 right-3 flex items-center gap-1.5 z-10">
          {onToggleCompare && (
            <button
              onClick={() => onToggleCompare(hotel.id)}
              className={`min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center transition-colors shadow-sm ${
                isCompared
                  ? "bg-[#4B5F9B] text-white"
                  : "bg-white/90 hover:bg-white text-gray-700"
              }`}
              title={isCompared ? "Remove from comparison" : "Add to comparison"}
              aria-label={isCompared ? "Remove from comparison" : "Add to comparison"}
            >
              <Scale className="w-4 h-4" />
            </button>
          )}

          {onToggleSave && (
            <button
              onClick={() => onToggleSave(hotel.id)}
              className={`min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center transition-colors shadow-sm ${
                isSaved
                  ? "bg-rose-50 text-rose-600 border border-rose-200"
                  : "bg-white/90 hover:bg-white text-gray-700"
              }`}
              title={isSaved ? "Saved to favorites" : "Save hotel"}
              aria-label={isSaved ? "Saved to favorites" : "Save hotel"}
            >
              <Heart className={`w-4 h-4 ${isSaved ? "fill-rose-500 text-rose-500" : ""}`} />
            </button>
          )}
        </div>

        {/* Floating Badges */}
        <div className="absolute bottom-3 left-3 flex flex-wrap gap-1.5 z-10">
          <span
            className={`px-2.5 py-1 rounded-full text-xs font-bold tracking-wide border shadow-xs ${
              evalDetail?.overallEligibilityStatus === 'FAIL' || evalDetail?.overallQualified === false
                ? "bg-rose-600 text-white border-rose-500"
                : isEligible
                ? "bg-emerald-600 text-white border-emerald-500"
                : "bg-amber-600 text-white border-amber-500"
            }`}
          >
            {evalDetail?.overallEligibilityStatus === 'FAIL' || evalDetail?.overallQualified === false
              ? "NOT ELIGIBLE"
              : isEligible
              ? "ELIGIBLE MATCH"
              : "NEEDS VERIFICATION"}
          </span>
          <span
            className={`px-2 py-0.5 rounded-full text-[10px] font-bold border uppercase tracking-wider ${provenance.bg}`}
          >
            {provenance.label}
          </span>
        </div>
      </div>

      {/* Card Body */}
      <div className="p-4 flex-1 flex flex-col justify-between space-y-3.5">
        <div>
          {/* Header & Match Score */}
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="font-bold text-gray-900 text-base leading-snug line-clamp-1">
                {validated.name}
              </h3>
              <div className="flex items-center gap-1.5 text-xs text-gray-500 mt-0.5">
                <MapPin className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                <span className="line-clamp-1">{validated.location}</span>
                {validated.proximity && (
                  <span className="text-[11px] text-gray-400">
                    • {validated.proximity}
                  </span>
                )}
              </div>
            </div>

            {/* Match pill suppressed: heuristic additive score is not a defensible probability percentage */}
          </div>

          {/* Pricing & Ratings */}
          <div className="flex items-center justify-between pt-2 border-t border-gray-50 text-xs">
            <div className="flex items-center gap-1.5">
              {validated.rating !== null ? (
                <div className="flex items-center gap-1 font-semibold text-gray-900">
                  <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                  <span>{validated.rating}</span>
                  {validated.reviewCount !== null && (
                    <span className="text-gray-400 text-[11px] font-normal">
                      ({validated.reviewCount})
                    </span>
                  )}
                </div>
              ) : (
                <span className="text-gray-400 text-[11px] italic">
                  Rating: {NOT_AVAILABLE_TEXT}
                </span>
              )}
            </div>

            <div className="text-right">
              {hotel.pricePerNight || validated.priceFormatted ? (
                <div>
                  <span className="font-bold text-gray-900 text-sm">
                    {hotel.pricePerNight || validated.priceFormatted}
                  </span>
                  <span className="text-[10px] text-gray-500"> / night</span>
                </div>
              ) : (
                <span className="text-gray-400 text-[11px] italic">
                  Price: Not available in database
                </span>
              )}
            </div>
          </div>

          {/* Matched Requirements Checklist */}
          {evalDetail?.requirementsMet && evalDetail.requirementsMet.length > 0 && (
            <div className="mt-3 p-2.5 rounded-xl bg-emerald-50/60 border border-emerald-100 text-xs space-y-1">
              <span className="text-[11px] font-bold text-emerald-900 block">
                Verified Requirements Met:
              </span>
              <div className="flex flex-wrap gap-1.5">
                {evalDetail.requirementsMet.slice(0, 3).map((item, i) => (
                  <span
                    key={i}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-800 bg-white/80 px-2 py-0.5 rounded-md border border-emerald-200/50"
                  >
                    <Check className="w-3 h-3 text-emerald-600 shrink-0" />
                    {item}
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Limitations / Unknowns */}
          {evalDetail?.requirementsUnknown && evalDetail.requirementsUnknown.length > 0 && (
            <div className="mt-2 p-2 rounded-lg bg-amber-50/70 border border-amber-100 text-[11px] text-amber-800 flex items-start gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
              <span>
                <strong>Verification Note:</strong>{" "}
                {evalDetail.requirementsUnknown.join(", ")} requires confirmation with property.
              </span>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="pt-2 border-t border-gray-100 flex items-center justify-between gap-2">
          <button
            onClick={() => onViewDetails(hotel)}
            className="flex-1 min-h-[44px] py-2 px-3 rounded-xl bg-[#4B5F9B] hover:bg-[#3d4e80] text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors shadow-xs"
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>View Details & Evidence</span>
          </button>
          {onReportIssue && (
            <button
              onClick={() => onReportIssue(hotel)}
              title="Report issue or inaccurate data"
              aria-label="Report issue or inaccurate data"
              className="min-h-[44px] min-w-[44px] px-2.5 rounded-xl border border-gray-200 hover:bg-gray-50 text-gray-500 hover:text-gray-700 text-xs font-semibold flex items-center justify-center transition-colors shadow-2xs"
            >
              <MessageSquare className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>
    </article>
  );
}
