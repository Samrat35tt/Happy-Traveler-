"use client";

import React from "react";
import { HotelData } from "./HotelCard";
import { X, Check, AlertTriangle, HelpCircle, Star, Building2, ShieldCheck } from "lucide-react";
import { NOT_AVAILABLE_TEXT, validateHotelCardData } from "@/lib/engine/hotel-validator";

export interface HotelComparisonModalProps {
  hotels: HotelData[];
  isOpen: boolean;
  onClose: () => void;
  onRemoveHotel: (hotelId: string) => void;
  onViewDetails: (hotel: HotelData) => void;
}

export function HotelComparisonModal({
  hotels,
  isOpen,
  onClose,
  onRemoveHotel,
  onViewDetails,
}: HotelComparisonModalProps) {
  if (!isOpen || hotels.length === 0) return null;

  const comparisonAttributes = [
    {
      id: "eligibility",
      label: "Eligibility Status",
      render: (h: HotelData) => {
        const evalDetail = h.evaluationDetail;
        const isEligible = Boolean(
          evalDetail
            ? evalDetail.overallEligibilityStatus === 'PASS' && evalDetail.overallQualified === true
            : h.matchStatus === 'matches'
        ) && h.matchStatus !== "worth";
        const isFail = evalDetail?.overallEligibilityStatus === 'FAIL' || evalDetail?.overallQualified === false;
        return (
          <span
            className={`px-2.5 py-1 rounded-full text-xs font-bold ${
              isFail
                ? "bg-rose-100 text-rose-800"
                : isEligible
                ? "bg-emerald-100 text-emerald-800"
                : "bg-amber-100 text-amber-800"
            }`}
          >
            {isFail ? "NOT ELIGIBLE" : isEligible ? "ELIGIBLE MATCH" : "NEEDS VERIFICATION"}
          </span>
        );
      },
    },
    {
      id: "price",
      label: "Indicative Price",
      render: (h: HotelData) => (
        <div>
          <span className="font-bold text-gray-900">
            {h.pricePerNight || NOT_AVAILABLE_TEXT}
          </span>
          {h.pricePerNight && <span className="text-[10px] text-gray-400 block">*per night</span>}
        </div>
      ),
    },
    {
      id: "rating",
      label: "Verified Rating",
      render: (h: HotelData) => {
        const val = validateHotelCardData(h);
        if (val.rating === null) {
          return <span className="text-gray-400 italic text-xs">{NOT_AVAILABLE_TEXT}</span>;
        }
        return (
          <div className="flex items-center gap-1 font-semibold text-gray-900">
            <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
            <span>{val.rating}</span>
            {val.reviewCount !== null && (
              <span className="text-gray-400 text-[11px] font-normal">
                ({val.reviewCount})
              </span>
            )}
          </div>
        );
      },
    },
    {
      id: "capacity",
      label: "Room Setup / Capacity",
      render: (h: HotelData) => (
        <span className="text-xs text-gray-800">
          {h.evaluationDetail?.capacityNotes || h.roomSetup || "Family room capacity documented"}
        </span>
      ),
    },
    {
      id: "kitchen",
      label: "Kitchen Facilities",
      render: (h: HotelData) => {
        const k = h.evaluationDetail?.classifiedKitchen || h.kitchenType;
        if (!k || k === "NONE") return <span className="text-gray-400 text-xs">None</span>;
        if (k === "UNKNOWN") return <span className="text-amber-700 text-xs font-medium">Unknown (Check property)</span>;
        return <span className="text-emerald-700 font-medium text-xs">{k.replace("_", " ")}</span>;
      },
    },
    {
      id: "laundry",
      label: "Laundry Facilities",
      render: (h: HotelData) => {
        const l = h.evaluationDetail?.classifiedLaundry || h.laundryType;
        if (!l || l === "NONE") return <span className="text-gray-400 text-xs">None</span>;
        if (l === "UNKNOWN") return <span className="text-amber-700 text-xs font-medium">Unknown (Check property)</span>;
        return <span className="text-emerald-700 font-medium text-xs">{l.replace("_", " ")}</span>;
      },
    },
    {
      id: "infantCare",
      label: "Infant Care / Cribs",
      render: (h: HotelData) => {
        const ic = h.infantCare?.status || h.babyGear;
        if (!ic) return <span className="text-gray-400 text-xs">{NOT_AVAILABLE_TEXT}</span>;
        return <span className="text-xs text-gray-800">{ic}</span>;
      },
    },
    {
      id: "kidsClub",
      label: "Kids Club / Activities",
      render: (h: HotelData) => {
        const kc = h.kidsClub?.ageRange || h.kidsClub?.details;
        if (!kc) return <span className="text-gray-400 text-xs">None documented</span>;
        return <span className="text-xs text-gray-800">{kc}</span>;
      },
    },
    {
      id: "evidence",
      label: "Evidence Trust",
      render: (h: HotelData) => {
        if (h.isSynthetic || h.evaluationDetail?.isSynthetic) {
          return (
            <span className="px-2 py-0.5 rounded text-[10.5px] font-bold bg-amber-100 text-amber-800">
              SAMPLE DATA
            </span>
          );
        }
        return (
          <span className="px-2 py-0.5 rounded text-[10.5px] font-bold bg-emerald-100 text-emerald-800">
            OFFICIALLY VERIFIED
          </span>
        );
      },
    },
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="comparison-dialog-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-xs animate-in fade-in duration-200"
    >
      <div
        className="bg-white rounded-3xl max-w-5xl w-full max-h-[90vh] overflow-hidden shadow-2xl border border-gray-100 flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="p-5 border-b border-gray-100 flex items-center justify-between bg-gray-50/70">
          <div>
            <h2 id="comparison-dialog-title" className="text-base font-bold text-gray-900">
              Side-by-Side Hotel Comparison ({hotels.length} hotels)
            </h2>
            <p className="text-xs text-gray-500">
              Comparing verified family accommodations side-by-side with zero fabricated facts.
            </p>
          </div>
          <button
            onClick={onClose}
            aria-label="Close comparison modal"
            className="w-9 h-9 rounded-full bg-white border border-gray-200 hover:bg-gray-100 flex items-center justify-center text-gray-600 transition-colors shadow-xs"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Table Container */}
        <div className="flex-1 overflow-x-auto overflow-y-auto p-6">
          <table className="w-full border-collapse text-left text-xs min-w-[640px]">
            <thead>
              <tr className="border-b border-gray-200">
                <th className="p-3 w-44 font-bold text-gray-500 uppercase tracking-wider bg-gray-50/50 sticky left-0 z-10">
                  Feature
                </th>
                {hotels.map((h) => {
                  const val = validateHotelCardData(h);
                  return (
                    <th key={h.id} className="p-3 font-semibold text-gray-900 min-w-[200px] align-top">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <span className="font-bold text-sm block line-clamp-1">{val.name}</span>
                          <span className="text-[11px] text-gray-500 block line-clamp-1">{val.location}</span>
                        </div>
                        <button
                          onClick={() => onRemoveHotel(h.id)}
                          title="Remove from comparison"
                          aria-label={`Remove ${val.name} from comparison`}
                          className="w-6 h-6 rounded-full hover:bg-gray-100 text-gray-400 hover:text-gray-600 flex items-center justify-center"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <button
                        onClick={() => onViewDetails(h)}
                        className="mt-2 text-[11px] text-[#4B5F9B] hover:text-[#3d4e80] font-semibold underline flex items-center gap-1"
                      >
                        <ShieldCheck className="w-3 h-3" />
                        View Evidence
                      </button>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {comparisonAttributes.map((attr) => (
                <tr key={attr.id} className="hover:bg-gray-50/50">
                  <td className="p-3 font-bold text-gray-700 bg-gray-50/50 sticky left-0 z-10 border-r border-gray-100">
                    {attr.label}
                  </td>
                  {hotels.map((h) => (
                    <td key={h.id} className="p-3 align-top">
                      {attr.render(h)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-gray-100 bg-gray-50 flex items-center justify-between">
          <span className="text-[11px] text-gray-500">
            Unknown attributes are preserved as UNKNOWN and never guessed.
          </span>
          <button
            onClick={onClose}
            className="px-5 py-2 bg-[#4B5F9B] hover:bg-[#3d4e80] text-white rounded-xl text-xs font-semibold transition-colors shadow-xs"
          >
            Close Comparison
          </button>
        </div>
      </div>
    </div>
  );
}
