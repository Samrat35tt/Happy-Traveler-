"use client";

import React from "react";
import { HotelData } from "./HotelCard";
import { HotelRecommendationCard } from "./HotelRecommendationCard";
import {
  AlertCircle,
  ShieldAlert,
  Search,
  CheckCircle2,
  RefreshCw,
  HelpCircle,
  SlidersHorizontal,
} from "lucide-react";
import { MatchingOverallStatus } from "@/lib/matching/types";

export interface RecommendationResultsViewProps {
  status?: MatchingOverallStatus;
  hotels: HotelData[];
  potentialMatches?: HotelData[];
  statusReason?: string;
  missingFields?: string[];
  savedHotelIds?: Set<string>;
  comparedHotelIds?: Set<string>;
  onToggleSave?: (hotelId: string) => void;
  onToggleCompare?: (hotelId: string) => void;
  onViewDetails: (hotel: HotelData) => void;
  onReportIssue?: (hotel: HotelData) => void;
  onOpenRequirementReview?: () => void;
  onRetry?: () => void;
}

export function RecommendationResultsView({
  status = "MATCHES_FOUND",
  hotels = [],
  potentialMatches = [],
  statusReason,
  missingFields = [],
  savedHotelIds = new Set(),
  comparedHotelIds = new Set(),
  onToggleSave,
  onToggleCompare,
  onViewDetails,
  onReportIssue,
  onOpenRequirementReview,
  onRetry,
}: RecommendationResultsViewProps) {
  // 1. INSUFFICIENT_REQUIREMENTS State
  if (status === "INSUFFICIENT_REQUIREMENTS") {
    return (
      <div
        role="region"
        aria-label="Insufficient requirements notice"
        className="my-4 p-6 rounded-3xl bg-blue-50/70 border border-blue-200 shadow-xs max-w-2xl space-y-4 animate-in fade-in duration-200"
      >
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-2xl bg-blue-100 text-blue-700 flex items-center justify-center shrink-0">
            <Search className="w-5 h-5" />
          </div>
          <div>
            <h4 className="font-bold text-blue-900 text-sm">
              More Information Needed to Recommend Hotels
            </h4>
            <p className="text-xs text-blue-800 mt-1">
              {statusReason ||
                "HappyTraveler requires your destination and family party details before searching verified accommodations."}
            </p>
          </div>
        </div>

        {missingFields.length > 0 && (
          <div className="bg-white/80 rounded-xl p-3 border border-blue-100 text-xs">
            <span className="font-semibold text-blue-900 block mb-1">
              Required details:
            </span>
            <ul className="list-disc list-inside space-y-0.5 text-blue-800">
              {missingFields.map((f, i) => (
                <li key={i}>{f}</li>
              ))}
            </ul>
          </div>
        )}

        {onOpenRequirementReview && (
          <button
            onClick={onOpenRequirementReview}
            className="px-4 py-2 bg-[#4B5F9B] text-white rounded-xl text-xs font-semibold hover:bg-[#3d4e80] transition-colors shadow-xs"
          >
            Review & Provide Requirements
          </button>
        )}
      </div>
    );
  }

  // 2. NO_ELIGIBLE_MATCHES State (only if no candidate cards are available to show)
  if ((hotels.length === 0 && potentialMatches.length === 0) || (status === "NO_ELIGIBLE_MATCHES" && potentialMatches.length === 0)) {
    return (
      <div
        role="region"
        aria-label="No eligible matches notice"
        className="my-4 p-6 rounded-3xl bg-amber-50/70 border border-amber-200 shadow-xs max-w-2xl space-y-4 animate-in fade-in duration-200"
      >
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-2xl bg-amber-100 text-amber-800 flex items-center justify-center shrink-0">
            <AlertCircle className="w-5 h-5" />
          </div>
          <div>
            <h4 className="font-bold text-amber-900 text-sm">
              No Hotels Meet All Mandatory Requirements
            </h4>
            <p className="text-xs text-amber-800 mt-1">
              {statusReason ||
                "None of the verified hotels in our database satisfy 100% of your mandatory constraints (such as family capacity, kitchen type, or accessibility)."}
            </p>
          </div>
        </div>

        <div className="bg-white/80 rounded-xl p-3 border border-amber-200/60 text-xs text-amber-900 space-y-1.5">
          <span className="font-semibold block">Suggestions to find available options:</span>
          <ul className="list-disc list-inside space-y-1 text-[11.5px] text-amber-800">
            <li>Consider marking kitchen or laundry as "preferred" rather than "mandatory".</li>
            <li>Check if your travel dates or budget can be flexibly adjusted.</li>
            <li>Explore nearby areas or neighborhoods.</li>
          </ul>
        </div>

        {onOpenRequirementReview && (
          <button
            onClick={onOpenRequirementReview}
            className="flex items-center gap-1.5 px-4 py-2 bg-[#4B5F9B] text-white rounded-xl text-xs font-semibold hover:bg-[#3d4e80] transition-colors shadow-xs"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>Adjust Requirements & Preferences</span>
          </button>
        )}
      </div>
    );
  }

  // 3. MATCHING_FAILED State
  if (status === "MATCHING_FAILED") {
    return (
      <div
        role="region"
        aria-label="Matching engine error"
        className="my-4 p-6 rounded-3xl bg-rose-50 border border-rose-200 shadow-xs max-w-2xl space-y-4 animate-in fade-in duration-200"
      >
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-2xl bg-rose-100 text-rose-700 flex items-center justify-center shrink-0">
            <ShieldAlert className="w-5 h-5" />
          </div>
          <div>
            <h4 className="font-bold text-rose-900 text-sm">
              Unable to Complete Matching at This Time
            </h4>
            <p className="text-xs text-rose-800 mt-1">
              {statusReason ||
                "A temporary error occurred while evaluating verified hotel data. Please try again."}
            </p>
          </div>
        </div>

        {onRetry && (
          <button
            onClick={onRetry}
            className="flex items-center gap-1.5 px-4 py-2 bg-rose-700 text-white rounded-xl text-xs font-semibold hover:bg-rose-800 transition-colors shadow-xs"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Retry Search</span>
          </button>
        )}
      </div>
    );
  }

  // 4. Results Display (MATCHES_FOUND, POTENTIAL_MATCHES_REQUIRE_VERIFICATION, RETRIEVAL_INCOMPLETE)
  return (
    <div
      role="region"
      aria-label="Hotel recommendation results"
      className="my-4 space-y-6 animate-in fade-in duration-200"
    >
      {/* Partial / Incomplete Retrieval Disclaimer */}
      {status === "RETRIEVAL_INCOMPLETE" && (
        <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800 flex items-center gap-2">
          <HelpCircle className="w-4 h-4 text-amber-600 shrink-0" />
          <span>
            <strong>Bounded Search:</strong> Some candidate hotel records could not be retrieved. Showing available verified results.
          </span>
        </div>
      )}

      {/* When 0 hotels meet 100% of criteria but candidate properties exist in catalog */}
      {hotels.length === 0 && potentialMatches.length > 0 && (
        <div className="p-4 rounded-2xl bg-amber-50/80 border border-amber-200 text-xs text-amber-900 space-y-2">
          <div className="flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <span className="font-bold block text-sm text-amber-950">
                No Hotels Meet 100% of Mandatory Requirements
              </span>
              <p className="text-xs text-amber-800 mt-1">
                {statusReason || "None of the hotels in our verified database satisfy 100% of your mandatory constraints. Below are candidate properties in your destination to review as cards:"}
              </p>
            </div>
          </div>
          {onOpenRequirementReview && (
            <div className="pt-1">
              <button
                onClick={onOpenRequirementReview}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-[#4B5F9B] text-white rounded-lg text-xs font-semibold hover:bg-[#3d4e80] transition-colors shadow-xs"
              >
                <SlidersHorizontal className="w-3 h-3" />
                <span>Adjust Requirements & Preferences</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* Eligible / Verified Matches (Clean Cards Only - No Map Switcher per user hard rule) */}
      {hotels.length > 0 && (() => {
        const allStrictlyVerified = hotels.every(
          (h) =>
            h.evaluationDetail?.overallQualified === true &&
            h.evaluationDetail?.overallEligibilityStatus === 'PASS' &&
            (!h.evaluationDetail?.requirementsUnknown || h.evaluationDetail.requirementsUnknown.length === 0)
        );
        return (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              {allStrictlyVerified ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              ) : (
                <AlertCircle className="w-4 h-4 text-amber-600" />
              )}
              <h4 className="font-bold text-gray-900 text-sm">
                {allStrictlyVerified ? `Verified Matches (${hotels.length})` : `Potential Matches (${hotels.length})`}
              </h4>
            </div>
            {onOpenRequirementReview && (
              <button
                onClick={onOpenRequirementReview}
                className="text-xs text-[#4B5F9B] hover:text-[#3d4e80] font-semibold underline"
              >
                Review Requirements
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {hotels.map((hotel) => (
              <HotelRecommendationCard
                key={hotel.id}
                hotel={hotel}
                isSaved={savedHotelIds.has(hotel.id)}
                isCompared={comparedHotelIds.has(hotel.id)}
                onToggleSave={onToggleSave}
                onToggleCompare={onToggleCompare}
                onViewDetails={onViewDetails}
                onReportIssue={onReportIssue}
              />
            ))}
          </div>
        </div>
        );
      })()}

      {/* Potential Matches / Candidates (Visual Cards) */}
      {potentialMatches.length > 0 && (
        <div className="space-y-3 pt-2">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-amber-600" />
            <div>
              <h4 className="font-bold text-gray-900 text-sm">
                {hotels.length === 0
                  ? `Candidate Properties in Catalog (${potentialMatches.length})`
                  : `Potential Matches Requiring Property Verification (${potentialMatches.length})`}
              </h4>
              <p className="text-[11px] text-gray-500">
                {hotels.length === 0
                  ? "These properties are located in your destination. Review each card below for verified amenities, rates, and criteria."
                  : "These hotels match key criteria but have unverified capacity or amenities that must be confirmed directly."}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {potentialMatches.map((hotel) => (
              <HotelRecommendationCard
                key={hotel.id}
                hotel={hotel}
                isSaved={savedHotelIds.has(hotel.id)}
                isCompared={comparedHotelIds.has(hotel.id)}
                onToggleSave={onToggleSave}
                onToggleCompare={onToggleCompare}
                onViewDetails={onViewDetails}
                onReportIssue={onReportIssue}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
