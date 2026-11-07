"use client";

import React from "react";
import { HotelData } from "./HotelCard";
import { X, Check, MapPin, Users, Baby, DoorOpen, Calendar, ShieldCheck, ExternalLink, Navigation } from "lucide-react";

interface HotelDetailsModalProps {
  hotel: HotelData | null;
  onClose: () => void;
}

export function HotelDetailsModal({ hotel, onClose }: HotelDetailsModalProps) {
  if (!hotel) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-xs">
      <div
        className="bg-white rounded-3xl max-w-xl w-full max-h-[90vh] overflow-y-auto shadow-2xl border border-gray-100 flex flex-col animate-in fade-in zoom-in-95 duration-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header Image */}
        <div className="relative h-56 w-full overflow-hidden bg-gray-100">
          <img
            src={hotel.imageUrl}
            alt={hotel.name}
            className="w-full h-full object-cover"
          />
          <button
            onClick={onClose}
            className="absolute top-4 right-4 w-9 h-9 rounded-full bg-black/60 hover:bg-black/80 text-white flex items-center justify-center transition-colors shadow-md"
            aria-label="Close modal"
          >
            <X className="w-5 h-5" />
          </button>
          <div className="absolute bottom-4 left-4">
            <span className="bg-[#e7f5eb] text-[#0a7042] font-semibold text-xs px-3 py-1 rounded-full shadow-sm">
              {hotel.matchLabel}
            </span>
          </div>
        </div>

        {/* Content */}
        <div className="p-6">
          <h2 className="text-xl font-bold text-gray-900 tracking-tight">
            {hotel.name}
          </h2>
          <div className="flex flex-wrap items-center gap-3 text-xs text-gray-500 mt-1">
            <div className="flex items-center gap-1">
              <MapPin className="w-3.5 h-3.5 text-emerald-600" />
              <span>{hotel.location} • {hotel.proximity}</span>
            </div>
            {hotel.officialUrl && (
              <a
                href={hotel.officialUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[#0c8756] hover:underline font-semibold"
              >
                <span>Official Hotel Website</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            )}
          </div>

          {/* Verification Badge */}
          <div className="mt-4 flex items-center gap-2 bg-[#edf7f0] border border-emerald-100 text-[#0c8756] px-3.5 py-2 rounded-xl text-xs font-medium">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            <span>Verified by HappyTraveler via {hotel.verifiedSource} ({hotel.verifiedDate})</span>
          </div>

          {/* Breakdown Section */}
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
                  Kids Club ({hotel.kidsClub.ageRange})
                </div>
                <div className="text-xs text-gray-600 mt-0.5">
                  Supervised creative activities, arts & crafts, scavenger hunts, and evening movie nights led by CPR-certified counselors.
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
                  Infant Care & Baby Equipment: {hotel.infantCare.status}
                </div>
                <div className="text-xs text-gray-600 mt-0.5">
                  Pack 'n plays, bottle warmers, and high chairs available on request. In-room babysitting service partner available with 24h advance notice.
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
                  Connecting Rooms: {hotel.connectingRooms.status}
                </div>
                <div className="text-xs text-gray-600 mt-0.5">
                  Can be guaranteed upon booking confirmation for families traveling with minors. Recommended to confirm reservation with front desk directly.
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
              <span className="shrink-0 text-emerald-700 font-medium">{hotel.proximity}</span>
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
