"use client";

import React, { useState, useEffect } from "react";
import { Star, ShieldCheck, MapPin, Calendar, Users, CheckCircle2, Image as ImageIcon, Search } from "lucide-react";
import type { HotelReviewRecord } from "@/lib/reviews/types";

interface ReviewExploreViewProps {
  onStartWriteReview: (hotelId?: string | null) => void;
}

export function ReviewExploreView({ onStartWriteReview }: ReviewExploreViewProps) {
  const [reviews, setReviews] = useState<HotelReviewRecord[]>([]);
  const [hotels, setHotels] = useState<Array<{ id: string; name: string; destination: string }>>([]);
  const [selectedHotelId, setSelectedHotelId] = useState<string>("ALL");
  const [searchTerm, setSearchTerm] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setError(null);
      try {
        const url = selectedHotelId !== "ALL"
          ? `/api/reviews?scope=published&hotelId=${encodeURIComponent(selectedHotelId)}`
          : "/api/reviews?scope=published";
        const [revRes, hotRes] = await Promise.all([
          fetch(url).then((r) => r.json()),
          hotels.length === 0 ? fetch("/api/admin/data").then((r) => r.json()).catch(() => null) : Promise.resolve(null),
        ]);
        if (!active) return;
        if (revRes?.success && Array.isArray(revRes.reviews)) {
          setReviews(revRes.reviews);
        } else {
          setError(revRes?.error || "Unable to load published reviews.");
        }
        if (hotRes?.data?.hotels && Array.isArray(hotRes.data.hotels)) {
          setHotels(hotRes.data.hotels.map((h: any) => ({ id: h.id, name: h.name, destination: h.destination })));
        }
      } catch {
        if (active) setError("Network error loading reviews.");
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => { active = false; };
  }, [selectedHotelId, hotels.length]);

  const filtered = reviews.filter((r) => {
    if (!searchTerm.trim()) return true;
    const q = searchTerm.toLowerCase();
    return (
      (r.hotelName || "").toLowerCase().includes(q) ||
      (r.hotelDestination || "").toLowerCase().includes(q) ||
      (r.likedText || "").toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between bg-white p-4 rounded-2xl border border-gray-100 shadow-xs">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search reviews by hotel, city, or keyword..."
            className="w-full pl-9 pr-4 py-2 text-sm border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#4B5F9B]/30"
          />
        </div>
        <select
          aria-label="Filter reviews by hotel"
          value={selectedHotelId}
          onChange={(e) => setSelectedHotelId(e.target.value)}
          className="px-3 py-2 text-sm border border-gray-200 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-[#4B5F9B]/30"
        >
          <option value="ALL">All Hotels</option>
          {hotels.map((h) => (
            <option key={h.id} value={h.id}>
              {h.name} ({h.destination})
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={() => onStartWriteReview(selectedHotelId !== "ALL" ? selectedHotelId : null)}
          className="px-4 py-2 bg-[#4B5F9B] hover:bg-[#3c4d7f] text-white text-sm font-semibold rounded-xl transition-colors min-h-[40px]"
        >
          Write a Review
        </button>
      </div>

      {loading ? (
        <div className="text-center py-12 text-sm text-gray-500">Loading published traveler reviews...</div>
      ) : error ? (
        <div className="p-4 rounded-2xl bg-red-50 border border-red-200 text-sm text-red-700">{error}</div>
      ) : filtered.length === 0 ? (
        <div className="bg-white rounded-3xl border border-gray-100 p-10 text-center space-y-3">
          <Star className="w-10 h-10 text-amber-400 mx-auto" />
          <h3 className="text-base font-bold text-gray-900">No published reviews yet</h3>
          <p className="text-sm text-gray-500 max-w-md mx-auto">
            Be the first traveler to share firsthand family, accessibility, and amenity observations for a stay.
          </p>
          <button
            type="button"
            onClick={() => onStartWriteReview(selectedHotelId !== "ALL" ? selectedHotelId : null)}
            className="px-5 py-2.5 bg-[#4B5F9B] text-white text-sm font-semibold rounded-xl hover:bg-[#3c4d7f]"
          >
            Share Your Experience
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4">
          {filtered.map((rev) => {
            const verifiedObs = (rev.observations || []).filter((o) => o.verificationStatus === "verified");
            return (
              <div key={rev.id} className="bg-white rounded-3xl border border-gray-100 p-6 shadow-xs space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="text-lg font-bold text-gray-900">{rev.hotelName || "Hotel Review"}</h3>
                      {rev.stayVerificationStatus === "verified" && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                          <ShieldCheck className="w-3.5 h-3.5" /> Verified Stay
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-blue-50 text-blue-700">
                        Published Review
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-4 mt-1.5 text-xs text-gray-500">
                      {rev.hotelDestination && (
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="w-3.5 h-3.5" /> {rev.hotelDestination}
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1">
                        <Users className="w-3.5 h-3.5" /> {rev.travelType} · {rev.adultsCount} adult{rev.adultsCount > 1 ? "s" : ""}
                        {rev.childrenCount > 0 ? `, ${rev.childrenCount} child${rev.childrenCount > 1 ? "ren" : ""}` : ""}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Calendar className="w-3.5 h-3.5" /> {rev.checkInDate} → {rev.checkOutDate}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 bg-amber-50 px-3 py-1.5 rounded-xl border border-amber-200">
                    <Star className="w-4 h-4 fill-amber-400 text-amber-500" />
                    <span className="text-sm font-bold text-amber-900">{rev.overallRating}.0 / 5</span>
                  </div>
                </div>

                <div className="space-y-2 text-sm text-gray-700">
                  <p><span className="font-semibold text-gray-900">What stood out:</span> {rev.likedText}</p>
                  {rev.improvementText && (
                    <p><span className="font-semibold text-gray-900">Could be improved:</span> {rev.improvementText}</p>
                  )}
                </div>

                {verifiedObs.length > 0 && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {verifiedObs.map((o) => (
                      <span
                        key={o.id}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium bg-emerald-50 text-emerald-800 border border-emerald-200"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        {o.attributeKey.replace(/_/g, " ")}: {o.answer}
                      </span>
                    ))}
                  </div>
                )}

                {rev.media && rev.media.length > 0 && (
                  <div className="flex flex-wrap gap-3 pt-2">
                    {rev.media.map((m) => (
                      <div key={m.id} className="relative w-28 h-24 rounded-xl overflow-hidden border border-gray-200 bg-gray-50 flex items-center justify-center">
                        {m.signedUrl && m.mimeType.startsWith("image/") ? (
                          <img src={m.signedUrl} alt={`${rev.hotelName} ${m.category}`} className="w-full h-full object-cover" />
                        ) : (
                          <ImageIcon className="w-6 h-6 text-gray-400" />
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
