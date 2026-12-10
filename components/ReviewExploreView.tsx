"use client";

import React, { useState, useEffect } from "react";
import {
  Star,
  ShieldCheck,
  MapPin,
  Calendar,
  Users,
  CheckCircle2,
  Image as ImageIcon,
  Search,
  Eye,
  X,
  ChevronLeft,
  ChevronRight,
  ThumbsUp,
  AlertCircle,
} from "lucide-react";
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
  const [activeReview, setActiveReview] = useState<HotelReviewRecord | null>(null);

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
          hotels.length === 0 ? fetch("/api/reviews/hotels?limit=100").then((r) => r.json()).catch(() => null) : Promise.resolve(null),
        ]);
        if (!active) return;
        if (revRes?.success && Array.isArray(revRes.reviews)) {
          setReviews(revRes.reviews);
        } else {
          setError(revRes?.error || "Unable to load published reviews.");
        }
        if (hotRes?.success && Array.isArray(hotRes.hotels)) {
          setHotels(hotRes.hotels.map((h: any) => ({ id: h.id, name: h.name, destination: h.destination })));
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

  // Group counts per hotel so users know when a hotel has multiple reviews (e.g., 5 reviews)
  const hotelReviewCounts = reviews.reduce<Record<string, number>>((acc, r) => {
    const key = r.hotelId || r.hotelName || "unknown";
    acc[key] = (acc[key] || 0) + 1;
    return acc;
  }, {});

  const sameHotelReviews = activeReview
    ? reviews.filter(
        (r) =>
          (activeReview.hotelId && r.hotelId === activeReview.hotelId) ||
          (!activeReview.hotelId && r.hotelName === activeReview.hotelName)
      )
    : [];
  const activeHotelIndex = activeReview
    ? sameHotelReviews.findIndex((r) => r.id === activeReview.id)
    : -1;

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
            const countForHotel = hotelReviewCounts[rev.hotelId || rev.hotelName || "unknown"] || 1;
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
                      {countForHotel > 1 && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-gray-100 text-gray-700">
                          {countForHotel} reviews for this hotel
                        </span>
                      )}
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
                  <div className="flex items-center gap-2">
                    <div className="flex items-center gap-1.5 bg-amber-50 px-3 py-1.5 rounded-xl border border-amber-200">
                      <Star className="w-4 h-4 fill-amber-400 text-amber-500" />
                      <span className="text-sm font-bold text-amber-900">{rev.overallRating}.0 / 5</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveReview(rev)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#eef2ff] hover:bg-[#dfe6ff] text-[#4B5F9B] text-xs font-semibold transition-colors"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      {countForHotel > 1 ? `View Review (${countForHotel})` : "View Review"}
                    </button>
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

      {/* Full Review Detail Modal (supports browsing all reviews for that hotel) */}
      {activeReview && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Full traveler review details"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45 backdrop-blur-xs"
          onClick={() => setActiveReview(null)}
        >
          <div
            className="bg-white rounded-3xl max-w-2xl w-full max-h-[88vh] overflow-y-auto shadow-2xl border border-gray-100 p-6 space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-gray-100 pb-4">
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-xl font-bold text-gray-900">{activeReview.hotelName || "Hotel Review"}</h3>
                  {activeReview.stayVerificationStatus === "verified" && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                      <ShieldCheck className="w-3.5 h-3.5" /> Verified Stay
                    </span>
                  )}
                </div>
                <p className="text-xs text-gray-500 mt-1">
                  Reviewed by {activeReview.reviewerName || "Verified Traveler"} · {activeReview.hotelDestination} · {activeReview.checkInDate} → {activeReview.checkOutDate}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveReview(null)}
                aria-label="Close review details"
                className="p-2 rounded-xl hover:bg-gray-100 text-gray-500"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Hotel Review Switcher when hotel has multiple published reviews */}
            {sameHotelReviews.length > 1 && (
              <div className="flex items-center justify-between bg-[#f8fafc] border border-gray-200 rounded-2xl px-4 py-2.5 text-xs">
                <span className="font-semibold text-gray-700">
                  Review {activeHotelIndex + 1} of {sameHotelReviews.length} for {activeReview.hotelName}
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={activeHotelIndex <= 0}
                    onClick={() => setActiveReview(sameHotelReviews[activeHotelIndex - 1])}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-gray-200 bg-white disabled:opacity-40 font-semibold"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" /> Prev
                  </button>
                  <button
                    type="button"
                    disabled={activeHotelIndex >= sameHotelReviews.length - 1}
                    onClick={() => setActiveReview(sameHotelReviews[activeHotelIndex + 1])}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-gray-200 bg-white disabled:opacity-40 font-semibold"
                  >
                    Next <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}

            {/* Ratings Breakdown */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {[
                { label: "Overall", val: `${activeReview.overallRating}/5` },
                { label: "Cleanliness", val: activeReview.cleanlinessRating ? `${activeReview.cleanlinessRating}/5` : "Not rated" },
                { label: "Comfort", val: activeReview.comfortRating ? `${activeReview.comfortRating}/5` : "Not rated" },
                { label: "Staff & Service", val: activeReview.staffRating ? `${activeReview.staffRating}/5` : "Not rated" },
                { label: "Value", val: activeReview.valueRating ? `${activeReview.valueRating}/5` : "Not rated" },
                { label: "Location", val: activeReview.locationRating ? `${activeReview.locationRating}/5` : "Not rated" },
              ].map((item) => (
                <div key={item.label} className="p-3 rounded-2xl bg-gray-50 border border-gray-100">
                  <div className="text-[11px] font-medium text-gray-500">{item.label}</div>
                  <div className="text-sm font-bold text-gray-900 mt-0.5">{item.val}</div>
                </div>
              ))}
            </div>

            {/* Trip Context & Narrative */}
            <div className="space-y-3 text-sm text-gray-700">
              <div className="flex flex-wrap gap-3 text-xs text-gray-600">
                <span><strong>Travel Type:</strong> {activeReview.travelType}</span>
                <span><strong>Party:</strong> {activeReview.adultsCount} adults, {activeReview.childrenCount} children</span>
                {activeReview.roomType && <span><strong>Room:</strong> {activeReview.roomType}</span>}
                <span className="inline-flex items-center gap-1">
                  <ThumbsUp className="w-3.5 h-3.5 text-[#4B5F9B]" />
                  {activeReview.wouldRecommend ? "Would recommend" : "Would not recommend"}
                </span>
              </div>
              <div className="p-4 rounded-2xl bg-gray-50 border border-gray-100 space-y-2">
                <p><strong className="text-gray-900">What stood out:</strong> {activeReview.likedText}</p>
                {activeReview.improvementText && (
                  <p><strong className="text-gray-900">Could be improved:</strong> {activeReview.improvementText}</p>
                )}
              </div>
            </div>

            {/* Structured Observations */}
            {activeReview.observations && activeReview.observations.length > 0 && (
              <div className="space-y-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-gray-500">
                  Accessibility &amp; Family Facility Observations
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {activeReview.observations.map((o) => (
                    <div
                      key={o.id}
                      className={`p-3 rounded-2xl border text-xs space-y-1 ${
                        o.verificationStatus === "verified"
                          ? "bg-emerald-50/60 border-emerald-200"
                          : "bg-gray-50 border-gray-200"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-gray-900 capitalize">
                          {o.attributeKey.replace(/_/g, " ")}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                            o.verificationStatus === "verified"
                              ? "bg-emerald-100 text-emerald-800"
                              : "bg-gray-200 text-gray-700"
                          }`}
                        >
                          {o.verificationStatus === "verified" ? (
                            <><CheckCircle2 className="w-3 h-3" /> Verified</>
                          ) : (
                            <><AlertCircle className="w-3 h-3" /> Traveler Claim</>
                          )}
                        </span>
                      </div>
                      <div className="text-gray-700">Answer: <strong className="uppercase">{o.answer.replace(/_/g, " ")}</strong></div>
                      {o.comment && <div className="text-gray-500">{o.comment}</div>}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Approved Media Gallery */}
            {activeReview.media && activeReview.media.length > 0 && (
              <div className="space-y-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-gray-500">Approved Traveler Photos</h4>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  {activeReview.media.map((m) => (
                    <div key={m.id} className="rounded-2xl overflow-hidden border border-gray-200 bg-gray-50">
                      {m.signedUrl && m.mimeType.startsWith("image/") ? (
                        <img src={m.signedUrl} alt={`${activeReview.hotelName} ${m.category}`} className="w-full h-36 object-cover" />
                      ) : (
                        <div className="h-36 flex items-center justify-center text-xs text-gray-500">{m.category}</div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
