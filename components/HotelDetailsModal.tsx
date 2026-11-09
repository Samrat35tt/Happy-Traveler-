"use client";

import React from "react";
import { HotelData } from "./HotelCard";
import { X, Check, MapPin, Users, Baby, DoorOpen, ShieldCheck, ExternalLink, Bus, Waves, Building2, Navigation } from "lucide-react";
import { validateHotelCardData, NOT_AVAILABLE_TEXT } from "@/lib/engine/hotel-validator";

interface HotelDetailsModalProps {
  hotel: HotelData | null;
  onClose: () => void;
}

export function HotelDetailsModal({ hotel, onClose }: HotelDetailsModalProps) {
  if (!hotel) return null;

  const validated = validateHotelCardData(hotel);
  const evalDetail = hotel.evaluationDetail;

  const neutralPlaceholder = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='600' height='350' viewBox='0 0 600 350' fill='none'%3E%3Crect width='600' height='350' fill='%23f1f5f9'/%3E%3Cpath d='M250 140h100v60h-100z' fill='%23cbd5e1'/%3E%3Ctext x='300' y='220' font-family='sans-serif' font-size='14' fill='%2364748b' text-anchor='middle'%3EImage: Not available in our database%3C/text%3E%3C/svg%3E";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-xs">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="modal-hotel-title"
        className="bg-white rounded-3xl max-w-xl w-full max-h-[90vh] overflow-y-auto shadow-2xl border border-gray-100 flex flex-col animate-in fade-in zoom-in-95 duration-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header Image: Never reuse another hotel's photo */}
        <div className="relative h-56 w-full overflow-hidden bg-gray-100">
          {validated.hasOwnImage && validated.imageUrl ? (
            <img
              src={validated.imageUrl}
              alt={validated.name}
              className="w-full h-full object-cover"
              onError={(e) => {
                (e.target as HTMLImageElement).src = neutralPlaceholder;
              }}
            />
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center bg-gray-50 text-gray-400 p-4 text-center select-none">
              <Building2 className="w-10 h-10 text-gray-300 mb-2" />
              <span className="text-xs italic text-gray-500">Image: Not available in our database.</span>
            </div>
          )}
          <button
            onClick={onClose}
            className="absolute top-4 right-4 w-9 h-9 rounded-full bg-black/60 hover:bg-black/80 text-white flex items-center justify-center transition-colors shadow-md"
            aria-label="Close modal"
          >
            <X className="w-5 h-5" />
          </button>
          <div className="absolute bottom-4 left-4 flex items-center gap-2">
            <span className="bg-[#e7f5eb] text-[#0a7042] font-semibold text-xs px-3 py-1 rounded-full shadow-sm">
              {hotel.matchLabel}
            </span>
            {hotel.isSynthetic && (
              <span className="bg-amber-600 text-white font-semibold text-xs px-3 py-1 rounded-full shadow-sm tracking-wide">
                NOT VERIFIED — SYNTHETIC TEST DATA
              </span>
            )}
          </div>
        </div>

        {/* Content */}
        <div className="p-6">
          <h2 className="text-xl font-bold text-gray-900 tracking-tight">
            {validated.name}
          </h2>
          {/* Location & Verified Address */}
          <div className="flex flex-col gap-1.5 mt-1.5 text-xs text-gray-600">
            <div className="flex items-center gap-1.5">
              <MapPin className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              <span className="font-medium text-gray-800">
                {validated.address ? `${validated.address}, ${validated.location}` : validated.location}
                {validated.proximity ? ` • ${validated.proximity}` : ""}
              </span>
            </div>

            {/* Verified Coordinates & Google Maps Directions */}
            <div className="flex flex-wrap items-center gap-3 pl-5 text-[11px] text-gray-500">
              {validated.hasValidCoordinates && validated.coordinatesFormatted ? (
                <>
                  <span className="font-mono bg-gray-100 text-gray-700 px-2 py-0.5 rounded text-[10.5px]">
                    Coordinates: {validated.coordinatesFormatted}
                  </span>
                  {validated.directionsUrl && (
                    <a
                      href={validated.directionsUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[#4B5F9B] hover:underline font-semibold"
                    >
                      <Navigation className="w-3 h-3 text-[#4B5F9B]" />
                      <span>Get Directions on Google Maps</span>
                      <ExternalLink className="w-2.5 h-2.5" />
                    </a>
                  )}
                </>
              ) : (
                <span className="text-gray-400 italic">Location coordinates: Not available in our database.</span>
              )}

              {hotel.officialUrl && (
                <a
                  href={hotel.officialUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[#0c8756] hover:underline font-semibold ml-auto"
                >
                  <span>Official Hotel Website</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>
          </div>

          {/* Source Transparency Badge */}
          <div className={`mt-4 flex flex-col gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-medium ${
            hotel.isSynthetic
              ? "bg-amber-50 border border-amber-200 text-amber-900"
              : "bg-[#edf7f0] border border-emerald-100 text-[#0c8756]"
          }`}>
            <div className="flex items-center gap-2">
              <ShieldCheck className={`w-4 h-4 shrink-0 ${hotel.isSynthetic ? "text-amber-600" : "text-[#0c8756]"}`} />
              <span className="font-semibold">
                Status: {validated.verificationStatus}
              </span>
            </div>
            <div className={`text-[11.5px] pl-6 space-y-0.5 ${hotel.isSynthetic ? "text-amber-800" : "text-[#0c8756]/90"}`}>
              <div>Source: {validated.source}</div>
              <div>Last Verified Date: {validated.lastVerifiedAt}</div>
            </div>
          </div>

          {/* Mandatory Requirement Evaluation Status (Engine Output) */}
          {evalDetail && (
            <div className="mt-5 p-4 rounded-2xl bg-gray-50 border border-gray-100 space-y-3">
              <h4 className="text-xs font-bold text-gray-900 uppercase tracking-wider">
                Matching & Requirement Verification
              </h4>

              {/* Requirements Met */}
              {evalDetail.requirementsMet && evalDetail.requirementsMet.length > 0 && (
                <div>
                  <div className="text-[11.5px] font-semibold text-emerald-700 flex items-center gap-1.5 mb-1">
                    <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                    <span>Requirements Met ({evalDetail.requirementsMet.length})</span>
                  </div>
                  <ul className="text-xs text-gray-700 space-y-1 pl-5 list-disc">
                    {evalDetail.requirementsMet.map((req, i) => (
                      <li key={i}>{req}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Requirements Not Met */}
              {evalDetail.requirementsNotMet && evalDetail.requirementsNotMet.length > 0 && (
                <div>
                  <div className="text-[11.5px] font-semibold text-rose-700 flex items-center gap-1.5 mb-1">
                    <span className="w-3.5 h-3.5 rounded-full bg-rose-100 text-rose-700 flex items-center justify-center text-[10px] font-bold">✕</span>
                    <span>Requirements Not Met ({evalDetail.requirementsNotMet.length})</span>
                  </div>
                  <ul className="text-xs text-gray-700 space-y-1 pl-5 list-disc">
                    {evalDetail.requirementsNotMet.map((req, i) => (
                      <li key={i}>{req}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Information Unknown */}
              {evalDetail.requirementsUnknown && evalDetail.requirementsUnknown.length > 0 && (
                <div>
                  <div className="text-[11.5px] font-semibold text-amber-700 flex items-center gap-1.5 mb-1">
                    <span className="w-3.5 h-3.5 rounded-full bg-amber-100 text-amber-700 flex items-center justify-center text-[10px] font-bold">?</span>
                    <span>Information Unknown / Unverified ({evalDetail.requirementsUnknown.length})</span>
                  </div>
                  <ul className="text-xs text-gray-700 space-y-1 pl-5 list-disc">
                    {evalDetail.requirementsUnknown.map((req, i) => (
                      <li key={i}>{req}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          {/* Database Documented Features */}
          <div className="mt-4 p-4 rounded-2xl bg-[#ECF1F9]/50 border border-[#d4deec]/80 space-y-2 text-xs">
            <h4 className="font-bold text-[#4B5F9B] uppercase tracking-wider text-[11px]">
              Database-Verified Property Specifications
            </h4>
            <div className="text-gray-700">
              <span className="font-semibold text-gray-900">Room Setup / Capacity: </span>
              {hotel.roomSetup || NOT_AVAILABLE_TEXT}
            </div>
            <div className="text-gray-700">
              <span className="font-semibold text-gray-900">Kitchen Facility: </span>
              {hotel.kitchenType || NOT_AVAILABLE_TEXT}
            </div>
            <div className="text-gray-700">
              <span className="font-semibold text-gray-900">Laundry Facility: </span>
              {hotel.laundryType || NOT_AVAILABLE_TEXT}
            </div>
            <div className="text-gray-700">
              <span className="font-semibold text-gray-900">Transportation / Shuttle: </span>
              {hotel.shuttleTransportation || NOT_AVAILABLE_TEXT}
            </div>
            <div className="text-gray-700">
              <span className="font-semibold text-gray-900">Pool Features: </span>
              {hotel.poolFeatures || NOT_AVAILABLE_TEXT}
            </div>
            <div className="text-gray-700">
              <span className="font-semibold text-gray-900">Proximity / Distance: </span>
              {validated.proximity || NOT_AVAILABLE_TEXT}
            </div>
          </div>

          {/* Breakdown Section: Grounded in database fields; zero assumed marketing text */}
          <div className="mt-6 space-y-4">
            <h4 className="text-xs font-bold text-gray-900 uppercase tracking-wider">
              Family Amenities Breakdown
            </h4>

            {/* Kids Club */}
            <div className="flex items-start gap-3 bg-gray-50 p-3.5 rounded-2xl border border-gray-100">
              <div className="w-9 h-9 rounded-xl bg-emerald-100 text-emerald-800 flex items-center justify-center shrink-0">
                <Users className="w-5 h-5" />
              </div>
              <div>
                <div className="text-sm font-semibold text-gray-900">
                  Kids Club ({hotel.kidsClub?.ageRange || NOT_AVAILABLE_TEXT})
                </div>
                <div className="text-xs text-gray-600 mt-0.5">
                  {hotel.kidsClub?.details || hotel.kidsClub?.ageRange || NOT_AVAILABLE_TEXT}
                </div>
              </div>
            </div>

            {/* Infant Care */}
            <div className="flex items-start gap-3 bg-gray-50 p-3.5 rounded-2xl border border-gray-100">
              <div className="w-9 h-9 rounded-xl bg-emerald-100 text-emerald-800 flex items-center justify-center shrink-0">
                <Baby className="w-5 h-5" />
              </div>
              <div>
                <div className="text-sm font-semibold text-gray-900">
                  Infant Care & Baby Equipment: {hotel.infantCare?.status || NOT_AVAILABLE_TEXT}
                </div>
                <div className="text-xs text-gray-600 mt-0.5">
                  {hotel.infantCare?.details || hotel.babyGear || (hotel.infantCare?.status ? `Status in database: ${hotel.infantCare.status}` : NOT_AVAILABLE_TEXT)}
                </div>
              </div>
            </div>

            {/* Connecting Rooms */}
            <div className="flex items-start gap-3 bg-gray-50 p-3.5 rounded-2xl border border-gray-100">
              <div className="w-9 h-9 rounded-xl bg-emerald-100 text-emerald-800 flex items-center justify-center shrink-0">
                <DoorOpen className="w-5 h-5" />
              </div>
              <div>
                <div className="text-sm font-semibold text-gray-900">
                  Connecting Rooms: {hotel.connectingRooms?.status || NOT_AVAILABLE_TEXT}
                </div>
                <div className="text-xs text-gray-600 mt-0.5">
                  {hotel.connectingRooms?.details || (hotel.connectingRooms?.status ? `Policy documented in database: ${hotel.connectingRooms.status}` : NOT_AVAILABLE_TEXT)}
                </div>
              </div>
            </div>
          </div>

          {/* Location & Map Section */}
          <div className="mt-6 space-y-2.5">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-bold text-gray-900 uppercase tracking-wider flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-[#0c8756]" />
                <span>Location & Map</span>
              </h4>
              <a
                href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${hotel.name} ${hotel.location}`)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="text-xs text-[#0c8756] hover:underline font-semibold flex items-center gap-1"
              >
                <span>Open in Google Maps</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>

            {/* Google Map Embedded Iframe */}
            <div className="relative w-full h-52 sm:h-60 rounded-2xl overflow-hidden border border-gray-200 shadow-2xs bg-gray-100">
              <iframe
                title={`${hotel.name} Location Map`}
                width="100%"
                height="100%"
                style={{ border: 0 }}
                loading="lazy"
                allowFullScreen
                referrerPolicy="no-referrer-when-downgrade"
                src={`https://maps.google.com/maps?q=${encodeURIComponent(`${hotel.name}, ${hotel.location}`)}&t=&z=14&ie=UTF8&iwloc=&output=embed`}
                className="w-full h-full"
              />
            </div>
            <div className="flex items-center justify-between text-[11.5px] text-gray-500 px-1">
              <span className="truncate">📍 {hotel.location}</span>
              <span className="shrink-0 text-emerald-700 font-medium">
                {validated.proximity || NOT_AVAILABLE_TEXT}
              </span>
            </div>
          </div>

          {/* Action buttons */}
          <div className="mt-6 flex items-center gap-3">
            {hotel.officialUrl ? (
              <a
                href={hotel.officialUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex-1 bg-[#0c8756] hover:bg-[#096a43] text-white font-semibold py-2.5 rounded-xl text-sm transition-colors shadow-sm flex items-center justify-center gap-2"
              >
                <span>Visit Official Hotel Website</span>
                <ExternalLink className="w-4 h-4" />
              </a>
            ) : (
              <a
                href={`https://www.google.com/search?q=${encodeURIComponent(hotel.name + " " + hotel.location)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="flex-1 bg-[#0c8756] hover:bg-[#096a43] text-white font-semibold py-2.5 rounded-xl text-sm transition-colors shadow-sm flex items-center justify-center gap-2"
              >
                <span>Check Official Website & Rates</span>
                <ExternalLink className="w-4 h-4" />
              </a>
            )}
            <button
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl border border-gray-200 text-gray-700 hover:bg-gray-50 text-sm font-medium transition-colors"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
